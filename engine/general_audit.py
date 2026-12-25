"""Defensive, local-only source review for non-Anchor repositories.
No dependency installation, project scripts, network access, or source mutation.
"""
import os, re, sys, time
from pathlib import Path
from progress import report as progress

ROOT = Path(__file__).resolve().parent.parent
SKIP = {".git", "node_modules", "vendor", "target", "dist", "build", ".venv", "venv", "__pycache__"}
MANIFESTS = {
    "Rust": ["Cargo.toml"], "Solidity": ["foundry.toml", "hardhat.config.js", "hardhat.config.ts"],
    "Move": ["Move.toml"], "JavaScript/TypeScript": ["package.json", "tsconfig.json"],
    "Python": ["pyproject.toml", "requirements.txt", "Pipfile"], "Go": ["go.mod"],
    "Java/Kotlin": ["pom.xml", "build.gradle", "build.gradle.kts"], ".NET": ["*.csproj", "*.sln"],
    "Ruby": ["Gemfile"], "PHP": ["composer.json"], "Dart/Flutter": ["pubspec.yaml"],
    "Swift": ["Package.swift"], "C/C++": ["CMakeLists.txt", "Makefile"]
}
EXT = {".rs":"Rust", ".sol":"Solidity", ".move":"Move", ".py":"Python", ".go":"Go",
       ".ts":"JavaScript/TypeScript", ".js":"JavaScript/TypeScript", ".java":"Java/Kotlin",
       ".cs":".NET", ".rb":"Ruby", ".php":"PHP", ".dart":"Dart/Flutter", ".swift":"Swift",
       ".c":"C/C++", ".cpp":"C/C++"}
RULES = [
    ("HIGH", "Potential hard-coded credential", re.compile(r"""(?i)(api[_-]?key|secret|password|private[_-]?key)\s*[:=]\s*["'][A-Za-z0-9_./+=-]{12,}["']""")),
    ("HIGH", "Potential unsafe deserialization", re.compile(r"(?i)(pickle\.loads|yaml\.load\s*\(|unserialize\s*\()")),
    ("MEDIUM", "Potential command execution sink", re.compile(r"(?i)(child_process\.(exec|execSync)|os\.system\s*\(|shell\s*=\s*True)")),
    ("MEDIUM", "Potential SQL string construction", re.compile(r"""(?i)(execute|query)\s*\(\s*["'][^"']*\+""")),
    ("MEDIUM", "TLS verification disabled", re.compile(r"(?i)(verify\s*=\s*False|rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true)")),
    ("LOW", "Potential debug mode enabled", re.compile(r"(?i)(debug\s*=\s*True|DEBUG\s*=\s*true)"))
]

def source_files(root):
    for base, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP and not d.startswith(".")]
        for name in names:
            p = Path(base) / name
            if p.is_file() and p.suffix.lower() in EXT:
                yield p

def main():
    if len(sys.argv) < 2:
        raise SystemExit("Usage: python3 engine/general_audit.py targets/NAME [instruction]")
    target = (ROOT / sys.argv[1]).resolve()
    if not target.is_dir() or not target.is_relative_to((ROOT / "targets").resolve()):
        raise SystemExit("Target must be a directory under targets/.")
    if any(p.is_symlink() for p in target.rglob("*")):
        raise SystemExit("Refusing target containing symlinks.")
    files = list(source_files(target))
    folders = sorted({p.relative_to(target).parts[0] for p in files if len(p.relative_to(target).parts) > 1})
    progress("Looking through the project structure: " + (", ".join(folders[:6]) or "top level only"))
    tech = []
    for language, patterns in MANIFESTS.items():
        if any(list(target.glob(pattern)) for pattern in patterns):
            tech.append(language)
    for path in files:
        if EXT[path.suffix.lower()] not in tech:
            tech.append(EXT[path.suffix.lower()])
    if not tech:
        tech = ["Unknown / source-only"]
    findings = []
    progress(f"Scanning {len(files)} source files for risky patterns...")
    analysed = 0
    for index, path in enumerate(files, 1):
        if len(files) >= 40 and index % (len(files) // 4) == 0 and index < len(files):
            progress(f"Reading the source files: {index} of {len(files)}...")
        try:
            if path.stat().st_size > 1000000:
                continue
            lines = path.read_text(errors="ignore").splitlines()
        except OSError:
            continue
        analysed += 1
        for number, line in enumerate(lines, 1):
            for severity, title, pattern in RULES:
                if pattern.search(line):
                    findings.append((severity, title, str(path.relative_to(target)), number, line.strip()[:240]))
                    break
            if len(findings) >= 300:
                break
        if len(findings) >= 300:
            break
    progress(f"Checking the results: {len(findings)} unverified observation(s) in {analysed} files.")
    report = ["# Hunter defensive source review", "Target: " + target.name,
              "Instruction: " + " ".join(sys.argv[2:]), "Detected technologies: " + ", ".join(tech), "",
              "Pattern matches are unverified observations, not confirmed vulnerabilities."]
    for severity, title, filename, line_no, evidence in findings:
        report += ["", "## " + severity + ": " + title,
                   "Location: " + filename + ":" + str(line_no), "Evidence: " + evidence]
    if not findings:
        report.append("No heuristic matches. This does not establish that the code is secure.")
    report += ["", "## Execution limits",
               "No dependencies were installed. No repository scripts, builds, tests, live endpoints, or active probes were executed. Source was not modified."]
    out = ROOT / "runs" / (time.strftime("%Y%m%d-%H%M%S") + "-general-" + target.name)
    out.mkdir(parents=True, exist_ok=True)
    (out / "report.md").write_text("\n".join(report) + "\n")
    progress("Source review complete. No tests or dependency installs were run.")
    print("Detected: " + ", ".join(tech))
    print("Heuristic observations: " + str(len(findings)))
    print("Report: " + str((out / "report.md").relative_to(ROOT)))

if __name__ == "__main__":
    main()
