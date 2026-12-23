# Native action: preview an existing Habitus zone scene

`pilotsuite_single_action.preview_zone_scene` requires two explicit native entity IDs: the existing Habitus-zone binary-sensor anchor and a static native Home Assistant light scene. It is a response-only action for an active human administrator on the active native PilotSuite workspace.

The action reuses the same exact scene binding and loaded native light scene state-difference projection as the existing Brain/zone scene-difference view. It requires the already admitted scene labels, exact current zone membership, valid registry bindings, and the same readable/control permissions for the native scene and every target light (at most 32). In contrast to an action preview for applying a scene, this service creates no execution proof or grant. It cannot activate, edit, save, live-test, or undo a scene. It is not a parallel scene store.

Output contains per-light changed/unchanged/unknown status and already-sanitized current/target values, plus totals. No raw Home Assistant attributes escape. An unavailable or ambiguous scene is refused; unsupported attributes remain unknown. All binding and state checks run synchronously after the authenticated actor lookup, with exact binding recheck before returning.

Local tests use inert native scene admission and the real sanitized comparison; the existing pinned Core fixture additionally exercises genuine loaded scene, registry, Core auth and service invocation. No household scene/device was accessed.

## Saved scene overlap review (native rule preview)

The native saved scene comparison offers an explicit “Wer steuert dieses Ziel
noch?” read on pinned Core 2026.12.2/3 only. The existing scene-difference
response binds the session, exact scene membership and loaded saved target
states/attributes; the deliberate second read checks the same scene revision
and current scoped enabled native automations with exact loaded configuration
and ACLs before/after projection. Up to three literal singleton opposite
`light.turn_on`/`light.turn_off` commands are shown. Group, area/device, template,
toggle, complex/data-bearing actions, ambiguous same-rule directions and
unreadable/disabled/foreign entities are excluded. This is partial configured
opposition only, not a conflict prediction; timing, conditions, causality and
actual execution are not established. No Recorder/raw trace/generic discovery,
new panel, background refresh or state changes; App shell does not offer it.
