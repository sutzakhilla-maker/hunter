"""Turn real OpenHands events into short live steps, using the agent's own words where it gives them."""


def _line(value):
    return " ".join(str(value or "").split())


def describe(event):
    """Return one step for an event, or None when there is nothing worth showing."""
    action = event.get("action")
    if isinstance(action, dict):
        detail = _line(action.get("command") or action.get("path"))
        intent = _line(event.get("summary"))
        if intent and detail:
            return f"{intent}: {detail}"[:160]
        return (intent or detail)[:160] or None
    observation = event.get("observation")
    if isinstance(observation, dict):
        code = observation.get("exit_code")
        if isinstance(code, int) and code > 0:
            text = observation.get("content") or observation.get("output") or ""
            if isinstance(text, list):
                text = "\n".join(str(t.get("text", "")) for t in text if isinstance(t, dict))
            lines = str(text).strip().splitlines()
            return f"Failed (exit {code}): {_line(lines[-1] if lines else '')}"[:160]
    return None
