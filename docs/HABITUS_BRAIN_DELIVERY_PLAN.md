# Habitus Brain: delivery and acceptance

This work extends the canonical app without replacing Home Assistant as the execution owner. Scope is the entire existing, explicitly assigned Habitus installation, not an exemplar room.

1. **Inventory parity.** Resolve every existing zone and its assigned sensors, helpers, automations, scripts, scenes and outputs. Match stable registry identities; compare expected and projected assignments per zone. Show missing/ambiguous assignments, unsupported actions and withheld rights separately; do not infer assignments from a room name or auto-enable anything. Imported rules are existing native baseline, not authored by PilotSuite. Preserve names, manual handling, exceptions and execution ownership.
2. **Brain and Styx.** Every admitted sensor can show its own reading/change independent of rules. Cluster by confirmed zone and input type, represent shared identities without counting them twice, and render outputs in a distinct visual layer. Structural lines are not execution. Highlight a native route only for a matching run, revision and executed branch; show device feedback independently. Disconnection, unknown, and unsupported evidence are visibly different from inactivity. Keep the existing authenticated Styx client under the Brain, with opt-in context and no automatic export.
3. **Learning and review.** Reuse the same evidence for baseline evaluation, anomaly detection and candidate replay. Exercise both improved existing rules and newly discovered routines. Ignore unknown occupancy, circular evidence and manual overrides as proof of vacancy. Keep protected exceptions. Require enough separate natural episodes and hold out later episodes; offer a reviewable change, with stable scope, evidence, accept/reject/adjust and remembered feedback. Never grant control merely by importing an assignment.

## Release gate

- Verify full-zone/assignment reconciliation, including counts and missing entries, against an authorized installation in read-only mode. Household identifiers, traces and device data stay local. Use disposable fixtures for playback and action tests.
- Browser tests across normal and HA Ingress routes, desktop/mobile, accessibility/reduced-motion, missing/unknown data, rollback and no unauthorized writes. Exact candidate GitHub Actions green and standard version markers/changelogs aligned; record artifact and limitations.
- Publish only a checked GitHub prerelease pinned to the reviewed SHA. Keep it separate from the default-branch Home Assistant Store feed while the household app auto-updates. No household installation for this GitHub delivery.
- A green simulation, staged pull request, or passing checks on an older SHA is not completion under this scope.
