# PilotSuite App-panel reconstruction checkpoint

- Exact recovered base: public PR #198 head `3e0adc55583b68aa5364509c4f85481e243186ff` (Alpha 125). Exact historical compatibility source: `afd13e578dc63600dfbb924596389b6280af3c49` (native integration 0.1.7).
- The old local Alpha 126/127 objects/artifacts were not recovered. This is a new reconstruction, not their tree, not a release or installation.
- Preserved: Alpha 125 App shell/route history and ordinary user OAuth/session; native panel registration and grants; existing App utilities and frontend.
- Reimplemented: same-origin relative App Ingress delivery of 21 exact frontend files, no hard dependency on the installed integration's copy of those browser modules. The existing native Core integration remains the backend where present, and controls retain its installed authority. One invalid-format, exact workspace-only compatibility fallback removes the two newer read options old Core rejects; other fields, user, denial and writes are unchanged. Brain App route pauses observation when a utility opens, on app view exit or document hidden; the App does not schedule repeated Brain reads without an observed existing scoped timer marker.
- Checks: 9 actual aiohttp workspace/asset tests, 4 Node scoped compatibility tests, and generated asset verifier (21 matches). New environment's Chromium launcher points at a missing executable, and the previous disposable Core 2026/WebKit environment isn't present. Browser, HA Store, hardware/household and 0.1.7 runtime verification of this reconstruction remain open. No old panel hidden or removed; no live writes, publishing, persistence/credential changes or version bump.

## Reconstruction status, 16:27 MEZ

- This reconstruction preserves the public Alpha 125 source and adds the bundled App frontend. Unpublished original Alpha 126/127 bytes remain unrecovered; these are individually rebuilt slices, not hash-identical copies.
- Rebuilt same App menu: device-control affordance, explicit legacy Nachlauf editor link and validated neighboring minute values, local Styx inquiry and separate chat handoff with return, stock-only detection on two exact unknown-command responses, direct read-only stock inventory and shared spatial Brain, original entity link and bounded sensor/light history. Stock motion is a two-zone observed sequence comparison within 45 seconds; stock scene preview only for positively identified individual Hue lamps, no save or activation.
- Rebuilt explicit finite legacy Habitus observer with fresh direct eligibility checks and invalidation on scope/connection changes; test data only. Legacy label settings handoff and scene preview UI exist; scene adapter still being completed. Existing full native frontend remains available where matching Core authority is present. No new native installation or automatic sidebar change.
- Recovery browser tool: ordinary downloaded Playwright WebKit wrapper works for loopback. Current combined native synthetic preflight, App server with mocked Ingress/stock WS, source module checks, and focused UI tests succeeded. Real HA Core runtime for the rebuilt source remains unavailable locally (Python 3.14/HA Core dependency environment lost); previous genuine Core tests relate to lost prior code, not this new tree. No physical phone, Store launch or household test.
- No separate native package publishing, no extra auth tokens, no remote write or live installation. The regular GitHub source update remains subject to existing platform approval.

## Reconstruction status, 16:33 MEZ

- Candidate version incremented to App Alpha 127; local release source preflight against published Alpha 124 passed before final timeline addition. Not a published release.
- Legacy scene snapshot supports explicit one-to-five eligible ordinary lights and exact two-pass identity/state checks, including explicit OFF and valid brightness, no save or activation. Legacy timeline reads at most two hours of the anchor and strictly scoped lamps on explicit click, preserving observed events and gaps with no causal interpretation or Undo. Both are now mounted through the actual App facade. The fixtures use mocked HA WebSocket/Recorder responses, not actual Core.
- New tests are added to the existing CI jobs; exact remote CI remains outstanding. The old native integration is not modified or independently published.

## Separate follow-up after the Alpha 127 freeze

- Frozen Alpha 127 remains `1bb72087`; subsequent commits are a local follow-up only, not a release.
- A bounded, explicit 30-second stock-only activity window uses the already authenticated state stream; current-state markers, separate four read-only registry invalidation subscriptions, no polling, no inferred causes. The test fixture checks cleanup, scope change and route return.
- Stock inventory shows passive current values for direct media, climate, socket/switch and vacuum entities. Camera original detail is explicit; no image/stream read. These remain read-only stock fallbacks; all genuine Core and live tests are still outstanding.

### Local regression evidence, 16:43 MEZ

Frozen `1bb72087`: 185/185 standard JS tests and 31 targeted checks passed.
Full isolated Python discovery ran 1680 tests: 1668 passed, 5 skipped, seven
errors on Unix-domain-socket creation with `PermissionError: Operation not
permitted` in the current execution environment. This is not a green full suite;
no policy or socket workaround was attempted. Exact CI in its ordinary supported
runner remains required. In the follow-up complete stock-entry browser run an
obsolete expected menu list omitted the already implemented Styx zone lookup; a
fixture correction is being investigated while preserving the route. No release
or live state changed.
