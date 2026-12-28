"""Bounded deterministic reasoning and verification primitives for Hunter."""
from __future__ import annotations
import ast, itertools, math
from collections import defaultdict, deque
from typing import Callable, Iterable, Mapping, Sequence

# 1. Graph theory: bounded directed reachability.
def attack_paths(edges: Iterable[tuple[str, str]], source: str, target: str,
                 max_paths: int = 20, max_depth: int = 12) -> list[list[str]]:
    graph = defaultdict(list)
    for a, b in edges: graph[str(a)].append(str(b))
    found, queue = [], deque([[source]])
    while queue and len(found) < max_paths:
        path = queue.popleft()
        if len(path) > max_depth + 1: continue
        if path[-1] == target:
            found.append(path); continue
        for nxt in graph[path[-1]]:
            if nxt not in path: queue.append(path + [nxt])
    return found

# 2. Bayesian inference: discrete posterior update.
def bayesian_update(priors: Mapping[str, float], likelihoods: Mapping[str, float]) -> dict[str, float]:
    if set(priors) != set(likelihoods) or not priors: raise ValueError("Mismatched hypothesis keys")
    if any(v < 0 for v in priors.values()) or any(v < 0 for v in likelihoods.values()):
        raise ValueError("Weights cannot be negative")
    weights = {k: priors[k] * likelihoods[k] for k in priors}
    total = sum(weights.values())
    if total <= 0: raise ValueError("Evidence has zero likelihood under every hypothesis")
    return {k: v / total for k, v in weights.items()}

# 3. Formal methods: finite-trace safety property monitor.
def check_safety_trace(trace: Sequence[Mapping[str, object]],
                       forbidden_events: Iterable[str]) -> dict[str, object]:
    forbidden = set(forbidden_events)
    violations = [{"index": i, "event": str(row.get("event"))}
                  for i, row in enumerate(trace) if row.get("event") in forbidden]
    return {"holds": not violations, "violations": violations,
            "events_checked": len(trace), "semantics": "finite-trace safety monitor"}

# 4. Information theory: Shannon entropy and information gain.
def shannon_entropy(probabilities: Iterable[float]) -> float:
    values = list(probabilities)
    if any(p < 0 or p > 1 for p in values) or not math.isclose(sum(values), 1.0, abs_tol=1e-9):
        raise ValueError("Probabilities must be in [0,1] and sum to 1")
    return -sum(p * math.log2(p) for p in values if p > 0)

def information_gain(prior_entropy: float, expected_posterior_entropy: float) -> float:
    if prior_entropy < 0 or expected_posterior_entropy < 0: raise ValueError("Entropy cannot be negative")
    return max(0.0, prior_entropy - expected_posterior_entropy)

# 5. Constraint solving: bounded finite-domain solver.
def solve_constraints(domains: Mapping[str, Sequence[object]],
                      predicates: Sequence[Callable[[Mapping[str, object]], bool]],
                      limit: int = 100_000) -> list[dict[str, object]]:
    keys = list(domains); count = math.prod(len(domains[k]) for k in keys)
    if count > limit: raise ValueError(f"Search space {count} exceeds bound {limit}")
    results = []
    for values in itertools.product(*(domains[k] for k in keys)):
        candidate = dict(zip(keys, values))
        try:
            if all(predicate(candidate) for predicate in predicates): results.append(candidate)
        except (KeyError, TypeError, ValueError, ZeroDivisionError): continue
    return results

# 6. Compiler-level comprehension: Python AST; target code is never imported/evaluated.
def python_program_model(source: str) -> dict[str, object]:
    tree = ast.parse(source); functions, calls, names = [], [], set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            functions.append({"name": node.name, "line": node.lineno, "kind": type(node).__name__})
        elif isinstance(node, ast.Call):
            fn = node.func
            name = fn.id if isinstance(fn, ast.Name) else (
                f"{fn.value.id}.{fn.attr}" if isinstance(fn, ast.Attribute) and isinstance(fn.value, ast.Name)
                else ast.unparse(fn))
            calls.append({"name": name, "line": node.lineno})
        elif isinstance(node, ast.Name): names.add(node.id)
    return {"language": "python", "functions": functions, "calls": calls,
            "identifiers": sorted(names), "source_lines": len(source.splitlines())}

# 7. Symbolic execution: optional angr static path exploration adapter.
def symbolic_paths(binary_path: str, entry: str | None = None, max_steps: int = 1000):
    if max_steps < 1 or max_steps > 100_000: raise ValueError("Invalid symbolic execution bound")
    try: import angr
    except ImportError as exc: raise RuntimeError("Install optional angr adapter in isolated analysis image") from exc
    project = angr.Project(binary_path, auto_load_libs=False)
    state = project.factory.entry_state() if entry is None else project.factory.blank_state(addr=int(entry, 0))
    simgr = project.factory.simulation_manager(state); simgr.explore(n=max_steps)
    return {"found": len(simgr.found), "active": len(simgr.active),
            "deadended": len(simgr.deadended), "errored": len(simgr.errored)}

# 8. Grammar-aware bounded fuzzing against a caller-supplied local harness.
def grammar_fuzz(grammar: Mapping[str, Sequence[str]], start: str,
                 test: Callable[[str], object], iterations: int = 100) -> list[dict[str, object]]:
    if iterations < 1 or iterations > 10_000: raise ValueError("Invalid fuzz iteration bound")
    if start not in grammar: raise ValueError("Missing grammar start symbol")
    frontier, generated, results = [start], set(), []
    while frontier and len(generated) < iterations:
        current = frontier.pop(0)
        if current in grammar: frontier.extend(grammar[current]); continue
        if current in generated: continue
        generated.add(current)
        try: results.append({"input": current, "result": repr(test(current))[:500], "error": None})
        except Exception as exc: results.append({"input": current, "result": None, "error": type(exc).__name__})
    return results

# 9. Program synthesis/repair: rank proposed candidates; never apply them.
def rank_repair_candidates(candidates: Iterable[str],
                           validate: Callable[[str], tuple[bool, str]]) -> list[dict[str, object]]:
    ranked = []
    for candidate in candidates:
        if not isinstance(candidate, str) or len(candidate) > 100_000: continue
        try: passed, evidence = validate(candidate)
        except Exception as exc: passed, evidence = False, f"validator error: {type(exc).__name__}"
        ranked.append({"candidate": candidate, "tests_passed": bool(passed),
                       "evidence": str(evidence)[:2000], "applied": False})
    return sorted(ranked, key=lambda x: x["tests_passed"], reverse=True)

# 10. Differential and metamorphic testing.
def differential_test(implementations: Mapping[str, Callable[[object], object]],
                      inputs: Iterable[object]) -> list[dict[str, object]]:
    results = []
    for value in inputs:
        observed, errors = {}, {}
        for name, fn in implementations.items():
            try: observed[name] = fn(value)
            except Exception as exc: errors[name] = type(exc).__name__
        results.append({"input": value, "outputs": observed, "errors": errors,
                        "disagreement": len({repr(v) for v in observed.values()}) > 1 or bool(errors)})
    return results

def metamorphic_test(function: Callable[[object], object], inputs: Iterable[object],
                     relation: Callable[[object, object, object], bool],
                     transform: Callable[[object], object]) -> list[dict[str, object]]:
    results = []
    for value in inputs:
        changed = transform(value)
        try:
            before, after = function(value), function(changed)
            results.append({"input": value, "transformed": changed,
                            "holds": bool(relation(value, before, after)), "error": None})
        except Exception as exc:
            results.append({"input": value, "transformed": changed,
                            "holds": False, "error": type(exc).__name__})
    return results
