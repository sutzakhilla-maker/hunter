import tempfile
import unittest
from pathlib import Path
import learning_core as lc


class LearningCoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = lc.DB_PATH
        lc.DB_PATH = Path(self.tmp.name) / "learning.sqlite3"

    def tearDown(self):
        lc.DB_PATH = self.old
        self.tmp.cleanup()

    def test_experiment_retrieval_uses_past_outcomes(self):
        lc.record_experiment(target="demo", focus="withdrawal authorization",
                             hypothesis="missing owner check", result="not reproduced",
                             evidence="attacker signer rejected")
        context = lc.retrieve_context("withdrawal owner authorization", limit=3)
        self.assertIn("not reproduced", context)
        self.assertIn("attacker signer rejected", context)

    def test_unknown_result_rejected(self):
        with self.assertRaises(ValueError):
            lc.record_experiment(target="demo", focus="auth", hypothesis="x",
                                 result="probably vulnerable")

    def test_skill_requires_three_independent_reproductions_and_human_approval(self):
        fp = lc.discover_skill("withdrawal invariant", "Check owner before state mutation")
        self.assertEqual(lc.get_skill(fp)["state"], "EXPERIMENTAL")
        lc.validate_skill(fp, evidence_ref="run-1", reproducible=True, independent_review=True)
        lc.validate_skill(fp, evidence_ref="run-2", reproducible=True, independent_review=True)
        self.assertEqual(lc.get_skill(fp)["state"], "EXPERIMENTAL")
        with self.assertRaises(ValueError):
            lc.validate_skill(fp, evidence_ref="run-1", reproducible=True, independent_review=True)
        with self.assertRaises(ValueError):
            lc.approve_skill(fp, human_approved=True)
        lc.validate_skill(fp, evidence_ref="run-3", reproducible=True, independent_review=True)
        self.assertEqual(lc.get_skill(fp)["state"], "VALIDATED")
        with self.assertRaises(PermissionError):
            lc.approve_skill(fp, human_approved=False)
        self.assertEqual(lc.approve_skill(fp, human_approved=True)["state"], "APPROVED")

    def test_failed_or_non_independent_validation_does_not_promote(self):
        fp = lc.discover_skill("candidate", "A test technique")
        lc.validate_skill(fp, evidence_ref="unreviewed", reproducible=True, independent_review=False)
        lc.validate_skill(fp, evidence_ref="failed", reproducible=False, independent_review=True)
        self.assertEqual(lc.get_skill(fp)["evidence_count"], 0)
        self.assertEqual(lc.get_skill(fp)["state"], "EXPERIMENTAL")


if __name__ == "__main__":
    unittest.main()
