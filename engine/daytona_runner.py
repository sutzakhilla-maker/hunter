"""Disposable Daytona runner for offline Hunter war-room simulations.

The Daytona credential is read only by the trusted Codespaces worker process.
It is never copied into the target archive, OpenHands workspace, or sandbox.
"""
from __future__ import annotations

import json
import os
import re
import tarfile
import time
import uuid
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
MAX_ARCHIVE_BYTES = 50 * 1024 * 1024
MAX_ARCHIVE_FILES = 100_000
MAX_OUTPUT_CHARS = 24_000
DEFAULT_TIMEOUT = 1800
MAX_TIMEOUT = 3600


def validate_source_archive(path: Path) -> None:
    """Reject traversal, links, special files and oversized snapshots."""
    if not path.is_file() or path.stat().st_size > MAX_ARCHIVE_BYTES:
        raise ValueError("Daytona source archive is missing or exceeds 50 MB.")
    count = 0
    total_size = 0
    with tarfile.open(path, "r:gz") as archive:
        for member in archive:
            count += 1
            if count > MAX_ARCHIVE_FILES:
                raise ValueError("Daytona source archive contains too many entries.")
            name = Path(member.name)
            if name.is_absolute() or ".." in name.parts:
                raise ValueError("Rejected unsafe path in Daytona source archive.")
            if not (member.isfile() or member.isdir()):
                raise ValueError("Daytona source archive may contain regular files and directories only.")
            lowered = [part.lower() for part in name.parts]
            sensitive_parts = {
                ".git", ".npmrc", ".netrc", ".pypirc", ".ssh", ".aws", ".azure",
                ".kube", ".docker", ".terraform", ".secrets", "secrets", "credentials", "gcloud", "gh", "gcloud", "gh",
                "wallets", ".git-credentials", "id_rsa", "id_ed25519", "id_ecdsa",
                "id_dsa", "wallet.json", "terraform.tfstate", "terraform.tfstate.backup",
            }
            if any(part.startswith(".env") or part in sensitive_parts
                   or part.endswith((".pem", ".key", ".keystore", ".jks", ".p12", ".pfx",
                                     ".tfstate", ".secret", ".credentials", ".log", ".dump", ".backup"))
                   or part.startswith("credentials") or "keypair" in part
                   or "private_key" in part or "mnemonic" in part
                   or ("wallet" in part and part.endswith(".json")) for part in lowered):
                raise ValueError("Sensitive file path rejected from Daytona source archive.")
            if member.size > 10 * 1024 * 1024:
                raise ValueError("A file in the Daytona source archive exceeds 10 MB.")
            total_size += member.size
            if total_size > 250 * 1024 * 1024:
                raise ValueError("Daytona source archive expands beyond the 250 MB safety limit.")


def network_policy_is_verified(policy: Any) -> bool:
    """Return true only when Daytona confirms the requested policy is fully applied."""
    desired = getattr(policy, "desired", None)
    applied = getattr(policy, "applied", None)
    desired_revision = getattr(policy, "desired_revision", None)
    applied_revision = getattr(policy, "applied_revision", None)
    return (
        getattr(policy, "status", None) == "applied"
        and desired is not None
        and getattr(desired, "block_all", False) is True
        and applied is not None
        and getattr(applied, "block_all", False) is True
        and desired_revision is not None
        and applied_revision == desired_revision
    )


def validate_argv(argv: list[str]) -> list[str]:
    if not isinstance(argv, list) or not argv or len(argv) > 32:
        raise ValueError("Daytona command must be a non-empty argv list (maximum 32 arguments).")
    clean = []
    for item in argv:
        if not isinstance(item, str) or not item or len(item) > 2000 or "\x00" in item:
            raise ValueError("Invalid Daytona command argument.")
        clean.append(item)
    if clean[0] not in {"bash", "sh", "python", "python3", "pytest", "cargo", "npm", "node", "go", "forge", "anchor"}:
        raise ValueError("Command executable is not on Hunter's local-simulation allowlist.")
    return clean


