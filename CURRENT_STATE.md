# Current state — public baseline and a separate candidate

**2026-12-23.** The current public source baseline is **Alpha 138**:
[merged PR #201](https://github.com/GreenhillEfka/pilotsuite/pull/201),
[published commit on main](https://github.com/GreenhillEfka/pilotsuite/commit/a3c4478a022e3af49b2bffefe3ab7542a6ad4d69) and its
[successful GitHub run 51312016096](https://github.com/GreenhillEfka/pilotsuite/actions/runs/51312016096)
are the reference for that published source (six successful jobs). The PR records the tested source tree
`a24588892bf833bdd643de5533099a7b6b44abb0`. These public receipts do not attest
what is installed or running on any particular Home Assistant.

Subsequent local integration and QA work is a **candidate**, not a released
or installed version. Its declared App version still reads `0.1.0-alpha.138`
until packaging and preflight intentionally version an exact candidate. The
native integration manifest and protocol are separate; an App version or a
matching version string does not attest the native files actually loaded.
Future CI, packaging, Store availability and target-local acceptance must
be recorded against their exact artifact and evidence tier.

## Release cadence

One daily candidate review for publication at **06:00 Europe/Berlin**,
first planned for 24 December 2026. No routine midnight, midday or evening
releases. The five-minute technical, design and structure work checkpoints
continue, without publishing at each checkpoint. Freeze and run the full
gate early enough for the morning review; use unchanged evidence only where
its scope and artifact remain valid. A failed gate does not imply publication.

## Working order

1. Close the [P0 user journey](docs/NEXT_COMBINED_RELEASE_ACCEPTANCE.md):
   one native entry/session; Browser first, 320/393 px and real phone separately;
   same-surface navigation; original HA entities and labels; no routine popups.
2. Keep the five old strands together. Close feature gaps and verify controlled
   native writes only in specifically authorized test cases; view activation
   itself remains passive.
3. Keep the [stable native host](docs/STABLE_NATIVE_HOST_DESIGN.md) staged.
   Genuine disposable Core with a simulated Supervisor proves a limited
   contract, not an actual App-only upgrade retaining the same open HA
   session. That end-to-end prerequisite remains open.

The finite scene after-check, selectable witnessed direct Undo timeline and
qualified Nachlauf score remain staged and disabled in the product; their
isolated evidence is not runtime availability.

The checked-in [release receipt](docs/RELEASE_STATE.json) is archival (Alpha 77),
used as a compatibility fallback by a non-PR preflight. It is not the latest
public source or a live installation dashboard. Use an explicit verified
published commit for a new check and update the receipt separately through the
[release procedure](docs/RELEASE_RUNBOOK.md), never by copying a local candidate
or target-specific telemetry into it. The former Alpha 77 status page remains
historical in Git; it is superseded by this handoff.
