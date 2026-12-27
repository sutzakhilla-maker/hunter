"""Isolated child-process entrypoint for a supervised OpenHands job."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "engine"))

from openhands_runner import run_openhands
from progress import report


def main():
    if len(sys.argv) != 4:
        raise SystemExit("Usage: openhands_task.py TARGET_DIR INSTRUCTION JOB_ID")
    target = Path(sys.argv[1]).resolve()
    instruction = sys.argv[2]
    job_id = sys.argv[3]
    result = run_openhands(target, instruction, report, job_id)
    print(result, flush=True)
    # The exit code, not the text, tells the worker the run failed: an audit may quote the marker.
    if result.startswith("OPENHANDS_ERROR:"):
        raise SystemExit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("OpenHands task failed: " + str(exc), file=sys.stderr, flush=True)
        raise
