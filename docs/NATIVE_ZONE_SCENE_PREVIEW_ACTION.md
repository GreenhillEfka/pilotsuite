# Native action: preview an existing Habitus zone scene

`pilotsuite_single_action.preview_zone_scene` requires two explicit native entity IDs: the existing Habitus-zone binary-sensor anchor and a static native Home Assistant light scene. It is a response-only action for an active human administrator on the active native PilotSuite workspace.

The action reuses the same exact scene binding and loaded native light scene state-difference projection as the existing Brain/zone scene-difference view. It requires the already admitted scene labels, exact current zone membership, valid registry bindings, and the same readable/control permissions for the native scene and every target light (at most 32). In contrast to an action preview for applying a scene, this service creates no execution proof or grant. It cannot activate, edit, save, live-test, or undo a scene. It is not a parallel scene store.

Output contains per-light changed/unchanged/unknown status and already-sanitized current/target values, plus totals. No raw Home Assistant attributes escape. An unavailable or ambiguous scene is refused; unsupported attributes remain unknown. All binding and state checks run synchronously after the authenticated actor lookup, with exact binding recheck before returning.

Local tests use inert native scene admission and the real sanitized comparison; the existing pinned Core fixture additionally exercises genuine loaded scene, registry, Core auth and service invocation. No household scene/device was accessed.
