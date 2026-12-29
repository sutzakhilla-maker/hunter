"""Hunter research tools: web discovery, page extraction and disposable public-repository intake.

Keys are read only from the process environment. Search results and scraped pages
are untrusted research data; they are never executed.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import approvals
from guard import find_symlinks, is_anchor

ROOT = Path(__file__).resolve().parent.parent
TIMEOUT = 45


def request_json(url, *, method="GET", headers=None, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:1200]
        raise RuntimeError(f"API returned HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Network request failed: {exc.reason}") from exc


def brave_search(query, limit):
    key = os.getenv("BRAVE_SEARCH_API_KEY")
    if not key:
        return []
    url = "https://api.search.brave.com/res/v1/web/search?" + urllib.parse.urlencode(
        {"q": query, "count": min(max(limit, 1), 20), "safesearch": "moderate"}
    )
    data = request_json(url, headers={"Accept": "application/json", "X-Subscription-Token": key})
    rows = data.get("web", {}).get("results", [])
    return [{"provider": "brave", "title": x.get("title", ""), "url": x.get("url", ""),
             "description": x.get("description", "")} for x in rows]


def firecrawl_search(query, limit):
    key = os.getenv("FIRECRAWL_API_KEY")
    if not key:
        return []
    data = request_json("https://api.firecrawl.dev/v2/search", method="POST",
                        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                        payload={"query": query, "limit": min(max(limit, 1), 20)})
    rows = data.get("data", {}).get("web", [])
    out = []
    for x in rows:
        out.append({"provider": "firecrawl", "title": x.get("title", ""),
                    "url": x.get("url", ""), "description": x.get("description", "")})
    return out


def github_search(query, limit):
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    token = os.getenv("GH_TOKEN") or os.getenv("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = "Bearer " + token
    url = "https://api.github.com/search/repositories?" + urllib.parse.urlencode(
        {"q": query, "sort": "stars", "order": "desc", "per_page": min(max(limit, 1), 20)}
    )
    data = request_json(url, headers=headers)
    return [{"provider": "github", "title": x.get("full_name", ""),
             "url": x.get("html_url", ""), "description": x.get("description") or "",
             "stars": x.get("stargazers_count", 0), "language": x.get("language")}
            for x in data.get("items", [])]


def scrape(url):
    key = os.getenv("FIRECRAWL_API_KEY")
    if not key:
        raise RuntimeError("Set FIRECRAWL_API_KEY to use Firecrawl scrape.")
    data = request_json("https://api.firecrawl.dev/v2/scrape", method="POST",
                        headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                        payload={"url": url, "formats": ["markdown"], "onlyMainContent": True})
    page = data.get("data", data)
    print(page.get("markdown") or page.get("content") or json.dumps(page, indent=2))


def search(query, limit):
    results, errors = [], []
    for provider in (firecrawl_search, brave_search, github_search):
        try:
            results.extend(provider(query, limit))
        except RuntimeError as exc:
            errors.append(str(exc))
    # De-duplicate by URL while preserving provider provenance.
    seen, unique = set(), []
    for row in results:
        url = row.get("url", "")
        if url and url not in seen:
            seen.add(url)
            unique.append(row)
    print(json.dumps({"query": query, "results": unique, "provider_errors": errors}, indent=2))
    if not unique and errors:
        raise RuntimeError("No search results. " + " | ".join(errors))


def discover(topic, ecosystem, limit):
    """Search protocols on one ecosystem or all of them. Discovery only, never authorisation."""
    known = json.loads((ROOT / "web" / "lib" / "ecosystems.json").read_text())
    if ecosystem != "all" and ecosystem not in known:
        raise RuntimeError("Unknown ecosystem. Use all or one of: " + ", ".join(known))
    results, errors = [], []
    web = f"{topic} {'blockchain' if ecosystem == 'all' else known[ecosystem]} protocol bug bounty"
    calls = [(ecosystem, brave_search, web), (ecosystem, firecrawl_search, web)]
    calls += [(n, github_search, f"{topic} {known[n]}") for n in (known if ecosystem == "all" else [ecosystem])]
    for name, provider, query in calls:
        try:
            results += [dict(row, ecosystem=name) for row in provider(query, limit)]
        except RuntimeError as exc:
            errors.append(f"{name}: {exc}")
    print(json.dumps({"topic": topic, "results": results, "provider_errors": errors,
                      "note": "Public repositories can be cloned into disposable local snapshots. Supported ecosystems run local tests offline; no live target testing is implied."}, indent=2))


def prepare(repo_url, name):
    if not re.fullmatch(r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?", repo_url):
        raise RuntimeError("Only a direct https://github.com/OWNER/REPO URL is accepted.")
    if not name or not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", name):
        raise RuntimeError("Target name must contain only letters, numbers, _ or - (max 48).")
    # Public source intake is read-only. It must not require a live-target
    # authorization prompt, and it must never execute repository code.
    targets = ROOT / "targets"
    target = targets / name
    staging = targets / (name + ".staging")
    if target.exists() or staging.exists():
        raise RuntimeError(f"targets/{name} already exists or is being prepared; refusing to overwrite it.")
    targets.mkdir(exist_ok=True)
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_LFS_SKIP_SMUDGE": "1", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": os.devnull}
    try:
        subprocess.run(
            ["git", "-c", "core.hooksPath=/dev/null", "clone", "--depth", "1",
             "--filter=blob:limit=2m", "--no-recurse-submodules", repo_url, str(staging)],
            check=True, timeout=600, env=env, capture_output=True, text=True,
        )
        links = find_symlinks(staging)
        if links:
            raise RuntimeError("Refusing the cloned repository because it contains symlinks: " + ", ".join(links[:5]))
        files_seen = 0
        bytes_seen = 0
        for base, dirs, filenames in os.walk(staging):
            dirs[:] = [d for d in dirs if d != ".git"]
            for filename in filenames:
                path = Path(base) / filename
                if path.is_symlink():
                    raise RuntimeError("Refusing a repository containing symlinked files.")
                files_seen += 1
                bytes_seen += path.stat().st_size
                if files_seen > 20000 or bytes_seen > 250 * 1024 * 1024:
                    raise RuntimeError("Repository exceeds Hunter's passive intake limits (20,000 files / 250 MB).")
        # Atomic promotion prevents the worker from seeing a half-cloned tree.
        os.replace(staging, target)
    except Exception:
        if staging.exists():
            import shutil
            shutil.rmtree(staging, ignore_errors=True)
        raise
    revision = subprocess.run(["git", "-C", str(target), "rev-parse", "HEAD"],
                              check=True, capture_output=True, text=True, timeout=30).stdout.strip()
    rel = str(target.relative_to(ROOT))
    print(f"Cloned {repo_url} at commit {revision} into {rel}. Source review only; no repository code was executed and no live-target access was granted.")
    try:
        approvals.remember(name, repo_url)
    except (OSError, ValueError) as exc:
        print("Could not save the prepared target for other Codespaces:", exc)
    if not any(is_anchor(m) for m in target.glob("programs/*/Cargo.toml")):
        from multichain_hunt import detect
        ecosystem = "EVM/Foundry" if (target / "foundry.toml").is_file() else detect(target)
        if ecosystem:
            print(f"{ecosystem} project detected. Hunter will route it to its local exploit-test adapter.")
        else:
            print("No local execution adapter detected. This target currently receives source-only review.")
    print("Next: docker build -t hunter-sandbox engine")
    print(f"Then: python3 engine/hunt.py {rel} \"Audit value-moving instructions and authority checks.\"")


def main():
    parser = argparse.ArgumentParser(description="Hunter web research and disposable repository intake")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("search", help="Search with Firecrawl and Brave")
    p.add_argument("query")
    p.add_argument("--limit", type=int, default=10)
    p = sub.add_parser("scrape", help="Extract a page as Markdown using Firecrawl")
    p.add_argument("url")
    p = sub.add_parser("prepare", help="Fetch a public repository into a disposable local source-review workspace")
    p.add_argument("github_url")
    p.add_argument("--name", required=True)
    p = sub.add_parser("discover", help="Find protocols across blockchain ecosystems")
    p.add_argument("topic")
    p.add_argument("--ecosystem", default="all")
    p.add_argument("--limit", type=int, default=3)
    args = parser.parse_args()
    if args.command == "discover":
        discover(args.topic, args.ecosystem, args.limit)
    elif args.command == "search":
        search(args.query, args.limit)
    elif args.command == "scrape":
        scrape(args.url)
    else:
        prepare(args.github_url, args.name)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, subprocess.CalledProcessError, OSError, ValueError, EOFError) as exc:
        print("Hunter research error:", exc, file=sys.stderr)
        raise SystemExit(1)
