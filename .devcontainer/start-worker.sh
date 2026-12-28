#!/usr/bin/env bash
# Runs on every Codespace start: update, install what is missing, start the worker.
cd "$(dirname "$0")/.." || exit 1
setsid nohup bash -c '
  git pull --ff-only
  python3 -c "import openhands.sdk" 2>/dev/null || python3 -m pip install -q -r engine/requirements-openhands.txt
  python3 -c "import daytona" 2>/dev/null || python3 -m pip install -q "daytona>=2,<3"
  python3 -c "import z3, tree_sitter_rust, vercel.blob" 2>/dev/null || python3 -m pip install -q -r engine/requirements-hunt.txt
  docker image inspect hunter-sandbox >/dev/null 2>&1 || docker build -t hunter-sandbox engine
  pgrep -f "^python3( -u)? engine/worker[.]py" >/dev/null || exec python3 -u engine/worker.py
' >> /tmp/hunter-worker.log 2>&1 < /dev/null &
