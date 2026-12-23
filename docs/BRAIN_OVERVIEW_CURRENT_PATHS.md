# Staged current-path overview

This stage is not a production feature. `OVERVIEW_ACTIVE_PATHS_READY` is false
and no frontend advertises or calls the route while that gate is off. The selected-zone active path
proof continues to use the same implementation. A configured/enabled rule is
not evidence of an executing rule.

The staged native admin-only endpoint takes precisely the full visible anchor
roster, without duplicates, at most 13. It rechecks the current native
principal after one trace restoration and resolves the roster from current
registry permissions. It builds one common registry index (up to 20,000
rows), bounds the aggregate to 64 resolved rules and 64 configured timer/output
pairs, and inspects at most 24 current trace candidates per resolved rule.
No historical receipt is retrieved and no per-zone network request is made.
An over-budget or changed roster rejects the entire request rather than
offering a partial answer as complete. Each zone uses the same scoped
current timer/output proof as the existing selected-zone endpoint.

`observed` with no paths means that no current qualifying timer/output witness
was found; it does not mean that no automation is running. `unverified` means
that the current zone binding could not be established. The response omits
rule, trigger and historical run details. Context and timestamp markers exist
only to invalidate current positive output witnesses.

The pinned Core 2026.12.2 and 2026.12.3 disposable fixture stages two distinct
label-scoped zones, independent inert automation/timer/light pairs, disabled
gate, administrator versus viewer, incomplete roster and revoked output
label. Local Python tests exercise the production functions with Core-shaped
objects; they are not genuine Core proof. The capability-gated UI is exercised in the actual packaged Native and App
frontends at 320 and 1280 pixels with a mocked gate, one bounded request,
exact actor/connection/roster, current-state marker invalidation, expiry,
navigation/visibility cancellation and no fanout. Before enabling the
feature, both genuine Core fixtures must actually pass. There is no live
request in this stage. No household data, provider traffic, control or permission
change is involved.
