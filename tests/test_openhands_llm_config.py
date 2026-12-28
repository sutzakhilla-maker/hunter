import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from llm_config import chat_config, openhands_llm_config, parse_json


class OpenHandsLLMConfigTests(unittest.TestCase):
    def test_inferaft_uses_openai_compatible_litellm_adapter(self):
        config = openhands_llm_config({
            "INFERAFT_API_KEY": "test-inferaft",
            "DEEPSEEK_API_KEY": "old-deepseek",
        })
        self.assertEqual(config["provider"], "inferaft")
        self.assertEqual(config["model"], "openai/deepseek-v4.1-flash")
        self.assertEqual(config["base_url"], "https://inferaft.com/v1")
        self.assertEqual(config["api_key"], "test-inferaft")

    def test_normalizes_legacy_deepseek_prefix_for_inferaft(self):
        config = openhands_llm_config({
            "INFERAFT_API_KEY": "test",
            "OPENHANDS_MODEL": "deepseek/deepseek-v4.1-flash",
            "OPENHANDS_BASE_URL": "https://custom.example/v1",
        })
        self.assertEqual(config["model"], "openai/deepseek-v4.1-flash")
        self.assertEqual(config["base_url"], "https://custom.example/v1")

    def test_deepseek_fallback_is_used_only_without_inferaft_key(self):
        config = openhands_llm_config({"DEEPSEEK_API_KEY": "test-deepseek"})
        self.assertEqual(config["provider"], "deepseek")
        self.assertEqual(config["model"], "deepseek/deepseek-v4-pro")
        self.assertEqual(config["base_url"], "https://api.deepseek.com")
        self.assertEqual(config["api_key"], "test-deepseek")

    def test_nvidia_wins_and_ignores_other_providers_overrides(self):
        env = {"NVIDIA_API_KEY": "test-nvidia", "INFERAFT_API_KEY": "old",
               "HUNTER_LLM_BASE_URL": "https://inferaft.com/v1",
               "OPENHANDS_MODEL": "deepseek-v4.1-flash", "HUNT_MODEL": "deepseek-v4-pro"}
        chat, hands = chat_config(env), openhands_llm_config(env)
        self.assertEqual(chat["model"], "nvidia/nemotron-3.5-super-vl-120b-a12b")
        self.assertEqual(hands["model"], "openai/nvidia/nemotron-3.5-super-vl-120b-a12b")
        for config in (chat, hands):
            self.assertEqual(config["api_key"], "test-nvidia")
            self.assertEqual(config["base_url"], "https://integrate.api.nvidia.com/v1")

    def test_parse_json_reads_fenced_replies(self):
        self.assertEqual(parse_json('Here:\n```json\n{"findings": []}\n```'), {"findings": []})


if __name__ == "__main__":
    unittest.main()
