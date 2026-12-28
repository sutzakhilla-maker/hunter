import sys
import tempfile
import unittest
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1] / "engine"
sys.path.insert(0, str(ENGINE))
from multichain_hunt import detect, profile


class MultiChainDetectionTests(unittest.TestCase):
    def test_detects_hardhat(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "hardhat.config.ts").write_text("export default {};")
            self.assertEqual(detect(Path(d)), "hardhat")

    def test_detects_sui_move(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "Move.toml").write_text('[package]\nname="demo"\n[dependencies.Sui]')
            self.assertEqual(detect(Path(d)), "sui")

    def test_detects_aptos_move(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "Move.toml").write_text('[package]\nname="demo"\n[addresses]')
            self.assertEqual(detect(Path(d)), "aptos")

    def test_detects_cosmos_go_module(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "go.mod").write_text("module example\nrequire github.com/cosmos/cosmos-sdk v0.50.0")
            self.assertEqual(detect(Path(d)), "cosmos")

    def test_detects_ton_blueprint(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "blueprint.config.ts").write_text("export default {};")
            self.assertEqual(detect(Path(d)), "ton")

    def test_unknown_project_is_not_misclassified(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNone(detect(Path(d)))

    def test_profiles_use_fixed_commands_and_test_paths(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            for kind, command in [("hardhat","npx hardhat test --no-compile"),
                                  ("sui","sui move test"),("aptos","aptos move test"),
                                  ("cosmos","go test ./... -count=1"),("ton","npm test -- --runInBand")]:
                cfg = profile(kind, root)
                self.assertEqual(cfg["test"], command)
                self.assertTrue(cfg["test_path"])
                self.assertNotIn(";", cfg["test"])
                self.assertNotIn("&&", cfg["test"])


if __name__ == "__main__":
    unittest.main()
