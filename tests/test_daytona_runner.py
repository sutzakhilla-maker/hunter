import io
import tarfile
import tempfile
import unittest
from pathlib import Path

from engine.daytona_runner import validate_argv, validate_source_archive


class DaytonaRunnerValidationTests(unittest.TestCase):
    def archive(self, member_name="src/main.py", kind="file"):
        tmp = tempfile.NamedTemporaryFile(suffix=".tar.gz", delete=False)
        tmp.close()
        with tarfile.open(tmp.name, "w:gz") as archive:
            info = tarfile.TarInfo(member_name)
            if kind == "file":
                data = b"print('ok')"
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
            elif kind == "symlink":
                info.type = tarfile.SYMTYPE
                info.linkname = "/etc/passwd"
                archive.addfile(info)
        return Path(tmp.name)

    def test_accepts_local_test_argv(self):
        self.assertEqual(validate_argv(["pytest", "-q"]), ["pytest", "-q"])
        self.assertEqual(validate_argv(["bash", "-lc", "pytest -q"]), ["bash", "-lc", "pytest -q"])

    def test_rejects_empty_or_unapproved_command(self):
        for value in ([], ["curl", "https://example.com"], ["python3", "x\x00y"]):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_argv(value)

    def test_accepts_regular_archive(self):
        path = self.archive()
        try:
            validate_source_archive(path)
        finally:
            path.unlink()

    def test_rejects_path_traversal(self):
        path = self.archive("../outside")
        try:
            with self.assertRaises(ValueError):
                validate_source_archive(path)
        finally:
            path.unlink()

    def test_rejects_symlinks(self):
        path = self.archive("src/link", "symlink")
        try:
            with self.assertRaises(ValueError):
                validate_source_archive(path)
        finally:
            path.unlink()


if __name__ == "__main__":
    unittest.main()
