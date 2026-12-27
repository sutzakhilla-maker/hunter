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
        (self.repo / "engine" / "progress.py").write_text("x = 1\n")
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
        text = diff("engine/progress.py", "x = 1\n", "x = 2\n") + diff("tests/test_new.py", "", "y = 1\n")
        self.assertEqual(sorted(repair.apply(self.repo, self.patch(text))), ["engine/progress.py", "tests/test_new.py"])

    def test_safety_file_is_refused(self):
        with self.assertRaises(RuntimeError):
            repair.apply(self.repo, self.patch(diff("engine/guard.py", "x = 1\n", "x = 2\n")))

    def test_key_handling_change_is_refused(self):
        for line in ('url = "https://api.deepseek.com"\n', 'k = os.environ["X"]\n', "++ base_url = x\n"):
            with self.subTest(line=line):
                subprocess.run(["git", "reset", "-q", "--hard"], cwd=self.repo, check=True)
                with self.assertRaisesRegex(RuntimeError, "keys are read or sent"):
                    repair.apply(self.repo, self.patch(diff("engine/progress.py", "x = 1\n", "x = 1\n" + line)))

    def test_token_limits_are_not_secrets(self):
        text = diff("engine/progress.py", "x = 1\n", "max_tokens = 3500\n")
        self.assertEqual(repair.apply(self.repo, self.patch(text)), ["engine/progress.py"])

    def test_most_of_hunter_can_be_repaired(self):
        for path in ("web/app/page.tsx", "web/app/api/chat/route.ts", "web/lib/memory.ts",
                     "engine/hunt.py", "README.md", "hunter/METHOD.md", "tests/test_new.py"):
            self.assertTrue(repair.allowed(path), path)

    def test_security_core_is_refused(self):
        for path in (".github/workflows/hunter-ci.yml", "web/lib/auth.ts", "web/app/api/auth/route.ts",
                     "web/package.json", "web/vercel.json", "engine/sandbox.py", "engine/subprocess.py", "engine/llm_config.py",
                     "supabase/migrations/1.sql", ".env", "engine/Dockerfile"):
            self.assertFalse(repair.allowed(path), path)


if __name__ == "__main__":
    unittest.main()
