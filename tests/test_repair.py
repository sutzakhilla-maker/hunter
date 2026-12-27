import difflib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import repair


def diff(name, old, new):
    return "".join(difflib.unified_diff(old.splitlines(True), new.splitlines(True), "a/" + name, "b/" + name))


class RepairTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = Path(self.tmp.name) / "repo"
        (self.repo / "engine").mkdir(parents=True)
        (self.repo / "engine" / "research.py").write_text("x = 1\n")
        (self.repo / "engine" / "guard.py").write_text("x = 1\n")
        for args in (["init", "-q"], ["add", "-A"],
                     ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "init"]):
            subprocess.run(["git", *args], cwd=self.repo, check=True)

    def tearDown(self):
        self.tmp.cleanup()

    def patch(self, text):
        path = Path(self.tmp.name) / "fix.patch"
        path.write_text(text)
        return path

    def test_allowed_change_and_new_test_apply(self):
        text = diff("engine/research.py", "x = 1\n", "x = 2\n") + diff("tests/test_new.py", "", "y = 1\n")
        self.assertEqual(sorted(repair.apply(self.repo, self.patch(text))), ["engine/research.py", "tests/test_new.py"])

    def test_safety_file_is_refused(self):
        with self.assertRaises(RuntimeError):
            repair.apply(self.repo, self.patch(diff("engine/guard.py", "x = 1\n", "x = 2\n")))

    def test_workflows_and_web_are_refused(self):
        self.assertFalse(repair.allowed(".github/workflows/hunter-ci.yml"))
        self.assertFalse(repair.allowed("web/lib/auth.ts"))


if __name__ == "__main__":
    unittest.main()
