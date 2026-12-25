import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-key")
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import worker


class WorkerApprovalTests(unittest.TestCase):
    def test_one_time_grant_is_consumed_in_atomic_claim(self):
        job = {"id": "00000000-0000-0000-0000-000000000001", "target_name": "demo", "instruction": "audit"}
        with patch.object(worker, "api", side_effect=[
            [job],
            [{**job, "status": "running", "access_grant_type": "none"}],
        ]) as mocked:
            claimed, grant = worker.claim_one()
        self.assertEqual(grant, "once")
        self.assertEqual(claimed["status"], "running")
        self.assertIn("access_grant_type=eq.once", mocked.call_args_list[1].args[2])
        self.assertEqual(mocked.call_args_list[1].args[3], {"status": "running", "access_grant_type": "none"})

    def test_denied_mode_does_not_claim_any_job(self):
        with patch.object(worker, "api", side_effect=[[], [{"mode": "denied"}]]) as mocked:
            claimed, grant = worker.claim_one()
        self.assertIsNone(claimed)
        self.assertIsNone(grant)
        self.assertEqual(mocked.call_count, 2)

    def test_always_grant_requires_persistent_mode(self):
        job = {"id": "00000000-0000-0000-0000-000000000002", "target_name": "demo", "instruction": "audit"}
        with patch.object(worker, "api", side_effect=[
            [], [{"mode": "always"}], [job],
            [{**job, "status": "running", "access_grant_type": "always"}],
        ]):
            claimed, grant = worker.claim_one()
        self.assertEqual(grant, "always")
        self.assertEqual(claimed["status"], "running")


if __name__ == "__main__":
    unittest.main()
