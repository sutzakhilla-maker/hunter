"""Owner lessons ("lesson: ...") and notes Hunter learned from the web ("learn: ...")."""
import json
import os
import urllib.request


def load():
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        return ""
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
    return "\n".join(notes)[:4000]
