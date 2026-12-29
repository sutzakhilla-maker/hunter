import io
import json
import os
import tarfile
import tempfile
import unittest
from pathlib import Path

from types import SimpleNamespace

from engine.daytona_runner import network_policy_is_verified, validate_argv, validate_source_archive
from engine.daytona_verify import _safe_member, classify_replay_execution, detect_project_chains, select_daytona_image, learning_note, replay_final_reproduction


class DaytonaRunnerValidationTests(unittest.TestCase):
    def test_firewall_requires_applied_desired_revision(self):
        applied = SimpleNamespace(block_all=True)
        desired = SimpleNamespace(block_all=True)
        valid = SimpleNamespace(
            status="applied", desired=desired, applied=applied,
            desired_revision=4, applied_revision=4,
        )
        self.assertTrue(network_policy_is_verified(valid))

    def test_firewall_rejects_pending_or_stale_revision(self):
        applied = SimpleNamespace(block_all=True)
        desired = SimpleNamespace(block_all=True)
        cases = (
            SimpleNamespace(status="pending", desired=desired, applied=applied,
                            desired_revision=4, applied_revision=3),
            SimpleNamespace(status="applied", desired=desired, applied=applied,
                            desired_revision=4, applied_revision=3),
            SimpleNamespace(status="applied", desired=desired, applied=None,
                            desired_revision=4, applied_revision=None),
            SimpleNamespace(status="applied", desired=SimpleNamespace(block_all=False),
                            applied=applied, desired_revision=4, applied_revision=4),
        )
        for policy in cases:
            with self.subTest(policy=policy):
                self.assertFalse(network_policy_is_verified(policy))
    def archive(self, member_name="src/main.py", kind="file"):
        tmp = tempfile.NamedTemporaryFile(suffix=".tar.gz", delete=False)
        tmp.close()
        with tarfile.open(tmp.name, "w:gz") as archive:
            info = tarfile.TarInfo(member_name)
            if kind == "file":
                data = b"print('ok')"
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
            elif kind == "symlink":
                info.type = tarfile.SYMTYPE
                info.linkname = "/etc/passwd"
                archive.addfile(info)
        return Path(tmp.name)

    def test_daytona_replay_records_not_configured_without_credentials(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "work"
            work.mkdir()
            run = root / "run"
            previous = os.environ.pop("DAYTONA_API_KEY", None)
            try:
                result = replay_final_reproduction(
                    work, ["pytest", "-q"], job_id="test-job", run_dir=run
                )
            finally:
                if previous is not None:
                    os.environ["DAYTONA_API_KEY"] = previous
            self.assertEqual(result["status"], "not_configured")
            saved = json.loads((run / "daytona-evidence.json").read_text())
            self.assertEqual(saved["provider"], "daytona")

    def test_detects_solana_evm_and_multi_chain_projects(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "Anchor.toml").write_text("[programs.localnet]")
            (root / "foundry.toml").write_text("[profile.default]")
            self.assertEqual(detect_project_chains(root), ["solana", "evm"])

    def test_selects_registered_image_for_detected_chain(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "Move.toml").write_text('[dependencies]\\nAptosFramework = "1.0"')
            old_map = os.environ.get("HUNTER_DAYTONA_IMAGES_JSON")
            old_default = os.environ.get("HUNTER_DAYTONA_IMAGE")
            os.environ["HUNTER_DAYTONA_IMAGES_JSON"] = json.dumps({"aptos": "aptos-ready", "default": "generic-ready"})
            os.environ["HUNTER_DAYTONA_IMAGE"] = "fallback-ready"
            try:
                image, profile, chains = select_daytona_image(root)
            finally:
                if old_map is None: os.environ.pop("HUNTER_DAYTONA_IMAGES_JSON", None)
                else: os.environ["HUNTER_DAYTONA_IMAGES_JSON"] = old_map
                if old_default is None: os.environ.pop("HUNTER_DAYTONA_IMAGE", None)
                else: os.environ["HUNTER_DAYTONA_IMAGE"] = old_default
            self.assertEqual((image, profile, chains), ("aptos-ready", "aptos", ["aptos"]))

    def test_multichain_projects_use_multichain_image(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "Anchor.toml").write_text("")
            (root / "foundry.toml").write_text("")
            old_map = os.environ.get("HUNTER_DAYTONA_IMAGES_JSON")
            os.environ["HUNTER_DAYTONA_IMAGES_JSON"] = json.dumps({"multichain": "multi-ready"})
            try:
                image, profile, chains = select_daytona_image(root)
            finally:
                if old_map is None: os.environ.pop("HUNTER_DAYTONA_IMAGES_JSON", None)
                else: os.environ["HUNTER_DAYTONA_IMAGES_JSON"] = old_map
            self.assertEqual(image, "multi-ready")
            self.assertEqual(profile, "multichain")
            self.assertEqual(chains, ["solana", "evm"])

    def test_daytona_replay_setup_failures_are_inconclusive(self):
        self.assertEqual(
            classify_replay_execution({"exit_code": 127, "stderr": "forge: command not found"}),
            "inconclusive",
        )
        self.assertEqual(
            classify_replay_execution({"exit_code": 1, "stdout": "HUNTER_INVARIANT_BROKEN"}),
            "executed",
        )
        self.assertEqual(classify_replay_execution({"exit_code": None}), "inconclusive")

    def test_daytona_snapshot_filters_common_credentials(self):
        for path in (".env.local", ".ssh/id_ed25519", ".aws/credentials",
                     "secrets/mnemonic.json", "wallet.json", "config/private_key.json",
                     "certs/client.p12", "terraform.tfstate"):
            with self.subTest(path=path):
                self.assertFalse(_safe_member(Path(path)))
        self.assertTrue(_safe_member(Path("src/program.rs")))

    def test_daytona_replay_requires_prebuilt_offline_image(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "work"
            work.mkdir()
            run = root / "run"
            old_key = os.environ.get("DAYTONA_API_KEY")
            old_image = os.environ.pop("HUNTER_DAYTONA_IMAGE", None)
            os.environ["DAYTONA_API_KEY"] = "test-only-placeholder"
            try:
                result = replay_final_reproduction(
                    work, ["pytest", "-q"], job_id="test-job", run_dir=run
                )
            finally:
                if old_key is None:
                    os.environ.pop("DAYTONA_API_KEY", None)
                else:
                    os.environ["DAYTONA_API_KEY"] = old_key
                if old_image is not None:
                    os.environ["HUNTER_DAYTONA_IMAGE"] = old_image
            self.assertEqual(result["status"], "not_configured")
            self.assertIn("HUNTER_DAYTONA_IMAGE", result["reason"])

    def test_learning_note_is_compact_and_secret_safe(self):
        note = learning_note({
            "status": "executed", "exit_code": 1, "sandbox_id": "sandbox-1",
            "target_digest": "abc123", "stdout": "must not be copied into Neon",
            "api_key": "never-copy-this",
        })
        self.assertIn("status=executed", note)
        self.assertIn("target_digest=abc123", note)
        self.assertNotIn("must not be copied", note)
        self.assertNotIn("never-copy-this", note)

    def test_accepts_local_test_argv(self):
        self.assertEqual(validate_argv(["pytest", "-q"]), ["pytest", "-q"])
        self.assertEqual(validate_argv(["bash", "-lc", "pytest -q"]), ["bash", "-lc", "pytest -q"])

    def test_rejects_empty_or_unapproved_command(self):
        for value in ([], ["curl", "https://example.com"], ["python3", "x\x00y"]):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_argv(value)

    def test_accepts_regular_archive(self):
        path = self.archive()
        try:
            validate_source_archive(path)
        finally:
            path.unlink()

    def test_rejects_path_traversal(self):
        path = self.archive("../outside")
        try:
            with self.assertRaises(ValueError):
                validate_source_archive(path)
        finally:
            path.unlink()

    def test_rejects_credential_paths_in_archive(self):
        for name in (".ssh/id_ed25519", ".aws/credentials", "secrets/mnemonic.json",
                     "wallet.json", "config/private_key.json", "terraform.tfstate"):
            path = self.archive(name)
            try:
                with self.subTest(name=name), self.assertRaises(ValueError):
                    validate_source_archive(path)
            finally:
                path.unlink()

    def test_rejects_symlinks(self):
        path = self.archive("src/link", "symlink")
        try:
            with self.assertRaises(ValueError):
                validate_source_archive(path)
        finally:
            path.unlink()


if __name__ == "__main__":
    unittest.main()