def run_simulation(source_archive: str | Path, argv: list[str], job_id: str,
                   timeout: int = DEFAULT_TIMEOUT, image: str | None = None) -> dict[str, Any]:
    """Run one command in a fresh no-egress Daytona sandbox and return evidence."""
    if not os.getenv("DAYTONA_API_KEY"):
        raise RuntimeError("DAYTONA_API_KEY is not configured in the trusted Codespaces worker environment.")
    image = (image or os.getenv("HUNTER_DAYTONA_IMAGE", "")).strip()
    if not image:
        raise RuntimeError("No registered Daytona image was selected; configure HUNTER_DAYTONA_IMAGES_JSON or HUNTER_DAYTONA_IMAGE.")
    if len(image) > 200 or any(ch.isspace() for ch in image):
        raise ValueError("Configured Daytona image reference is invalid.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", str(job_id)):
        raise ValueError("Invalid Hunter job ID.")
    if not isinstance(timeout, int) or not 1 <= timeout <= MAX_TIMEOUT:
        raise ValueError(f"Simulation timeout must be between 1 and {MAX_TIMEOUT} seconds.")
    command = validate_argv(argv)
    archive_path = Path(source_archive).resolve()
    validate_source_archive(archive_path)

    try:
        from daytona import Daytona
    except ImportError as exc:
        raise RuntimeError("Daytona SDK is missing; install engine/requirements-hunt.txt.") from exc

    from datetime import datetime, timezone
    artifact_path = ROOT / "runs" / f"daytona-{job_id}-{int(time.time())}.tar.gz"
    artifact_path.parent.mkdir(parents=True, exist_ok=True)
    sandbox = None
    client = Daytona()
    result: dict[str, Any] = {
        "provider": "daytona",
        "job_id": job_id,
        "network_policy": "block_all",
        "image": image,
        "command": command,
        "started_at": datetime.now(timezone.utc).isoformat(),
        "exit_code": None,
        "stdout": "",
        "stderr": "",
        "artifact_archive": None,
    }
    try:
        sandbox_name = f"hunter-{job_id[:12]}-{uuid.uuid4().hex[:8]}"
        sandbox = client.v2.create(
            image,
            name=sandbox_name,
            labels={"managed-by": "hunter", "hunter-job-id": str(job_id)},
            network_policy={"block_all": True},
            idempotency_key=f"hunter-{job_id}-{uuid.uuid4().hex}",
            wait_seconds=60,
            create_timeout_seconds=300,
        )
        result["sandbox_id"] = sandbox.id
        sandbox.refresh_data()
        if getattr(sandbox, "state", None) != "started":
            raise RuntimeError("Daytona sandbox did not reach started state; refusing to execute tests.")

        # Verify the applied firewall, not merely the requested create setting.
        policy_deadline = time.monotonic() + 30
        verified_policy = None
        while time.monotonic() < policy_deadline:
            policy = sandbox.get_network_policy()
            if network_policy_is_verified(policy):
                verified_policy = policy
                break
            time.sleep(1)
        if verified_policy is None:
            raise RuntimeError("Daytona did not confirm an applied block-all network policy; simulation was not executed.")
        result["network_policy_verified"] = True
        result["network_policy_status"] = verified_policy.status
        result["network_policy_desired_revision"] = verified_policy.desired_revision
        result["network_policy_applied_revision"] = verified_policy.applied_revision
        sandbox.fs.upload_file(str(archive_path), "/tmp/hunter-source.tar.gz")
        unpack = sandbox.exec(
            argv=["bash", "-lc", "mkdir -p /tmp/hunter-project && tar -xzf /tmp/hunter-source.tar.gz -C /tmp/hunter-project"],
            cwd="/",
            execution_timeout=120,
        )
        if unpack.exit_code != 0:
            raise RuntimeError("Daytona could not unpack the prepared source snapshot: " + (unpack.output or "")[-2000:])

        execution = sandbox.exec(
            argv=command,
            cwd="/tmp/hunter-project",
            execution_timeout=timeout,
            timeout=timeout + 30,
        )
        result["exit_code"] = execution.exit_code
        result["stdout"] = (execution.stdout or "")[-MAX_OUTPUT_CHARS:]
        result["stderr"] = (execution.stderr or "")[-MAX_OUTPUT_CHARS:]
        result["reason"] = getattr(execution, "reason", None)

        # Collect artifacts separately; the result archive is never executed or extracted by Hunter.
        pack = sandbox.exec(
            argv=["bash", "-lc", "mkdir -p /tmp/hunter-project/artifacts && tar -czf /tmp/hunter-artifacts.tar.gz -C /tmp/hunter-project artifacts"],
            cwd="/",
            execution_timeout=120,
        )
        if pack.exit_code == 0:
            sandbox.fs.download_file("/tmp/hunter-artifacts.tar.gz", str(artifact_path))
            if artifact_path.stat().st_size <= MAX_ARCHIVE_BYTES:
                result["artifact_archive"] = str(artifact_path.relative_to(ROOT))
                if os.getenv("BLOB_READ_WRITE_TOKEN"):
                    try:
                        from vercel.blob import sync as blob
                        uploaded = blob.put_blob(
                            f"hunter/war-room/{job_id}/daytona-artifacts.tar.gz",
                            artifact_path.read_bytes(),
                            access="private",
                            content_type="application/gzip",
                            add_random_suffix=True,
                        )
                        result["blob_pathname"] = uploaded.pathname
                    except Exception as exc:
                        result["blob_warning"] = "Private Blob upload failed: " + str(exc)[:300]
            else:
                artifact_path.unlink(missing_ok=True)
                result["artifact_warning"] = "Artifacts exceeded the 50 MB collection limit and were discarded."
    finally:
        if sandbox is not None:
            try:
                sandbox.delete(timeout=90)
            except Exception as exc:
                result["cleanup_warning"] = str(exc)[:500]
        client.close()
    result["finished_at"] = datetime.now(timezone.utc).isoformat()
    return result


def main() -> None:
    import argparse
    parser = argparse.ArgumentParser(description="Run a bounded offline command in Daytona.")
    parser.add_argument("--archive", required=True)
    parser.add_argument("--job-id", required=True)
    parser.add_argument("--argv-json", required=True)
    parser.add_argument("--timeout", type=int, default=DEFAULT_TIMEOUT)
    args = parser.parse_args()
    result = run_simulation(args.archive, json.loads(args.argv_json), args.job_id, args.timeout)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
