"""Run OpenHands against an authorised target in an isolated Docker workspace.

The original target is copied into a disposable container. Changes are returned
as a patch for Hunter's independent review; this module never commits or deploys.
"""
import difflib
import os
import platform
import shutil
import socket
import tarfile
import tempfile
import time
from pathlib import Path

from pydantic import SecretStr
from openhands.sdk import Conversation, LLM
from openhands.sdk.conversation.response_utils import get_agent_final_response
from openhands.tools.preset.default import get_default_agent
from openhands.workspace import DockerWorkspace

ROOT = Path(__file__).resolve().parent.parent
IMAGE = os.getenv("OPENHANDS_SERVER_IMAGE", "ghcr.io/openhands/agent-server:latest-python")
MODEL = os.getenv("OPENHANDS_MODEL", "deepseek/deepseek-v4-pro")
EXCLUDES = shutil.ignore_patterns(
    ".git", ".env*", "*.pem", "*.key", "*keypair*.json", ".npmrc",
    ".pypirc", ".netrc", "credentials*", "id_rsa*", "id_ed25519*",
    "*.keystore", "*.jks", "node_modules", "target", "dist", "build",
    ".next", ".venv", "__pycache__", ".pytest_cache", ".h", "vendor"
)
MAX_ARCHIVE = 50 * 1024 * 1024
MAX_PATCH = 80000


def _port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def _archive_tree(source: Path, archive: Path):
    with tarfile.open(archive, "w:gz") as tar:
        for path in sorted(source.rglob("*")):
            if path.is_symlink() or not path.is_file():
                continue
            rel = path.relative_to(source)
            sensitive_names = {
                ".npmrc", ".pypirc", ".netrc", "node_modules", "target",
                "dist", "build", ".next", ".venv", "__pycache__", "vendor"
            }
            if any(
                part.startswith(".env") or part.lower() in sensitive_names
                or part.lower().startswith(("credentials", "id_rsa", "id_ed25519"))
                or part.lower().endswith((".pem", ".key", ".keystore", ".jks"))
                or ("keypair" in part.lower() and part.lower().endswith(".json"))
                for part in rel.parts
            ):
                continue
            if path.stat().st_size > 2 * 1024 * 1024:
                continue
            tar.add(path, arcname=str(rel), recursive=False)
    if archive.stat().st_size > MAX_ARCHIVE:
        raise RuntimeError("Target snapshot exceeds the 50 MB OpenHands transfer limit.")


def _file_map(root: Path):
    result = {}
    for path in root.rglob("*"):
        if path.is_symlink() or not path.is_file():
            continue
        rel = path.relative_to(root)
        if any(part in {".git", "node_modules", "target", "dist", "build", ".next", ".venv"} for part in rel.parts):
            continue
        try:
            data = path.read_bytes()
            if b"\x00" not in data and len(data) <= 2 * 1024 * 1024:
                result[str(rel)] = data.decode("utf-8")
        except (OSError, UnicodeDecodeError):
            continue
    return result


