import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "engine"))

import worker


class ProgressLineTest(unittest.TestCase):
    def test_output_sharing_a_progress_line_does_not_fail_the_run(self):
        script = ("import os; t = os.environ['HUNTER_PROGRESS_TOKEN']; "
                  "print('@@' + t + ' \"working\"stray log'); print('@@' + t + ' broken')")
        steps = []
        code, output, timed_out = worker.stream([sys.executable, "-c", script], steps.append, 30)
        self.assertEqual((code, timed_out, steps), (0, False, ["working"]))
        self.assertIn("stray log", output)


if __name__ == "__main__":
    unittest.main()
