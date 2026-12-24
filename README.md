# hunter

Local, offline bug hunting agent for Anchor programs you own or are authorised to test.

## Setup

Build the isolated execution image:

```bash
docker build -t hunter-sandbox engine
```

Set `DEEPSEEK_API_KEY` in the Codespace environment before starting a hunt. The key is used by the host process and is never passed into Docker.

## Optional Supabase run history

Hunter can save completed run metadata and its Markdown report to the private Supabase project.

Add these as **Codespaces repository secrets** (Settings → Secrets and variables → Codespaces), scoped to `hunter`:

- `SUPABASE_URL` = `https://vlapscnrmatafwfvyetp.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY` = the project's service_role key from Supabase → Project Settings → API Keys.
- `DEEPSEEK_API_KEY` = your DeepSeek API key.

Keep the service-role key only in the Codespaces secret store. Never commit it or expose it in browser/client code. The database table has RLS enabled and denies `anon` and `authenticated`; only the service role can write.

Only run metadata and the Markdown report are uploaded. Target source, wallet/key material, Docker logs, generated tests and patch files stay local. If Supabase variables are missing or the API is unavailable, the hunt still completes and the local report is retained.

## Run

Add only a repository you own or are explicitly authorised to test to `scope.json`, then:

```bash
git clone YOUR_REPO_URL targets/demo
cp hunter/scope.example.json scope.json
python3 engine/hunt.py targets/demo "Focus on who can withdraw funds"
cat runs/*/report.md
```

Hunter runs test transactions only in local LiteSVM. It does not send transactions to devnet or mainnet. Review every generated patch before applying it.
