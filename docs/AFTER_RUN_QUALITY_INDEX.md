# Deterministic Nachlauf quality index (staged)

The native review already distinguishes Recorder Aus→Ein intervals from
independently witnessed timer episodes. A 1–10 quality index must never be
inferred from the former. It also must not be inferred simply from a
finished timer event: Core emits that event for natural, manual and restored
completion. The native finite observer is not yet a qualified production
producer for this score.

The new pure projection consumes the existing normalized trace and replay
case, plus an internal exact per-run attestation. This attestation requires
continuous scoped event observation, independent Recorder reconciliation,
natural timer completion without another writer, constant original helper
value, complete relevant action-writer scope and no external action. It is
bound to the same zone/rule/revision/helper/timer and covered interval.
Neither the user interface nor ordinary historical data provides this
attestation. No separate database or raw event retention is introduced.

Compare both timer values using the same actual adaptive timer duration,
adjusted only by the explicit candidate baseline difference. Every case
must have coverage through the longer deadline plus 120 seconds.
Ambiguous exact-deadline returns, duplicates, overlaps, gaps and changed
scope/inputs are excluded. Both at least three returns and three complete
no-return/no-external-action cases are required, and at least eight qualified
cases in total. The latter category is bounded to the common comparison
horizon. That does not establish a general claim about the absence of all
household actions.

The index weights actual return coverage 80% and lower empty-hold fraction
20%. Empty-hold fraction is calculated over the independently qualified
no-return cases, using the common per-case horizon. After rounding the
fraction to integer permille the exact rational result is mapped to 1–10
with half-up rounding. Both raw component counts and excluded case count
remain visible. The numbers describe timer/presence hold only; no light
effect, energy saving, recommendation, write or automatic optimization.

The product `QUALITY_EVIDENCE_READY=False` gate remains closed; the native
review explicitly reports missing evidence and no score. The read-only
Home Assistant action `compare_afterrun` retains its existing observed-only
contract. Synthetic exact-attestation fixtures exercise the deterministic
index; the genuine pinned Core .2/.3 fixture tests the real native scoped
reader's refusal to score observed Recorder intervals. A genuine complete
finite source must be wired and independently tested before enabling the
gate.

## Source qualification audit (Core 2026.12.2 and 2026.12.3)

The actual native source cannot yet certify a complete, unbiased cohort:

- Both pinned [Core .2 timer entity](https://raw.githubusercontent.com/home-assistant/core/2026.12.2/homeassistant/components/timer/entity.py)
  and [Core .3 timer entity](https://raw.githubusercontent.com/home-assistant/core/2026.12.3/homeassistant/components/timer/entity.py)
  use the same event data for a manual or restored finish and natural expiry.
  The timer service witness can distinguish observed competing service
  calls, but an event payload is not an independent natural-finish receipt.
- [Core .3 trace implementation](https://raw.githubusercontent.com/home-assistant/core/2026.12.3/homeassistant/components/trace/util.py)
  retains a bounded set of runs; exact run lookup and context join prove a
  run only, not a complete population. The automation-triggered event is
  emitted by [the executing automation entity](https://raw.githubusercontent.com/home-assistant/core/2026.12.3/homeassistant/components/automation/entity.py);
  it does not certify every departure or missing/aborted run.
- The existing PilotSuite native minutes_source accepts exactly the
  three-trigger form: departure starts the timer; motion pulse can restart
  it; timer finish invokes the second stop branch. The current one-run
  observer deliberately rejects a return after the tracked departure, a
  second automation run, or a competing timer write. Reusing the accepted
  cases as a quality sample would select on the outcome. The genuine pinned
  fixture now tests this rejection with an early synthetic return, not just
  the clean timer completion.
- The finite Habitus Manager presently owns only arrival-light and motion
  pair cohorts. Existing timer guard review is explicitly review_only,
  never consent to a subscription. No additional storage or enrollment is
  created for an observer that cannot yet provide the required proof.

Therefore the deterministic reducer now requires a separate complete-cohort
attestation as well as each episode's attestation. Its declared number of
departures must match the submitted case population, the selection must not
depend on the return outcome, and all timer runs (including restart and
finish branches) must be resolved. Missing/partial attestation or an
unresolved early return cannot yield a quality index even with eight
otherwise valid-looking cases.

A future implementation must reconcile the full scoped event sequence and
Recorder at independent boundaries, include actual returning and no-return
opportunities without selecting out restarts, resolve each scoped pulse and
finish branch via its exact trace, and use the existing explicit finite
Habitus enrollment lifecycle. Until that is supported and tested on the
pinned Core versions, the score remains unavailable. No household access,
automatic observation, raw storage, helper modification or recommendation
is enabled by this audit.
