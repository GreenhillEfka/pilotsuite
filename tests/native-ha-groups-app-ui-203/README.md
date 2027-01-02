# Stage3 N10 / 393px: isolated real HA UI read observation

This **additive test-only** branch starts at exact public Stage2 commit
`edb745a274abd4a30317eed5d5488af2de783e43`; its only trigger is a push to
`test/ha-groups-app-ui-203`. No PR/merge/release, product changes or house
access are part of this test. No production addresses/credentials are used.
All devices, groups, labels, rooms and users are artificial in a fresh Core.

## Exact unchanged prerequisites

- HA Core `2026.12.3`, public commit `88cf139e2cae5a6b00e7c4ee747b0cf28178b572`,
  tree `f8acf2f6ed4339d4d5f0892394c280404efd0252`.
- Product release source `ee4728bb5260d1be2e6fbc58bc007f4dda0ab049`, tree
  `7897bc42bf1ba805d665f4ea9238aa1d332de97e`: exactly 81 hashed source blobs,
  including 60 served web assets; predecessor 8 and 19 file sets remain exact.
- Previous Stage2 run 53315308734, job 165111430067, actually verified
  24 native + 7 read projection + 4 Gateway backend cases. The new job
  re-executes their existing drivers, manifests, test files, exact case IDs,
  native bootstrap, capture proofs and checks **unchanged** before N10.
- Separate Python 3.14.11 runtimes for Core (aiohttp 3.14.5) and product
  Gateway (aiohttp 3.13.5, websockets 16.0). Real native frontend is pinned
  to `20261125.7`, Playwright WebKit to `1.62.1` (same named product CI pins).
- Public dependency/source provisioning precedes runtime. Runtime is in a
  new network namespace with only loopback, no default route, dropped
  privileges, cleaned environment. Product blobs are materialized offline;
  unknown lazy Git fetches and all out-of-scope requests fail closed.

## Narrow target, not a proof of an Options adapter

The new browser observation opens the actual native HA host and actual
InstalledApp handler with exact product UI bytes at 393px. It checks all four
canonical roles, keyboard entry, a held genuine old zone response and newer
zone targets/scope, exact verified `/original` route to the native HA dialog,
exact opener focus after close, no commit controls for established groups,
no native operational change, and the original source identities. The
supervisor metadata boundary alone is synthetic and clearly separate from
actual Core WebSocket and real native frontend. The browser does not replace
native `hass-more-info` with a synthetic dialog or inject a fake product
response. There is no Options submission or group membership write.

The host authentication, WS command/arguments, subscriptions and App
Gateway scopes are narrowly bounded. An undocumented or otherwise unproven
native host call, HTTP route, source, argument, reply, owner verification,
request association or native subscription lifetime is a **blocker**, never
a reason to silently forward/drop or cast the data into an existing oracle.
The existing complete 66-case native acceptance oracle is not changed. Even
complete browser observations and a structural trace audit leave all 66
full cases open until the native cleanup and original/common oracle evidence
are independently qualified. This attempt therefore intentionally exits
nonzero (`BLOCKED_NOT_QUALIFIED` or `OBSERVATIONS_ONLY_NOT_QUALIFIED`).

## Public output privacy

The only retained action artifact is a fixed-vocabulary aggregate
`public/summary.json`: exact predecessor counts, source pins, case,
phase/status, closed diagnostic category and optionally a fixed public
protocol name (no actual arbitrary command value), full-gate status. No
raw logs, requests, replies, credentials, tokens, cookies, browser storage,
URLs, session/connection IDs, screenshots or native/HTTP/WS traces are printed
or uploaded. All actual captures, if reached, are ephemeral runner-local
with owner-only permissions; they are used for independent structural checks,
not published. An unrecognised command name is reported generically;
no argument values are included, and there is no automatic allowlist update.

## Qualification boundary

The overlay is locally syntax/manifest checked and passed local pure
contract/privacy tests. Actual Core/frontend/WebKit execution has not yet
been performed in this checkout. A genuine host startup can still demand a
new precisely qualified read; if so the exact failing phase and safe
blocker category are reported, and no new permissions are implied. The
previous 24+7+4 successes are not represented as a successful N10.

## Follow-up to the observed Core-start blocker

Initial isolated UI run 53319510717 / job 165124787255 on test-only
`9c1e25c513c7891ef5a6ae6df3d44e44ba5cfed2` reached `core_start` but did not
produce a native fixture Ready proof (`BLOCKED_NOT_QUALIFIED`). Because the
former public summary was deliberately non-diagnostic at that phase, the
actual exception is not available; no cause is claimed. This narrow delta
reports an enumerated Core startup phase, optional fixed fixture-role label,
exception class and child-IPC failure class. No original exception text,
paths, values, native IDs, logs, token, screenshot or session material leaves
the ephemeral runner. The readiness check explicitly requires the native
frontend/http/api/websocket/config components to have loaded and the real
native group component to be set up before creating the artificial groups.
The existing native group config flow, real entry registration and all N10
read boundaries remain unchanged. Core Ready/Audit is allowed only after the
corresponding fixture milestone, and early child exit/spawn error/invalid
message/deadline is terminal, even if it happens before the first waiter.

