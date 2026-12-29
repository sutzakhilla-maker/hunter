"""Test-library versions that compile with a target's Anchor release."""
import re

# Each pair was compiled and run against a project on that Anchor release.
PINS = {
    "0.30": {"litesvm": "=0.1.0", "solana-sdk": "~1.18"},
    "0.31": {"litesvm": "=0.6.1", "solana-sdk": "~2.2"},
}


def anchor_series(manifest, workspace):
    """Return the crate's Anchor release as "0.31", or "" if it cannot be told."""
    dep = manifest.get("dependencies", {}).get("anchor-lang")
    if isinstance(dep, dict) and dep.get("workspace") is True:
        dep = workspace.get("workspace", {}).get("dependencies", {}).get("anchor-lang")
    if isinstance(dep, dict):
        dep = dep.get("version")
    match = re.match(r"\s*[=^~]?\s*(\d+\.\d+)", dep if isinstance(dep, str) else "")
    return match.group(1) if match else ""


def missing_dev_deps(manifest, workspace):
    """Arguments for `cargo add --dev`. The target's own versions are left alone."""
    have = manifest.get("dev-dependencies", {})
    pins = PINS.get(anchor_series(manifest, workspace), {})
    return [f"{name}@{pins[name]}" if name in pins else name
            for name in ("litesvm", "solana-sdk") if name not in have]
