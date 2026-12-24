# 1. Map (before hunting)
For each instruction record: who can call it, signers, accounts (owner, seeds, mutability), state changed, value moved, CPIs made.

# 2. Invariants
Write what must ALWAYS be true, for example:
- vault balance >= total owed to users
- shares issued match value deposited
- only the authority changes config
- a claim succeeds at most once
Every bug is a path that breaks one of these.

# 3. Hypothesis format
INVARIANT: ...
PATH: ordered instructions and account choices
WHY IT MIGHT WORK: file:line
FIX: ...
TEST: setup, action, assertion
Rank by (damage x likelihood) / effort to test.

# 4. Prove
Show the normal path passing first, so a failure is not a broken setup. Then run the test for the hypothesis.

# 5. Fix
Patch the root cause. The test must now fail to break the invariant, and existing tests must pass. Then search the codebase for the same pattern elsewhere.
