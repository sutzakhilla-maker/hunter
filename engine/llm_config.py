"""Explicit provider routing for OpenHands/LiteLLM."""
import json
import os
import urllib.error
import urllib.request

# Free tiers answer "at capacity" for minutes at a time. Waits double from 8 s up to 2 min,
# about 12 minutes in all, before the run gives up. The SDK default is about 2 minutes.
RETRY = {"num_retries": 10, "retry_min_wait": 8, "retry_max_wait": 120}


NVIDIA_URL = "https://integrate.api.nvidia.com/v1"
NVIDIA_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b"


NVIDIA_BACKUP = "moonshotai/kimi-k3.1-pro"
# Failures another model may not share: busy, rate limited, retired, broken or slow.
SWITCH_CODES = {402, 404, 408, 409, 410, 429, 500, 502, 503, 504}


def chat_candidates(environ=None):
    """Every usable model, best first. NVIDIA, then Inferaft, then DeepSeek.

    NVIDIA reads only NVIDIA_* settings, so leftover URL or model overrides for
    another provider cannot send its key or model name to the wrong place.
    """
    env = os.environ if environ is None else environ
    found = []

    def add(provider, key, base_url, model):
        found.append({"provider": provider, "api_key": key, "base_url": base_url.rstrip("/"), "model": model})

    if env.get("NVIDIA_API_KEY"):
        base = env.get("NVIDIA_BASE_URL") or NVIDIA_URL
        first = env.get("NVIDIA_MODEL") or NVIDIA_MODEL
        backup = env.get("NVIDIA_BACKUP_MODEL") or (NVIDIA_BACKUP if first != NVIDIA_BACKUP else NVIDIA_MODEL)
        for model in dict.fromkeys((first, backup)):
            add("nvidia", env["NVIDIA_API_KEY"], base, model)
    override = env.get("HUNTER_LLM_BASE_URL")
    if env.get("INFERAFT_API_KEY"):
        add("inferaft", env["INFERAFT_API_KEY"], override or "https://inferaft.com/v1",
            env.get("HUNT_MODEL") or "deepseek-v4.1-flash")
    if env.get("DEEPSEEK_API_KEY"):
        # A base override belongs to Inferaft when both keys are set.
        add("deepseek", env["DEEPSEEK_API_KEY"],
            (None if env.get("INFERAFT_API_KEY") else override) or "https://api.deepseek.com",
            (None if env.get("INFERAFT_API_KEY") else env.get("HUNT_MODEL")) or "deepseek-v4-pro")
    return found


def chat_config(environ=None):
    found = chat_candidates(environ)
    return found[0] if found else {"provider": "deepseek", "api_key": None,
                                   "base_url": "https://api.deepseek.com", "model": "deepseek-v4-pro"}


_working = 0


def complete(body, timeout, environ=None):
    """POST a chat completion, moving to the next model when one fails. Returns (payload, config)."""
    global _working
    found = chat_candidates(environ)
    if not found:
        raise RuntimeError("Configure NVIDIA_API_KEY, INFERAFT_API_KEY or DEEPSEEK_API_KEY.")
    failures = []
    for step in range(len(found)):
        index = (_working + step) % len(found)
        config = found[index]
        request = urllib.request.Request(
            config["base_url"] + "/chat/completions",
            json.dumps({**body, "model": config["model"]}).encode(),
            {"Authorization": "Bearer " + config["api_key"], "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                payload = json.loads(response.read())
            if not payload.get("choices"):
                raise ValueError("no completion returned")
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            failures.append(f"{config['model']}: HTTP {exc.code} {detail}")
            if exc.code not in SWITCH_CODES | {401, 403}:
                break
        except (OSError, ValueError) as exc:
            failures.append(f"{config['model']}: {exc}")
        else:
            _working = index
            return payload, config
        print("Model failed, trying the next one:", failures[-1], flush=True)
    raise RuntimeError("Every model failed. " + " | ".join(failures)[:900])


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
    return openhands_candidates(environ)[0]


def openhands_candidates(environ=None):
    """The same order as chat_candidates, in the form LiteLLM expects."""
    env = os.environ if environ is None else environ
    found = []
    for config in chat_candidates(env):
        model, base_url = config["model"], config["base_url"]
        if config["provider"] != "nvidia":
            override = env.get("OPENHANDS_MODEL")
            primary = config["provider"] == "inferaft" or not env.get("INFERAFT_API_KEY")
            if primary:
                model = override or model
                base_url = env.get("OPENHANDS_BASE_URL") or base_url
        model = model[len("deepseek/"):] if model.startswith("deepseek/") else model
        if config["provider"] == "deepseek":
            model = "deepseek/" + model
        else:
            # "openai/" selects LiteLLM's OpenAI-compatible adapter.
            model = model if model.startswith("openai/") else "openai/" + model
        found.append({**config, "model": model, "base_url": base_url})
    return found or [{"provider": "deepseek", "api_key": None, "model": "deepseek/deepseek-v4-pro",
                      "base_url": "https://api.deepseek.com"}]
