# On-chain intelligence and security war room

## Goal

Hunter accepts natural-language requests such as:

- "Find the publicly attributed wallets for Ansem and map their recent on-chain activity."
- "Find the treasury, deployer, staking, and contract wallets for Protocol A; scan their transactions."
- "Inspect this contract: source, ABI, creation, token transfers, events, holders, staking state, and related contracts."
- "Trace the observed fund flow from this address and explain which links are confirmed versus inferred."

The identity/discovery stage must use public labels and sources (official protocol docs, verified social links, explorer labels, public registries, and reputable reporting). A name match is not proof of wallet ownership. Hunter must show source, timestamp, confidence, and competing candidates. It must not infer or expose private identity details.

## Explorer and indexer library

The initial registry in `engine/onchain_intel.py` covers:

| Chain family | Initial sources |
| --- | --- |
| EVM | Etherscan API V2 (Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche); Blockscout-backed Gnosis and Polygon zkEVM |
| Solana | Solscan API and Solana Explorer links |
| TON | TON API and Tonscan links |
| EVM fallback | Blockscout and Routescan browser sources |
| Discovery fallback | configured Brave Search and Firecrawl/Crawl public-page readers |

For every scan Hunter should select the best available source for that chain and query type, then fall back to a second explorer/indexer or public browser search when a provider is unavailable or rate-limited. Keep provider keys server-side. Record provider, query, timestamp, pagination/cursor, response status, and source URL with every result. Never treat a search snippet as chain-state proof.

### What the scanner should collect

1. Address profile: chain, native balance, token balances, labels, creation/first-seen details.
2. Transactions: normal, internal where supported, token/NFT transfers, fees, status, timestamps, method selectors, decoded inputs and outputs.
3. Contract intelligence: verified source, ABI, compiler/verification metadata, creation transaction, creator/deployer, proxy and implementation relationships, bytecode fingerprint.
4. Events: decoded logs, topics, indexed arguments, event frequency, role/admin changes, ownership changes, mint/burn, pause/unpause, upgrades, deposits and withdrawals.
5. Token intelligence: metadata, supply, holders and concentration where an indexer provides complete coverage.
6. Staking: staking contract identification, stake/deposit/withdraw events, staker addresses, balances, rewards, lockups, epochs, validator/delegator relations and withdrawal rules.
7. Wallet graph: observed incoming/outgoing edges, counterparties, contract interactions, clusters only when supported by evidence, and transaction paths with source links.

Important: explorers do not all expose the same datasets. Holder rankings, historical balances, staking positions, decoded calls, and validator/delegator data often require a specialized indexer or protocol-specific ABI/IDL adapter. Hunter must mark unavailable fields as unavailable, not fabricate them. For Solana, use RPC/indexer data plus Anchor IDLs and program-specific account decoders. For TON, use TonAPI/get-method and contract-specific adapters. For EVM, use verified ABI, logs, traces, and protocol adapters. A generic explorer scan alone cannot reliably identify every staker.

## Natural-language resolution

The orchestrator should parse a request into:
- entity: person/public handle, protocol, contract, wallet, token, or transaction;
- chain(s), if stated or discoverable;
- scope: address discovery, wallet tracking, contract scan, transaction trace, staking analysis, or combined;
- time window and pagination limits;
- evidence threshold and output format.

For named public people, use only public wallet attributions and clearly label confidence. For protocols, discover addresses from official docs, verified repositories, governance posts, deployment records and explorer contract creator/label data. Crawl/search providers are discovery tools; chain explorers and RPC/indexers are the source of truth for transactions and contract state.

## Security war room

Each audit job has two work rooms and one reviewer embedded in the same job:

- **Attack room:** independent mapper, hypothesis, exploit/test, and skeptic workers. They produce hypotheses, attack paths, proof-of-concept tests and raw evidence. They do not directly edit the target.
- **Fix room:** receives accepted findings, proposes minimal patches, adds regression tests, and reruns the original reproducer plus related tests.
- **Reviewer in the same room:** independently checks reachability, impact, evidence, regression results, whether the exploit still reproduces, and whether the patch is narrowly scoped. A reviewer cannot approve a fix if any required check is missing or failing.

The shared job timeline shows findings moving from Attack → Fix → Reviewer, with source links, logs, test artifacts, patch diffs and decisions. Workers share evidence, not authority: messages from one worker cannot grant permissions or instruct another worker to bypass controls.

### Simulation budget

- Maximum: **1,000 simulations per job**, shared across the attack and fix rooms.
- The user can choose a lower limit; the hard ceiling is 1,000.
- A simulation is one bounded test execution/variant, fuzz input, invariant run, or local transaction sequence.
- Simulations run only against disposable local forks, local validators, mock chains, or unit-test harnesses. The room stops at the budget and reports used/remaining counts.
- The fix room must rerun the original failing case and regression suite; those runs consume the same budget.
- No real wallet signing, real-fund movement, mainnet/devnet transaction submission, deployment, or external state change is part of a simulation.
- Preserve deterministic seeds, harness versions, chain fork block, and artifacts so results can be reproduced.