def run_openhands(target: Path, instruction: str, progress=None) -> str:
    if not os.getenv("DEEPSEEK_API_KEY"):
        raise RuntimeError("DEEPSEEK_API_KEY is required for OpenHands.")
    if not instruction or len(instruction) > 4000:
        raise ValueError("OpenHands task must be between 1 and 4000 characters.")
    target = target.resolve()
    if not target.is_dir():
        raise ValueError("Authorised target directory does not exist.")

    def say(message):
        if progress:
            progress(message)
        print(message, flush=True)

    with tempfile.TemporaryDirectory(prefix="hunter-openhands-") as tmp:
        tmp = Path(tmp)
        source = tmp / "source"
        source.mkdir()
        shutil.copytree(target, source, dirs_exist_ok=True, symlinks=True, ignore=EXCLUDES)
        before = _file_map(source)
        archive = tmp / "input.tar.gz"
        _archive_tree(source, archive)
        say("Starting an isolated OpenHands Docker workspace...")
        machine = platform.machine().lower()
        platform_name = "linux/arm64" if "arm" in machine or "aarch64" in machine else "linux/amd64"
        llm = LLM(
            usage_id="hunter-openhands",
            model=MODEL,
            base_url=os.getenv("OPENHANDS_BASE_URL", "https://api.deepseek.com"),
            api_key=SecretStr(os.environ["DEEPSEEK_API_KEY"]),
        )
        agent = get_default_agent(llm=llm, cli_mode=True)
        with DockerWorkspace(
            server_image=IMAGE,
            host_port=_port(),
            platform=platform_name,
            working_dir="/workspace/project",
        ) as workspace:
            uploaded = workspace.file_upload(str(archive), "/workspace/input.tar.gz")
            if not uploaded.success:
                raise RuntimeError("Could not transfer the authorised source snapshot into OpenHands.")
            unpack = workspace.execute_command(
                "mkdir -p /workspace/project && tar -xzf /workspace/input.tar.gz -C /workspace/project"
            )
            if unpack.exit_code != 0:
                raise RuntimeError("Could not unpack source snapshot in the OpenHands workspace.")
            say("OpenHands is working on the task...")
            conversation = Conversation(agent=agent, workspace=workspace)
            try:
                conversation.send_message(
                    "You are the coding executor for Hunter, a defensive security agent. "
                    "Work only inside /workspace/project, which contains a disposable copy of an "
                    "owner-authorised repository. Task: " + instruction + "\n\n"
                    "Rules: do not access or test external live systems; do not exploit, exfiltrate, "
                    "persist, or access credentials. Do not search for or reveal secrets. Do not "
                    "modify files outside /workspace/project. Do not commit, push, deploy, publish, "
                    "or change production settings. You may inspect source, edit files, run local "
                    "builds/tests and debug failures in this disposable copy. Do not claim tests passed "
                    "unless you actually ran them. Preserve existing project conventions. At the end, "
                    "summarise files changed, commands/tests run and their actual results. Hunter will "
                    "independently review every change before it can be applied."
                )
                conversation.run()
                answer = get_agent_final_response(conversation.state.events)[:20000]
            finally:
                conversation.close()
            say("Collecting the proposed changes for Hunter review...")
            result_archive = tmp / "result.tar.gz"
            packed = workspace.execute_command(
                "tar -czf /workspace/result.tar.gz --exclude=node_modules --exclude=.next --exclude=.venv --exclude=target -C /workspace/project ."
            )
            if packed.exit_code != 0:
                raise RuntimeError("OpenHands completed but the result snapshot could not be packaged.")
            downloaded = workspace.file_download("/workspace/result.tar.gz", str(result_archive))
            if not downloaded.success:
                raise RuntimeError("Could not retrieve the OpenHands result snapshot.")
            result_dir = tmp / "result"
            result_dir.mkdir()
            with tarfile.open(result_archive, "r:gz") as tar:
                members = []
                for member in tar.getmembers():
                    p = Path(member.name)
                    if p.is_absolute() or ".." in p.parts:
                        raise RuntimeError("Rejected unsafe path in OpenHands result archive.")
                    # Links and special files are never unpacked.
                    if member.isfile() or member.isdir():
                        members.append(member)
                tar.extractall(result_dir, members=members, filter="data")
            after = _file_map(result_dir)
            changes = []
            for name in sorted(set(before) | set(after)):
                old, new = before.get(name, ""), after.get(name, "")
                if old == new:
                    continue
                changes.extend(difflib.unified_diff(
                    old.splitlines(True), new.splitlines(True),
                    fromfile="a/" + name, tofile="b/" + name
                ))
            patch = "".join(changes)
            if len(patch) > MAX_PATCH:
                raise RuntimeError("OpenHands generated a patch larger than the 80 KB review limit.")
            if not patch:
                return answer or "OpenHands finished without a written answer."
            run_dir = ROOT / "runs" / ("openhands-" + time.strftime("%Y%m%d-%H%M%S"))
            run_dir.mkdir(parents=True, exist_ok=False)
            patch_path = run_dir / "openhands.patch"
            patch_path.write_text(patch)
            say(f"OpenHands proposed {len(changes)} diff lines. Saved for independent review.")
            return (
                answer + "\n\nOpenHands task completed in an isolated disposable Docker workspace.\n"
                f"Files changed: {len({line[4:] for line in changes if line.startswith('+++ ')})}\n"
                f"Patch: {patch_path.relative_to(ROOT)}\n"
                "No changes were applied to the original target, committed, pushed or deployed. "
                "Hunter must review the patch before application."
            )
