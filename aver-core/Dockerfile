# syntax=docker/dockerfile:1
FROM node:22-slim AS aver-builder

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential \
      clang \
      cmake \
      pkg-config \
      libssl-dev \
      ca-certificates \
      curl \
      git \
 && rm -rf /var/lib/apt/lists/*

ENV RUSTUP_HOME=/usr/local/rustup
ENV CARGO_HOME=/usr/local/cargo
ENV PATH="/usr/local/cargo/bin:${PATH}"

RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
      | sh -s -- -y --profile minimal --default-toolchain stable --no-modify-path \
 && rustc --version \
 && cargo --version

# Pin exact crates.io releases for reproducible builds and proof-manifest tracking.
RUN cargo install aver-lang --version 0.40.0 --features wasm \
 && cargo install aver-cert --version 0.1.9

FROM node:22-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      git \
      xz-utils \
      zstd \
      bzip2 \
 && rm -rf /var/lib/apt/lists/*

COPY --from=aver-builder /usr/local/cargo/bin/aver /usr/local/bin/aver
COPY --from=aver-builder /usr/local/cargo/bin/aver-cert /usr/local/bin/aver-cert

ENV ELAN_HOME=/usr/local/elan
ENV PATH="/usr/local/elan/bin:${PATH}"

RUN curl https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -sSf \
      | sh -s -- -y --no-modify-path --default-toolchain leanprover/lean4:v4.35.0 \
 && elan toolchain list \
 && chmod -R a+rX /usr/local/elan \
 && mkdir -p /var/cache/aver-cert/prelude /var/cache/aver-cert/data \
 && chmod -R 0777 /var/cache/aver-cert \
 && aver --version \
 && aver-cert --version \
 && lean --version

WORKDIR /app
