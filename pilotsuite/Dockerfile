FROM ghcr.io/home-assistant/base-python:3.14-alpine3.24-2026.06.1@sha256:f5a3334bf992c36fbf2d1a0fbd7138cc5689967c1f98e3982111195be273eb76

ARG BUILD_VERSION="0.1.0-alpha.146"
ARG BUILD_ARCH="amd64"

LABEL \
    io.hass.version="${BUILD_VERSION}" \
    io.hass.type="app" \
    io.hass.arch="${BUILD_ARCH}" \
    io.hass.name="PilotSuite" \
    io.hass.description="Habitus zones and device readings in Home Assistant" \
    io.hass.url="https://github.com/GreenhillEfka/pilotsuite" \
    org.opencontainers.image.title="PilotSuite" \
    org.opencontainers.image.description="PilotSuite · Beyond Smart Home for Home Assistant" \
    org.opencontainers.image.source="https://github.com/GreenhillEfka/pilotsuite" \
    org.opencontainers.image.version="${BUILD_VERSION}"

WORKDIR /opt/pilotsuite
COPY requirements-app.lock /opt/pilotsuite/requirements-app.lock
RUN python3 -m venv /opt/pilotsuite/venv && \
    /opt/pilotsuite/venv/bin/python -m pip install --no-cache-dir --no-deps --only-binary=:all: --require-hashes -r requirements-app.lock
COPY pilotsuite/web/ha-index.html /opt/pilotsuite/web/index.html
COPY member_view.py /opt/pilotsuite/member_view.py
COPY brain_layout.py /opt/pilotsuite/brain_layout.py
COPY ha_user_data.py /opt/pilotsuite/ha_user_data.py
COPY pilotsuite_runtime.py /opt/pilotsuite/pilotsuite_runtime.py
COPY \
    pilotsuite/core/w08_learning_context.py \
    pilotsuite/core/w08_wilson_interval.py \
    pilotsuite/core/w08_window_display_reference.py \
    pilotsuite/core/w08_window_reference.py \
    pilotsuite/core/w08_window_wilson_composition.py \
    /opt/pilotsuite/core/
COPY \
    pilotsuite/web/app-read-view.mjs \
    pilotsuite/web/bootstrap.mjs \
    pilotsuite/web/brain-scene-bridge.mjs \
    pilotsuite/web/brain-scene-renderer.mjs \
    pilotsuite/web/brain-semantic-mesh.mjs \
    pilotsuite/web/house-overview-renderer.mjs \
    pilotsuite/web/house-state-overview.mjs \
    pilotsuite/web/connected.html \
    pilotsuite/web/connection-failed.html \
    pilotsuite/web/selection-expired.html \
    pilotsuite/web/ha-member.mjs \
    pilotsuite/web/ha-zone-data.mjs \
    pilotsuite/web/ha-presentation.mjs \
    pilotsuite/web/measurement-history-projection.mjs \
    pilotsuite/web/module-detail-renderer.mjs \
    pilotsuite/web/module-parameter-draft.mjs \
    pilotsuite/web/module-template-offer-card.mjs \
    pilotsuite/web/module_parameter_display.mjs \
    pilotsuite/web/native-habitus-layout.js \
    pilotsuite/web/native-helper-metadata-visual.mjs \
    pilotsuite/web/native-helper-metadata.mjs \
    pilotsuite/web/native-helper-module-card.mjs \
    pilotsuite/web/native-zone-snapshot.mjs \
    pilotsuite/web/passive-presentation-entry.mjs \
    pilotsuite/web/passive_rule_flow.mjs \
    pilotsuite/web/pilotsuite.css \
    pilotsuite/web/rule-flow-visual.mjs \
    pilotsuite/web/selected-zone-device-content.mjs \
    pilotsuite/web/selected-zone-layout-preview.mjs \
    pilotsuite/web/selected-zone-pane-assembly.mjs \
    pilotsuite/web/stock-report-value-correspondence.mjs \
    pilotsuite/web/stock-scope-aliases.mjs \
    pilotsuite/web/stock-selected-zone-pane.mjs \
    pilotsuite/web/stock-zone-host-input.mjs \
    pilotsuite/web/styx-module-context.mjs \
    pilotsuite/web/template_offer.mjs \
    pilotsuite/web/w08-learning-attachment.mjs \
    pilotsuite/web/zone-device-inventory-visual.mjs \
    pilotsuite/web/zone-device-inventory.mjs \
    pilotsuite/web/zone-module-composition.mjs \
    pilotsuite/web/zone-module-pane-mount.mjs \
    pilotsuite/web/zone-module-view-lifecycle.mjs \
    pilotsuite/web/zone-native-inventory.mjs \
    pilotsuite/web/zone-role-reference.mjs \
    /opt/pilotsuite/web/

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
CMD ["/opt/pilotsuite/venv/bin/python", "/opt/pilotsuite/pilotsuite_runtime.py"]