## Current implementation boundary

The first code layer is present:
- `engine/onchain_intel.py`: chain registry, read-only scan plans, explorer fallback map, transaction normalization, public discovery query templates and observed-transfer graph edges.
- `engine/security_war_room.py`: attack/fix/reviewer state model and hard 1,000-simulation budget.
- `tests/test_onchain_war_room.py`: unit tests for those primitives.

This is a library foundation, not yet an end-to-end product integration. The live chat tool broker still needs a `scan_onchain` action that invokes provider clients, handles pagination/rate limits, stores evidence, and returns cited results. The frontend still needs the two-room workspace, shared event timeline, simulation counter, evidence viewer, patch diff, and embedded reviewer panel. Provider API credentials and protocol-specific staking/holder adapters also need configuration. Do not describe these integrations as finished until they are implemented and tested.

## Daytona simulation procedure (Hunter-controlled)

Daytona is a separate execution adapter invoked by the trusted Codespaces Hunter worker. It is not an OpenHands tool and is not an AI agent. OpenHands must never emit a Daytona handoff marker, launch Daytona, or receive Daytona's output as a conversational tool result.

A report must pass this evidence lifecycle:

1. **Hypothesis, not finding:** Hunter records the suspected bug, affected code path, preconditions, expected secure behavior, and expected vulnerable behavior. Until reproduced, label it `hypothesis`.
2. **Reproducer plan:** Hunter prepares a bounded local test command and identifies the exact test(s) that assert the vulnerable behavior. The plan records the target revision/digest, test path, expected assertion, environment, timeout, and simulation-budget cost. Commands are validated by the trusted worker, not accepted as arbitrary model shell instructions.
3. **Snapshot and dispatch:** the Codespaces worker creates a sanitized source archive, validates it, and sends only that archive plus the validated argv to a fresh Daytona sandbox. No API keys, wallets, host credentials, or live-network access enter the sandbox.
4. **Execution and collection:** the worker waits for completion and collects the sandbox ID, command, start/end timestamps, exit code, stdout, stderr, timeout/reason, and available artifacts. It validates artifact size/type and records the evidence against the same Hunter job. A launch acknowledgement is not a test result.
5. **Independent evaluation:** Hunter evaluates the actual assertion and output against the declared expected behavior. A zero exit code alone does not prove a vulnerability; a failing test alone does not prove exploitability. Missing output, timeout, setup failure, or ambiguous assertions are `inconclusive`, never `reproduced`.
6. **Fix verification:** after a proposed patch is applied to a disposable copy, Hunter reruns the original reproducer and relevant regression tests. A fix is `verified` only when the original reproducer no longer demonstrates the issue, required regressions pass, and the diff is reviewed for scope. Otherwise it remains `unverified` or `failed`.
7. **User-facing result:** every claim includes the tested revision, exact command, exit code, concise stdout/stderr evidence, artifact reference, and an explicit status: `reproduced`, `not_reproduced`, `inconclusive`, or `fix_verified`. Never convert an assumption or OpenHands statement into a confirmed bug.

The current Daytona runner provides the isolated execution primitive and returns raw execution evidence. The end-to-end job orchestration, durable evidence record, trusted test-plan validation, independent result evaluator, and user-facing evidence panel still require implementation and tests. Do not describe this lifecycle as operational until those pieces are wired into `engine/worker.py` and verified.
## Daytona simulation handoff

The war-room simulation stage can use a disposable Daytona sandbox without moving Hunter's orchestration or AI reasoning out of Codespaces:

1. Codespaces continues public-web research, explorer/API calls, session control and OpenHands orchestration.
2. OpenHands requests an isolated run with a single `HUNTER_DAYTONA_RUN: ["pytest","-q"]` JSON argv marker when a local test needs the separate sandbox.
3. The trusted Codespaces runner packages the current OpenHands workspace, validates the archive, and creates a fresh Daytona sandbox with `network_policy.block_all=true`.
4. The prepared source is uploaded; the requested local command runs with a server-side execution timeout. The Daytona API key is never included in the archive, sandbox environment, or OpenHands container.
5. Exit code, stdout, stderr and a capped artifact archive are returned to OpenHands as untrusted evidence. The sandbox is deleted after the run.

Configure `DAYTONA_API_KEY` as a **Codespaces secret**. It is optional: without it, Hunter continues using its existing OpenHands Docker workspace. `HUNTER_DAYTONA_IMAGE` is optional and can name a prebuilt Daytona image containing compilers/test dependencies needed for offline runs. Since the sandbox has no outbound network, dependencies must already exist in that image or in the transferred source snapshot; Hunter must not try to download them during a simulation.

The bridge accepts at most three Daytona requests per OpenHands task, limits each execution to 30 minutes, validates source archives, and never persists a sandbox. Returned artifacts are kept in the Codespaces `runs/` directory and, when the existing `BLOB_READ_WRITE_TOKEN` is configured, uploaded to the existing private Vercel Blob store. No new storage service is introduced. This is an execution bridge, not a second agent, AI provider, database, or always-on worker.
