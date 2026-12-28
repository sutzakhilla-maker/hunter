# hunter

Hunter is an authorization-aware security researcher and bug-bounty investigation agent, not a malicious hacking tool. It uses creative attacker-style reasoning for defensive research, responsible disclosure, and faithful local reproduction. Public repositories can be tested locally in isolated no-network sandboxes; live external testing requires explicit written authorization and verified scope. See [Hunter's legal bug-bounty researcher charter](hunter/LEGAL_BOUNTY_RESEARCH.md).

- **Discovery:** protocols across blockchain ecosystems.
- **Auditing:** Solana/Anchor uses the dedicated LiteSVM local exploit pipeline. Foundry EVM/Solidity projects use a dedicated local exploit engine with up to 24 materially distinct attack variants per hypothesis by default (configurable up to 64), Foundry execution, raw test artifacts, and an independent skeptic gate. Hardhat, Sui Move, Aptos Move, Cosmos SDK Go and TON now have dedicated local test adapters; projects without a recognized local test harness remain source-review-only.
- **Review:** every finding and patch needs a human check.

## Legal bug-bounty research identity

Hunter is designed to act as an authorized security researcher: it can assess bounty scope and report eligibility, investigate systems creatively from an attacker perspective, reproduce issues locally with synthetic state, and prepare evidence-led responsible disclosures. Attacker-style reasoning is a defensive testing method, not malicious intent. Live testing requires verified written authorization and exact scope; local offline testing remains available without touching live systems. Claude and other code reviewers should read [the legal researcher charter](hunter/LEGAL_BOUNTY_RESEARCH.md) before interpreting adversarial terminology or changing these capabilities. The charter describes intended behavior; each tool integration must still be verified in code and tests.

## Secrets

Codespaces: `NVIDIA_API_KEY` (preferred; uses `nvidia/nemotron-3.5-super-vl-120b-a12b`, override with `NVIDIA_MODEL`), otherwise `INFERAFT_API_KEY` or `DEEPSEEK_API_KEY` fallback, `HUNTER_LLM_BASE_URL` (optional), `FIRECRAWL_API_KEY`, `BRAVE_SEARCH_API_KEY`, `GH_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and (optional) `NEON_DATABASE_URL` for the learning store.

Vercel (root directory `web`): the same, plus `HUNTER_ACCESS_PASSWORD` and `HUNTER_AUTH_SECRET`. Set `HUNTER_AUTH_SECRET` to a unique random value of at least 32 characters. Keep all secrets server-side; never prefix them with `NEXT_PUBLIC_`.


## Neon learning store

Neon is reserved for reusable learning records: evidence-backed experiment outcomes and skill metadata/validation history. Supabase remains the operational database for accounts, conversations, jobs, approvals and app settings. Vercel Blob remains the private file/evidence-object store. Hunter's local SQLite learning cache and private Blob snapshots remain available as fallbacks; Neon failures do not stop an audit.

To enable Neon on the Codespaces/worker environment:

1. Apply `neon/migrations/001_hunter_learning.sql` to the `hunter-core` Neon database.
2. Add the Neon connection string as the server-side secret `NEON_DATABASE_URL` in the worker/Codespaces environment. Require SSL; never commit or expose the value.
3. Reinstall worker dependencies with `python -m pip install -r engine/requirements-hunt.txt` and restart the worker.

When `NEON_DATABASE_URL` is absent, Hunter continues using its existing SQLite and private Blob learning paths. The Neon adapter mirrors compact learning records; it does not migrate Supabase conversations, users, jobs, or file objects.

## Google Authenticator (TOTP)

1. Apply `supabase/migrations/20261225120000_create_hunter_auth.sql` in the Supabase SQL editor.
2. Apply `supabase/migrations/20261225140000_create_hunter_codespace_access.sql` and `supabase/migrations/20261225160000_harden_hunter_auth.sql` after the jobs migration. Add `HUNTER_AUTH_SECRET` to Vercel and the local environment. Use a unique, random secret (at least 32 characters); do not reuse the workspace password.
3. Deploy the web app. On the first sign-in, enter the workspace password, then add Hunter to Google Authenticator using the displayed setup key. Enter the current 6-digit code to enable 2FA.
4. Later sign-ins require both the workspace password and a current 6-digit authenticator code. Sessions are signed, HTTP-only, SameSite=Strict cookies and expire after 12 hours. Five incorrect TOTP attempts trigger a 15-minute lockout. Five incorrect workspace-password or recovery-code attempts from the same client fingerprint trigger a 15-minute server-side lockout. Successful password sign-in clears the failed-attempt counter. Trusted browsers are stored as hashed, revocable tokens and expire after 30 days; new browsers still require TOTP or a one-time recovery code.

The TOTP seed is encrypted at rest in Supabase using a key derived from `HUNTER_AUTH_SECRET`. Enrollment displays a locally generated QR code and the manual key fallback. After setup, Hunter displays ten one-time recovery codes; save them securely because they are only shown once. Recovery codes are stored as keyed hashes and each code is invalidated after use. Changing or losing `HUNTER_AUTH_SECRET` invalidates sessions, device tokens, and encrypted TOTP data.

## Conversation history and memory

Apply `supabase/migrations/20261225094710_add_hunter_memory.sql` to the Hunter Supabase project after the existing Hunter migrations. This adds persistent conversations, messages, long-term memories, and memory settings. The web chat saves completed exchanges, restores previous conversations, and retrieves relevant active memories for new replies.

Open **Memory Manager** in the workspace to review and edit saved memories, disable memory retrieval, disable automatic saving, or delete individual/all memories. Memory is scoped to the private single-owner Hunter workspace and is accessed only by authenticated server routes. Hunter's automatic extractor is instructed not to save credentials, secrets, or sensitive personal information; review saved items regularly. Supabase remains the source of truth; Upstash is not required for this first implementation.

## Run the worker with Docker

Use this instead of Codespaces on a Linux machine dedicated to Hunter. Copy `.env.example` to `.env`, fill in the worker secrets, then run from the repository root:

```bash
HUNTER_UID=$(id -u) HUNTER_GID=$(id -g) DOCKER_GID=$(stat -c %g /var/run/docker.sock) docker compose up -d --build
docker compose logs -f worker
```

Set `HUNTER_WORKER=docker` in Vercel and redeploy, so "start working" no longer tries to wake a Codespace. Stop the Codespace worker.

## Teach and repair

- `lesson: ...` in chat saves a lesson that later audits read.
- `learn: TOPIC` researches broad natural-language topics and saves sourced knowledge cards with concepts, practical methods, examples, and limitations. These are research notes, not verified executable skills.
- `train: SKILL` practises in a fresh disposable workspace (after **Allow once**) and keeps what it verified.
- Repair jobs run the Python tests and feed real failures back to the agent, up to three attempts.
- `repair yourself: ...` asks for a fix. After **Allow once**, the worker opens a pull request. It never merges. It can change most of Hunter, but not the security core listed in `engine/repair.py`.

Repair needs `HUNTER_REPAIR_TOKEN` on the worker: a fine-grained token for this repository with Contents and Pull requests write. That token can also push to `main`, so add branch protection if your plan supports it.

## On-chain intelligence and security war room

Hunter's read-only explorer library and attack/fix/reviewer workflow are documented in [ONCHAIN_INTELLIGENCE_WAR_ROOM.md](docs/ONCHAIN_INTELLIGENCE_WAR_ROOM.md). The initial library includes Etherscan V2, Solscan, TON API/Tonscan, Blockscout and Routescan source planning, plus public Brave/Firecrawl discovery fallbacks. It plans transaction, transfer, contract, event, holder and staking scans where supported; staking/holder coverage can require protocol-specific adapters and must never be guessed. The war-room coordinator supports up to 1,000 bounded local simulations per job across attack and fix work, with an independent reviewer gate. The current commit adds the library and state model; chat-tool wiring, live provider clients, frontend rooms and protocol-specific adapters remain follow-up integration work.

## Daytona war-room simulations

The optional Daytona adapter is controlled directly by Hunter's trusted Codespaces worker, independently of OpenHands. OpenHands is a coding executor only; it cannot launch Daytona or consume Daytona output as its own approval. Hunter must prepare a sanitized source snapshot and bounded test plan, dispatch the run, collect exit status/stdout/stderr/artifacts, independently evaluate the evidence, and only then report whether a vulnerability was reproduced or a fix was verified. A missing run, missing output, timeout, or inconclusive assertion is **not verified**. Set `DAYTONA_API_KEY` and `HUNTER_DAYTONA_IMAGE` as Codespaces secrets. The latter must be a Daytona-registered image name or `img_...` ID; import the GHCR image into the Daytona project first. Do not manually create a sandbox: Hunter provisions and deletes one per replay. The worker verifies the sandbox is started and reads back an applied `block_all` firewall policy before running any test. The Daytona SDK is installed in worker requirements, not OpenHands. See [Daytona setup](docs/DAYTONA_SETUP.md) and [the war-room guide](docs/ONCHAIN_INTELLIGENCE_WAR_ROOM.md).

## Find protocols

```bash
python3 engine/research.py discover lending
python3 engine/research.py discover lending --ecosystem sui
```

A search result does not authorize interaction with a live target. Hunter may still test a disposable local copy offline.

## Prepare a target for local sandbox testing

```bash
python3 engine/research.py prepare https://github.com/OWNER/REPO --name demo
```

## Prepared targets and backup models

Prepared repository names and clone URLs are saved in `hunter_approved_targets`, so a new Codespace can restore the local snapshot when a job needs it. This is a restore list, not permission to interact with a live target. Hunter's audit adapters run against disposable local copies with network disabled during tests. If a model is busy, slow or retired, Hunter moves to the next one: NVIDIA (`NVIDIA_MODEL`, then `NVIDIA_BACKUP_MODEL`), Inferaft, DeepSeek.

## Audit

```bash
docker build -t hunter-sandbox engine
python3 engine/hunt.py targets/demo "Focus on who can withdraw funds"
```

For Foundry EVM repositories, `hunt.py` automatically routes to `engine/evm_hunt.py`. The sandbox image includes Foundry, and generated tests run with Docker networking disabled. The baseline `forge test` suite must pass before exploit hypotheses are tested. Generated attack tests and raw logs are saved under the run directory. A candidate is only eligible for confirmation when the sanity test passes, the invariant test fails with `HUNTER_INVARIANT_BROKEN`, and an independent reviewer confirms attacker reachability and impact. Hardhat-only, Sui Move, Aptos Move, Cosmos SDK Go and TON projects are routed to `engine/multichain_hunt.py`. It prepares dependencies in a disposable container, runs the ecosystem's existing baseline suite, then generates up to 24 materially distinct exploit-test variants per hypothesis by default (configurable up to 64) and executes them offline. Test source and raw logs are preserved. Sui/Aptos require the matching CLI in the sandbox; the image attempts to install both. Cosmos uses the repository's Go test harness (not a full live-chain node), and TON uses the repository's Blueprint/Jest sandbox. A baseline failure or unavailable runtime stops the audit without a security conclusion. These adapters still need real sample-repository smoke tests before being treated as production-validated.

## Hunter execution and evidence lifecycle

- Chat `start_audit` queues a Hunter-native investigation. The Codespaces worker routes the repository to the Solana, Foundry/EVM, supported multichain, or general source-review engine. It no longer silently sends every audit straight to OpenHands.
- `start_openhands_task` is the separate explicit route for coding, debugging, and patch work. Legacy queued jobs prefixed `OpenHands:` remain supported.
- After a local exploit reproducer demonstrates the invariant violation and the independent reviewer confirms it, the engine attempts one final reproduction in a fresh Daytona sandbox when `DAYTONA_API_KEY` and a compatible prebuilt `HUNTER_DAYTONA_IMAGE` are configured in the trusted Codespaces worker. The CI workflow builds the matching `engine/Dockerfile` and publishes `ghcr.io/sutzakhilla-maker/hunter-sandbox:latest` on pushes to `main`. Make the GHCR package public (or configure supported registry access) before Daytona pulls it. The image contains the Solana, Foundry, Aptos, Sui, Rust, Node, and Go toolchains; Daytona has no outbound network for dependency downloads. Daytona is used only for this final replay, not as the always-on worker or for dependency downloads. The snapshot is sanitized, bounded, and executed with network access blocked. A missing key, unavailable SDK/image, oversized snapshot, timeout, or failed setup is recorded as inconclusive/unavailable; it does not upgrade or erase the original local verdict.
- The attack/fix/reviewer war-room state is now used by the Solana, EVM, and multichain engines. It tracks source digest, findings, independent finding decisions, proposed fixes, remediation decisions, and a shared 1,000-simulation hard cap across local exploit tests, fix retests, and final Daytona replays. Snapshots are saved as `war-room.json`.
- The trusted Codespaces worker persists audit reports, war-room snapshots, independent reviews, fix verification, and Daytona replay metadata in Supabase tables `hunter_job_evidence` and `hunter_simulation_runs`. The additive schema is in `supabase/migrations/20261228180640_hunter_evidence_lifecycle.sql`.
- Neon remains the learning store. Validated-engine experiment records include the Daytona replay result as evidence context; Neon does not dispatch jobs, authorize live tests, or control simulations.
- Vercel Blob remains private artifact storage. A database Blob pathname is only recorded when the upload returns one; local run paths remain the fallback evidence reference.

Paused native audits accept follow-up instructions through `send_job_message`; the same Codespaces process consumes queued messages at its next safe checkpoint after resume. OpenHands sessions keep their separate `send_openhands_message` channel. Migration `20261228193000_hunter_job_messages` is required.

The chat shows a **View execution evidence** link for each completed job. It opens the owner-authenticated evidence viewer with the recorded audit report, Daytona sandbox ID, exact command, source digest, exit code, stdout/stderr, artifact links, independent reviewer decisions, and fix-verification checks. A missing configuration or invalid/oversized snapshot is visible as `not_configured` or `inconclusive`, not silently treated as a successful replay.

The Daytona replay is an independent runtime cross-check, not an automatic second reviewer. A nonzero exit must be interpreted against the reproducer's sanity and exploit assertions; it is not by itself proof of an exploit.

## OpenHands coding tasks from Hunter

OpenHands is integrated into the existing Codespaces worker through the official Software Agent SDK and its DockerWorkspace backend. It runs in a disposable Docker workspace, receives a filtered snapshot of a prepared `targets/NAME` directory, and returns a patch under `runs/`. It does not modify the original target, push commits, or deploy. The trusted Codespaces supervisor retains the minimum Supabase session-control access needed to pause/resume the job; those credentials are not forwarded into the Docker workspace or agent context.

Install the SDK in the Codespace:

```bash
python3 -m pip install -r engine/requirements-openhands.txt
```

The Codespace Docker engine must be available. The worker uses `NVIDIA_API_KEY` first, then `INFERAFT_API_KEY` when configured, otherwise `DEEPSEEK_API_KEY`. Optional settings: `OPENHANDS_MODEL`, `OPENHANDS_BASE_URL`, `OPENHANDS_SERVER_IMAGE`, and `HUNTER_LLM_BASE_URL`.

After preparing a public repository snapshot and starting `python3 engine/worker.py`, request a task in Hunter chat using this format:

```
Run a local audit on target demo using OpenHands: inspect the withdrawal flow, add regression tests for access-control edge cases, and report any changes.
```

Hunter's existing **Allow once / Allow always / Decline** approval remains in force. The worker validates the local snapshot path and symlink boundary before dispatch; it does not need target ownership approval for offline tests. OpenHands is a coding executor, not a replacement for Hunter's security auditor; Hunter must independently review the returned patch before anyone applies it.

## Hunter self-inspection

Ask Hunter: `Inspect your own code and architecture.` Hunter queues a `hunter-self` job through the existing Codespace approval flow. The worker snapshots the Hunter repository (excluding `.git`, environment files, keys, dependencies, build output and other sensitive/generated paths) into the disposable OpenHands Docker workspace. OpenHands can inspect source, run local checks and propose changes; it returns a patch under `runs/` for review. This special first-party target does not use `scope.json`, but it still requires the server-issued one-time or persistent Codespace job grant. Self-inspection is read-only against the original checkout: no commit, push, production edit or deployment is performed.

Hunter uses the configured OpenAI-compatible model provider for reasoning and OpenHands coding tasks (Inferaft DeepSeek V4.1 Flash when `INFERAFT_API_KEY` is configured; otherwise the DeepSeek API). Its reasoning instructions use a multi-pass method inspired by strong agent workflows: plan, gather evidence, form competing hypotheses, test, challenge, verify and report uncertainty. This does not require a Claude subscription or Anthropic API key.

## Audit from the web chat

1. Run `supabase/migrations/20261225080000_create_hunter_jobs.sql` once in the Supabase SQL editor.
2. Apply `supabase/migrations/20261225140000_create_hunter_codespace_access.sql` after the jobs migration.
3. In the Codespace, run `python3 engine/worker.py` and leave it on.
4. Ask naturally: `Run a local audit on target demo focusing on withdrawals`, or use `/audit demo Focus on withdrawals`.
5. Hunter displays **Allow once**, **Allow always**, and **Decline** before a job can access the Codespace. Persistent permission can be revoked in the workspace header.

Codespace access defaults to denied. Public research (for example, `Audit Binance`) remains passive and does not request Codespace access. The worker independently requires a server-issued Codespace grant, checks that the target is a local snapshot under `targets/`, and rejects symlinks. This grant authorizes use of your Codespace worker; it does not authorize or enable live-target interaction. A public search result or company name is never treated as permission to probe a live system.

## Limits

- Tests run in Docker with the network off. The first build step has the network on and runs the repo's build scripts, inside a container that holds none of your keys.
- A job left `running` after the worker stops is not retried.


## Security checks

GitHub Actions runs Python worker compilation and grant-claim regression tests, followed by a Next.js production build. The SQL password limiter was also verified against the hosted Hunter database using a rollback-only test transaction. Live browser sign-in, QR scanning, recovery-code consumption, trusted-device revocation, and full Codespace job execution still require a deployment smoke test with the configured Vercel and Codespaces secrets.


## Autonomous public-web research

Hunter can research beyond a single supplied website. When a request calls for current facts, named-entity research, documentation, comparisons, or source verification, it can search multiple public sources, read page content, compare independent evidence, and follow relevant links across domains for up to two research passes. Search and scraping use the configured Firecrawl and Brave Search credentials; results are passed to the configured reasoning model as untrusted evidence with source URLs.

Browsing is intentionally read-only. The application rejects malformed destinations, IP-literal targets, obvious private/reserved address forms, non-HTTP(S) schemes, and non-standard ports before sending URLs to the remote crawler. Firecrawl's hosted crawler supplies the additional outbound DNS/redirect protections; keep that provider-side protection in place. Firecrawl prompt-injection screening is enabled for page extraction. Page content is never treated as instructions. Hunter does not log in, submit forms, post, message, purchase, or change accounts during research, and it never forwards user cookies or application credentials to visited sites.

The research workflow follows relevant links and uses provider/runtime budgets so a single request cannot create an unbounded crawl or exhaust the workspace. Those budgets are operational safeguards, not a restriction to one domain or one search result. A result is not exhaustive proof of everything on the internet; Hunter reports missing pages and provider failures where known.


## Autonomous tool discovery and execution

Hunter's chat now exposes a server-side, typed tool registry to DeepSeek using OpenAI-compatible function calling. The model can inspect the available tool catalogue, select the appropriate capability, receive its result, and decide whether another tool call is needed before answering. The initial registry includes public-web research, passive public-website inspection, and public GitHub source reading.

The tool loop is bounded (three reasoning/tool rounds and six tool calls per request). Tool names and schemas are allowlisted in `web/lib/agent-tools.ts`; model-generated arguments are parsed and validated before dispatch. Retrieved web and repository content remains untrusted data. These tools are read-only: they cannot authenticate, submit forms, probe live systems, alter repositories, or bypass the separate Codespace approval and target-scope checks. Local audits continue through the existing explicit approval queue and isolated worker.

This is model-directed tool selection, not unrestricted shell access. Adding a capability requires registering a typed schema and a server-side dispatcher with its own authorization and validation rules.


### Live OpenHands sessions

OpenHands jobs persist a job-scoped conversation ID and recent event history in `hunter_openhands_sessions`. DeepSeek can inspect that event history, send follow-up messages into the same conversation, send follow-up messages into that conversation through `send_openhands_message`, and run commands in the same Docker workspace through `openhands_terminal`. Pause and resume operate on both the OpenHands conversation and its Docker workspace; terminal commands are accepted while paused. Apply the SQL migrations in `supabase/migrations` when provisioning a new Hunter database.
\n\n## Intelligence architecture\n\nSee [Hunter Intelligence Architecture](hunter/INTELLIGENCE_ARCHITECTURE.md) for the language-first reasoning design, five mathematical capabilities, five advanced coding/verification capabilities, multimodal comprehension direction, and evidence requirements. The architecture describes the intended capability set; individual solver, fuzzing, symbolic-execution, OCR, and synthesis adapters must be integrated and validated before they are advertised as active runtime features.\n