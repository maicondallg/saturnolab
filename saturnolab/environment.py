from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from packaging.requirements import InvalidRequirement, Requirement


@dataclass(frozen=True)
class KernelEnvironment:
    python_exe: str
    # A compatible venv without ipykernel contributes its site-packages to
    # the host kernel. Install into that venv, not into SaturnoLab itself.
    install_python: str
    extra_site_dir: str = ""


def _python_bin_in_env(env_dir: Path) -> Path:
    if os.name == "nt":
        return env_dir / "Scripts" / "python.exe"
    return env_dir / "bin" / "python"


def resolve_kernel_environment(workspace_dir: Path) -> KernelEnvironment:
    candidates: list[Path] = []

    # 1. Workspace-local virtual environments take top priority
    for folder_name in (".venv", "venv", ".env"):
        p = _python_bin_in_env(workspace_dir / folder_name)
        if p.exists():
            candidates.append(p)

    # 2. Active shell VIRTUAL_ENV or CONDA_PREFIX (if not SaturnoLab's own uv tool env)
    for env_var in ("VIRTUAL_ENV", "CONDA_PREFIX"):
        val = os.environ.get(env_var, "").strip()
        if val:
            env_path = Path(val).resolve()
            if "uv/tools/saturnolab" not in str(env_path).replace("\\", "/"):
                p = _python_bin_in_env(env_path)
                if p.exists() and p not in candidates:
                    candidates.append(p)

    fallback = KernelEnvironment(sys.executable, sys.executable)

    for cand in candidates:
        try:
            probe = subprocess.run(
                [
                    str(cand),
                    "-c",
                    (
                        "import importlib.util, json, sys, sysconfig; "
                        "print(json.dumps({"
                        "'has_ipykernel': importlib.util.find_spec('ipykernel') is not None, "
                        "'ver': list(sys.version_info[:2]), "
                        "'purelib': sysconfig.get_paths().get('purelib', '')"
                        "}))"
                    ),
                ],
                capture_output=True,
                text=True,
                timeout=3,
            )
            if probe.returncode == 0:
                info = json.loads(probe.stdout.strip())
                if info.get("has_ipykernel"):
                    return KernelEnvironment(str(cand), str(cand))
                if (
                    not fallback.extra_site_dir
                    and info.get("ver") == list(sys.version_info[:2])
                    and info.get("purelib")
                ):
                    fallback = KernelEnvironment(sys.executable, str(cand), info["purelib"])
        except Exception:
            continue

    return fallback


_INSPECT = """
import importlib.metadata, json, platform, re, site, sys
if sys.argv[1]:
    site.addsitedir(sys.argv[1])
packages = {}
for dist in importlib.metadata.distributions():
    name = dist.metadata.get("Name")
    if name:
        key = re.sub(r"[-_.]+", "-", name.lower())
        packages.setdefault(key, {"name": name, "version": dist.version})
print(json.dumps({"python_version": platform.python_version(),
                  "packages": [packages[k] for k in sorted(packages)]}))
"""


def inspect_environment(env: KernelEnvironment) -> dict[str, Any]:
    with tempfile.TemporaryDirectory() as cwd:
        result = subprocess.run(
            [env.python_exe, "-c", _INSPECT, env.extra_site_dir],
            cwd=cwd, capture_output=True, timeout=30, check=True,
        )
    return {
        **json.loads(result.stdout.splitlines()[-1]),
        "python_executable": env.python_exe,
        "install_python": env.install_python,
    }


def validate_requirement(value: str) -> str:
    try:
        req = Requirement(value)
    except InvalidRequirement as exc:
        raise ValueError("Informe um pacote, como pandas ou pandas==2.3.0.") from exc
    if req.url or req.marker:
        raise ValueError("Use apenas o nome do pacote, extras e versão.")
    return str(req)


def install_package(env: KernelEnvironment, requirement: str) -> None:
    package = validate_requirement(requirement)
    python = env.install_python
    with tempfile.TemporaryDirectory() as cwd:
        # uv-created virtual environments often have no pip module.
        probe = subprocess.run(
            [python, "-m", "pip", "--version"], cwd=cwd, capture_output=True, timeout=15,
        )
        if probe.returncode == 0:
            cmd = [python, "-m", "pip", "--disable-pip-version-check", "--no-input", "install"]
        elif uv := shutil.which("uv"):
            cmd = [uv, "pip", "install", "--python", python]
        else:
            raise RuntimeError("Instale pip no ambiente ou disponibilize uv no PATH.")
        child_env = os.environ.copy()
        for key in ("PIP_TARGET", "PIP_PREFIX", "PIP_USER", "UV_TARGET", "UV_PREFIX"):
            child_env.pop(key, None)
        result = subprocess.run(
            [*cmd, package], cwd=cwd, env=child_env, stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=300,
        )
        if result.returncode:
            raise RuntimeError(result.stdout.decode(errors="replace").strip()[-2000:]
                               or "Falha ao instalar o pacote.")
