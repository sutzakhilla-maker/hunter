# Daytona setup for Hunter

Hunter creates and deletes its own disposable Daytona sandboxes. **Do not manually create a persistent sandbox in the Daytona dashboard.** The trusted Codespaces worker provisions one for each local reproduction, verifies it, collects evidence, and deletes it.

## One-time Daytona account setup

1. Sign in to [Daytona](https://app.daytona.com/).
2. Ensure the organization has Linux sandboxes enabled and sufficient project quota/balance.
3. Create a project API key with permission to create, inspect, execute in, and delete sandboxes.
4. Build and publish the Hunter sandbox image from `engine/Dockerfile` to GHCR. The repository workflow publishes `ghcr.io/sutzakhilla-maker/hunter-sandbox`; use a versioned tag or immutable digest, not `:latest`.
5. Import/register that OCI image in your Daytona project (the image reference passed to `daytona.v2.create()` must be a Daytona-registered image name or `img_...` ID, not an unregistered raw GHCR URL). For example, with the Daytona v2 Python SDK: `daytona.v2.images.pull("ghcr.io/sutzakhilla-maker/hunter-sandbox:<version-tag>", name="hunter-sandbox-v1")`. If GHCR is private, configure the registry credential in Daytona first; never put registry credentials in the source archive or sandbox command.
6. Set `HUNTER_DAYTONA_IMAGE=hunter-sandbox-v1` (or the returned `img_...` ID) in Codespaces.

No pre-created sandbox is needed. The image is a reusable template; each job receives a fresh sandbox from it.

## Codespaces secrets

Set these as repository or Codespace secrets for the trusted Hunter worker:

- `DAYTONA_API_KEY`: Daytona project API key. This stays in Codespaces only.
- `HUNTER_DAYTONA_IMAGE`: the exact registered image name or `img_...` ID, preferably pinned to a version/digest.
- `BLOB_READ_WRITE_TOKEN`: optional; needed only if Daytona artifacts should be uploaded to private Vercel Blob storage.

Keep `DAYTONA_API_KEY` out of Vercel client variables, OpenHands, sandbox environment variables, source archives, logs, and Git.

## What happens during an audit

1. Hunter prepares a sanitized source archive and a bounded argument-vector command in Codespaces.
2. The trusted worker calls the Daytona v2 SDK to create a new sandbox from `HUNTER_DAYTONA_IMAGE`.
3. The worker reads back sandbox state and the applied network policy. It refuses to run if the sandbox is not started or Daytona has not confirmed `block_all=true`.
4. The worker uploads only the sanitized archive, runs the approved local test, and collects stdout, stderr, exit status and artifacts.
5. Hunter evaluates the evidence; an independent reviewer decides whether it supports reproduction.
6. The worker deletes the sandbox in a `finally` cleanup path.

Daytona is intentionally offline for this phase. Any external API research, dependency downloads or explorer crawling must happen in the trusted Codespaces phase first. Prepare dependencies in the image or source snapshot; do not weaken the sandbox firewall to make package installation work.

## First-time verification

After adding the secrets and publishing the image, run a harmless smoke test through the Hunter worker. Confirm the run record includes:

- a Daytona sandbox ID;
- `network_policy_verified=true`;
- `network_policy_status` showing the policy has been applied;
- a successful harmless command result;
- a cleanup with no `cleanup_warning`.

A configured API key alone does not prove Daytona is connected. A sandbox creation acknowledgement alone does not prove the firewall was applied or a simulation completed.
