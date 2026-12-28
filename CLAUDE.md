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
