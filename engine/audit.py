"""General-purpose, read-only source audit for non-Anchor software."""
from __future__ import annotations
import re
from pathlib import Path

SKIP_DIRS = {".git", "node_modules", "vendor", "target", "dist", "build", ".next", ".venv", "venv"}
MAX_FILE = 1_000_000
MAX_FILES = 5000
PATTERNS = [
    ("Possible hard-coded credential", "high", re.compile(r"""(?i)(?:api[_-]?key|secret|password|private[_-]?key|access[_-]?token)\s*[:=]\s*["'][^"'\n]{8,}["']""")),
    ("TLS certificate verification disabled", "high", re.compile(r"(?i)(?:verify\s*=\s*False|rejectUnauthorized\s*:\s*false|danger_accept_invalid_certs\s*:\s*true)")),
    ("Potential command injection sink", "high", re.compile(r"(?i)(?:child_process\.(?:exec|execSync)|os\.system\s*\(|shell\s*=\s*True)")),
    ("Potential unsafe deserialization", "high", re.compile(r"(?i)(?:pickle\.loads?\s*\(|yaml\.load\s*\(|unserialize\s*\()")),
    ("Potential SQL string interpolation", "medium", re.compile(r"(?i)(?:execute|query)\s*\(\s*(?:f[\"']|[\"'][^\"']*\+|[^ ]*\$\{)")),
    ("Potential weak randomness", "medium", re.compile(r"(?i)(?:Math\.random\s*\(|random\.(?:random|randint)\s*\()")),
    ("Potential permissive CORS", "medium", re.compile(r"(?i)(?:Access-Control-Allow-Origin.{0,20}\*|cors\s*\(\s*\{[^}]*origin\s*:\s*[\"']\*[\"'])")),
    ("Potential disabled authentication or authorization", "medium", re.compile(r"(?i)(?:auth(?:entication|orization)?\s*[:=]\s*false|skipAuth\s*[:=]\s*true|allow_anonymous\s*[:=]\s*true)")),
]
MANIFESTS = {
    "package.json":"JavaScript/TypeScript (Node.js)", "pnpm-lock.yaml":"JavaScript/TypeScript (pnpm)",
    "yarn.lock":"JavaScript/TypeScript (Yarn)", "Cargo.toml":"Rust", "go.mod":"Go",
    "pyproject.toml":"Python", "requirements.txt":"Python", "Pipfile":"Python",
    "pom.xml":"Java (Maven)", "build.gradle":"Java/Kotlin (Gradle)", "build.gradle.kts":"Kotlin/Gradle",
    "Gemfile":"Ruby", "composer.json":"PHP", "mix.exs":"Elixir", "Dockerfile":"Docker/container configuration",
    "foundry.toml":"Solidity (Foundry)", "hardhat.config.js":"Solidity (Hardhat)",
    "hardhat.config.ts":"Solidity (Hardhat)", "Move.toml":"Move", "Anchor.toml":"Solana Anchor",
}
EXT_LANG = {".sol":"Solidity",".move":"Move",".rs":"Rust",".ts":"TypeScript",".tsx":"TypeScript/React",
".js":"JavaScript",".jsx":"JavaScript/React",".py":"Python",".go":"Go",".java":"Java",".kt":"Kotlin",
".rb":"Ruby",".php":"PHP",".cs":"C#",".swift":"Swift",".dart":"Dart",".c":"C",".h":"C/C++ header",
".cpp":"C++",".scala":"Scala",".ex":"Elixir",".exs":"Elixir",".vy":"Vyper",".cairo":"Cairo",
".sql":"SQL",".tf":"Terraform",".yaml":"YAML",".yml":"YAML",".json":"JSON/config",".sh":"Shell"}

def inventory(root):
    stacks, files = set(), []
    for path in root.rglob("*"):
        if any(part in SKIP_DIRS for part in path.parts) or path.is_symlink() or not path.is_file():
            continue
        if path.name in MANIFESTS: stacks.add(MANIFESTS[path.name])
        if path.suffix in EXT_LANG: stacks.add(EXT_LANG[path.suffix])
        try:
            if len(files) < MAX_FILES and path.stat().st_size <= MAX_FILE: files.append(path)
        except OSError:
            continue
    return sorted(stacks), files

def main():
    import argparse
    parser = argparse.ArgumentParser(description="Read-only general software security audit")
    parser.add_argument("target")
    parser.add_argument("instruction", nargs="?", default="Review the codebase for security issues.")
    args = parser.parse_args()
    root = Path(args.target).resolve()
    if not root.is_dir(): raise SystemExit("Target directory does not exist.")
    stacks, files = inventory(root)
    report = [f"# Hunter static assessment: {root.name}", "", f"Request: {args.instruction}",
      f"Detected technologies: {', '.join(stacks) if stacks else 'Unknown'}",
      f"Files reviewed: {len(files)} (max {MAX_FILES}; files larger than {MAX_FILE} bytes skipped)", "",
      "> Read-only pattern triage. Matches are leads, not confirmed vulnerabilities. No dependencies were installed and no repository code was executed.", "",
      "## Findings to investigate"]
    leads = []
    for path in files:
        try: lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError: continue
        for number, line in enumerate(lines, 1):
            for title, severity, pattern in PATTERNS:
                if pattern.search(line):
                    leads.append((title, severity, path.relative_to(root), number, line.strip()[:240]))
                    if len(leads) >= 250: break
            if len(leads) >= 250: break
        if len(leads) >= 250: break
    if not leads:
        report.append("No built-in pattern matches. This does not establish that the code is secure.")
    for i, (title, severity, path, number, evidence) in enumerate(leads, 1):
        report += [f"### {i}. {title}", f"- Triage severity: {severity} (unverified)",
          f"- Location: {path}:{number}", f"- Evidence: {evidence}",
          "- Status: Needs manual review and context-specific reproduction.", ""]
    report += ["## Coverage limitations", "- No dependency installation, build, test, runtime probing or network requests were performed.",
      "- Framework-specific semantic analysis is not yet available for every detected language.",
      "- Review authentication, authorization, input validation, cryptography, business logic and dependency advisories.",
      "- Confirm authorization and bounty scope before active testing."]
    print("\n".join(report))

if __name__ == "__main__": main()
