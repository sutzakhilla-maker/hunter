FROM rust:1-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev libudev-dev clang curl git ca-certificates nodejs npm golang-go python3 python3-pip
RUN sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)" \
 && cp -rL /root/.local/share/solana/install/active_release /opt/solana \
 && chmod -R a+rwX /opt/solana
RUN curl -L https://foundry.paradigm.xyz | bash \
 && FOUNDRY_DIR=/opt/foundry /root/.foundry/bin/foundryup \
 && chmod -R a+rx /opt/foundry
# Aptos CLI installer (Sui CLI is installed from the official MystenLabs release manager).
RUN curl -fsSL https://aptos.dev/scripts/install_cli.py | python3
# Use the official Sui release binary instead of compiling the full Sui workspace
# with cargo. The testnet channel keeps the CLI compatible with Sui Testnet.
RUN SUIUP_INSTALL_DIR=/usr/local/bin sh -c "$(curl -fsSL https://raw.githubusercontent.com/Mystenlabs/suiup/main/install.sh)" \
 && SUIUP_DEFAULT_BIN_DIR=/usr/local/bin suiup install sui@testnet \
 && sui --version
ENV FOUNDRY_DIR=/opt/foundry
ENV PATH=/opt/solana/bin:/opt/foundry/bin:/usr/local/bin:/root/.cargo/bin:/root/.local/bin:$PATH
ENV CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback
