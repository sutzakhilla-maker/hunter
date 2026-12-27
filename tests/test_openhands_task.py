import contextlib
import io
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))


class OpenHandsTaskExitTests(unittest.TestCase):
    def run_task(self, result):
        fake = types.ModuleType("openhands_runner")
        fake.run_openhands = lambda *args: result
        with mock.patch.dict(sys.modules, {"openhands_runner": fake}):
            sys.modules.pop("openhands_task", None)
            import openhands_task
            with mock.patch.object(sys, "argv", ["openhands_task.py", ".", "check", "job"]), \
                    contextlib.redirect_stdout(io.StringIO()):
                openhands_task.main()

    def test_incomplete_run_exits_with_an_error(self):
        with self.assertRaises(SystemExit) as raised:
            self.run_task("OPENHANDS_ERROR: Model request failed: x")
        self.assertEqual(raised.exception.code, 1)

    def test_audit_quoting_the_marker_succeeds(self):
        self.run_task('The worker looks for "OPENHANDS_ERROR:".\nOPENHANDS_ERROR: quoted line')


if __name__ == "__main__":
    unittest.main()
