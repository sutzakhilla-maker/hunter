"""Turn an approved self-repair patch into a pull request. Never merges."""
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

# Hunter may change anything except this security core. A person still reviews every change.
PROTECTED = re.compile(r"""(
    \.github/.* | \.devcontainer/.* | supabase/.* | compose\.yaml
  | engine/(guard|worker|repair|sandbox|openhands_runner|llm_config|research|approvals|updater)\.py
  | hunter/(SAFETY|SKEPTIC)\.md
  | tests/(test_worker_approval|test_repair)\.py
  | web/(lib/auth\.ts|middleware\.ts|next\.config\.\w+|scripts/.*)
  | web/app/api/(auth|codespace-access|devices)/.*
  | (.*/)?(\.[^/]*|package(-lock)?\.json|vercel\.json|[^/]*\.lock|Dockerfile[^/]*|requirements[^/]*\.txt)
)""", re.X)

# Lines that decide which secrets code reads and where they are sent. A tripwire for plain
# edits, not a sandbox: disguised code can get past it, so review every pull request.
SENSITIVE = re.compile(r"api_?key|_key\b|_token\b|_secret|service_role|base_?url|authorization|process\.env"
                       r"|os\.environ|getenv|inferaft\.com|deepseek\.com", re.I)
CODE = (".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".sh")


def sensitive_files(diff):
    """Code files where the diff adds or removes a line about secrets or where they go."""
    found, path, in_hunk = set(), "", False
    for line in diff.split("\n"):
        if line.startswith("diff --git "):
            path, in_hunk = line.rsplit(" b/", 1)[-1].rstrip('"'), False
        elif line.startswith("@@"):
            in_hunk = True
        elif in_hunk and line[:1] in ("+", "-") and SENSITIVE.search(line[1:]):
            if path.endswith(CODE) and not path.startswith("tests/"):
                found.add(path)
    return sorted(found)


def allowed(path):
    if PROTECTED.fullmatch(path):
        return False
    # A new engine file named like a standard module would replace it for the protected code.
    return not (path.startswith("engine/") and Path(path).stem in sys.stdlib_module_names)


def git(cwd, *args, env=None):
    p = subprocess.run(["git", *args], cwd=cwd, env=env, capture_output=True, text=True, timeout=300)
    if p.returncode:
        raise RuntimeError(f"git {args[0]} failed: {p.stderr[-500:]}")
    return p.stdout


def apply(clone, patch):
    """Apply the patch and refuse it if it touched anything outside the allow list."""
    git(clone, "apply", str(patch))
    git(clone, "add", "-A")
    paths = [p for p in git(clone, "diff", "--cached", "--name-only", "--no-renames", "-z").split("\0") if p]
    blocked = [p for p in paths if not allowed(p) or (Path(clone) / p).is_symlink()]
    if not paths or blocked:
        raise RuntimeError("Patch refused. Protected or unexpected files: " + (", ".join(blocked) or "none changed"))
    risky = sensitive_files(git(clone, "diff", "--cached", "--no-renames", "--no-ext-diff", "--no-textconv",
                                "--text", "-U0"))
    if risky:
        raise RuntimeError("Patch refused. It changes how keys are read or sent in: " + ", ".join(risky))
    return paths


def open_pr(patch, job_id):
    token = os.getenv("HUNTER_REPAIR_TOKEN")
    if not token:
        raise RuntimeError("HUNTER_REPAIR_TOKEN is not set, so no pull request was opened.")
    repo = os.getenv("HUNTER_REPO", "sutzakhilla-maker/hunter")
    branch = "hunter-repair-" + str(job_id)[:8]
    basic = base64.b64encode(("x-access-token:" + token).encode()).decode()
    # Passed through the environment so the token is not in arguments or .git/config.
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_COUNT": "1",
           "GIT_CONFIG_KEY_0": "http.https://github.com/.extraHeader",
           "GIT_CONFIG_VALUE_0": "Authorization: Basic " + basic}
    with tempfile.TemporaryDirectory(prefix="hunter-repair-") as tmp:
        clone = Path(tmp) / "repo"
        git(tmp, "clone", "--depth", "1", "--branch", "main", f"https://github.com/{repo}.git", str(clone), env=env)
        git(clone, "checkout", "-b", branch)
        paths = apply(clone, Path(patch).resolve())
        git(clone, "-c", "user.name=Hunter", "-c", "user.email=hunter@users.noreply.github.com",
            "commit", "-m", "Hunter self-repair " + str(job_id)[:8])
        git(clone, "push", "origin", branch, env=env)
    body = {"title": "Hunter self-repair " + str(job_id)[:8], "head": branch, "base": "main",
            "body": "Proposed by Hunter. Review every line before merging.\n\nFiles: " + ", ".join(paths)}
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}/pulls", json.dumps(body).encode(),
        {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json", "User-Agent": "hunter"})
    with urllib.request.urlopen(req, timeout=30) as response:
        return json.loads(response.read())["html_url"]
