"""Polls authorised audit jobs. Non-Anchor projects receive read-only static triage."""
import json, os, re, subprocess, sys, time, urllib.parse, urllib.request
from pathlib import Path
from guard import authorised, find_symlinks, is_anchor

ROOT = Path(__file__).resolve().parent.parent

def api(method, query, body=None):
    key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    req = urllib.request.Request(os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/hunter_jobs" + query,
        data=json.dumps(body).encode() if body is not None else None, method=method,
        headers={"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json",
                 "Prefer": "return=representation"})
    with urllib.request.urlopen(req, timeout=30) as r: return json.loads(r.read() or "[]")

def run_job(job):
    name, instruction = job.get("target_name", ""), job.get("instruction", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", name) or not isinstance(instruction, str) or not instruction or len(instruction) > 500:
        return "rejected", "Invalid target name or instruction."
    target = ROOT / "targets" / name
    if not authorised(ROOT, target): return "rejected", f"targets/{name} is not authorised in scope.json."
    if not target.is_dir() or find_symlinks(target): return "rejected", "Target missing or contains symlinks."
    anchor = any(is_anchor(m) for m in target.glob("programs/*/Cargo.toml"))
    command = [sys.executable, "engine/hunt.py", "targets/" + name, instruction] if anchor else [
        sys.executable, "engine/audit.py", "targets/" + name, instruction]
    try:
        p = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, errors="replace", timeout=4 * 3600)
    except subprocess.TimeoutExpired: return "failed", "Timed out."
    if p.returncode: return "failed", (p.stdout + p.stderr)[-5000:]
    if anchor:
        found = re.search(r"Report: (runs/[\w-]+/report\.md)", p.stdout)
        if not found: return "failed", (p.stdout + p.stderr)[-5000:]
        return "done", (ROOT / found.group(1)).read_text()
    return "done", p.stdout[-100_000:]

def once():
    rows = api("GET", "?status=eq.queued&order=created_at.asc&limit=1")
    if not rows: return False
    ident = urllib.parse.quote(rows[0]["id"])
    claimed = api("PATCH", f"?id=eq.{ident}&status=eq.queued", {"status":"running"})
    if claimed:
        print("Running job", ident, claimed[0]["target_name"])
        try: status, result = run_job(claimed[0])
        except Exception as exc: status, result = "failed", str(exc)
        api("PATCH", f"?id=eq.{ident}", {"status":status,"result":result[:100_000]})
        print("Job", status)
    return True

if __name__ == "__main__":
    missing = [k for k in ("SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","DEEPSEEK_API_KEY") if not os.getenv(k)]
    if missing: raise SystemExit("Missing secrets: " + ", ".join(missing))
    print("Worker waiting for jobs. Ctrl+C to stop.")
    while True:
        try:
            if not once(): time.sleep(10)
        except OSError as exc:
            print("Queue error:", exc); time.sleep(30)
