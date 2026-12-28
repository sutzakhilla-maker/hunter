"""Optional Neon PostgreSQL persistence for Hunter's reusable learning records.

Supabase remains the operational database; Blob remains binary/evidence storage.
This module stores only compact experiment outcomes and skill metadata in Neon.
Set NEON_DATABASE_URL on the worker to enable it. Local SQLite remains a cache/fallback.
"""
import os
from contextlib import contextmanager

def enabled():
    return bool(os.getenv("NEON_DATABASE_URL"))

@contextmanager
def _connection():
    if not enabled():
        raise RuntimeError("NEON_DATABASE_URL is not configured")
    try:
        import psycopg
        from psycopg.rows import dict_row
    except ImportError as exc:
        raise RuntimeError("Install psycopg[binary] to use Neon learning storage") from exc
    with psycopg.connect(os.environ["NEON_DATABASE_URL"], connect_timeout=8,
                         row_factory=dict_row, sslmode="require") as conn:
        yield conn

def save_experiment(record):
    with _connection() as conn:
        conn.execute("""
            INSERT INTO hunter_learning_experiments
              (fingerprint,target,focus,hypothesis,result,evidence,created_at)
            VALUES (%s,%s,%s,%s,%s,%s,to_timestamp(%s))
            ON CONFLICT (fingerprint) DO NOTHING
        """, (record["fingerprint"], record["target"], record["focus"],
              record["hypothesis"], record["result"], record["evidence"],
              record["created_at"]))

def load_experiments(limit=500):
    with _connection() as conn:
        rows = conn.execute("""
            SELECT target,focus,hypothesis,result,evidence
            FROM hunter_learning_experiments
            ORDER BY created_at DESC LIMIT %s
        """, (max(1, min(2000, int(limit))),)).fetchall()
    return [(r["target"], r["focus"], r["hypothesis"], r["result"], r["evidence"]) for r in rows]

def save_skill(skill):
    with _connection() as conn:
        conn.execute("""
            INSERT INTO hunter_learning_skills
              (fingerprint,name,technique,state,evidence_count,independent_reviews,updated_at)
            VALUES (%s,%s,%s,%s,%s,%s,to_timestamp(%s))
            ON CONFLICT (fingerprint) DO UPDATE SET
              name=EXCLUDED.name, technique=EXCLUDED.technique, state=EXCLUDED.state,
              evidence_count=EXCLUDED.evidence_count,
              independent_reviews=EXCLUDED.independent_reviews,
              updated_at=EXCLUDED.updated_at
        """, (skill["fingerprint"], skill["name"], skill["technique"], skill["state"],
              skill["evidence_count"], skill["independent_reviews"], skill["updated_at"]))

def load_skill(fingerprint):
    with _connection() as conn:
        row = conn.execute("""
            SELECT fingerprint,name,technique,state,evidence_count,independent_reviews,
                   extract(epoch from updated_at)::bigint AS updated_at
            FROM hunter_learning_skills WHERE fingerprint=%s
        """, (fingerprint,)).fetchone()
    return dict(row) if row else None

def record_validation(fingerprint, evidence_ref, reviewed_at):
    """Atomically insert unique evidence and advance the authoritative skill counters.

    Returns the updated skill, or None when this evidence was already recorded.
    The row lock serializes concurrent validators across Hunter workers.
    """
    with _connection() as conn:
        skill = conn.execute("""
            SELECT fingerprint,name,technique,state,evidence_count,independent_reviews,
                   extract(epoch from updated_at)::bigint AS updated_at
            FROM hunter_learning_skills WHERE fingerprint=%s FOR UPDATE
        """, (fingerprint,)).fetchone()
        if not skill:
            raise KeyError("Unknown skill in Neon")
        if skill["state"] in ("APPROVED", "DEPRECATED"):
            return dict(skill)
        inserted = conn.execute("""
            INSERT INTO hunter_learning_skill_validations
              (skill_fingerprint,evidence_ref,reviewed_at)
            VALUES (%s,%s,to_timestamp(%s))
            ON CONFLICT (skill_fingerprint,evidence_ref) DO NOTHING
            RETURNING id
        """, (fingerprint, evidence_ref, reviewed_at)).fetchone()
        if not inserted:
            return None
        count = int(skill["evidence_count"]) + 1
        reviews = int(skill["independent_reviews"]) + 1
        state = "VALIDATED" if count >= 3 and reviews >= 3 else "EXPERIMENTAL"
        row = conn.execute("""
            UPDATE hunter_learning_skills
            SET evidence_count=%s, independent_reviews=%s, state=%s,
                updated_at=to_timestamp(%s)
            WHERE fingerprint=%s
            RETURNING fingerprint,name,technique,state,evidence_count,independent_reviews,
                      extract(epoch from updated_at)::bigint AS updated_at
        """, (count, reviews, state, reviewed_at, fingerprint)).fetchone()
    return dict(row)
