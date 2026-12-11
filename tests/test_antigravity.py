import json
import os
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

from saturnolab.llm_service import stream_inline_generation


class AntigravityTests(unittest.IsolatedAsyncioTestCase):
    @patch.dict(os.environ, {"GOOGLE_API_KEY": "test", "GEMINI_API_KEY": "test"})
    @patch("saturnolab.llm_service.config_manager.resolve_cli", return_value="agy")
    @patch("asyncio.create_subprocess_exec", new_callable=AsyncMock)
    async def test_local_session_only(self, start, _resolve):
        stdout = b'{"event":"step_update"}\n{"event":"result","result":{"status":"SUCCESS","response":"print(42)"}}'
        process = Mock(returncode=0, communicate=AsyncMock(return_value=(stdout, b"")))
        start.return_value = process
        request = {"provider": "antigravity", "prompt": "test prompt", "model": "test-model"}
        result = [s async for s in stream_inline_generation(request, [], Path.cwd())]
        self.assertEqual(result, ["print(42)"])
        args, kwargs = start.call_args
        self.assertIn("test-model", args)
        self.assertNotIn("GEMINI_API_KEY", kwargs["env"])
        self.assertNotIn("GOOGLE_API_KEY", kwargs["env"])
        self.assertNotIn("test prompt", " ".join(args))
        message = json.loads(process.communicate.call_args.args[0])
        self.assertIn("test prompt", message["message"]["content"])

    @patch("saturnolab.llm_service.config_manager.resolve_cli", return_value=None)
    async def test_missing_cli(self, _resolve):
        with self.assertRaisesRegex(RuntimeError, "agy"):
            await anext(stream_inline_generation({"provider": "antigravity"}, [], Path.cwd()))
