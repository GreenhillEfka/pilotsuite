# Deliberate Hermes catalogue test

This is a fixed-origin, data-free connection test through a user-visible button in PilotSuite's existing Styx settings. It accepts no address, password, model, query or body from the request. The separately provisioned App option is read only after authority validation. The fixed HTTPS request is GET /v1/models, certificate/hostname verified with the normal trust store, no redirects, no inference. Results expose only model count or a generic failure; Untrusted/private certificates require a separately operator-provisioned public CA. Optional App setting `styx_hermes_catalog_ca` accepts one bounded (16 KiB) PEM public CA certificate copied from the authenticated Hermes administration; if the App configuration renders a single-line field, join the PEM lines with spaces. No private key, leaf certificate, bundle, arbitrary path or unverified fetch is accepted. The CA is additive to the standard verified system trust store exclusively in this dedicated fixed-origin client context. Hostname checks stay enabled; malformed/expired/not-yet-valid CA input refuses dispatch, and TLS name/trust errors are reported separately. An explicit configuration change during the probe discards the result.

The existing canonical Supervisor-only TCP peer must be the actual request peer. Exact user/group headers from verified Supervisor 2026.12.4 identify the caller; neither forwarded address nor client body is trusted. The existing App token reads fixed Supervisor GET /info (available without hassio_api). Core must be 2026.12.3 in both /info and the authenticated stock Core WS handshake. Supervisor caches user records, so the exact identified actor must also be active, non-system-generated and currently owner/admin via stock config/auth/list. That response is bounded, other user rows discarded, never logged, stored or returned. The checks repeat after the probe; no new API privileges, no generic user-list endpoint or fallback. Only explicit same-origin custom-header POST, one in flight, no automatic read. Unknown version, missing/duplicate identity and failed actor lookup refuse dispatch.

Pinned upstream:
- https://contributors.home-assistant.io/apps/guides/communication/
- https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/api/root.py
- https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/api/ingress.py
- https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/ingress.py
- https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/config/auth.py

Verification uses loopback simulated Supervisor/Core protocol and disposable TLS certificate, not a genuine live Supervisor or Hermes instance. A real user's password and certificate are not tested by this code change.
