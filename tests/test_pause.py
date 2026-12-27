import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-key")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import worker


class PauseTests(unittest.TestCase):
    def test_pause_and_resume_reach_the_audit_container(self):
        calls, states = [], iter(["paused", "running"])

        def fake_docker(args, **_):
            calls.append(args[1])
            return subprocess.CompletedProcess(args, 0, "abc123\n" if args[1] == "ps" else "", "")

        with patch.object(worker.subprocess, "run", side_effect=fake_docker):
            code, output, timed_out = worker.stream(
                [sys.executable, "-c", "import time; time.sleep(5); print('finished')"],
                lambda step: None, 60, lambda: next(states, "running"))
        self.assertEqual((code, timed_out), (0, False))
        self.assertIn("finished", output)
        self.assertEqual([c for c in calls if c != "ps"], ["pause", "unpause"])


if __name__ == "__main__":
    unittest.main()
