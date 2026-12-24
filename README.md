# hunter

Local, offline bug hunting agent for Anchor programs you own or are authorised to test.

## Setup

Build the isolated execution image:

```bash
docker build -t hunter-sandbox engine
```

Set `DEEPSEEK_API_KEY` in the Codespace environment before starting a hunt. The key is used by the host process and is never passed into Docker.\n\n## Web research and repository discovery\n\nHunter now includes `engine/research.py` (Python standard library only):\n\n- `FIRECRAWL_API_KEY` enables web search and page extraction.\n- `BRAVE_SEARCH_API_KEY` enables independent web search.\n- `GITHUB_TOKEN` enables authenticated GitHub repository search (optional; public search can work without it, subject to GitHub rate limits).\n- Set the Firecrawl and Brave keys to combine web results; GitHub repository search is included when available.\n\nAdd `FIRECRAWL_API_KEY`, `BRAVE_SEARCH_API_KEY`, and optionally `GITHUB_TOKEN` as Codespaces secrets (Settings → Secrets and variables → Codespaces). Never put API keys in source files or browser-side code.\n\nSearch for protocol repositories and documentation:\n\n```bash\npython3 engine/research.py search \"Solana DeFi protocol GitHub Anchor program\" --limit 10\n```\n\nExtract a page into Markdown for review:\n\n```bash\npython3 engine/research.py scrape https://example.org/docs\n```\n\nAfter you verify that a repository is in scope and you are authorised to test it, prepare a local target (this clones the repo and adds its path to `scope.json`):\n\n```bash\npython3 engine/research.py prepare https://github.com/OWNER/REPO --name target-name\ndocker build -t hunter-sandbox engine\npython3 engine/hunt.py targets/target-name \"Audit value-moving instructions and authority checks.\"\n```\n\nSearch and scraping are reconnaissance only. They do not prove vulnerabilities. Review the target's policy and authorisation before cloning or testing; Hunter's local audit runner remains limited to its supported Solana/Anchor workflow and local sandbox tests. Repository content and web pages are untrusted data.\n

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
