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
COPY model-bundle/fetch.py /model-bundle/fetch.py
COPY model-bundle/manifests/qwen3/4b-instruct-2507-q4_K_M /model-bundle/manifests/qwen3/4b-instruct-2507-q4_K_M
RUN python fetch.py

FROM base

ARG BUILD_VERSION="0.1.0-alpha.206"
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
RUN apk add --no-cache openssl=3.5.10-r0 && openssl version
COPY requirements-amd64.lock /opt/pilotsuite/requirements-amd64.lock
COPY requirements-app.lock /opt/pilotsuite/requirements-app.lock
RUN test "$BUILD_ARCH" = amd64 && python3 -m venv /opt/pilotsuite/venv && \
    /opt/pilotsuite/venv/bin/python -m pip --isolated install --no-index --no-cache-dir --only-binary=:all: --require-hashes -r requirements-amd64.lock && \
    /opt/pilotsuite/venv/bin/python -m pip install --no-cache-dir --no-deps --only-binary=:all: --require-hashes -r requirements-app.lock
RUN /opt/pilotsuite/venv/bin/python -c "from zoneinfo import ZoneInfo; ZoneInfo('Europe/Berlin')"

COPY --from=ollama_cpu /usr/bin/ollama /usr/bin/ollama
COPY --from=ollama_cpu /styx/glibc/ /opt/styx/glibc/
COPY --from=ollama_cpu /styx/glibc/ld-linux-x86-64.so.2 /lib64/ld-linux-x86-64.so.2
COPY --from=ollama_cpu /styx/lib/ /usr/lib/ollama/
COPY --from=ollama_cpu /styx/notice/ /opt/styx/notice/
RUN LD_LIBRARY_PATH=/opt/styx/glibc:/usr/lib/ollama /usr/bin/ollama --version
COPY --from=styx_weights /opt/ollama-models/ /opt/ollama-models/

# Ship the offline model runtime and the existing disabled presentation publisher.
# Only /opt/pilotsuite/web is served by the Ingress handler.
COPY pilotsuite/__init__.py /opt/pilotsuite/pilotsuite/__init__.py
COPY pilotsuite/bundled_ollama.py /opt/pilotsuite/pilotsuite/bundled_ollama.py
COPY pilotsuite/stable_presentation_publisher.py /opt/pilotsuite/pilotsuite/stable_presentation_publisher.py
COPY pilotsuite/core/__init__.py /opt/pilotsuite/pilotsuite/core/__init__.py
COPY pilotsuite/core/evidence_bundle.py /opt/pilotsuite/pilotsuite/core/evidence_bundle.py
COPY pilotsuite/core/evidence_store.py /opt/pilotsuite/pilotsuite/core/evidence_store.py
COPY pilotsuite/core/knowledge_query.py /opt/pilotsuite/pilotsuite/core/knowledge_query.py
COPY pilotsuite/core/settings.py /opt/pilotsuite/pilotsuite/core/settings.py
COPY pilotsuite/core/hermes_models_contract.py /opt/pilotsuite/pilotsuite/core/hermes_models_contract.py
COPY pilotsuite/web/native-presentation-layout.json /opt/pilotsuite/pilotsuite/web/native-presentation-layout.json
COPY pilotsuite/web/project-wiki.html /opt/pilotsuite/pilotsuite/web/project-wiki.html

COPY pilotsuite/web/ha-index.html /opt/pilotsuite/web/index.html
COPY member_view.py /opt/pilotsuite/member_view.py
COPY brain_layout.py /opt/pilotsuite/brain_layout.py
COPY ha_insights.py /opt/pilotsuite/ha_insights.py
COPY ha_camera.py /opt/pilotsuite/ha_camera.py
COPY styx_chat.py /opt/pilotsuite/styx_chat.py
COPY pilotsuite/core/hermes_catalog_tls.py /opt/pilotsuite/pilotsuite/core/hermes_catalog_tls.py
COPY pilotsuite/core/hermes_manual_chat.py /opt/pilotsuite/pilotsuite/core/hermes_manual_chat.py
COPY ha_gateway.py /opt/pilotsuite/ha_gateway.py
COPY ha_rules.py /opt/pilotsuite/ha_rules.py
COPY ha_time_policy.py /opt/pilotsuite/ha_time_policy.py
COPY ha_reference_roles.py /opt/pilotsuite/
COPY ha_macro_roles.py /opt/pilotsuite/
COPY health_view.py /opt/pilotsuite/
COPY network_view.py /opt/pilotsuite/
COPY ha_zone_helpers.py /opt/pilotsuite/ha_zone_helpers.py
COPY ha_user_data.py /opt/pilotsuite/ha_user_data.py
COPY pilotsuite_runtime.py /opt/pilotsuite/pilotsuite_runtime.py
COPY \
    pilotsuite/core/w08_learning_context.py \
    pilotsuite/core/w08_wilson_interval.py \
    pilotsuite/core/w08_window_display_reference.py \
    pilotsuite/core/w08_window_reference.py \
    pilotsuite/core/w08_window_wilson_composition.py \
    /opt/pilotsuite/pilotsuite/core/
COPY \
    pilotsuite/web/app-panel/brain-anatomy-vertices-v1.bin \
    pilotsuite/web/app-panel/brain-anatomy-indices-v1.bin \
    pilotsuite/web/app-panel/brain-anatomy-segments-v1.json \
    pilotsuite/web/app-panel/brain-anatomy-attribution-v1.txt \
    pilotsuite/web/app-read-view.mjs \
    pilotsuite/web/ingress-openapi.json \
    pilotsuite/web/bootstrap.mjs \
    pilotsuite/web/brain-atlas.mjs \
    pilotsuite/web/brain-orbit.mjs \
    pilotsuite/web/brain-scene-bridge.mjs \
    pilotsuite/web/brain-scene-renderer.mjs \
    pilotsuite/web/brain-semantic-mesh.mjs \
    pilotsuite/web/house-overview-renderer.mjs \
    pilotsuite/web/house-state-overview.mjs \
    pilotsuite/web/connected.html \
    pilotsuite/web/connection-failed.html \
    pilotsuite/web/selection-expired.html \
    pilotsuite/web/ha-rules.mjs \
    pilotsuite/web/ha-insights.mjs \
    pilotsuite/web/ha-camera.mjs \
    pilotsuite/web/ha-profile.mjs \
    pilotsuite/web/ha-actions.mjs \
    pilotsuite/web/ha-member.mjs \
    pilotsuite/web/ha-zone-controls.mjs \
    pilotsuite/web/ha-room-pilot.mjs \
    pilotsuite/web/ha-zone-helpers.mjs \
    pilotsuite/web/ha-zone-data.mjs \
    pilotsuite/web/ha-network-map.mjs \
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
    pilotsuite/web/start.js \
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

ENV PATH="/opt/pilotsuite/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    PILOTSUITE_CANONICAL_BUILD=1 \
    PILOTSUITE_DATA_DIR=/data PILOTSUITE_OPTIONS=/data/options.json
# s6-overlay v3 isolates the CMD environment. Only the application process
# restores HA's injected environment. The model starts with a private env.
CMD ["/command/with-contenv", "/opt/pilotsuite/venv/bin/python", "/opt/pilotsuite/pilotsuite_runtime.py"]
