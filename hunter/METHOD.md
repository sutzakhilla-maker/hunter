# Adaptive adversarial investigation

This is a reasoning framework, not a mandatory sequence or a closed checklist. Choose and combine methods based on the system and evidence.

## Understand the real system
Map assets, value flows, authorities, trust boundaries, external dependencies, state transitions, upgrade/configuration paths, and all reachable entrypoints. Read implementation and tests; compare them with specifications and deployment assumptions. Follow calls across contracts and off-chain components where relevant.

## Build and challenge a threat model
Ask what an attacker can actually control: callers, accounts, signers, roles, inputs, timing, ordering, callbacks, dependencies, configuration changes, compromised components, and prior state. Do not assume documented controls are present or correctly enforced. Look for missing checks, inconsistent checks, alternate paths, stale state, unsafe defaults, misconfiguration, and combinations of individually small weaknesses.

## Generate attack hypotheses
Invent multiple independent paths. Explore substitutions, sequencing, repetition, cross-function composition, transaction boundaries, timing, boundary values, arithmetic, callbacks/hooks, dependency behavior, role confusion, initialization, upgrades, and unexpected state transitions. Add new methods when existing ideas run dry. Known vulnerability lists are prompts, not limits.

For each hypothesis, state:
- the attacker's starting capability and prerequisites;
- the exact path and state transitions;
- which controls are expected to stop it and whether those controls actually execute;
- the suspected weakness and why the attacker can reach it;
- the expected secure and vulnerable outcomes;
- what observation would disprove the hypothesis.

## Reproduce faithfully
Use the target's actual source or bytecode, relevant dependencies, meaningful configuration, and representative initial state whenever available. Preserve protections that are not part of the hypothesized attack. Do not remove a control merely to make a test pass.

If the hypothesis is that a control is absent, test the actual path where it should apply. If the hypothesis is that an attacker can alter or bypass a control, model the attacker's concrete route to that change. Any deliberate test-only mutation must be documented, justified by a reachable attacker action, and compared against an unmodified baseline. Never describe a test-created weakness as a property of the original target.

Include both:
- a control scenario demonstrating that the harness and normal behavior work, including a representative invalid action that should be rejected where applicable;
- the exploit scenario that exercises the suspected attacker path and measures the relevant state or value movement.

Do not treat a test that only asserts a desired outcome, omits relevant protections, uses privileged attacker impersonation, or replaces target behavior with a permissive mock as proof.

## Learn from outcomes
A failed compile/setup is a harness failure, not a blocked attack. A valid run where a defense rejects the attack is evidence about that path, not proof that every path is safe. Inspect the deciding code and execution trace, then generate materially different hypotheses where warranted. If a representative test contradicts the hypothesis, report not reproduced; do not force success. If fidelity or evidence is inadequate, report inconclusive.

## Fix and retest
Propose a scoped fix only after establishing root cause. Apply it to a disposable copy, rerun the original reproducer unchanged, and run relevant regression tests. A fix is verified only when the original attack no longer succeeds, expected defenses work, regressions pass, and an independent review accepts the evidence.

## Report
Separate source observations, hypotheses, executed tests, reproduced behavior, assumptions, and unknowns. Include exact revision, environment, commands, test identifiers, exit codes, logs, state/balance changes, and artifact references. Never invent test execution or impact.
