import os
import unittest
from unittest.mock import Mock, patch

from engine import job_messages


class JobMessageTests(unittest.TestCase):
    def setUp(self):
        job_messages._disabled = False
        job_messages._warned = False

    def test_consumes_messages_for_paused_native_job(self):
        response = Mock(status_code=200)
        response.json.return_value = [{"id": "message-1", "content": "Focus on withdraw auth"}]
        updated = Mock(status_code=200)
        updated.json.return_value = [{"id": "message-1"}]
        with patch.dict(os.environ, {
            "SUPABASE_URL": "https://example.supabase.co",
            "SUPABASE_SERVICE_ROLE_KEY": "test-only",
        }), patch.object(job_messages.requests, "get", return_value=response) as get, \
             patch.object(job_messages.requests, "patch", return_value=updated) as patch_request:
            messages = job_messages.poll_job_messages("12345678-1234-1234-1234-123456789abc")
            patch_request.assert_not_called()
            job_messages.acknowledge_job_messages(["message-1"])
        self.assertEqual(messages, [{"id": "message-1", "content": "Focus on withdraw auth"}])
        self.assertEqual(patch_request.call_args.kwargs["json"]["status"], "consumed")
        self.assertIn("status", get.call_args.kwargs["params"])

    def test_missing_migration_disables_polling(self):
        response = Mock(status_code=404, text="not found")
        with patch.dict(os.environ, {
            "SUPABASE_URL": "https://example.supabase.co",
            "SUPABASE_SERVICE_ROLE_KEY": "test-only",
        }), patch.object(job_messages.requests, "get", return_value=response):
            self.assertEqual(job_messages.poll_job_messages("12345678-1234-1234-1234-123456789abc"), [])
        self.assertTrue(job_messages._disabled)

    def test_transient_outage_does_not_disable_future_polls(self):
        with patch.dict(os.environ, {
            "SUPABASE_URL": "https://example.supabase.co",
            "SUPABASE_SERVICE_ROLE_KEY": "test-only",
        }), patch.object(job_messages.requests, "get", side_effect=TimeoutError("offline")):
            self.assertEqual(job_messages.poll_job_messages("12345678-1234-1234-1234-123456789abc"), [])
        self.assertFalse(job_messages._disabled)


if __name__ == "__main__":
    unittest.main()
