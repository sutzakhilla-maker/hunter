# Thinking outside the checklist
Run every lens on every value-moving instruction. Produce at least 3 ideas per lens before judging any.

1. Broken assumption: what did the developer silently believe? (account is fresh, amount > 0, called once, same mint)
2. Substitution: replace each account with another of the right type but wrong meaning.
3. Sequence: repeat, skip, reorder, or combine instructions in one transaction. Close then recreate.
4. Extremes: 0, 1, max, rounding direction, first depositor, last withdrawer, empty pool.
5. Time: before start, at the exact boundary, after end, stale price.
6. Composition: what if another program calls this, or a token has transfer fees or hooks?
7. Disagreement: where do two instructions calculate the same thing differently?
8. Backwards: start at each place funds leave and ask what conditions really guard it.
9. Chaining: can two harmless quirks together break an invariant?
10. Analogy: take a past bug from another protocol and ask what its equivalent is here.

# New methods
When the lenses run dry, invent one. Name it, state what it looks for, try it. If it finds a confirmed bug or rules out a risk, save it to lessons. Novel ideas still need the same proof.
