FROM rust:1-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends pkg-config libssl-dev libudev-dev clang
RUN sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)" \
 && cp -rL /root/.local/share/solana/install/active_release /opt/solana \
 && chmod -R a+rwX /opt/solana
ENV PATH=/opt/solana/bin:$PATH
# Prefer dependency versions that the installed rustc can compile.
ENV CARGO_RESOLVER_INCOMPATIBLE_RUST_VERSIONS=fallback
