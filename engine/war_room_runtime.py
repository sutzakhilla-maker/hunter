"""Runtime adapter connecting the attack/fix/reviewer state model to audit engines."""
from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path

_last_followup_poll = 0.0

try:
    from .security_war_room import MAX_SIMULATIONS, Finding, FixCandidate, ReviewStatus, WarRoom
    from .daytona_verify import _safe_member
except ImportError:  # Scripts run directly from engine/ by the Codespaces worker.
    from security_war_room import MAX_SIMULATIONS, Finding, FixCandidate, ReviewStatus, WarRoom
    from daytona_verify import _safe_member


def source_digest(root: str | Path) -> str:
    """Hash a deterministic, credential-filtered source tree before test mutations."""
    root = Path(root).resolve()
    digest = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 10 * 1024 * 1024:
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
    try:
        requested_limit = int(os.getenv("HUNTER_SIMULATION_BUDGET", str(MAX_SIMULATIONS)))
    except ValueError:
        requested_limit = MAX_SIMULATIONS
    limit = max(1, min(MAX_SIMULATIONS, requested_limit))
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


def record_finding(room: WarRoom, run_dir: str | Path, *, finding_id: str,
                   title: str, hypothesis: str, reproduced: bool, severity: str,
                   status: str, evidence: list[dict] | None = None,
                   review_status: str | None = None, review_notes: str = "") -> None:
    if finding_id in room.findings:
        room.update_finding(
            finding_id, title=title, hypothesis=hypothesis, reproduced=reproduced,
            severity=severity or "unknown", status=status, evidence=evidence,
        )
    else:
        room.add_finding(Finding(
            finding_id=finding_id, title=title, hypothesis=hypothesis,
            evidence=evidence or [], reproduced=reproduced,
            severity=severity or "unknown", status=status,
        ))
    if review_status:
        room.finding_decision(finding_id, ReviewStatus(review_status), review_notes)
    save_room(room, run_dir)


def record_fix(room: WarRoom, run_dir: str | Path, *, fix_id: str,
               finding_id: str, summary: str, patch_ref: str,
               verdict: str, regression_passed: bool,
               exploit_no_longer_reproduces: bool, patch_scope_matches: bool,
               review_verdict: str = "", reviewer_notes: str = "") -> None:
    room.add_fix(FixCandidate(
        fix_id=fix_id, finding_id=finding_id, summary=summary,
        patch_ref=patch_ref,
        regression_results=[{"passed": bool(regression_passed)}],
    ))
    review_status = ReviewStatus.APPROVED if verdict == "verified" else (
        ReviewStatus.REJECTED if review_verdict == "REJECTED" else ReviewStatus.NEEDS_MORE_EVIDENCE
    )
    room.reviewer_decision(
        fix_id, review_status, reviewer_notes,
        regression_passed=regression_passed,
        exploit_no_longer_reproduces=exploit_no_longer_reproduces,
        patch_scope_matches=patch_scope_matches,
    )
    save_room(room, run_dir)


def collect_followups(room: WarRoom, run_dir: str | Path, job_id: str | None,
                      collected: list[str]) -> list[str]:
    """Consume queued operator messages at safe audit checkpoints after resume."""
    global _last_followup_poll
    now = time.monotonic()
    if now - _last_followup_poll < 2.0:
        return collected
    _last_followup_poll = now
    try:
        from .job_messages import acknowledge_job_messages, poll_job_messages
    except ImportError:
        try:
            from job_messages import acknowledge_job_messages, poll_job_messages
        except ImportError:
            return collected
    messages = poll_job_messages(job_id)
    if messages:
        seen = {event.get("message_id") for event in room.timeline if event.get("event") == "operator_followup"}
        acknowledge = []
        changed = False
        for message in messages:
            message_id, content = message.get("id"), str(message.get("content") or "")
            if not message_id:
                continue
            acknowledge.append(message_id)
            if message_id in seen:
                continue
            room.operator_followup(message_id, content)
            collected.append(content)
            changed = True
        if changed:
            save_room(room, run_dir)
        acknowledge_job_messages(acknowledge)
    return collected
