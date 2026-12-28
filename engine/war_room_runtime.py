"""Runtime adapter connecting the attack/fix/reviewer state model to audit engines."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path

try:
    from .security_war_room import MAX_SIMULATIONS, WarRoom
    from .daytona_verify import _safe_member
except ImportError:  # Scripts run directly from engine/ by the Codespaces worker.
    from security_war_room import MAX_SIMULATIONS, WarRoom
    from daytona_verify import _safe_member


def source_digest(root: str | Path) -> str:
    """Hash a deterministic, credential-filtered source tree before test mutations."""
    root = Path(root).resolve()
    digest = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or not path.is_file():
            continue
        relative = path.relative_to(root)
        if not _safe_member(relative):
            continue
        digest.update(relative.as_posix().encode("utf-8") + b"\\0")
        with path.open("rb") as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b""):
                digest.update(chunk)
    return digest.hexdigest()


def create_room(target: str | Path, run_dir: str | Path, job_id: str | None = None) -> WarRoom:
    run_dir = Path(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    limit = max(1, min(MAX_SIMULATIONS, int(os.getenv("HUNTER_SIMULATION_BUDGET", str(MAX_SIMULATIONS)))))
    room = WarRoom(str(job_id or run_dir.name), source_digest(target), simulation_limit=limit)
    save_room(room, run_dir)
    return room


def save_room(room: WarRoom, run_dir: str | Path) -> Path:
    path = Path(run_dir) / "war-room.json"
    path.write_text(json.dumps(room.snapshot(), indent=2, ensure_ascii=False))
    return path


def consume(room: WarRoom, run_dir: str | Path, *, environment: str) -> int:
    remaining = room.consume_simulations(1, environment=environment)
    save_room(room, run_dir)
    return remaining
