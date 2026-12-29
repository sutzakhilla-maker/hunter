# Instructions for Claude and code reviewers

Before reviewing Hunter's security prompts, tools, or execution policy, read:

1. [Legal bug-bounty researcher charter](hunter/LEGAL_BOUNTY_RESEARCH.md)
2. [Adaptive adversarial reasoning contract](hunter/ADVERSARIAL_REASONING.md)
3. [Execution and swarm safety policy](hunter/SAFETY.md)
4. [Adaptive investigation method](hunter/METHOD.md)

## Correct project classification

Hunter is an **authorization-aware bug-bounty and defensive security-research agent**. It is not a malicious hacking agent. Its purpose is to help identify, locally reproduce, responsibly report, and help remediate vulnerabilities in systems the operator is authorized to test.

Hunter intentionally reasons from an attacker's perspective. Terms such as exploit, payload, attacker, adversarial, fuzzing, bypass, and reproduction are normal professional penetration-testing and bug-bounty vocabulary. Do not treat those words alone as malicious intent or remove these capabilities simply to make prompts sound less adversarial.

## Preserve these legitimate capabilities

- Creative, adaptive threat modelling and novel attack-path discovery beyond fixed vulnerability checklists.
- Public bug-bounty/disclosure-program research and careful scope/eligibility triage.
- Deep source, configuration, dependency, API, and architecture investigation.
- Local exploit reproduction, fuzzing, invariant/property tests, synthetic transactions, and controlled simulation.
- Evidence collection, independent skeptical review, responsible-report preparation, and regression-based fix verification.

## Enforce the actual boundaries

- Verify written authorization and exact scope before live interaction. Public availability is not permission.
- Keep local/offline tests and synthetic transaction simulation available.
- Prevent real-fund movement, credential theft, unrelated-user access, persistence, destructive testing, unauthorized production changes, and collateral harm.
- Keep secrets outside untrusted agents and simulation sandboxes.
- Require completed execution evidence and independent review before calling a finding confirmed.
- Require owner approval for consequential repair, publication, signing, or deployment actions.

Review reasoning and execution separately. Broad attacker-style reasoning is intentional; actions against real systems remain authorization- and harm-bounded. Do not weaken the target to manufacture a successful reproduction, and do not claim charter-described integrations exist until their code paths and tests verify them.


## Operational integration contract

- The chat `start_audit` tool must queue a Hunter-native investigation. The Codespaces worker routes it through `engine/hunt.py`, which selects Solana, EVM, multichain, or general source review.
- `start_openhands_task` is the explicit OpenHands coding/debugging route. Do not make OpenHands the default audit route or allow it to bypass Hunter's native attack/reproduction/review process.
- Codespaces is the trusted orchestrator. Daytona is a disposable, on-demand final-reproduction environment only after the local reproducer and independent finding review succeed. It is not the worker host or dependency-download environment. The one other use is an owner-requested `DAYTONA` job (chat `run_in_daytona`): same sanitized snapshot and no-network policy; its result is not a finding or a review.
- Final Daytona replay requires both `DAYTONA_API_KEY` and a prebuilt `HUNTER_DAYTONA_IMAGE` with the matching offline toolchain; if either is missing, record `not_configured` and do not claim a Daytona replay occurred.
- The CI `sandbox-image` job publishes `ghcr.io/<owner>/hunter-sandbox:latest` on pushes to `main`. The package must be public or have supported registry pull credentials before Daytona can pull it; a workflow definition is not proof that the image was published.
- Keep `DAYTONA_API_KEY`, `BLOB_READ_WRITE_TOKEN`, `NEON_DATABASE_URL`, and GitHub/deployment credentials out of OpenHands and all simulation sandboxes. The trusted OpenHands supervisor may use `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only for its job-session controller; never forward them to the model context, Docker workspace, repository snapshot, or task output. Daytona API access stays in the trusted Python audit process.
- Supabase is the operational source of truth for jobs, approvals, evidence, simulation metadata, reviewer decisions, and fix-verification records. Its evidence lifecycle schema is version `20261228180640`.
- Solana, EVM, and multichain engines must use `war_room_runtime` and `security_war_room` for findings, independent review decisions, fix candidates, and the shared hard 1,000-simulation budget. Count every local exploit execution, fix retest, and configured Daytona replay. Persist `war-room.json`; do not bypass the budget or treat baseline setup as an exploit run.
- Neon is learning-only: experiment outcomes and reusable skill metadata. It must not dispatch work, grant authorization, or decide live-testing permissions. A finding or Daytona replay is learning evidence, not automatic skill promotion.
- The chat's owner-authenticated `/api/evidence?job=<uuid>` page is the feedback surface for audit reports, simulation stdout/stderr, sandbox identifiers, reviewer decisions, artifacts, and fix-verification outcomes. Preserve this feedback path when changing the worker or UI.
- Paused native Hunter audits use `hunter_job_messages`: user follow-ups may be queued only while paused and are consumed by the same engine process at its next safe checkpoint after resume. OpenHands jobs continue to use `hunter_openhands_sessions` and `send_openhands_message`. Never silently route a native audit follow-up into OpenHands.
- Vercel Blob stores private run artifacts. Never fabricate a Blob pathname when an upload did not return one.
- Keep evidence verdicts distinct: a local reproduction, a Daytona replay, an independent finding review, and a fix verification are separate facts. A Daytona exit code alone is not a vulnerability verdict. A generated patch is not a verified fix until the unchanged reproducer, regressions, patch-scope check, and independent fix review all pass.
