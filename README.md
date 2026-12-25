# hunter

Bug hunting assistant for programs you own or are authorised to test.

- **Discovery:** protocols across blockchain ecosystems.
- **Auditing:** Solana/Anchor only. No other ecosystem is auditable yet.
- **Review:** every finding and patch needs a human check.

## Secrets

Codespaces: `DEEPSEEK_API_KEY`, `FIRECRAWL_API_KEY`, `BRAVE_SEARCH_API_KEY`, `GH_TOKEN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.

Vercel (root directory `web`): the same, plus `HUNTER_ACCESS_PASSWORD`. Server-side only; never prefix them with `NEXT_PUBLIC_`.

## Find protocols

```bash
python3 engine/research.py discover lending
python3 engine/research.py discover lending --ecosystem sui
```

A search result is not permission to test it.

## Authorise a target

```bash
python3 engine/research.py prepare https://github.com/OWNER/REPO --name demo --basis owner
# bounty: --basis bounty --policy-url https://link-to-the-rules
```

## Audit

```bash
docker build -t hunter-sandbox engine
python3 engine/hunt.py targets/demo "Focus on who can withdraw funds"
```

## Audit from the web chat

1. Run `supabase/migrations/20261225080000_create_hunter_jobs.sql` once in the Supabase SQL editor.
2. In the Codespace, run `python3 engine/worker.py` and leave it on.
3. In the chat: `/audit demo Focus on withdrawals`, then `/jobs` and `/report <id>`.

The web page can queue audits but cannot add or authorise targets.

## Limits

- Tests run in Docker with the network off. The first build step has the network on and runs the repo's build scripts, inside a container that holds none of your keys.
- A job left `running` after the worker stops is not retried.
