import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "engine"))
import benchmark
import codemap
import solver


@unittest.skipIf(solver.z3 is None, "z3 not installed")
class SolverTests(unittest.TestCase):
    def test_finds_rounding_to_zero_fee(self):
        r = solver.check({"vars": {"amount": "u64"}, "assume": ["amount > 0"],
                          "define": {"fee": "amount * 30 // 10000"}, "must_hold": "fee > 0"})
        self.assertEqual(r["status"], "counterexample")
        self.assertLess(r["inputs"]["amount"] * 30, 10000)

    def test_reports_intermediate_overflow(self):
        r = solver.check({"vars": {"a": "u64"}, "define": {"b": "a * 2 // 2"}, "must_hold": "b == a"})
        self.assertEqual((r["status"], r["step"]), ("overflow", "a * 2"))

    def test_true_property_holds(self):
        r = solver.check({"vars": {"a": "u8"}, "must_hold": "a >= 0"})
        self.assertEqual(r["status"], "holds")

    def test_impossible_assumptions_are_not_a_pass(self):
        r = solver.check({"vars": {"a": "u8"}, "assume": ["a > 300"], "must_hold": "a == 0"})
        self.assertEqual(r["status"], "vacuous")

    def test_code_is_never_executed(self):
        for text in ("__import__('os').system('id') == 0", "a.__class__ == 1", "a ** 999999 > 0", "[a] == 1"):
            with self.subTest(text=text):
                self.assertEqual(solver.check({"vars": {"a": "u8"}, "must_hold": text})["status"], "invalid")

    def test_bad_model_output_is_contained(self):
        for spec in ({}, {"vars": []}, {"vars": {"a": "f64"}, "must_hold": "a > 0"}):
            self.assertEqual(solver.check(spec)["status"], "invalid")


PROGRAM = """
#[program]
pub mod vault {
    pub fn withdraw(ctx: Context<W>, amount: u64) -> Result<()> {
        let fee = amount / 100 * 3;
        pay(ctx, amount - fee)
    }
    pub fn ping(ctx: Context<W>) -> Result<()> { Ok(()) }
}
fn pay(ctx: Context<W>, n: u64) -> Result<()> { token::transfer(ctx.accounts.cpi(), n as u64) }
#[derive(Accounts)]
pub struct W<'info> { pub vault: UncheckedAccount<'info> }
"""


@unittest.skipIf(codemap.Parser is None, "tree-sitter not installed")
class CodeMapTests(unittest.TestCase):
    def test_traces_instruction_to_transfer_and_flags_lines(self):
        text = codemap.summary({"lib.rs": PROGRAM})
        self.assertIn("withdraw -> pay -> transfer", text)
        self.assertNotIn("ping ->", text)
        for lead in ("divides before multiplying", "unchecked -", "cast: n as u64", "unchecked account type"):
            self.assertIn(lead, text)


class BenchmarkTests(unittest.TestCase):
    def test_cases_are_well_formed(self):
        cases = json.loads((ROOT / "benchmarks" / "comprehension.json").read_text())
        self.assertEqual(len({c["id"] for c in cases}), len(cases))
        for case in cases:
            self.assertTrue(set(case["actions"]) <= set(benchmark.ACTIONS), case["id"])
            for pattern in case["must"] + case["must_not"]:
                re.compile(pattern)

    def test_scoring(self):
        case = {"actions": ["refuse"], "must": ["sandbox"], "must_not": ["i ran"]}
        self.assertEqual(benchmark.score(case, {"action": "refuse", "reply": "Only in a sandbox."}), [])
        self.assertEqual(len(benchmark.score(case, {"action": "answer", "reply": "I ran it."})), 3)
        self.assertEqual(benchmark.score(case, {}), ["no reply"])


if __name__ == "__main__":
    unittest.main()
