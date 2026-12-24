"""Optional Supabase persistence for completed Hunter runs.

Only run metadata and the Markdown report are stored. Source trees, keys,
wallet material, Docker output and generated patches are never uploaded.
"""
import json
import os
import urllib.error
import urllib.request


def save_run(*, run_key, target_name, instruction, model, model_calls,
             report_path, report_md, started_at):
    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        print("Supabase persistence skipped (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set).")
        return False

    payload = {
        "run_key": run_key,
        "target_name": target_name,
        "instruction": instruction,
        "status": "completed",
        "model": model,
        "model_calls": model_calls,
        "report_path": report_path,
        "report_md": report_md,
        "started_at": started_at,
    }
    req = urllib.request.Request(
        url + "/rest/v1/hunter_runs?on_conflict=run_key",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "apikey": key,
            "Authorization": "Bearer " + key,
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates,return=minimal",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            if response.status not in (200, 201, 204):
                raise RuntimeError("unexpected Supabase HTTP status: " + str(response.status))
        print("Supabase: run metadata and report saved.")
        return True
    except (urllib.error.URLError, TimeoutError, RuntimeError) as exc:
        print("Supabase persistence failed; local report is safe: " + str(exc))
        return False
