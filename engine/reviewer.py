"""Optional second opinion from Claude or ChatGPT. Off until a key is set."""
import json, os, urllib.request


def _ask(url, headers, body):
    req = urllib.request.Request(url, json.dumps(body).encode(), {**headers, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=900) as r:
        return json.load(r)


def _parse(text):
    result = json.loads(text[text.index("{"):text.rindex("}") + 1])
    if not result.get("verdict"):
        raise ValueError("no verdict in reply")
    return result


def second_opinion(fallback, system, user):
    """Review with Claude, else ChatGPT, else the normal model."""
    system_json = system + "\nReply with one JSON object only."
    try:
        if os.getenv("ANTHROPIC_API_KEY"):
            data = _ask("https://api.anthropic.com/v1/messages",
                        {"x-api-key": os.environ["ANTHROPIC_API_KEY"], "anthropic-version": "2023-06-01"},
                        {"model": os.getenv("HUNTER_CLAUDE_MODEL", "claude-opus-5-6"), "max_tokens": 16000,
                         "system": system_json, "messages": [{"role": "user", "content": user}]})
            result = _parse("".join(b.get("text", "") for b in data["content"] if b["type"] == "text"))
            return {**result, "reason": "(Claude) " + str(result.get("reason", "")), "reviewer": os.getenv("HUNTER_CLAUDE_MODEL", "claude-opus-5-6"), "independent": True}
        if os.getenv("OPENAI_API_KEY"):
            data = _ask("https://api.openai.com/v1/chat/completions",
                        {"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]},
                        {"model": os.getenv("HUNTER_OPENAI_MODEL", "gpt-6.3-astra"), "max_completion_tokens": 16000,
                         "messages": [{"role": "system", "content": system_json}, {"role": "user", "content": user}]})
            result = _parse(data["choices"][0]["message"]["content"])
            return {**result, "reason": "(ChatGPT) " + str(result.get("reason", "")), "reviewer": os.getenv("HUNTER_OPENAI_MODEL", "gpt-6.3-astra"), "independent": True}
    except (OSError, ValueError, KeyError, IndexError, TypeError) as exc:
        print("Second reviewer unavailable, using the normal model:", exc)
    result = fallback(system, user)
    return {**result, "reason": "(primary-model fallback; not independent) " + str(result.get("reason", "")), "reviewer": "primary model fallback", "independent": False}
