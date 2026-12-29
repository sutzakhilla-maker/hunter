import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-key")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import worker

JOB = {"id": "00000000-0000-0000-0000-0000000000c0", "target_name": "training",
       "instruction": "CODE add two numbers", "grant": "once"}


class CodeJobTests(unittest.TestCase):
    def test_code_job_runs_in_scratch_workspace(self):
        with patch.object(worker, "run_scratch", return_value=(0, "It printed 3", False, [])) as run:
            status, result = worker.run_job(JOB)
        self.assertEqual(status, "done")
        self.assertIn("It printed 3", result)
        self.assertIn("add two numbers", run.call_args.args[1])

    def test_failed_run_and_missing_grant(self):
        with patch.object(worker, "run_scratch", return_value=(1, "boom", False, [])):
            self.assertEqual(worker.run_job(JOB)[0], "failed")
        self.assertEqual(worker.run_job({**JOB, "grant": "always"})[0], "rejected")


if __name__ == "__main__":
    unittest.main()
