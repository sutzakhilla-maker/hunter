"""Remember confirmed audit targets in Supabase, so a new Codespace can restore them.

Only the server-side service key can read or write this table. It is never given
to the audit sandbox.
"""
import json
import os
import urllib.parse
import urllib.request


def _call(query="", body=None):
    base, key = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not base or not key:
        return []
    request = urllib.request.Request(
        base.rstrip("/") + "/rest/v1/hunter_approved_targets" + query,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json",
                 "Prefer": "resolution=merge-duplicates,return=representation"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.loads(response.read() or "[]")


def remember(name, repo_url):
    _call("?on_conflict=name", {"name": name, "repo_url": repo_url})


def lookup(name):
    rows = _call("?select=repo_url&name=eq." + urllib.parse.quote(name))
    return rows[0]["repo_url"] if rows else None
