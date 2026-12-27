import unittest
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1] / "engine"


class EngineSyntaxTests(unittest.TestCase):
    def test_every_engine_file_compiles(self):
        # Some files need packages CI doesn't install, so compile them instead of importing.
        for path in sorted(ENGINE.glob("*.py")):
            with self.subTest(path=path.name):
                compile(path.read_text(), str(path), "exec")


if __name__ == "__main__":
    unittest.main()
