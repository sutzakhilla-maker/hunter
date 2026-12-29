"""Update the idle worker to the latest main, restart it, and say so in chat."""
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EVERY = 120
_last_check = 0.0
_failed = None


def run(cwd, *args, timeout=900, env=None):
    p = subprocess.run(list(args), cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout)
    if p.returncode:
        raise RuntimeError(f"{' '.join(args[:4])} failed: {(p.stdout + p.stderr)[-600:]}")
    return p.stdout.strip()


def verify(tree, changed):
    """Install what the new code needs and test it before switching to it."""
    for name in changed:
        if name in ("engine/requirements-hunt.txt", "engine/requirements-openhands.txt"):
            run(tree, sys.executable, "-m", "pip", "install", "-q", "-r", name)
    clean = {key: os.environ[key] for key in ("PATH", "HOME") if key in os.environ}
    run(tree, sys.executable, "-m", "compileall", "-q", "engine", env=clean)
    run(tree, sys.executable, "-m", "unittest", "discover", "-s", "tests", env=clean)
    if "engine/Dockerfile" in changed:
        run(tree, "docker", "build", "-t", "hunter-sandbox", "engine", timeout=3600)


def update(root=ROOT, check=verify):
    """Return (updated, message). The message is None when there is nothing new."""
    global _failed
    if run(root, "git", "rev-parse", "--abbrev-ref", "HEAD") != "main":
        return False, None
    run(root, "git", "fetch", "-q", "origin", "main")
    new = run(root, "git", "rev-parse", "FETCH_HEAD")
    old = run(root, "git", "rev-parse", "HEAD")
    behind = run(root, "git", "rev-list", "--count", f"{old}..{new}")
    if behind == "0" or new == _failed:
        return False, None
    try:
        changed = run(root, "git", "diff", "--name-only", old, new).splitlines()
        with tempfile.TemporaryDirectory(prefix="hunter-update-") as tmp:
            tree = str(Path(tmp) / "tree")
            run(root, "git", "worktree", "add", "-q", "--detach", tree, new)
            try:
                check(tree, changed)
            finally:
                run(root, "git", "worktree", "remove", "--force", tree)
        run(root, "git", "merge", "-q", "--ff-only", new)
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as exc:
        _failed = new
        return False, f"I couldn't update to {new[:7]}, so I'm still on {old[:7]}.\n{str(exc)[-600:]}"
    return True, f"I updated my worker to {new[:7]} ({behind} new commit(s)) and I'm restarting."


def tell_owner(api, text):
    """Post into the most recently used chat."""
    chats = api("hunter_conversations", "GET", "?select=id&order=updated_at.desc&limit=1")
    if chats:
        api("hunter_messages", "POST", body={"conversation_id": chats[0]["id"], "role": "assistant", "content": text})


def maybe_update(api):
    """Call only between jobs: a restart replaces this process."""
    global _last_check
    if time.monotonic() - _last_check < EVERY:
        return
    _last_check = time.monotonic()
    try:
        updated, message = update()
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as exc:
        print("Update check failed:", str(exc)[:300])
        return
    if message:
        print(message, flush=True)
        try:
            tell_owner(api, message)
        except (OSError, ValueError) as exc:
            print("Could not post the update notice:", exc)
    if updated:
        os.chdir(ROOT)
        os.execvp("python3", ["python3", "-u", "engine/worker.py"])
