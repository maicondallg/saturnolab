import os
import sys
import tempfile
import unittest
import venv
from pathlib import Path
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from saturnolab.environment import (
    KernelEnvironment,
    inspect_environment,
    install_package,
    resolve_kernel_environment,
    validate_requirement,
)
from saturnolab.main import app


class EnvironmentTests(unittest.TestCase):
    def test_requirements(self):
        self.assertEqual(validate_requirement("pandas[excel] == 2.3.0"), "pandas[excel]==2.3.0")
        for value in ("--user", "/tmp/example", "a && b", "a @ https://example.org/a",
                      'pkg; python_version < "3.9"', "a b"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_requirement(value)

    @patch.dict(os.environ, {"VIRTUAL_ENV": "", "CONDA_PREFIX": ""})
    def test_venv_without_ipykernel(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            venv.create(root / ".venv", with_pip=False)
            env = resolve_kernel_environment(root)
            self.assertEqual(env.python_exe, sys.executable)
            self.assertTrue(Path(env.install_python).is_relative_to(root))
            info = Path(env.extra_site_dir) / "sample_test-1.dist-info"
            info.mkdir(parents=True)
            (info / "METADATA").write_text("Name: sample-test\nVersion: 1\n")
            data = inspect_environment(env)
            self.assertIn({"name": "sample-test", "version": "1"}, data["packages"])
            self.assertTrue(data["python_version"].startswith(str(sys.version_info.major)))

    @patch("saturnolab.environment.shutil.which", return_value="/bin/uv")
    @patch("saturnolab.environment.subprocess.run")
    def test_install_targets_correct_python(self, run, _which):
        env = KernelEnvironment("host", "project")
        for pip_status, prefix in [(0, ["project", "-m", "pip"]),
                                   (1, ["/bin/uv", "pip", "install", "--python", "project"])]:
            run.side_effect = [Mock(returncode=pip_status), Mock(returncode=0)]
            install_package(env, "example==1")
            argv = run.call_args.args[0]
            self.assertEqual(argv[:len(prefix)], prefix)
            self.assertEqual(argv[-1], "example==1")

    def test_sandboxed_output_cannot_post(self):
        response = TestClient(app).post("/api/environment/install", headers={"Origin": "null"})
        self.assertEqual(response.status_code, 403)

    @patch("saturnolab.main.install_package")
    @patch("saturnolab.main._current_environment", return_value=KernelEnvironment("host", "project"))
    def test_stale_target_rejected(self, _current, install):
        response = TestClient(app).post("/api/environment/install", json={
            "install_python": "another", "requirement": "test",
        })
        self.assertEqual(response.status_code, 409)
        install.assert_not_called()
