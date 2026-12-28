FROM rust:1-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev libudev-dev clang curl git ca-certificates nodejs npm golang-go python3 python3-pip
RUN sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)" \
 && cp -rL /root/.local/share/solana/install/active_release /opt/solana \
 && chmod -R a+rwX /opt/solana
RUN curl -L https://foundry.paradigm.xyz | bash \
 && FOUNDRY_DIR=/opt/foundry /root/.foundry/bin/foundryup \
 && chmod -R a+rx /opt/foundry
# Aptos CLI installer (Sui CLI is installed from the official MystenLabs source).
RUN curl -fsSL https://aptos.dev/scripts/install_cli.py | python3
RUN cargo install --locked --git https://github.com/MystenLabs/sui.git --branch testnet sui
ENV FOUNDRY_DIR=/opt/foundry
ENV PATH=/opt/solana/bin:/opt/foundry/bin:/root/.cargo/bin:/root/.local/bin:$PATH
ENV CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback
