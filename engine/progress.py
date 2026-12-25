"""Progress lines for the chat. Call report() only for work that is really happening.

The worker passes a random token so that output from a target's build or tests
cannot pose as Hunter progress. The sandbox never receives the token.
"""
import json
import os

TOKEN = os.getenv("HUNTER_PROGRESS_TOKEN", "")


def report(message):
    message = message[:160]
    print(f"@@{TOKEN} {json.dumps(message)}" if TOKEN else message, flush=True)
