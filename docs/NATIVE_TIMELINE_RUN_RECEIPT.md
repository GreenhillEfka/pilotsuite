# Exact run receipt from the native zone timeline

The old PilotSuite app can open an attested run from a history row. The native
zone timeline currently displays observed state changes; these do not prove
what ran. Keep the existing read-only view useful without a receipt.

## Evidence boundary

- The existing `zone_activity` read checks current anchor and readable entity
  scope before and after the Recorder lookup. Do not widen that scope or expose
  Recorder context IDs in the browser response.
- `recorder_zone_activity` renders transitions from significant states. Its
  current response deliberately does not preserve the context needed to prove
  a rule caused that transition. Timestamp proximity, visible device state and
  overlapping zone labels cannot fill that gap.
- Reuse the Recorder context-reading approach behind native Undo only as a
  read adapter, not its execution path. Reuse the bounded candidate window and
  exact rule ownership of `brain_runs`. Require an exact labelled zone, event
  entity and transition, unique causal context and a trace that actually took
  the target action in that branch. Without affirmative evidence, provide no
  link. Do not infer the action from the static rule configuration.
- Send only a short-lived, session-scoped opaque receipt to the native view.
  At open, recheck read permissions, record, trace and selected branch. A stale
  or withdrawn receipt becomes unavailable rather than opening a different run.
- A historical step is not a pointer into the currently loaded rule. If the
  rule has changed, the same step index may represent another device. Show
  only the sanitized historical action or mark the link unavailable. A live
  Brain highlight needs a separate exact comparison to execution-time
  configuration and must never use raw trace configuration from the browser.

## Acceptance

Use an isolated Home Assistant fixture with two near-simultaneous transitions:
an exact recorded action from a traced same-zone rule and an unrelated manual
or adjacent-zone action. Only the exact match gets a link. Include a second
trace claiming the same event, inaccessible entity, expired receipt, and
changed zone as negative cases. Opening the list or receipt sends no Home
Assistant service call. Closing returns focus to the selected timeline row.

## Native setup

On the exact validated Home Assistant Core 2026.12.2 and 2026.12.3 pins,
the ordinary native workspace mounts this read-only route. Initial loading
remains the plain two-hour zone timeline. Only an explicit refresh or
reopening requests the bounded proof hydration, and only the recent retained
15-minute completed native traces are considered. Older or unsupported
Core installations remain observational. The App-shell timeline continues
without native proof hydration.

Each private receipt binds the current HA actor/session, scoped registry
identities and exact loaded rule configuration revision. The execution-time
trace configuration must match the loaded revision. Changing or withdrawing
scope, reconfiguring the rule, losing retention, changing the session, or
expiring the 90-second receipt leaves the underlying history row intact
without an available proof. No device action or archive export is enabled.

The disposable Core acceptance uses the normal native registration and
real Recorder/trace source, not a production-gate monkeypatch.
