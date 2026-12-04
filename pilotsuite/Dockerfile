FROM ghcr.io/home-assistant/base-python:3.14-alpine3.24-2026.06.1@sha256:f5a3334bf992c36fbf2d1a0fbd7138cc5689967c1f98e3982111195be273eb76

ARG BUILD_VERSION="0.1.0-alpha.100"
ARG BUILD_ARCH="amd64"

LABEL \
    io.hass.version="${BUILD_VERSION}" \
    io.hass.type="app" \
    io.hass.arch="${BUILD_ARCH}" \
    io.hass.name="PilotSuite" \
    io.hass.description="Explainable, policy-governed Habitus intelligence for Home Assistant" \
    io.hass.url="https://github.com/GreenhillEfka/pilotsuite" \
    org.opencontainers.image.title="PilotSuite" \
    org.opencontainers.image.description="PilotSuite v23 for Home Assistant" \
    org.opencontainers.image.source="https://github.com/GreenhillEfka/pilotsuite" \
    org.opencontainers.image.version="${BUILD_VERSION}"

WORKDIR /opt/pilotsuite

COPY requirements-amd64.lock ./requirements-amd64.lock
RUN test "${BUILD_ARCH}" = amd64 && pip --isolated install --no-index --no-cache-dir --only-binary=:all: --require-hashes --requirement requirements-amd64.lock
RUN python -c "from zoneinfo import ZoneInfo; ZoneInfo('Europe/Berlin')"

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
