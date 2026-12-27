import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from narrate import describe


class NarrateTests(unittest.TestCase):
    def test_uses_the_agents_own_summary_and_command(self):
        event = {"summary": "Run the tests", "action": {"command": "pytest -q"}}
        self.assertEqual(describe(event), "Run the tests: pytest -q")

    def test_shows_real_failure_output(self):
        event = {"observation": {"exit_code": 1, "content": [{"text": "a\nAssertionError: 2 != 3"}]}}
        self.assertEqual(describe(event), "Failed (exit 1): AssertionError: 2 != 3")

    def test_ignores_quiet_events(self):
        self.assertIsNone(describe({"observation": {"exit_code": 0}}))


if __name__ == "__main__":
    unittest.main()
