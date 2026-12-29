import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-key")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import worker


class WorkerDaytonaTests(unittest.TestCase):
    def test_rejects_commands_that_are_not_argument_lists(self):
        with patch.object(worker, "replay_final_reproduction") as replay:
            for command in ("pytest -q", "[]", '{"a": 1}', "[1]"):
                status, _ = worker.run_daytona({"id": "x"}, Path("."), command)
                self.assertEqual(status, "rejected")
        replay.assert_not_called()

    def test_self_target_is_refused(self):
        with patch.object(worker, "run_daytona") as run:
            status, _ = worker.run_job({"target_name": "hunter-self", "instruction": 'DAYTONA ["pytest"]'})
        self.assertEqual(status, "rejected")
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
