"""Coordinated attack/fix/review room with a hard simulation budget.

All attack execution is intended for disposable local forks, local validators,
mocked chains, or deterministic unit-test harnesses. This module records work;
it does not submit transactions or deploy patches.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum
from typing import Any


MAX_SIMULATIONS = 1000


class Room(str, Enum):
    ATTACK = "attack"
    FIX = "fix"


class ReviewStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    NEEDS_MORE_EVIDENCE = "needs_more_evidence"


@dataclass
class Finding:
    finding_id: str
    title: str
    hypothesis: str
    evidence: list[dict[str, Any]] = field(default_factory=list)
    reproduced: bool = False
    severity: str = "unknown"
    status: str = "open"


@dataclass
class FixCandidate:
    fix_id: str
    finding_id: str
    summary: str
    patch_ref: str | None = None
    regression_results: list[dict[str, Any]] = field(default_factory=list)
    review: ReviewStatus = ReviewStatus.PENDING
    reviewer_notes: str = ""


@dataclass
class WarRoom:
    job_id: str
    target_digest: str
    simulation_limit: int = MAX_SIMULATIONS
    simulations_used: int = 0
    findings: dict[str, Finding] = field(default_factory=dict)
    fixes: dict[str, FixCandidate] = field(default_factory=dict)
    finding_reviews: dict[str, dict[str, Any]] = field(default_factory=dict)
    timeline: list[dict[str, Any]] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not 1 <= self.simulation_limit <= MAX_SIMULATIONS:
            raise ValueError(f"simulation_limit must be between 1 and {MAX_SIMULATIONS}")

    @property
    def simulations_remaining(self) -> int:
        return self.simulation_limit - self.simulations_used

    def consume_simulations(self, count: int, *, environment: str) -> int:
        if not isinstance(count, int) or count < 1:
            raise ValueError("Simulation count must be a positive integer")
        if environment not in {"local_fork", "local_validator", "mock_chain", "unit_test", "daytona_sandbox"}:
            raise PermissionError("Attack simulations must use an isolated local environment")
        if count > self.simulations_remaining:
            raise RuntimeError(f"Simulation budget exceeded; {self.simulations_remaining} remain")
        self.simulations_used += count
        self.timeline.append({"event": "simulations_run", "count": count,
                              "environment": environment, "total": self.simulations_used})
        return self.simulations_remaining

    def operator_followup(self, message_id: str, content: str) -> None:
        if any(event.get("event") == "operator_followup" and event.get("message_id") == message_id
               for event in self.timeline):
            return
        self.timeline.append({
            "event": "operator_followup", "message_id": message_id, "content": content[:4000],
        })

    def add_finding(self, finding: Finding) -> None:
        if finding.finding_id in self.findings:
            raise ValueError("Finding ID already exists")
        self.findings[finding.finding_id] = finding
        self.timeline.append({"event": "finding_added", "finding_id": finding.finding_id,
                              "room": Room.ATTACK.value})

    def update_finding(self, finding_id: str, *, title: str, hypothesis: str,
                       reproduced: bool, severity: str, status: str,
                       evidence: list[dict[str, Any]] | None = None) -> Finding:
        finding = self.findings[finding_id]
        finding.title = title
        finding.hypothesis = hypothesis
        finding.reproduced = reproduced
        finding.severity = severity
        finding.status = status
        if evidence:
            finding.evidence.extend(evidence)
        self.timeline.append({"event": "finding_updated", "finding_id": finding_id,
                              "status": status, "reproduced": reproduced})
        return finding

    def finding_decision(self, finding_id: str, status: ReviewStatus, notes: str) -> Finding:
        """Record the independent review of an attack-room finding."""
        finding = self.findings[finding_id]
        finding.status = status.value
        self.finding_reviews[finding_id] = {
            "finding_id": finding_id, "status": status.value,
            "reviewer": "independent_finding_reviewer", "notes": notes[:4000],
        }
        self.timeline.append({"event": "finding_review", "finding_id": finding_id,
                              "status": status.value, "reviewer": "independent_finding_reviewer"})
        return finding

    def add_fix(self, fix: FixCandidate) -> None:
        if fix.finding_id not in self.findings:
            raise ValueError("A fix must reference an existing attack-room finding")
        if fix.fix_id in self.fixes:
            raise ValueError("Fix ID already exists")
        self.fixes[fix.fix_id] = fix
        self.timeline.append({"event": "fix_added", "fix_id": fix.fix_id,
                              "finding_id": fix.finding_id, "room": Room.FIX.value})

    def reviewer_decision(self, fix_id: str, status: ReviewStatus, notes: str,
                          *, regression_passed: bool, exploit_no_longer_reproduces: bool,
                          patch_scope_matches: bool) -> FixCandidate:
        """Independent reviewer gate, executed in the same job/room timeline."""
        fix = self.fixes[fix_id]
        if status == ReviewStatus.APPROVED and not (
            regression_passed and exploit_no_longer_reproduces and patch_scope_matches
        ):
            raise PermissionError("Reviewer cannot approve without passing regression, exploit retest, and scope checks")
        fix.review = status
        fix.reviewer_notes = notes[:4000]
        self.timeline.append({"event": "review", "fix_id": fix_id,
                              "status": status.value, "reviewer": "independent_reviewer"})
        return fix

    def snapshot(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id, "target_digest": self.target_digest,
            "rooms": {
                "attack": {"findings": [asdict(f) for f in self.findings.values()]},
                "fix": {"candidates": [asdict(f) for f in self.fixes.values()]},
                "reviewer": {"embedded": True, "finding_decisions": list(self.finding_reviews.values()),
                    "fix_decisions": [
                        {"fix_id": f.fix_id, "status": f.review.value, "notes": f.reviewer_notes}
                        for f in self.fixes.values()
                    ]},
            },
            "simulation_budget": {"limit": self.simulation_limit,
                                  "used": self.simulations_used,
                                  "remaining": self.simulations_remaining},
            "timeline": self.timeline,
            "side_effects": "No live transactions, signing, deployment, or external writes.",
        }
