# Current state — public baseline and a separate candidate

**2026-12-23.** The current public source baseline is **Alpha 139**:
[merged PR #202](https://github.com/GreenhillEfka/pilotsuite/pull/202),
[published main commit](https://github.com/GreenhillEfka/pilotsuite/commit/ee3abec88413164da64fd1ce1fb6894d7cfa6542)
and [successful main GitHub run 51440171676](https://github.com/GreenhillEfka/pilotsuite/actions/runs/51440171676)
establish the exact tested source tree
`106876a6375bd5992a371f607893c07ce00ade59` (six required CI jobs).
The separate native-delivery job verified publication of
[native 0.1.11](https://github.com/GreenhillEfka/pilotsuite/releases/tag/0.1.11)
with the exact ZIP and receipt from that same main commit. Their identifiers
and SHA-256 values are in
[`RELEASE_STATE.json.published_source`](docs/RELEASE_STATE.json).
Alpha 138 / PR #201 remains the previous historical publication, not the
current baseline.

Publication is not installation or target acceptance. An App Store offer,
the installed App version, the installed native integration and the browser's
loaded native build are distinct evidence. The public source/asset receipt
does not establish an accepted one-panel journey on any target Home Assistant.

Subsequent local integration and QA work remains an **unversioned candidate**
for the next review. Its declared App/native versions are still
`0.1.0-alpha.139` / `0.1.11` until an explicit release freeze performs
versioning. Changed native files require the next native version; the
existing public assets are immutable. Do not equate candidate tests with
published or target-local functionality.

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

The checked-in [release receipt](docs/RELEASE_STATE.json) now records the
exact Alpha 139 publication in `published_source`, which is the non-PR
preflight's source fallback. Its other delivery/installation sections remain
the archival Alpha 77 record (including later historical observations); they
do not represent current target installation or runtime. Use the actual
verified public source for new checks and follow the
[release procedure](docs/RELEASE_RUNBOOK.md). Do not copy candidate or
target-specific telemetry into a public publication receipt.
