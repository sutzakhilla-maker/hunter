"""Lessons the owner taught Hunter in chat ("lesson: ..."). Only the owner creates them."""
import json
import os
import urllib.request


def load():
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        return ""
    req = urllib.request.Request(
        url + "/rest/v1/hunter_memories?active=is.true&content=like.LESSON:*"
              "&select=content&order=updated_at.desc&limit=20",
        headers={"apikey": key, "Authorization": "Bearer " + key})
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            rows = json.loads(response.read() or "[]")
    except (OSError, ValueError):
        return ""
    return "\n".join(row["content"] for row in rows)[:4000]
