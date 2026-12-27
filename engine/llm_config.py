"""Explicit provider routing for OpenHands/LiteLLM."""
import os

# Free tiers answer "at capacity" for minutes at a time. Waits double from 8 s up to 2 min,
# about 12 minutes in all, before the run gives up. The SDK default is about 2 minutes.
RETRY = {"num_retries": 10, "retry_min_wait": 8, "retry_max_wait": 120}


def openhands_llm_config(environ=None):
    env = os.environ if environ is None else environ
    inferaft_key = env.get("INFERAFT_API_KEY")
    deepseek_key = env.get("DEEPSEEK_API_KEY")
    if inferaft_key:
        # LiteLLM's deepseek/ prefix selects its native DeepSeek adapter even
        # when a custom base_url is supplied. Force the OpenAI-compatible path.
        model = env.get("OPENHANDS_MODEL", "deepseek-v4.1-flash")
        if model.startswith("deepseek/"):
            model = model[len("deepseek/"):]
        if not model.startswith("openai/"):
            model = "openai/" + model
        return {
            "api_key": inferaft_key,
            "model": model,
            "base_url": env.get("OPENHANDS_BASE_URL") or env.get("HUNTER_LLM_BASE_URL") or "https://inferaft.com/v1",
            "provider": "inferaft",
        }

    model = env.get("OPENHANDS_MODEL", "deepseek/deepseek-v4-pro")
    if not model.startswith("deepseek/"):
        model = "deepseek/" + model
    return {
        "api_key": deepseek_key,
        "model": model,
        "base_url": env.get("OPENHANDS_BASE_URL") or env.get("HUNTER_LLM_BASE_URL") or "https://api.deepseek.com",
        "provider": "deepseek",
    }
