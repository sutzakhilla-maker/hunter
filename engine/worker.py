"""Runs only jobs carrying a server-issued Codespace grant.
Start in the Codespace: python3 engine/worker.py"""
import json, os, re, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path
from guard import authorised

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]

def api(table, method="GET", query="", body=None):
    req = urllib.request.Request(
        f"{BASE}/rest/v1/{table}{query}",
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={"apikey": KEY, "Authorization": "Bearer " + KEY,
                 "Content-Type": "application/json", "Prefer": "return=representation"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read() or "[]")

def run_job(job):
    name, instruction = job.get("target_name", ""), job.get("instruction", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", name) or not instruction or len(instruction) > 500:
        return "rejected", "Invalid target name or instruction."
    if not authorised(ROOT, ROOT / "targets" / name):
        return "rejected", f"targets/{name} is not authorised. Prepare it with the owner/bounty basis first."
    try:
        p = subprocess.run([sys.executable, "engine/hunt.py", "targets/" + name, instruction],
                           cwd=ROOT, capture_output=True, text=True, errors="replace", timeout=4*3600)
    except subprocess.TimeoutExpired:
        return "failed", "Audit timed out."
    found = re.search(r"Report: (runs/[\\w-]+/report\\.md)", p.stdout)
    if p.returncode or not found:
        return "failed", (p.stdout + p.stderr)[-3000:]
    return "done", (ROOT / found.group(1)).read_text()

def claim_one():
    # A one-time grant is consumed atomically by the queued -> running transition.
    rows = api("hunter_jobs", "GET", "?status=eq.queued&access_grant_type=eq.once&order=created_at.asc&limit=1")
    if rows:
        j = rows[0]
        claimed = api("hunter_jobs", "PATCH", f"?id=eq.{urllib.parse.quote(j['id'])}&status=eq.queued&access_grant_type=eq.once",
                      {"status":"running","access_grant_type":"none"})
        if claimed: return claimed[0], "once"
    # Persistent approval is checked on every claim and again before execution.
    access = api("hunter_codespace_access", "GET", "?id=eq.1&select=mode")
    if not access or access[0].get("mode") != "always": return None, None
    rows = api("hunter_jobs", "GET", "?status=eq.queued&access_grant_type=eq.always&order=created_at.asc&limit=1")
    if not rows: return None, None
    j = rows[0]
    claimed = api("hunter_jobs", "PATCH", f"?id=eq.{urllib.parse.quote(j['id'])}&status=eq.queued&access_grant_type=eq.always",
                  {"status":"running"})
    if claimed: return claimed[0], "always"
    return None, None

def once():
    job, grant = claim_one()
    if not job: return False
    ident = urllib.parse.quote(job["id"])
    print("Running approved job", ident, "grant:", grant)
    try:
        # Revocation blocks persistent grants that have not started execution.
        if grant == "always":
            access = api("hunter_codespace_access", "GET", "?id=eq.1&select=mode")
            if not access or access[0].get("mode") != "always":
                api("hunter_jobs", "PATCH", f"?id=eq.{ident}&status=eq.running", {"status":"rejected","result":"Persistent Codespace access was revoked before execution."})
                return True
        status, result = run_job(job)
    except Exception as exc:
        status, result = "failed", str(exc)
    api("hunter_jobs", "PATCH", f"?id=eq.{ident}&status=eq.running", {"status":status,"result":result[:100000]})
    print("Job", status)
    return True

if __name__ == "__main__":
    missing=[k for k in ("SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","DEEPSEEK_API_KEY") if not os.getenv(k)]
    if missing: raise SystemExit("Missing secrets: "+", ".join(missing))
    print("Worker waiting for approved jobs. Ctrl+C to stop.")
    while True:
        try:
            if not once(): time.sleep(10)
        except (OSError, ValueError) as exc:
            print("Queue error:", exc); time.sleep(30)
