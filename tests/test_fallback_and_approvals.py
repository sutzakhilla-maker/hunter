import io
import json
import sys
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import llm_config

ENV = {"NVIDIA_API_KEY": "test"}


class FallbackTests(unittest.TestCase):
    def setUp(self):
        llm_config._working = 0

    def test_busy_model_is_replaced_by_the_backup(self):
        tried = []

        def fake(request, timeout):
            model = json.loads(request.data)["model"]
            tried.append(model)
            if "nemotron" in model:
                raise urllib.error.HTTPError(request.full_url, 429, "busy", {}, io.BytesIO(b"busy"))
            return io.BytesIO(b'{"choices": [{"message": {"content": "ok"}}]}')

        with mock.patch("urllib.request.urlopen", fake):
            _, config = llm_config.complete({"messages": []}, 5, ENV)
        self.assertEqual(tried, ["nvidia/nemotron-3.5-super-vl-120b-a12b", "moonshotai/kimi-k3.1-pro"])
        self.assertEqual(config["model"], "moonshotai/kimi-k3.1-pro")

    def test_a_bad_request_is_not_repeated_elsewhere(self):
        calls = []

        def fake(request, timeout):
            calls.append(1)
            raise urllib.error.HTTPError(request.full_url, 400, "bad", {}, io.BytesIO(b"bad"))

        with mock.patch("urllib.request.urlopen", fake), self.assertRaises(RuntimeError):
            llm_config.complete({"messages": []}, 5, ENV)
        self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()
