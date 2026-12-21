# Native scene persistence: release gate

Status: default scene capture remains read-only. No household test or data change.

Home Assistant Core 2026.12.2
[serializes individual config mutations](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/config/view.py)
and uses an atomic file replacement. Its scene
[POST handler is an upsert](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/config/scene.py)
and receives no expected file revision or create-only condition. The browser's
absence check, a local backup, and the stock HTTP write are separate operations.
Atomic file replacement does not make those operations a single transaction.
External file editors do not necessarily share the native view's lock.

Keep the browser adapter unmounted for writes. Require a supported conditional
native path that binds the verified backup to the exact version being mutated.
Do not replace an existing scene or fall back to a silent native upsert,
a temporary scene, or a separate uncoordinated YAML writer.

Release tests: failed or interrupted backup yields zero POSTs; revoked
permission and changed selected device state abort; a newer config revision
aborts without modification; confirmed creation is read back from persistent
config and verified as loaded before calling it available. Preview never
activates a scene. Synthetic tests cover adapter failure paths; isolated
Core coverage and household device checks have not been performed.
