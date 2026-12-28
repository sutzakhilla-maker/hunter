# Scoring (for the owner)
Keep ~10 practice programs with known bugs; include 2 with none. Store answers outside the agent's reach.
After each change record: bugs found / total, false alarms, cost, minutes.
Keep a change only if it finds more or raises fewer false alarms. Add new programs over time so it cannot just memorise.

# Language benchmark
`python3 engine/benchmark.py` scores 20 plain-language requests. Before changing the model or a prompt, copy
`runs/benchmark.json`, then run again with `--compare` on the copy. It does not cover the web chat.