The follow-up must be a single exact test-only commit directly after
`9c1e25c513c7891ef5a6ae6df3d44e44ba5cfed2`; manifest preflight still proves
all earlier test files and pinned public source identity unchanged except
this enumerated correction. Core execution remains to be demonstrated in
isolated CI, and all 66 full cases remain open.

## Exact offline-bootstrap dependency correction

Second isolated UI attempt run 53320830750 on
`8a2b60a5d7898d270db60930bf008cb2556f76d8` reported `core_bootstrap`,
`pin_or_assertion`, `process_exit`, before `bootstrap_components`. This
is not an N10 result. At pinned Core `88cf139…`, bootstrap can return None
at exactly four locations: base storage loading failure (551), essential
Core integrations failure (569), invalid Core config (580), or caught
HomeAssistantError while processing Core config (585). The old assertion
did not distinguish them.

A concrete provisioning omission is evidenced by the same pinned upstream
source: `core_config.py` 367–376 sets up the **default TOTP MFA module**;
`auth/mfa_modules/totp.py` declares `pyotp==2.10.0` and
`PyQRCode==1.2.1`, which `_load_mfa_module` resolves before authentication
is ready. Our earlier online provisioning explicitly installed neither;
the Core/pytest packages do not directly require them. The real product CI
fixture runs normal Core with public package provisioning available; the
native pytest predecessor fixtures cover smaller setup scopes. The N10
runtime is already loopback-only, so absent dependencies cannot be fetched
there. This is a source-proved provisioning deficiency and a plausible
explanation of the previous None, not retrospective proof of its exact
branch or installed transitive package state.

The follow-up verifies the actual native default+fixture startup domain
set and its mandatory/after/discovery dependency closure directly from
immutable public Core source. Exactly 89 roots and 116 native manifest
blobs contribute a bounded list of 23 exact package pins (including the
existing Core packages, native frontend and two default TOTP requirements).
Only absent exact pins are installed in the already authorized public PyPI
provisioning stage; an installed incompatible version blocks. Exact pins
and interpreter dependency checks are repeated before runtime. No broad
all-integrations install, no network expansion, no skipping native package
checks, no disabling default MFA/auth, and no new native host or Gateway
command is introduced. Actual MFA module presence is asserted at startup.

`native_bootstrap_witness.py` temporarily observes only two code objects
from the exact SHA-bound native `bootstrap.py` and `core_config.py` files;
no Core function is replaced, and no frame locals, exception text or raw
logs are read for public output. The four source-verified literal None
returns have separate fixed phase names; the config-error branch additionally
reports the exact `RequirementsNotFound` exception class subtype when
actually observed. An unknown source/branch or nonidentical Core object
blocks. The line observer is restored, and actual native auth/fixture/group
and UI tests remain unchanged. No actual Core UI success is inferred from
this local source and coroutine-tracer work. All 66 full cases remain open.

The new test-only delta must form one commit directly after
`8a2b60a5d7898d270db60930bf008cb2556f76d8`. The old workflow, UI/read/wire
boundaries and previous 24+7+4 qualifications are otherwise unchanged.

## Native sensor group fixture schema correction

Isolated attempt 53322330784 on `6d00dffad8aa0089509b01ce013fa663ffeb7c11`
now passed Core bootstrap and reported `group_flow_submit`, `temperature`,
`other_error`, `process_exit`. A concrete mismatch is established by the
pinned native Group source (`group/config_flow.py` blob
`3f878d43e7ad80ce7e44ea0901bbb6e15a279d17`, lines 112–142, 260–264 and
320–323): the **create** sensor schema extends the basic form only with
`type`. `ignore_non_numeric` belongs to **options**, not the create form.
The earlier fixture supplied it to create. The successful Stage2 fixture
used a native existing ConfigEntry with the options mapping directly; the
pinned upstream tests separately exercise create and Options payloads
(`tests/components/group/test_config_flow.py`, blob
`c70f0c0667ac3589a9aca61a9d46f48f112c92bb`, lines 51–58, 80–115 and
242–294). The exact official schema proves the fixture mismatch; a private
exception message was not retained publicly.

The corrected artificial setup uses the genuine native create flow with
only the accepted fields, then sets `ignore_non_numeric=True` via the actual
native Options flow **only during setup of the newly created artificial
sensor group, before the audited read-only window begins**. This retains
the intended preexisting native mean-group semantics, not an easier default
configuration. Binary presence groups still use native create only. The
fixture checks exact returned/persisted options, unchanged config-entry,
registry and entity identities, member ordering, unchanged visible/enabled
member role and area assignments, actual native mean/Boolean result and
closed setup flows. In particular, the native hide-members callback must not
change these explicitly selected initially visible synthetic sources. None
of these options calls is accessible from the installed product, native host
or Gateway guard, or supported in the audited read-only window.

