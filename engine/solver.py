"""Check a model's arithmetic claim with Z3.

The model describes integers, assumptions and a property as data. The expressions are parsed with
a small whitelist and never executed. A counterexample shows the FORMULA can break, not that the
program does: it is a lead for the sandbox test, never a finding.
"""
import ast
import re

try:
    import z3
except ImportError:  # the hunt still runs without it
    z3 = None

TYPES = {f"{kind}{bits}": ((0, 2 ** bits - 1) if kind in ("u", "uint")
                           else (-2 ** (bits - 1), 2 ** (bits - 1) - 1))
         for kind in ("u", "i", "uint", "int") for bits in (8, 16, 32, 64, 128, 256)}
NAME = re.compile(r"[A-Za-z_]\w{0,79}")
MAX_VARIABLES, MAX_DEFINITIONS, MAX_ASSUMPTIONS = 32, 64, 64
MAX_EXPRESSION_CHARS = 4096
TIMEOUT_MS = 15000

PROMPT = ('If a hypothesis depends on arithmetic (rounding, shares, fees, limits, overflow) also give '
          '"math":{"vars":{"amount":"u64"},"assume":["amount > 0"],"must_hold":"fee * 10000 >= amount", '
          '"define":{"fee":"amount * 30 // 10000"}}. Use only + - * // %, comparisons, and, or, not. '
          'Write define exactly as the code computes it, in order. Otherwise omit "math".')


class _Translator:
    def __init__(self, names):
        self.names, self.side, self.steps = names, [], []

    def visit(self, node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, bool):
            if abs(node.value) > 2 ** 256:
                raise ValueError("constant too large")
            return z3.BoolVal(node.value) if type(node.value) is bool else z3.IntVal(node.value)
        if isinstance(node, ast.Name) and node.id in self.names:
            return self.names[node.id]
        if isinstance(node, ast.BinOp):
            a, b = self.visit(node.left), self.visit(node.right)
            if isinstance(node.op, (ast.Add, ast.Sub, ast.Mult)):
                out = a + b if isinstance(node.op, ast.Add) else a - b if isinstance(node.op, ast.Sub) else a * b
                self.steps.append((ast.unparse(node), out))
                return out
            if isinstance(node.op, (ast.FloorDiv, ast.Mod)):
                # Only the case where Z3, Rust and Solidity agree.
                self.side += [a >= 0, b > 0]
                return a / b if isinstance(node.op, ast.FloorDiv) else a % b
        if isinstance(node, ast.UnaryOp):
            if isinstance(node.op, ast.Not):
                return z3.Not(self.visit(node.operand))
            if isinstance(node.op, ast.USub):
                return -self.visit(node.operand)
        if isinstance(node, ast.BoolOp):
            join = z3.And if isinstance(node.op, ast.And) else z3.Or
            return join(*[self.visit(v) for v in node.values])
        if isinstance(node, ast.Compare):
            ops = {ast.Eq: "__eq__", ast.NotEq: "__ne__", ast.Lt: "__lt__", ast.LtE: "__le__",
                   ast.Gt: "__gt__", ast.GtE: "__ge__"}
            left, parts = self.visit(node.left), []
            for op, right in zip(node.ops, node.comparators):
                right = self.visit(right)
                parts.append(getattr(left, ops[type(op)])(right))
                left = right
            return z3.And(*parts)
        raise ValueError("unsupported expression: " + type(node).__name__)

    def parse(self, text):
        if not isinstance(text, str) or len(text) > MAX_EXPRESSION_CHARS:
            raise ValueError("expression missing or too long")
        return self.visit(ast.parse(text, mode="eval").body)


def _solve(constraints):
    solver = z3.Solver()
    solver.set("timeout", TIMEOUT_MS)
    solver.add(*constraints)
    result = solver.check()
    return str(result), solver.model() if result == z3.sat else None


def check(spec):
    """Return {"status": counterexample | holds | overflow | vacuous | unknown | invalid, ...}."""
    if z3 is None:
        return {"status": "unknown", "detail": "z3 is not installed"}
    try:
        declared, define = spec["vars"], spec.get("define") or {}
        if not 0 < len(declared) <= MAX_VARIABLES or len(define) > MAX_DEFINITIONS or len(spec.get("assume") or []) > MAX_ASSUMPTIONS:
            raise ValueError("solver input exceeds configured safety ceiling")
        names, bounds, inputs = {}, [], {}
        for name, kind in declared.items():
            if not NAME.fullmatch(name) or kind not in TYPES:
                raise ValueError(f"bad variable {name}: {kind}")
            low, high = TYPES[kind]
            names[name] = inputs[name] = z3.Int(name)
            bounds += [names[name] >= low, names[name] <= high]
        widest = max(declared.values(), key=lambda k: TYPES[k][1])
        t = _Translator(names)
        for name, text in define.items():
            if not NAME.fullmatch(name) or name in names:
                raise ValueError("bad definition " + name)
            names[name] = t.parse(text)
        assume = [t.parse(a) for a in spec.get("assume") or []]
        holds = t.parse(spec["must_hold"])
        if not z3.is_bool(holds) or not all(z3.is_bool(a) for a in assume):
            raise ValueError("assume and must_hold must be true or false")
        base = bounds + assume + t.side
        if _solve(base)[0] == "unsat":
            return {"status": "vacuous", "detail": "the assumptions can never all be true"}

        def values(model):
            return {n: model.eval(v, model_completion=True).as_long() for n, v in inputs.items()}

        # Small inputs first: they make far more readable tests.
        for limit in (1000, None):
            small = [v <= limit for v in inputs.values()] if limit else []
            status, model = _solve(base + small + [z3.Not(holds)])
            if status == "sat":
                return {"status": "counterexample", "inputs": values(model)}
        low, high = TYPES[widest]
        for text, step in t.steps:
            found, model = _solve(base + [z3.Or(step < low, step > high)])
            if found == "sat":
                return {"status": "overflow", "step": text, "type": widest, "inputs": values(model),
                        "detail": "this intermediate value does not fit; checked code reverts or errors"}
        return {"status": "holds" if status == "unsat" else "unknown"}
    except (KeyError, TypeError, ValueError, SyntaxError, AttributeError, RecursionError, z3.Z3Exception) as exc:
        return {"status": "invalid", "detail": str(exc)[:200]}


def annotate(hypotheses):
    """Attach a solver result to each hypothesis that came with a formula."""
    for h in hypotheses:
        if isinstance(h, dict) and isinstance(h.get("math"), dict):
            h["solver"] = check(h["math"])
    return hypotheses
