import unittest

from engine.onchain_intel import (
    discovery_queries, normalize_evm_transaction, resolve_chain,
    scan_plan, trace_edges,
)
from engine.security_war_room import (
    Finding, FixCandidate, ReviewStatus, WarRoom,
)


class OnchainIntelTests(unittest.TestCase):
    def test_chain_alias_and_etherscan_plan(self):
        chain = resolve_chain("eth")
        self.assertEqual(chain.key, "ethereum")
        plan = scan_plan("ethereum", "0x" + "a" * 40,
                         ["transactions", "token_transfers", "staking"])
        self.assertTrue(plan["read_only"])
        self.assertFalse(plan["broadcasts_transactions"])
        self.assertEqual(plan["provider"], "etherscan_v2")
        self.assertTrue(any("staking requires" in x for x in plan["limitations"]))

    def test_solana_and_ton_provider_selection(self):
        self.assertEqual(scan_plan("sol", "So11111111111111111111111111111111111111112")["provider"], "solscan")
        self.assertEqual(scan_plan("ton", "EQ-test")["provider"], "tonapi")

    def test_reject_unknown_scan_kind(self):
        with self.assertRaises(ValueError):
            scan_plan("ethereum", "0xabc", ["private_key_dump"])

    def test_normalize_and_trace(self):
        row = normalize_evm_transaction({
            "hash": "0x1", "from": "0xA", "to": "0xB",
            "value": "100", "timeStamp": "123", "input": "0xa9059cbb",
        })
        self.assertEqual(row["method_id"], "0xa9059cbb")
        graph = trace_edges([row], "0xA")
        self.assertEqual(len(graph["edges"]), 1)
        self.assertIn("does not prove common ownership", graph["inference_warning"])

    def test_discovery_is_public_label_focused(self):
        qs = discovery_queries("Example Protocol", "ethereum")
        self.assertTrue(any("treasury multisig" in q for q in qs))
        self.assertTrue(any("etherscan.io" in q for q in qs))


class WarRoomTests(unittest.TestCase):
    def setUp(self):
        self.room = WarRoom("job-1", "target-digest")

    def test_budget_cannot_exceed_1000(self):
        self.assertEqual(self.room.consume_simulations(1000, environment="local_fork"), 0)
        with self.assertRaises(RuntimeError):
            self.room.consume_simulations(1, environment="local_fork")

    def test_reject_nonlocal_simulation_environment(self):
        with self.assertRaises(PermissionError):
            self.room.consume_simulations(1, environment="mainnet")

    def test_snapshot_is_json_serializable_and_records_finding_review(self):
        self.room.add_finding(Finding("F-2", "State invariant", "Attacker reaches invalid transition"))
        self.room.finding_decision("F-2", ReviewStatus.APPROVED, "Reproduced in isolated harness")
        import json
        snapshot = self.room.snapshot()
        encoded = json.dumps(snapshot)
        self.assertIn("independent_finding_reviewer", encoded)
        self.assertEqual(snapshot["rooms"]["attack"]["findings"][0]["status"], "approved")

    def test_attack_fix_and_reviewer_flow(self):
        self.room.add_finding(Finding("F-1", "Access-control issue", "Unprivileged caller reaches admin path"))
        self.room.add_fix(FixCandidate("P-1", "F-1", "Add role check"))
        with self.assertRaises(PermissionError):
            self.room.reviewer_decision(
                "P-1", ReviewStatus.APPROVED, "Not reproduced",
                regression_passed=False, exploit_no_longer_reproduces=True,
                patch_scope_matches=True,
            )
        approved = self.room.reviewer_decision(
            "P-1", ReviewStatus.APPROVED, "Regression and retest passed",
            regression_passed=True, exploit_no_longer_reproduces=True,
            patch_scope_matches=True,
        )
        self.assertEqual(approved.review, ReviewStatus.APPROVED)
        snap = self.room.snapshot()
        self.assertTrue(snap["rooms"]["reviewer"]["embedded"])
        self.assertEqual(snap["simulation_budget"]["limit"], 1000)


if __name__ == "__main__":
    unittest.main()
