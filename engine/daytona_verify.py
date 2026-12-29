"""Optional independent Daytona replay for a locally reproduced exploit.

Only the trusted Codespaces audit engine calls this after its local test and
independent review succeed. The sandbox receives a sanitized project snapshot,
never host credentials, and runs with Daytona network_policy.block_all.
"""
from __future__ import annotations

import hashlib
import json
import os
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

try:
    from .daytona_runner import MAX_ARCHIVE_BYTES, run_simulation
except ImportError:  # Executed as a script from engine/ by the Codespaces worker.
    from daytona_runner import MAX_ARCHIVE_BYTES, run_simulation

SENSITIVE_PARTS = {
    ".git", ".npmrc", ".netrc", ".pypirc", ".ssh", ".aws", ".azure",
    ".kube", ".docker", ".terraform", ".secrets", "secrets", "credentials", "gcloud", "gh", "gcloud", "gh",
    "wallets", ".git-credentials", "id_rsa", "id_ed25519", "id_ecdsa",
    "id_dsa", "wallet.json", "terraform.tfstate", "terraform.tfstate.backup",
}
SENSITIVE_SUFFIXES = {
    ".pem", ".key", ".keystore", ".jks", ".p12", ".pfx", ".tfstate",
    ".secret", ".credentials", ".log", ".dump", ".backup",
}



SUPPORTED_CHAINS = ("solana", "evm", "aptos", "sui", "ton", "cosmos")


def detect_project_chains(root: str | Path) -> list[str]:
    """Identify chain toolchains from repository manifests, not the user's wording."""
    root = Path(root)
    names: set[str] = set()
    manifests: list[Path] = []
    ignored = {".git", "node_modules", "target", "vendor", ".venv", "venv", "build", "dist"}
    for path in root.rglob("*"):
        if any(part in ignored for part in path.parts):
            continue
        if path.is_file():
            names.add(path.name.lower())
            if path.name in {"Cargo.toml", "Move.toml", "go.mod", "package.json"}:
                manifests.append(path)
    contents = {}
    for path in manifests:
        try:
            contents[path.name.lower()] = contents.get(path.name.lower(), "") + "\\n" + path.read_text(errors="ignore")[:200000].lower()
        except OSError:
            continue
    chains = []
    if "anchor.toml" in names or "anchor-lang" in contents.get("cargo.toml", "") or "solana-program" in contents.get("cargo.toml", ""):
        chains.append("solana")
    if "foundry.toml" in names or any(name.startswith("hardhat.config.") for name in names) or any(name.endswith(".sol") for name in names):
        chains.append("evm")
    move_text = contents.get("move.toml", "")
    if "aptos-framework" in move_text or "aptos" in move_text and "sui" not in move_text:
        chains.append("aptos")
    if "sui-framework" in move_text or "sui" in move_text and "aptos" not in move_text:
        chains.append("sui")
    package_text = contents.get("package.json", "")
    if any(dep in package_text for dep in ('"@ton/core"', '"@ton/ton"', '"ton"')) or "ton.config" in " ".join(names):
        chains.append("ton")
    go_text = contents.get("go.mod", "")
    if "cosmos-sdk" in go_text or "cosmossdk.io" in go_text or "cometbft" in go_text:
        chains.append("cosmos")
    return chains


def select_daytona_image(work: str | Path) -> tuple[str, str, list[str]]:
    """Choose a registered image from the detected chain set and trusted config."""
    chains = detect_project_chains(work)
    raw = os.getenv("HUNTER_DAYTONA_IMAGES_JSON", "").strip()
    image_map = {}
    if raw:
        try:
            parsed = json.loads(raw)
            if not isinstance(parsed, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in parsed.items()):
                raise ValueError("Expected a JSON object mapping chain names to registered Daytona image names.")
            image_map = {k.lower(): v.strip() for k, v in parsed.items() if v.strip()}
        except (json.JSONDecodeError, ValueError) as exc:
            raise ValueError("HUNTER_DAYTONA_IMAGES_JSON is invalid: " + str(exc)) from exc
    key = "multichain" if len(chains) > 1 else (chains[0] if chains else "default")
    image = image_map.get(key) or image_map.get("default") or os.getenv("HUNTER_DAYTONA_IMAGE", "").strip()
    if not image:
        raise RuntimeError(
            f"No Daytona image configured for detected project type '{key}'. "
            "Set HUNTER_DAYTONA_IMAGES_JSON with registered image names or HUNTER_DAYTONA_IMAGE as fallback."
        )
    return image, key, chains

def _safe_member(path: Path) -> bool:
    parts = [part.lower() for part in path.parts]
    name = path.name.lower()
    if any(part in SENSITIVE_PARTS or part.startswith(".env")
           or part.startswith("credentials") or "keypair" in part
           or "private_key" in part or "mnemonic" in part
           or ( "wallet" in part and part.endswith(".json")) for part in parts):
        return False
    if name in SENSITIVE_PARTS or name in {"id_rsa", "id_ed25519", "id_ecdsa", "id_dsa", "wallet.json"}:
        return False
    if path.suffix.lower() in SENSITIVE_SUFFIXES:
        return False
    return True

def _build_output(root: Path, rel: Path) -> bool:
    """Local caches and Cargo build folders are rebuilt in the sandbox, so don't upload them."""
    if rel.parts[0] == ".h":
        return True
    return any(part == "target" and (root.joinpath(*rel.parts[:i]) / "Cargo.toml").is_file()
               for i, part in enumerate(rel.parts))


