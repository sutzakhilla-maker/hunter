import tempfile
import unittest
from pathlib import Path
from engine import learning_core as lc


class LearningCoreTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old_db = lc.DB_PATH
        self.old_put = lc._blob_put
        self.old_events = lc._blob_events
        self.blob_writes = []
        self.remote_events = []
        lc.DB_PATH = Path(self.tmp.name) / "learning.sqlite3"
        lc._blob_put = lambda path, payload: self.blob_writes.append((path, payload)) or True
        lc._blob_events = lambda prefix, limit=500: list(self.remote_events)

    def tearDown(self):
        lc.DB_PATH = self.old_db
        lc._blob_put = self.old_put
        lc._blob_events = self.old_events
        self.tmp.cleanup()

    def test_experiment_is_written_to_private_blob_namespace(self):
        fp = lc.record_experiment(target="demo", focus="withdrawal authorization",
                                  hypothesis="missing owner check", result="not reproduced",
                                  evidence="attacker signer rejected")
        self.assertTrue(any(path == lc.BLOB_PREFIX + "experiments/" + fp + ".json"
                            for path, _ in self.blob_writes))

    def test_fix_patch_verdicts_are_valid_learning_outcomes(self):
        for result in ("reproduced; fix patch verified", "reproduced; fix patch not verified"):
            with self.subTest(result=result):
                fingerprint = lc.record_experiment(
                    target="demo", focus="remediation", hypothesis="bounded patch review",
                    result=result, evidence="reproducer and regression outcomes recorded"
                )
                self.assertTrue(fingerprint)

    def test_context_combines_local_and_remote_experiments(self):
        lc.record_experiment(target="local", focus="withdrawal authorization",
                             hypothesis="owner check", result="not reproduced",
                             evidence="attacker signer rejected")
        self.remote_events.append({"target":"remote", "focus":"withdrawal authorization",
                                   "hypothesis":"missing signer check", "result":"reproduced",
                                   "evidence":"local harness trace"})
        context = lc.retrieve_context("withdrawal signer authorization")
        self.assertIn("attacker signer rejected", context)
        self.assertIn("local harness trace", context)

    def test_skill_requires_distinct_independent_evidence_and_human_approval(self):
        fp = lc.discover_skill("withdrawal invariant", "Check owner before state mutation")
        lc.validate_skill(fp, evidence_ref="run-1", reproducible=True, independent_review=True)
        lc.validate_skill(fp, evidence_ref="run-2", reproducible=True, independent_review=True)
        with self.assertRaises(ValueError):
            lc.validate_skill(fp, evidence_ref="run-1", reproducible=True, independent_review=True)
        with self.assertRaises(ValueError):
            lc.approve_skill(fp, human_approved=True)
        skill = lc.validate_skill(fp, evidence_ref="run-3", reproducible=True, independent_review=True)
        self.assertEqual(skill["state"], "VALIDATED")
        self.assertEqual(skill["evidence_count"], 3)
        self.assertTrue(any("/validations/" in path for path, _ in self.blob_writes))
        self.assertEqual(lc.approve_skill(fp, human_approved=True)["state"], "APPROVED")

    def test_neon_validation_is_authoritative_and_approval_is_persisted(self):
        class NeonFake:
            def __init__(self):
                self.skill = None
                self.validations = set()
                self.saved = []
            def enabled(self): return True
            def save_skill(self, skill): self.skill = dict(skill); self.saved.append(dict(skill))
            def load_skill(self, fingerprint): return self.skill
            def record_validation(self, fingerprint, evidence_ref, reviewed_at):
                if evidence_ref in self.validations:
                    return None
                self.validations.add(evidence_ref)
                self.skill["evidence_count"] += 1
                self.skill["independent_reviews"] += 1
                self.skill["state"] = ("VALIDATED" if self.skill["evidence_count"] >= 3
                                       else "EXPERIMENTAL")
                self.skill["updated_at"] = reviewed_at
                return dict(self.skill)
        fake = NeonFake()
        old_neon = lc.neon_learning
        lc.neon_learning = fake
        try:
            fp = lc.discover_skill("durable skill", "Check durable evidence")
            for ref in ("n1", "n2", "n3"):
                lc.validate_skill(fp, evidence_ref=ref, reproducible=True, independent_review=True)
            self.assertEqual(lc.get_skill(fp)["evidence_count"], 3)
            self.assertEqual(lc.get_skill(fp)["state"], "VALIDATED")
            with self.assertRaises(ValueError):
                lc.validate_skill(fp, evidence_ref="n2", reproducible=True, independent_review=True)
            lc.approve_skill(fp, human_approved=True)
            self.assertEqual(fake.skill["state"], "APPROVED")
            self.assertEqual(fake.saved[-1]["state"], "APPROVED")
        finally:
            lc.neon_learning = old_neon

    def test_failed_or_unreviewed_evidence_does_not_promote(self):
        fp = lc.discover_skill("candidate", "A test technique")
        lc.validate_skill(fp, evidence_ref="unreviewed", reproducible=True, independent_review=False)
        lc.validate_skill(fp, evidence_ref="failed", reproducible=False, independent_review=True)
        self.assertEqual(lc.get_skill(fp)["evidence_count"], 0)


if __name__ == "__main__":
    unittest.main()
