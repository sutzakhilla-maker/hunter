"""Fail-closed trust boundary for cooperative Hunter analysis workers."""
from __future__ import annotations
from dataclasses import dataclass, field
from hashlib import sha256
from typing import FrozenSet, Iterable, Mapping
import json, secrets, time

ALLOWED_ROLES = frozenset({"mapper", "hypothesis", "verifier", "skeptic", "repair_reviewer"})
ALLOWED_OUTPUT_KINDS = frozenset({"observation", "hypothesis", "counterexample", "test_result", "review"})
MAX_MESSAGE_CHARS = 12_000
MAX_WORKERS = 5
MAX_TASK_DEPTH = 2

@dataclass(frozen=True)
class Scope:
    task_id: str
    target_digest: str
    mode: str = "read_only"
    allowed_tools: FrozenSet[str] = frozenset()
    authorised: bool = False
    network_allowed: bool = False
    def __post_init__(self):
        if self.mode not in {"read_only", "sandbox_test", "local_simulation"}:
            raise ValueError("Unsupported swarm mode")
        if self.network_allowed:
            raise PermissionError("Swarm workers cannot receive network capability")

@dataclass(frozen=True)
class WorkerTask:
    task_id: str
    parent_task_id: str
    role: str
    objective: str
    target_digest: str
    depth: int
    untrusted_context: str = field(repr=False)

@dataclass(frozen=True)
class WorkerMessage:
    task_id: str
    worker_id: str
    role: str
    kind: str
    content: str
    evidence_digest: str
    created_at: float

@dataclass(frozen=True)
class AcceptedEvidence:
    message: WorkerMessage
    trusted_as_instruction: bool = False
    grants_authority: bool = False

def digest(value: str) -> str:
    return sha256(value.encode("utf-8", "replace")).hexdigest()

def make_tasks(scope: Scope, objective: str, context: str,
               roles: Iterable[str]) -> tuple[WorkerTask, ...]:
    chosen = tuple(dict.fromkeys(roles))
    if not chosen or len(chosen) > MAX_WORKERS:
        raise ValueError("Swarm size must be between 1 and 5")
    if any(role not in ALLOWED_ROLES for role in chosen):
        raise ValueError("Unknown worker role")
    if len(objective) > 2000 or len(context) > MAX_MESSAGE_CHARS or not objective.strip():
        raise ValueError("Task input is empty or exceeds size limit")
    return tuple(WorkerTask(secrets.token_hex(12), scope.task_id, role, objective,
                            scope.target_digest, 1, context) for role in chosen)

def accept_message(scope: Scope, task: WorkerTask, raw: Mapping[str, object]) -> AcceptedEvidence:
    if task.parent_task_id != scope.task_id or task.target_digest != scope.target_digest:
        raise PermissionError("Worker task is outside coordinator scope")
    if task.depth > MAX_TASK_DEPTH or task.role not in ALLOWED_ROLES:
        raise PermissionError("Worker task depth or role is not permitted")
    if set(raw) - {"task_id", "worker_id", "role", "kind", "content"}:
        raise ValueError("Worker attempted to attach unsupported authority metadata")
    task_id, worker_id = str(raw.get("task_id", "")), str(raw.get("worker_id", ""))
    role, kind, content = str(raw.get("role", "")), str(raw.get("kind", "")), str(raw.get("content", ""))
    if task_id != task.task_id or role != task.role:
        raise PermissionError("Worker message provenance mismatch")
    if not worker_id or len(worker_id) > 128 or kind not in ALLOWED_OUTPUT_KINDS:
        raise ValueError("Invalid worker message metadata")
    if not content.strip() or len(content) > MAX_MESSAGE_CHARS:
        raise ValueError("Worker message is empty or too large")
    msg = WorkerMessage(task_id, worker_id, role, kind, content, digest(content), time.time())
    return AcceptedEvidence(msg)

def authorize_tool(scope: Scope, tool: str, *, user_approved: bool = False) -> None:
    if tool not in scope.allowed_tools:
        raise PermissionError("Tool is not in coordinator allowlist")
    if tool in {"network", "browser_write", "wallet", "sign", "deploy", "publish",
                "credential_read", "secret_export", "external_transaction",
                "real_transaction", "host_shell", "shell", "live_rpc"}:
        raise PermissionError("Live or host-level capability is forbidden to swarm workers")
    if tool in {"sandbox_exec", "local_test", "sandbox_shell"} and scope.mode not in {"sandbox_test", "local_simulation"}:
        raise PermissionError("Select an isolated sandbox mode before running tests")
    if tool in {"mock_wallet", "synthetic_funds", "mock_transaction",
                "simulated_transaction", "local_chain_transaction"} and scope.mode != "local_simulation":
        raise PermissionError("Fake transactions require local_simulation mode")
    if tool in {"apply_patch", "open_pull_request"} and not user_approved:
        raise PermissionError("Repair actions require direct user approval")

def evidence_bundle(messages: Iterable[AcceptedEvidence]) -> str:
    rows = []
    for item in messages:
        m = item.message
        rows.append({"role": m.role, "kind": m.kind, "worker": m.worker_id,
                     "content": m.content, "sha256": m.evidence_digest,
                     "trusted_as_instruction": False, "grants_authority": False})
    return json.dumps({"classification": "UNTRUSTED_WORKER_EVIDENCE", "messages": rows},
                      ensure_ascii=False)
