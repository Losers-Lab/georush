# Two-stage pinned Bend 2 + Lean v4.34.0 (`--verdict`) toolchain image.
# Stage 1 (`bend`): fast typecheck, proof check, and JS ESM build (`-o .mjs`).
# Stage 2 (`bend-verdict`): extends `bend` with elan + Lean v4.34.0 + prebuilt BendTT kernel.

FROM debian:bookworm-slim AS bend

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl tar gzip \
 && rm -rf /var/lib/apt/lists/*

ENV BEND_HOME=/opt/bend
ENV PATH="/opt/bend/bin:${PATH}"
ENV BEND_NO_TELEMETRY=1

# Install Bend 2 from the official installer (never Bend 1 / cargo bend-lang).
RUN curl -fsSL https://bend-lang.com/install.sh | sh \
 && bend version \
 && chmod -R a+rX /opt/bend

WORKDIR /workspace
CMD ["bend", "version"]

FROM bend AS bend-verdict

RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates build-essential \
 && rm -rf /var/lib/apt/lists/*

ENV ELAN_HOME=/opt/elan
ENV PATH="/opt/elan/bin:/opt/bend/bin:${PATH}"

# Pin exact Lean 4 version required by `bend --verdict`.
RUN curl -fsSL https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh \
    | sh -s -- -y --default-toolchain leanprover/lean4:v4.34.0 --no-modify-path \
 && lean --version

# Prebuild the BendTT kernel binary during docker build, then copy it to a
# world-readable/executable path and set ENV BENDTT so non-root CI (`--user uid:gid`)
# can invoke `bend --verdict` without recompiling Lean or touching /root/.bend.
RUN printf 'import Base\ndef id(x: U32) -> U32:\n  x\n' > /tmp/smoke.bend \
 && lean --version \
 && bend /tmp/smoke.bend --verdict \
 && BENDTT_BIN="$(find /root/.bend/bendtt -maxdepth 3 -type f -name bendtt | head -n 1)" \
 && test -n "${BENDTT_BIN}" \
 && cp "${BENDTT_BIN}" /opt/bend/bendtt \
 && chmod a+rx /opt/bend/bendtt \
 && rm -f /tmp/smoke.bend \
 && chmod -R a+rX /opt/bend /opt/elan

ENV BENDTT=/opt/bend/bendtt

WORKDIR /workspace
CMD ["bend", "version"]
