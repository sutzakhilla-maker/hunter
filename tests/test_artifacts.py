import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import artifacts


class ArtifactTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.run = Path(tmp.name) / "run1"
        for name in ("report.md", "attacks/a.log", "fix_1.patch", "work/src/lib.rs", "work/.env"):
            path = self.run / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("x")
        (self.run / "link.log").symlink_to(self.run / "work" / ".env")

    def test_uploads_only_reports_and_logs_privately(self):
        calls = []
        with mock.patch.dict(os.environ, {"BLOB_READ_WRITE_TOKEN": "t"}):
            self.assertEqual(artifacts.save(self.run, lambda p, b, **k: calls.append((p, k["access"]))), 3)
        self.assertEqual(calls, [("runs/run1/fix_1.patch", "private"), ("runs/run1/report.md", "private"),
                                 ("runs/run1/attacks/a.log", "private")])

    def test_off_without_token_and_survives_failure(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertEqual(artifacts.save(self.run, None), 0)
        with mock.patch.dict(os.environ, {"BLOB_READ_WRITE_TOKEN": "t"}):
            self.assertEqual(artifacts.save(self.run, mock.Mock(side_effect=OSError("down"))), 0)


if __name__ == "__main__":
    unittest.main()
