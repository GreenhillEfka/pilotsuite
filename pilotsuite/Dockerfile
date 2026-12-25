FROM ollama/ollama@sha256:6697852aa235e8fb4e1e77cfab9bbf70d51d3760cb0d266e9fb43cf2b8e44f66 AS ollama_cpu
# Isolate glibc to the model process; the HA app still uses its stock musl base.
RUN set -eu; \
    mkdir -p /styx/glibc /styx/lib /styx/notice; \
    cp -a /usr/lib/ollama/*.so* /styx/lib/; \
    if test -x /usr/lib/ollama/llama-server; then cp -a /usr/lib/ollama/llama-server /styx/lib/; fi; \
    cp -L /lib64/ld-linux-x86-64.so.2 /styx/glibc/; \
    LD_LIBRARY_PATH=/usr/lib/ollama ldd /usr/bin/ollama /styx/lib/* > /styx/ldd; \
    if grep -F 'not found' /styx/ldd; then exit 1; fi; \
    for lib in $(awk '/=> \// { print $3 }' /styx/ldd | sort -u); do \
        case "$lib" in /usr/lib/ollama/*|/styx/lib/*) ;; *) cp -L "$lib" /styx/glibc/ ;; esac; \
    done; \
    for pkg in libc6 libstdc++6 libgcc-s1 libgomp1; do \
        if test -f "/usr/share/doc/$pkg/copyright"; then cp "/usr/share/doc/$pkg/copyright" "/styx/notice/$pkg.copyright"; fi; \
    done; \
    for notice in /usr/lib/ollama/*LICENSE* /usr/lib/ollama/*NOTICE*; do \
        if test -f "$notice"; then cp "$notice" /styx/notice/; fi; \
    done

FROM ghcr.io/home-assistant/base-python:3.14-alpine3.24-2026.06.1@sha256:f5a3334bf992c36fbf2d1a0fbd7138cc5689967c1f98e3982111195be273eb76 AS base
FROM base AS styx_weights
WORKDIR /model-bundle
COPY model-bundle/ ./
RUN python fetch.py

FROM base

ARG BUILD_VERSION="0.1.0-alpha.142"
ARG BUILD_ARCH="amd64"

LABEL \
    io.hass.version="${BUILD_VERSION}" \
    io.hass.type="app" \
    io.hass.arch="${BUILD_ARCH}" \
    io.hass.name="PilotSuite" \
    io.hass.description="Explainable, policy-governed Habitus intelligence for Home Assistant" \
    io.hass.url="https://github.com/GreenhillEfka/pilotsuite" \
    org.opencontainers.image.title="PilotSuite" \
    org.opencontainers.image.description="PilotSuite · Beyond Smart Home for Home Assistant" \
    org.opencontainers.image.source="https://github.com/GreenhillEfka/pilotsuite" \
    org.opencontainers.image.version="${BUILD_VERSION}"

WORKDIR /opt/pilotsuite

# The private presentation identity provisioner invokes the stock musl-compatible
# CLI. Install the signed Alpine 3.24/main package in the final HA App image.
RUN apk add --no-cache openssl=3.5.10-r0 && openssl version

COPY requirements-amd64.lock ./requirements-amd64.lock
RUN test "${BUILD_ARCH}" = amd64 && pip --isolated install --no-index --no-cache-dir --only-binary=:all: --require-hashes --requirement requirements-amd64.lock
RUN python -c "from zoneinfo import ZoneInfo; ZoneInfo('Europe/Berlin')"

COPY --from=ollama_cpu /usr/bin/ollama /usr/bin/ollama
COPY --from=ollama_cpu /styx/glibc/ /opt/styx/glibc/
COPY --from=ollama_cpu /styx/glibc/ld-linux-x86-64.so.2 /lib64/ld-linux-x86-64.so.2
COPY --from=ollama_cpu /styx/lib/ /usr/lib/ollama/
COPY --from=ollama_cpu /styx/notice/ /opt/styx/notice/
RUN LD_LIBRARY_PATH=/opt/styx/glibc:/usr/lib/ollama /usr/bin/ollama --version
COPY --from=styx_weights /opt/ollama-models/ /opt/ollama-models/

COPY pilotsuite ./pilotsuite
COPY CHANGELOG.md ./pilotsuite/CHANGELOG.md
COPY run.sh /run.sh
RUN chmod 0755 /run.sh

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PILOTSUITE_CANONICAL_BUILD=1 \
    PILOTSUITE_DATA_DIR=/data \
    PILOTSUITE_OPTIONS=/data/options.json

EXPOSE 8099

CMD ["/run.sh"]
