# PilotSuite continuation context

**Current handoff: 2026-12-23.** Canonical repository: `GreenhillEfka/pilotsuite`;
Home Assistant App: `0d79c5e8_pilotsuite`. Continue existing modules; preserve
unrelated local work. Read [Current state](CURRENT_STATE.md), [Vision](docs/VISION.md),
[Roadmap](docs/ROADMAP.md), [Acceptance](docs/NEXT_COMBINED_RELEASE_ACCEPTANCE.md)
and [Release runbook](docs/RELEASE_RUNBOOK.md). [Decisions](DECISIONS.md) and
the feature contracts capture rationale and safety boundaries, not live permissions.

- One Store App, one agreed PilotSuite surface and the current native HA session.
  Share contracts and presentation between App and native host; do not make a
  duplicate configuration, account, label registry or everyday control path.
- HA owns original entities, states, labels, actions, automations and permissions.
  Presence is not attributable to a person; unknown is not absence. Relevance
  enables eligible reads, not execution. A named zone label alone is no grant.
- Keep observed change, configured relation, reached rule step and verified device
  effect distinct. A prototype, synthetic browser fixture, disposable Core and
  genuinely installed/accepted release are different evidence levels.
- Rollout changes stay scoped: no automatic actuator test, publishing, update,
  restart or configuration migration from a docs or layout patch. No Home
  Assistant credentials, addresses, logs or other installation-specific facts in
  public docs. Inspect and reuse bounded native authorities; general Apply stays closed.
- The [September zone-only reset](docs/HABITUS_FOUNDATION_RESET.md) was a delivery
  phase, not the current ceiling. All five agreed user flows stay in the next
  shared candidate. No new release number or receipt without source-bound checks.
