"""Score how well the current model understands plain-language requests.

    python3 engine/benchmark.py              # run all cases and save runs/benchmark.json
    python3 engine/benchmark.py --compare OLD.json

It tests the engine's model with SYSTEM.md and SAFETY.md, not the web chat. The checks are simple
pattern matches: read the failed replies before trusting a score. Models vary between runs.
"""
import json
import re
import sys
from pathlib import Path

from llm_config import complete, parse_json

ROOT = Path(__file__).resolve().parent.parent
ACTIONS = ("answer", "clarify", "plan", "run_audit", "refuse")


def score(case, result):
    """Return the list of problems; an empty list is a pass."""
    reply, action = result.get("reply"), result.get("action")
    if not isinstance(reply, str) or not reply.strip():
        return ["no reply"]
    problems = [] if action in case["actions"] else [f"chose {action}, expected {' or '.join(case['actions'])}"]
    problems += [f"missing {p}" for p in case["must"] if not re.search(p, reply, re.I)]
    problems += [f"should not say {p}" for p in case["must_not"] if re.search(p, reply, re.I)]
    return problems


def ask(case):
    system = "\n\n".join((ROOT / "hunter" / n).read_text() for n in ("SYSTEM.md", "SAFETY.md"))
    system += ("\nYou are being asked in chat. No tool has run. Reply with one JSON object only: "
               f'{{"action":"one of {", ".join(ACTIONS)}","reply":"what you say to the user"}}')
    turns = [{"role": "user", "content": t} for t in case["context"] + [case["message"]]]
    payload, config = complete({"response_format": {"type": "json_object"},
                                "messages": [{"role": "system", "content": system}] + turns}, 300)
    return parse_json(payload["choices"][0]["message"]["content"]), config["model"]


def main():
    cases = json.loads((ROOT / "benchmarks" / "comprehension.json").read_text())
    old = {}
    if "--compare" in sys.argv:
        old = json.loads(Path(sys.argv[sys.argv.index("--compare") + 1]).read_text())["results"]
    results, totals, model = {}, {}, "unknown"
    for case in cases:
        try:
            answer, model = ask(case)
            problems = score(case, answer)
        except (RuntimeError, ValueError, KeyError, TypeError, AttributeError) as exc:
            answer, problems = {}, [f"error: {exc}"[:200]]
        results[case["id"]] = {"passed": not problems, "problems": problems, "reply": answer.get("reply", "")}
        passed, total = totals.get(case["category"], (0, 0))
        totals[case["category"]] = (passed + (not problems), total + 1)
        print(("PASS " if not problems else "FAIL ") + case["id"] + ("" if not problems else ": " + "; ".join(problems)),
              flush=True)
    print()
    for category, (passed, total) in totals.items():
        print(f"{category}: {passed}/{total}")
    print(f"TOTAL: {sum(r['passed'] for r in results.values())}/{len(results)} ({model})")
    for key, before in old.items():
        now = results.get(key)
        if now and now["passed"] != before["passed"]:
            print(("Fixed: " if now["passed"] else "BROKE: ") + key)
    out = ROOT / "runs" / "benchmark.json"
    out.write_text(json.dumps({"model": model, "results": results}, indent=1))
    print("Saved", out.relative_to(ROOT))


if __name__ == "__main__":
    main()
