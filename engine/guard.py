"""Safety checks shared by research.py, hunt.py and worker.py."""
import json
import os
import tomllib
from pathlib import Path

BASES = ("user", "owner", "bounty")


def scope_entries(root):
    f = Path(root) / "scope.json"
    return json.loads(f.read_text()).get("targets", []) if f.exists() else []


def authorised(root, target):
    """True only if scope.json lists this folder with a recorded approval basis."""
    target = Path(target).resolve()
    return any(t.get("authorisation") in BASES and t.get("path")
               and (Path(root) / t["path"]).resolve() == target for t in scope_entries(root))


def find_symlinks(target):
    found = []
    for base, dirs, files in os.walk(target):
        dirs[:] = [d for d in dirs if d not in (".git", "node_modules", "target")
                   or os.path.islink(os.path.join(base, d))]
        found += [os.path.relpath(os.path.join(base, n), target)
                  for n in dirs + files if os.path.islink(os.path.join(base, n))]
    return found


def is_anchor(manifest):
    return "anchor-lang" in tomllib.loads(Path(manifest).read_text()).get("dependencies", {})
