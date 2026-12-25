"""Hunter research tools: web discovery, page extraction and authorised repo intake.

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
from datetime import date
from pathlib import Path

from guard import BASES, find_symlinks, is_anchor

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
    web = f"{topic} official security bug bounty scope documentation API GitHub"
    calls = [(ecosystem, brave_search, web), (ecosystem, firecrawl_search, web)]
    calls += [(n, github_search, f"{topic} {known[n]}") for n in (known if ecosystem == "all" else [ecosystem])]
    for name, provider, query in calls:
        try:
            results += [dict(row, ecosystem=name) for row in provider(query, limit)]
        except RuntimeError as exc:
            errors.append(f"{name}: {exc}")
    print(json.dumps({"topic": topic, "results": results, "provider_errors": errors,
                      "note": "Passive discovery only. Public results are leads, not permission to test or proof of a vulnerability. Check official scope before active testing. The current execution adapter is limited to Solana/Anchor."}, indent=2))


def prepare(repo_url, name, basis, policy_url):
    if not re.fullmatch(r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:\.git)?", repo_url):
        raise RuntimeError("Only a direct https://github.com/OWNER/REPO URL is accepted.")
    if not name or not re.fullmatch(r"[A-Za-z0-9_-]{1,48}", name):
        raise RuntimeError("Target name must contain only letters, numbers, _ or - (max 48).")
    if basis not in BASES:
        raise RuntimeError("--basis must be owner or bounty.")
    if basis == "bounty" and not (policy_url or "").startswith("https://"):
        raise RuntimeError("A bounty target needs --policy-url with the https link to its rules.")
    print(f"You are stating that you may test {repo_url} (basis: {basis}).")
    if input(f"Type the target name ({name}) to confirm: ").strip() != name:
        raise RuntimeError("Not confirmed. Nothing was cloned.")
    targets = ROOT / "targets"
    target = targets / name
    if target.exists():
        raise RuntimeError(f"{target.relative_to(ROOT)} already exists; refusing to overwrite it.")
    targets.mkdir(exist_ok=True)
    subprocess.run(["git", "clone", "--depth", "1", repo_url, str(target)], check=True)
    links = find_symlinks(target)
    if links:
        raise RuntimeError("Cloned, but NOT authorised: the repo has symlinks: " + ", ".join(links[:5]))
    scope_path = ROOT / "scope.json"
    scope = json.loads(scope_path.read_text()) if scope_path.exists() else {"targets": []}
    rel = str(target.relative_to(ROOT))
    if any(x.get("path") == rel for x in scope.get("targets", [])):
        raise RuntimeError("Target is already listed in scope.json.")
    scope.setdefault("targets", []).append({"path": rel, "authorisation": basis, "repo": repo_url,
                                     "policy_url": policy_url, "confirmed": date.today().isoformat()})
    scope_path.write_text(json.dumps(scope, indent=2) + "\n")
    print(f"Cloned to {rel} and added to scope.json.")
    if not any(is_anchor(m) for m in target.glob("programs/*/Cargo.toml")):
        print("No Anchor program found. Hunter cannot audit this repo yet; treat it as research only.")
        return
    print("Next: docker build -t hunter-sandbox engine")
    print(f"Then: python3 engine/hunt.py {rel} \"Audit value-moving instructions and authority checks.\"")


def main():
    parser = argparse.ArgumentParser(description="Hunter web research and authorised repository intake")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("search", help="Search with Firecrawl and Brave")
    p.add_argument("query")
    p.add_argument("--limit", type=int, default=10)
    p = sub.add_parser("scrape", help="Extract a page as Markdown using Firecrawl")
    p.add_argument("url")
    p = sub.add_parser("prepare", help="Clone a repository you are authorised to test and add it to scope.json")
    p.add_argument("github_url")
    p.add_argument("--name", required=True)
    p.add_argument("--basis", choices=BASES, required=True)
    p.add_argument("--policy-url")
    p = sub.add_parser("discover", help="Find software, protocols and security research sources")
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
        prepare(args.github_url, args.name, args.basis, args.policy_url)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, subprocess.CalledProcessError, OSError, ValueError, EOFError) as exc:
        print("Hunter research error:", exc, file=sys.stderr)
        raise SystemExit(1)