def _offline_argv(argv: list[str]) -> list[str]:
    """A login shell resets PATH and hides the image's toolchains, so use a plain one."""
    if len(argv) == 3 and argv[:2] == ["bash", "-lc"]:
        return ["bash", "-c", "export CARGO_NET_OFFLINE=true; " + argv[2]]
    return argv


def classify_replay_execution(result: dict) -> str:
    """A command launch is not a valid replay if the toolchain/setup never ran."""
    combined_output = (str(result.get("stdout", "")) + "\\n" + str(result.get("stderr", ""))).lower()
    setup_markers = (
        "command not found", "no such file or directory", "modulenotfounderror",
        "cannot find module", "could not find cargo.toml", "failed to download",
        "network is unreachable", "could not resolve host", "no such command",
    )
    setup_failed = result.get("exit_code") is None or result.get("exit_code") == 127 or any(
        marker in combined_output for marker in setup_markers
    )
    return "inconclusive" if setup_failed else "executed"


def replay_final_reproduction(work: str | Path, argv: list[str], *,
                              job_id: str, run_dir: str | Path,
                              timeout: int = 1800) -> dict:
    """Replay one already-reviewed local reproducer in Daytona; never changes its verdict."""
    run_dir = Path(run_dir)
    run_dir.mkdir(parents=True, exist_ok=True)
    evidence_path = run_dir / "daytona-evidence.json"
    started_at = datetime.now(timezone.utc).isoformat()
    missing = []
    if not os.getenv("DAYTONA_API_KEY"):
        missing.append("DAYTONA_API_KEY")
    try:
        selected_image, image_profile, detected_chains = select_daytona_image(work)
    except (RuntimeError, ValueError) as exc:
        selected_image, image_profile, detected_chains = "", "", []
        missing.append(str(exc))
    if missing:
        result = {"status": "not_configured", "provider": "daytona", "job_id": job_id,
                  "command": argv, "network_policy": "block_all", "exit_code": None,
                  "started_at": started_at,
                  "reason": "Missing trusted Codespaces configuration: " + "; ".join(missing),
                  "finished_at": datetime.now(timezone.utc).isoformat()}
        evidence_path.write_text(json.dumps(result, indent=2))
        return result

    archive_path = None
    try:
        with tempfile.NamedTemporaryFile(prefix="hunter-daytona-", suffix=".tar.gz",
                                         dir=run_dir, delete=False) as handle:
            archive_path = Path(handle.name)
        root = Path(work).resolve()
        total_bytes = 0
        file_count = 0
        digest = hashlib.sha256()
        with tarfile.open(archive_path, "w:gz") as archive:
            for path in sorted(root.rglob("*")):
                rel = path.relative_to(root)
                if not _safe_member(rel) or _build_output(root, rel) or path.is_symlink():
                    continue
                if path.is_dir():
                    archive.add(path, arcname=rel.as_posix(), recursive=False)
                elif path.is_file():
                    size = path.stat().st_size
                    if size > 10 * 1024 * 1024:
                        raise ValueError(f"Replay snapshot contains a file over 10 MB: {rel}")
                    total_bytes += size
                    file_count += 1
                    if total_bytes > 250 * 1024 * 1024 or file_count > 100000:
                        raise ValueError("Replay snapshot exceeds Daytona's expanded size or file-count limit.")
                    digest.update(rel.as_posix().encode("utf-8") + b"\\0")
                    with path.open("rb") as source:
                        for chunk in iter(lambda: source.read(1024 * 1024), b""):
                            digest.update(chunk)
                    archive.add(path, arcname=rel.as_posix(), recursive=False)
        if archive_path.stat().st_size > MAX_ARCHIVE_BYTES:
            raise ValueError("Prepared replay snapshot exceeds Daytona's 50 MB upload limit.")
        result = run_simulation(archive_path, _offline_argv(argv), job_id, timeout, image=selected_image)
        result["image_profile"] = image_profile
        result["detected_chains"] = detected_chains
        result["target_digest"] = digest.hexdigest()
        result["status"] = classify_replay_execution(result)
        if result["status"] == "inconclusive":
            result["reason"] = "Daytona did not reach a valid test execution; inspect setup/toolchain output."
        result["interpretation"] = (
            "Independent runtime replay only. Interpret exit code and logs against the original test's "
            "sanity and exploit assertions; this replay does not independently approve the finding."
        )
    except Exception as exc:
        result = {"status": "inconclusive", "provider": "daytona", "job_id": job_id,
                  "command": argv, "network_policy": "block_all", "exit_code": None,
                  "started_at": started_at,
                  "error": f"{type(exc).__name__}: {str(exc)[:1000]}",
                  "finished_at": datetime.now(timezone.utc).isoformat()}
    finally:
        if archive_path:
            archive_path.unlink(missing_ok=True)
    evidence_path.write_text(json.dumps(result, indent=2, ensure_ascii=False))
    return result


def learning_note(result: dict | None) -> str:
    """Compact, secret-safe summary suitable for the bounded Neon evidence field."""
    if not result:
        return "not_run"
    fields = {
        "status": result.get("status", "unknown"),
        "exit_code": result.get("exit_code"),
        "sandbox_id": result.get("sandbox_id"),
        "target_digest": result.get("target_digest"),
        "artifact": result.get("blob_pathname") or result.get("artifact_archive"),
    }
    return "; ".join(f"{key}={value}" for key, value in fields.items() if value is not None)
