"""Keep a copy of each run's report, attack tests and logs in a private Vercel Blob store.

Off until BLOB_READ_WRITE_TOKEN is set. Uploads proposed patches for owner review, never the source copy, and never
falls back to public access.
"""
import os
from pathlib import Path

SUFFIXES = {".md", ".log", ".rs", ".sol", ".test", ".json", ".patch"}
def _bounded_limit(name, default, ceiling):
    try:
        requested = int(os.getenv(name, str(default)))
    except ValueError:
        requested = default
    return max(1, min(requested, ceiling))


# Generous defaults; operators can tune these without code changes.
MAX_BYTES = _bounded_limit("HUNTER_ARTIFACT_MAX_BYTES", 25000000, 100000000)
MAX_FILES = _bounded_limit("HUNTER_ARTIFACT_MAX_FILES", 2000, 10000)


def run_files(run):
    """Files at the top of the run folder and in attacks/. The work/ copy is never included."""
    run = Path(run)
    found = sorted(run.glob("*")) + sorted(run.glob("attacks/*"))
    return [p for p in found if p.suffix in SUFFIXES and p.is_file() and not p.is_symlink()
            and p.stat().st_size <= MAX_BYTES][:MAX_FILES]


def save(run, put=None):
    """Upload a run. Returns how many files were saved; a failure never stops the hunt."""
    if not os.getenv("BLOB_READ_WRITE_TOKEN"):
        print("Blob copy skipped (BLOB_READ_WRITE_TOKEN not set).")
        return 0
    saved, run = 0, Path(run)
    try:
        if put is None:
            from vercel.blob.sync import put_blob as put
        for path in run_files(run):
            content_type = "application/json" if path.suffix == ".json" else "text/plain; charset=utf-8"
            put(f"runs/{run.name}/{path.relative_to(run).as_posix()}", path.read_bytes(),
                access="private", content_type=content_type, allow_overwrite=True)
            saved += 1
        print(f"Blob: saved {saved} file(s).")
    except Exception as exc:  # storage is a copy; the local report is the original
        print(f"Blob copy stopped after {saved} file(s): {str(exc)[:200]}")
    return saved
