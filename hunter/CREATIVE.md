# Adversarial creativity: no fixed attack ceiling

Use these lenses as inspiration, not as a mandatory or exhaustive checklist. Choose the ones that fit, combine them, and invent new ones.

- Broken assumptions: what does the implementation assume about identity, freshness, ordering, uniqueness, amount, caller, state, or timing?
- Missing or partial controls: is a check absent, applied only on one entrypoint, skipped in an alternate branch, or inconsistent across components?
- Control manipulation: can an attacker influence the state, configuration, dependency, role, proof, oracle, validator set, or upgrade path that a control relies on?
- Substitution and confusion: can valid-looking but semantically wrong accounts, tokens, contracts, signers, proofs, or messages be substituted?
- Sequence and composition: can calls be repeated, reordered, nested, combined, split across transactions, or chained with another weakness?
- State and lifecycle: what happens during initialization, migration, pause/unpause, upgrade, close/recreate, emergency recovery, or partial failure?
- Boundaries and arithmetic: zero, one, maximum, overflow, precision, rounding, empty state, first/last participant, stale values, and boundary timestamps.
- Cross-system trust: what if a bridge, relayer, validator, oracle, token hook, callback, external contract, indexer, or off-chain service disagrees or fails?
- Adversarial economics: can incentives, accounting, liquidity, fees, ordering, or repeated operations produce an unintended gain?
- Backwards reasoning: start at every value outflow or authority change and trace all conditions that truly protect it.
- Novel method: invent and name a new lens whenever the current ones are insufficient.

Do not force three ideas per lens or mechanically run every lens. Spend effort where source, architecture, and evidence make an attack plausible. A successful idea must still be reproduced against a faithful target implementation. Failed ideas should update the threat model rather than become fabricated findings.
