-- Hunter learning-only persistence. Does not replace Supabase operational tables.
CREATE TABLE IF NOT EXISTS hunter_learning_experiments (
  fingerprint text PRIMARY KEY,
  target text NOT NULL,
  focus text NOT NULL,
  hypothesis text NOT NULL,
  result text NOT NULL,
  evidence text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hunter_learning_experiments_created_idx
  ON hunter_learning_experiments (created_at DESC);

CREATE TABLE IF NOT EXISTS hunter_learning_skills (
  fingerprint text PRIMARY KEY,
  name text NOT NULL,
  technique text NOT NULL,
  state text NOT NULL CHECK (state IN ('DISCOVERED','EXPERIMENTAL','VALIDATED','APPROVED','DEPRECATED')),
  evidence_count integer NOT NULL DEFAULT 0 CHECK (evidence_count >= 0),
  independent_reviews integer NOT NULL DEFAULT 0 CHECK (independent_reviews >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS hunter_learning_skill_validations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  skill_fingerprint text NOT NULL REFERENCES hunter_learning_skills(fingerprint) ON DELETE CASCADE,
  evidence_ref text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (skill_fingerprint, evidence_ref)
);
