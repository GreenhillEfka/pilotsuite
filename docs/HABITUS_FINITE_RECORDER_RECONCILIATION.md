# Finite arrival evidence (development candidate)

The immediate 6-hour historical light-pattern view remains observed-only. The
private finite Core adapter is a separate capability: it requires explicit
learning-data consent, an exact current actor/connection/zone/revision lease
(including durable revocation), admitted lights and independent witnessed
manual submissions. The existing positive-only observation does **not** grant
that consent. The original implementation was staged behind
`FINITE_LEARNING_READY=False`. The current narrowly enabled route instead
requires an explicitly enrolled native Workspace on exact Core 2026.12.2 or
2026.12.3, a current human administrator, exclusive directly assigned lights and
active Recorder scope. Enrollment and Start are separate conscious operations;
legacy YAML, Stock-only and unreviewed versions cannot register the observer.
See [native finite light learning](NATIVE_FINITE_LIGHT_LEARNING.md).

The adapter subscribes to exact scoped Core state changes and snapshots valid
boundary states; it does not subscribe to unrelated state changes. A filtered
Recorder-service event or Core shutdown invalidates the run. At the closed
window it waits for the existing Recorder commit synchronization, then makes
one bounded full-row history read on the exact roster. It matches every
observed state edge, timestamp, baseline and final state against the independent
event journal. Missing, additional, unknown/restored, reordered/duplicate
or mismatched history invalidates the complete cohort. Unverified manual
origin invalidates an affected candidate through ArrivalObservation. The
adapter returns only derived Episode values once; raw journals are discarded.

The staged connection-scoped manager requires separate explicit consent for
the current actor/zone/registry-revision and exact eligible lights before Start.
Stop, disconnect, route departure and revocation cancel any in-progress run.
A private atomic Home Assistant Store saves only a bounded count of completed,
non-overlapping windows and attested arrival/light counts; no raw events,
context IDs, session IDs, score or cause. Consent survives reconnect for the
same revision, but never starts automatically. Revocation retains prior
derived totals while preventing a new run. Only explicit Start creates a
15-minute observer; old positive-only evidence remains independent.

The staged review now stores day-level counts (UTC) and the minimum latest
holdout outcome needed by the original `added_light_evidence` criterion.
No per-arrival timestamps or raw trajectories are saved. A cross-midnight
window contributes proven cases to the denominator but cannot fabricate a
training day or a dated latest holdout; previous legacy totals are preserved
without reconstructed dates. Every comparable complete episode is counted,
including eligible no-action cases. Two different training days with
manual hits, a later positive holdout and at least 75% confirmed manual hits
are required by the shared canonical decision function. An attempted but
incomplete window durably withholds proposals until a new qualified case.
Revocation and changed rule/registry revision cannot surface an old proposal.

A proposal applies only to extra lights in the current **directly assigned**
zone rule roster, not to an inferred whole-house automation graph. Every
assigned rule must be readable, loaded and strictly resolvable; indirect,
templated, area/device, scene/script, unknown actions and unconfirmed group
memberships withhold the candidate instead of treating absent targets as
evidence. The result is a review hint, never a command or automatic update.

Pinned Core 2026.12.2/.3 source interfaces: [Recorder core](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/recorder/core.py),
[Recorder history](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/recorder/history/__init__.py),
[Core event bus](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/core.py).
The staged disposable fixture uses real Core and its own temporary SQLite
Recorder, synthetic scoped states and actual event delivery; it is not a
household run. Local pure tests are not evidence of genuine Core execution.
The consent/lifecycle and derived storage have been verified with actual
Core/Recorder/Store on both supported pins, including an independently
timed 15-minute isolated observation. This is not a household acceptance
test. No provider or household command is used.
