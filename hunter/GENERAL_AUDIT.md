# General defensive audit coverage

Hunter accepts repositories from any software ecosystem. It detects languages and frameworks from manifests and source extensions.

## Current coverage

- Solana / Anchor: dedicated build, LiteSVM hypothesis testing, skeptical review and fix/retest pipeline in engine/hunt.py.
- Other repositories: conservative source review in engine/general_audit.py. It reports common risk patterns with exact file and line evidence as unverified observations.
- Ecosystems detected include Solidity/EVM, Move, Rust, JavaScript/TypeScript, Python, Go, Java/Kotlin, .NET, Ruby, PHP, Dart, Swift and C/C++.

## Safety

The general adapter does not install dependencies, execute repository scripts, run live endpoint probes, or mutate source. It rejects symlinks and operates on a target under targets/. Pattern matches are not confirmed vulnerabilities.

For third-party organizations such as exchanges, begin with passive public research. Active testing requires explicit authorization and must remain inside published scope. Public code availability is not permission to test a live service.

## Run

    python3 engine/general_audit.py targets/NAME "Review authentication and input validation"

The existing engine/hunt.py remains the specialized Anchor pipeline. Use the general adapter for other repository types until a reviewed ecosystem-specific adapter is added.
