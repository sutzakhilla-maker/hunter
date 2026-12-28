"""Owner lessons ("lesson: ...") and notes Hunter learned from the web ("learn: ...")."""
import json
import os
import urllib.request


def load(query=''):
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    notes = []
    for prefix in ("LESSON", "LEARNED"):
        req = urllib.request.Request(
            f"{url}/rest/v1/hunter_memories?active=is.true&content=like.{prefix}:*"
            "&select=content&order=updated_at.desc&limit=12",
            headers={"apikey": key, "Authorization": "Bearer " + key})
        try:
            with urllib.request.urlopen(req, timeout=20) as response:
                notes += [row["content"] for row in json.loads(response.read() or "[]")]
        except (OSError, ValueError):
            pass
    try:
        from learning_hooks import context
        learned = context(query + " " + " ".join(notes), limit=6)
        if learned:
            notes.append(learned)
    except Exception:
        pass
    return "\n".join(notes)[:7000]
