import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from test_deps import missing_dev_deps


class MissingDevDeps(unittest.TestCase):
    def test_pins_follow_anchor_release(self):
        self.assertEqual(missing_dev_deps({"dependencies": {"anchor-lang": "0.30.1"}}, {}),
                         ["litesvm@=0.1.0", "solana-sdk@~1.18"])
        self.assertEqual(missing_dev_deps({"dependencies": {"anchor-lang": {"version": "^0.31.1"}}}, {}),
                         ["litesvm@=0.6.1", "solana-sdk@~2.2"])

    def test_reads_workspace_version(self):
        manifest = {"dependencies": {"anchor-lang": {"workspace": True}}}
        workspace = {"workspace": {"dependencies": {"anchor-lang": "0.31.1"}}}
        self.assertEqual(missing_dev_deps(manifest, workspace)[0], "litesvm@=0.6.1")

    def test_unknown_release_and_existing_deps(self):
        self.assertEqual(missing_dev_deps({}, {}), ["litesvm", "solana-sdk"])
        manifest = {"dependencies": {"anchor-lang": "0.31.1"}, "dev-dependencies": {"litesvm": "0.5"}}
        self.assertEqual(missing_dev_deps(manifest, {}), ["solana-sdk@~2.2"])


if __name__ == "__main__":
    unittest.main()
