import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import updater


def git(cwd, *args):
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", *args],
                   cwd=cwd, check=True, capture_output=True)


class UpdaterTests(unittest.TestCase):
    def setUp(self):
        updater._failed = None
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.source, self.worker = Path(tmp.name) / "source", Path(tmp.name) / "worker"
        self.source.mkdir()
        git(self.source, "init", "-q", "-b", "main")
        self.commit("one")
        git(tmp.name, "clone", "-q", str(self.source), str(self.worker))

    def commit(self, text):
        (self.source / "file").write_text(text)
        git(self.source, "add", "-A")
        git(self.source, "commit", "-q", "-m", text)

    def test_updates_only_when_the_check_passes(self):
        ok = lambda tree, changed: None
        self.assertEqual(updater.update(self.worker, ok), (False, None))
        self.commit("two")
        updated, message = updater.update(self.worker, ok)
        self.assertTrue(updated)
        self.assertIn("updated", message)
        self.assertEqual((self.worker / "file").read_text(), "two")

    def test_keeps_old_code_and_reports_once(self):
        def broken(tree, changed):
            raise RuntimeError("tests failed")
        self.commit("bad")
        updated, message = updater.update(self.worker, broken)
        self.assertFalse(updated)
        self.assertIn("tests failed", message)
        self.assertEqual((self.worker / "file").read_text(), "one")
        self.assertEqual(updater.update(self.worker, broken), (False, None))


if __name__ == "__main__":
    unittest.main()
