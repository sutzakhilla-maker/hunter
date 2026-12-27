"""Explicit provider routing for OpenHands/LiteLLM."""
import json
import os

# Free tiers answer "at capacity" for minutes at a time. Waits double from 8 s up to 2 min,
# about 12 minutes in all, before the run gives up. The SDK default is about 2 minutes.
RETRY = {"num_retries": 10, "retry_min_wait": 8, "retry_max_wait": 120}


NVIDIA_URL = "https://integrate.api.nvidia.com/v1"
NVIDIA_MODEL = "moonshotai/kimi-k3.1-pro"


def chat_config(environ=None):
    """Key, URL and model for direct chat calls. NVIDIA wins when its key is set.

    NVIDIA reads only NVIDIA_* settings, so leftover URL or model overrides for
    another provider cannot send its key or model name to the wrong place.
    """
    env = os.environ if environ is None else environ
    if env.get("NVIDIA_API_KEY"):
        return {"provider": "nvidia", "api_key": env["NVIDIA_API_KEY"],
                "base_url": (env.get("NVIDIA_BASE_URL") or NVIDIA_URL).rstrip("/"),
                "model": env.get("NVIDIA_MODEL") or NVIDIA_MODEL}
    inferaft = env.get("INFERAFT_API_KEY")
    return {"provider": "inferaft" if inferaft else "deepseek",
            "api_key": inferaft or env.get("DEEPSEEK_API_KEY"),
            "base_url": (env.get("HUNTER_LLM_BASE_URL") or
                         ("https://inferaft.com/v1" if inferaft else "https://api.deepseek.com")).rstrip("/"),
            "model": env.get("HUNT_MODEL") or ("deepseek-v4.1-flash" if inferaft else "deepseek-v4-pro")}


def parse_json(text):
    """Read one JSON object, even when a model wraps it in prose or a code fence."""
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            raise
        return json.loads(text[start:end + 1])


def openhands_llm_config(environ=None):
    env = os.environ if environ is None else environ
    if env.get("NVIDIA_API_KEY"):
        config = chat_config(env)
        # "openai/" selects LiteLLM's OpenAI-compatible adapter.
        return {**config, "model": "openai/" + config["model"]}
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
