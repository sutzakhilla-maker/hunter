"""Shared learning hooks used by every Hunter engine."""
def context(query, limit=6):
    try:
        from learning_core import retrieve_context
        return retrieve_context(query, limit=limit)
    except Exception as exc:
        print("Learning retrieval skipped:", str(exc)[:160])
        return ""


def record(*, target, focus, hypothesis, result, evidence=""):
    try:
        from learning_core import record_experiment
        return record_experiment(target=target, focus=focus, hypothesis=hypothesis,
                                 result=result, evidence=evidence)
    except Exception as exc:
        print("Learning write skipped; audit continues:", str(exc)[:160])
        return None