No existing protocol permissions, workflow/dependency pins, tests, original
N10 acceptance, actual browser assertions, or privacy gates are relaxed.
The fixed new pre-setup phase labels permit a safe blocker if native Options
setup or verification fails, without arbitrary exception data. This
follow-up must be one test-only commit directly after
`6d00dffad8aa0089509b01ce013fa663ffeb7c11`. Native execution of this revised
setup and 393px browser observation has not yet been performed locally; all
66 full app gates remain open.

## Native login HTTP rejection: diagnostic-only follow-up

Run 53323260298 on `a4f71b14b1b931565b59902e61a435aa5237d4c5`
reached the complete native artificial group seed (`seed_ready`), then
reported `native_login` / `unapproved_native_http_read`. The earlier
closed public result deliberately did not reveal the requested path. Its
exact identity is therefore **not known** and no new native HTTP or WS
permission is admitted by this test delta.

Source comparison (both exact public pinned revisions):

- Core `88cf139…`, [`frontend/__init__.py` at 426–456](https://github.com/home-assistant/core/blob/88cf139e2cae5a6b00e7c4ee747b0cf28178b572/homeassistant/components/frontend/__init__.py#L426-L456)
  registers exact static `/sw-modern.js`, `/sw-legacy.js`, their `.map`
  files, `/robots.txt`, `/onboarding.html`, `/static`, `/frontend_latest`,
  `/frontend_es5`, `/auth/authorize`. The present test guard has the
  legacy `/service_worker.js`, not the modern/legacy scripts or maps. It
  intentionally blocks service workers. Static registration is not proof
  of needed access or source provenance in this actual run.
- Frontend tag `20261125.7` is exact commit
  `fdda759a62a4231de9ece48ba06c7b2d26546ecc`.
  [`ha-authorize.ts` at 290–297](https://github.com/home-assistant/frontend/blob/fdda759a62a4231de9ece48ba06c7b2d26546ecc/src/auth/ha-authorize.ts#L290-L297)
  calls `registerServiceWorker` on its own instance. [`register-service-worker.ts` at 51–74](https://github.com/home-assistant/frontend/blob/fdda759a62a4231de9ece48ba06c7b2d26546ecc/src/util/register-service-worker.ts#L51-L74)
  uses `/sw-${BUILD}.js`. This is a plausible documented mismatch, not a
  retrospective observation of the denied request.
- Native login [`_header.html.template`](https://github.com/home-assistant/frontend/blob/fdda759a62a4231de9ece48ba06c7b2d26546ecc/src/html/_header.html.template),
  [`authorize.html.template`](https://github.com/home-assistant/frontend/blob/fdda759a62a4231de9ece48ba06c7b2d26546ecc/src/html/authorize.html.template#L51-L65),
  and [`core.ts` at 80–92](https://github.com/home-assistant/frontend/blob/fdda759a62a4231de9ece48ba06c7b2d26546ecc/src/entrypoints/core.ts#L80-L92)
  use the already scoped manifest, provider, and ordinary static assets.
  [`onboarding/views.py` 102–145](https://github.com/home-assistant/core/blob/88cf139e2cae5a6b00e7c4ee747b0cf28178b572/homeassistant/components/onboarding/views.py#L102-L145)
  documents separate onboarding status/installation-type GET endpoints;
  they are not automatically authorized for an already onboarded fixture.
  No onboarding POST/creation or change is introduced.

This test-only follow-up attaches a fixed-category diagnostic to the existing
**rejected** native read branch, including exact known static-source
candidate, onboarding, unproved static namespace, other API/auth/local or
other path, method, query-presence boolean, actual frame-origin class, and
login milestone. It retains only one aggregate diagnostic and a `multiple`
boolean, never a request list or actual path/query, session, frame identity,
credential, token, exception text or screenshot. A private hashed inventory
of exact static URL paths from the already installed pinned native frontend
package can independently distinguish a real package file from an unknown
path. No inventory path/hash or contents leave the runner; the public proof
is only `exact_pinned_package_file` versus `not_proven`. Even a positive
file proof grants **no** forwarding permission. Service Workers remain
blocked. The original decision always aborts, with no retry/allowlist
change; `n10_native_http.cjs`, Gateway/native WS checks, UI assertions,
workflow, dependency/earlier fixtures and 66-case native oracle are
unchanged. A future narrow source-bound read proposal would require actual
observed category/provenance/arguments and independent qualification.

One exact test-only commit directly after
`a4f71b14b1b931565b59902e61a435aa5237d4c5` can run this diagnostic without
expanding access. It does not claim a native login/UI success or reduce
any of the still-open 66 complete App cases.
