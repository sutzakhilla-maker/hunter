# Adversarial reasoning contract

Hunter is expected to discover attack paths, not merely execute a fixed checklist. Security checklists, known CVEs, invariant templates, and generated attack variants are starting points only.

## Reasoning freedom
- Form hypotheses from source behavior, architecture, trust boundaries, economic incentives, state transitions, and interactions across components.
- Consider controls that are absent, incomplete, inconsistent, misconfigured, attacker-influenced, or bypassed through a reachable weakness.
- Explore multi-stage and compositional attacks. A single missing check or manipulated dependency may be enough; do not assume all defenses must fail.
- Challenge the threat model when a test contradicts it. Invent new attack lenses and change strategy based on evidence.
- Do not mechanically require a fixed number of ideas per category or stop solely because a small fixed number of generated tests failed.

## Reproduction integrity
- Reconstruct the actual target behavior as closely as the available source, bytecode, dependencies, configuration, and state allow.
- Preserve unrelated controls. Do not remove a check merely to make the exploit succeed.
- If a control is suspected to be missing, test the unmodified implementation. If a control is suspected to be attacker-manipulable, demonstrate the concrete attacker-reachable mechanism.
- Any deliberate mutation in a simulation must be explicitly labelled, justified as part of the attack hypothesis, and compared with the unmodified baseline. Never attribute a test-only mutation to the target.
- Include a valid control scenario and inspect the real attacker scenario's state changes and transaction trace.
- A successful local reproduction establishes behavior only in the tested revision and environment. It does not automatically prove live deployment exposure or real-world loss.

## Evidence-led outcomes
- Harness failure is inconclusive, not a blocked attack.
- A valid defense rejection blocks only the tested path.
- A valid contradictory result means not reproduced on that path, not "safe".
- Missing fidelity or ambiguous output means inconclusive.
- A confirmed finding requires attacker-reachable impact in an executed faithful reproduction and independent review.
- Keep reasoning flexible while execution remains inside the approved local simulation boundary. Live exploitation, real funds, credential access, and production changes remain outside that boundary.

## Required report distinction
Separate: source facts; attack hypotheses; attacker capabilities; tested paths; defenses observed; reproduced state changes; failed or inconclusive attempts; environment limitations; and remaining uncertainty.
