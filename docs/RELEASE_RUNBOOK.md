# PilotSuite release routine

Required entry point for every release/deployment (ADR-026). Read AI_CONTEXT.md,
CURRENT_STATE.md and docs/RELEASE_STATE.json first, then this procedure.
Latest receipts supersede older blockers. Never restart project discovery from chat.
One canonical repository, one app: GreenhillEfka/pilotsuite / 0d79c5e8_pilotsuite.

## Current release cadence (2026-12-24)

There is one planned morning publication gate per day, **06:00 Europe/Berlin**,
first used on 24 December 2026, replacing the 00:00/12:00/18:00 slots.
Five-minute Technik/Design/Struktur/Gefühl/Integrität/Observer checkpoints
on the same board prepare the candidate; they do not independently publish it. Bind CI to the exact candidate before the
morning review. Do not retry unchanged checks without evidence of a transient
failure; after a fix, re-run the affected scope and final exact release gate.
If the morning candidate misses a release criterion, report the blocker rather
than publishing an unverified artifact. Publication is independent of Store
availability, Home Assistant auto-update and explicit installation. See the
[current state](../CURRENT_STATE.md) for the public baseline; old examples in
this runbook and the historical installation sections of the JSON receipt
are not current install facts. Its separate `published_source` records the verified public Alpha 143 source
`22b3ae8b1fcd6093b3708f36371c073f1d2d5af8` and native publication metadata.
Do not modify archived installation observations when advancing that receipt.
Any subsequent development candidate remains distinct from this prior publication.
An extra release can be prepared from an explicit, authenticated owner request
recorded in the Development Hub. The request keeps the usual source, test and
publication checks; a task entry or work in progress is not a live release.

## 1. Resume, do not repeat

Read live metadata using ha_get_app with slug 0d79c5e8_pilotsuite. Fetch canonical
main, open PRs/branches, rules and Actions. Preserve other work.

| Fresh result | Next action |
|---|---|
| Installed equals target | Do not update, rebuild, restart or create another pre-update backup; perform only pending acceptance |
| Target offered, different installed version | Skip Store refresh; verify source/CI and scoped backup |
| Target not offered | Use the native ha_manage_app(action="check_updates") when available; reread metadata, never install an unrelated version |
| Backup request accepted but not yet listed | Check completion; do not replay creation |
| Update outcome unknown | Read durable app state and logs/jobs before doing anything else |
| Endpoint returns Unauthorized | Stop that route; do not infer all HA operations are denied or alter permissions |

Confirm release-specific authorization and act within its exact scope.
This public runbook does not authorize an update, start, stop, restart, backup,
configuration change or activation itself. A PilotSuite-only approval does
not extend to other apps, HA Core/Supervisor/host, automations, providers,
devices or ongoing learning.

## 2. Candidate and exact source evidence

Behavioral changes require a new version across VERSION, config.yaml, package
VERSION, Dockerfile BUILD_VERSION and DOCS release marker; update both changelogs.
Documentation-only receipts do not require another release.

Run repository contracts, Python and JS tests; commit; then run:

```sh
python scripts/release_preflight.py --candidate CANDIDATE_SHA --published PREVIOUS_PUBLISHED_SHA
```

Replace placeholders with resolved commits, not the installed version. This is a
read-only source check, not an installer. Record commit, repository tree and app tree.
Wait for the exact required PR checks, including Python/JS, Browser/WebKit,
container and the pinned isolated Core gates where applicable. Recheck base/open PRs,
merge without force, then verify exact main CI. An earlier green run is insufficient.

Source association for the normal Store workflow:
- canonical repository identity and offered version must match the tested release;
- resolve the published release commit and compare the app tree through current main;
- do not reuse a version for a changed app tree; ambiguity stops the update;
- if Supervisor exposes a checkout SHA, compare it;
- if it does not, record repository/version/app-tree association explicitly, not an
  independently verified checkout SHA or installed-image attestation.

Store metadata alone is not a cryptographic source proof. Do not invent one.
Alpha.16's concrete association and limitation remain in Git history.

### Fast local browser-contract check before pushing

For changes to the App menu, native asset ownership or Brain live behavior,
run the existing focused browser fixtures on the exact candidate **before**
starting remote CI. Use the same installed Python dependencies, Playwright
and browser as CI where available. These commands start disposable loopback
fixtures; no Home Assistant account, Store access or real devices are needed.

    python scripts/sync_app_panel_assets.py --check
    PILOTSUITE_BROWSER_ENGINE=webkit node scripts/test_stock_entry_browser.cjs --phase=fresh
    PILOTSUITE_EXPECT_BRAIN_PATH_TRANSPORT=1 PILOTSUITE_TEST_BRAIN_ACTIVE_PATH_CUE=1 \
      PILOTSUITE_TEST_LEGACY_BRAIN_CONTROL=1 PILOTSUITE_EDITOR_TEST_WIDTH=320 \
      node scripts/test_legacy_habitus_app_ingress.cjs

The stock fixture checks the actual local Ingress navigation and pre-login
visibility of the label link. The focused Brain fixture checks the authorized
state stream and counts trace requests (no poll after a raw presence change;
one refresh for a scoped timer event; no refresh after leaving or disconnect).
For an App module move, also check the existing framed fault injection in
`scripts/test_stock_ingress_auth_browser.cjs` targets the URL the App actually
imports, not the Companion module with the same filename. Run that framed
check with disposable Core when available. Run
`node scripts/test_brain_galaxy_browser.cjs` for Brain/legend navigation if
Chromium is available; its mobile gesture test requires Chromium CDP.
Record any unavailable runner as untested. Do not substitute these checks
for exact-commit remote CI or target-system acceptance.

**Optional genuine native end-to-end read-only check.** With the local
Playwright/WebKit setup and a pinned disposable Core interpreter, use:

    PILOTSUITE_EXPECTED_CORE=2026.12.3 HA_PROTOCOL_PYTHON=/path/to/core-python \
      node scripts/test_disposable_ha_zone_inline_history_browser.cjs --brain-original-composite

For Core 2026.12.2, set both the expected version and interpreter accordingly.
The composite retains the standalone four-reference-chart and generic sensor
Recorder assertions, including gaps and bounded requests, and adds normal
one-session sidebar entry, the same sensor's Mini/Full Brain and actual HA
original dialog, closing focus, browser Back and zero service calls or new
windows at 320 and 1280 px. It qualifies isolated real Core, not installed HA,
a live household or physical-phone behavior.

There is currently no standalone `test_disposable_ha_zone_inline_history_browser.cjs`
invocation in `ci.yml` or the integrated WebKit acceptance script. Do not
replace the existing framed App authentication, native inert-light, or active
trace/original-modal CI cases with this optional passive flow: their distinct
write, trace and App-route assertions are not a subset. Run the composite in
local acceptance when changes affect this end-to-end path; no additional CI
job or duplicate chart run is implied.

### Paired app and native Home Assistant component

If native code changes as part of a paired product delivery, even with an
unchanged wire protocol, the app and `pilotsuite_single_action` are one logical
release, though Home Assistant installs them independently. Advance the App
version in the committed candidate and advance the native version for changed
native product bytes: the App's five markers and two
changelogs, the native manifest, and regenerate the existing native build
identity (`python scripts/sync_native_build_identity.py --write`) before the
commit. Check assets, Wiki/API, and all required CI gates against that exact
commit. Run the existing source check with the actual previous *published*
App source and previous verified canonical native source (not installed
versions, an unrelated historical receipt or an assertion of native publication):

```sh
python scripts/release_preflight.py --candidate CANDIDATE_SHA \
  --published PREVIOUS_PUBLISHED_APP_SHA --previous-native-source PREVIOUS_VERIFIED_NATIVE_SHA \
  --companion-version NATIVE_VERSION --control-protocol PROTOCOL
```

The existing CI source gate applies this product-tree version rule before
merge: compare the exact trusted PR base (or exact trusted pre-push main
commit on a main push, never a possibly stale saved receipt), require
both App and native bytes to be identical for same-App-version changes, and
require a strictly newer native manifest version for changed native bytes
under a newer App version. Removal or rollback is not a release. A first
native adoption needs a newer App version and a verified legacy prior history
without that native path. Root-only documentation with unchanged product
trees is still allowed.

The paired check requires a strictly newer App version, a strictly newer
native version if its exact product tree changed (unchanged tree may retain
its version), and exact ancestry from both source commits, including when
they coincide. It also checks the App Wiki target/DOCS heading and the changed
native's embedded Wiki source and API version against that exact commit.

At the authorized freeze, version only the frozen candidate, never the active
installation or historical receipts. App Alpha141/native 0.1.13 was a
historical delivery; the current public baseline is recorded in
[CURRENT_STATE.md](../CURRENT_STATE.md) and `RELEASE_STATE.json.published_source`.
Do not modify immutable release assets. For the next release revalidate that
public baseline, the exact previous canonical main source and freeze SHA
before these ordered local changes (protocol remains 3 unless separately
reviewed):

1. Update `VERSION`, `pilotsuite/config.yaml`, package `__init__.py` VERSION,
   Dockerfile BUILD_VERSION and both DOCS current-version strings. Add one
   reviewed dated entry to each changelog; keep historical notes unchanged.
   Update `PROJECT_WIKI_TARGET` only after reviewing the new edition, and the
   native manifest's version. Do not globally replace historical fixture data.
2. Regenerate `python scripts/sync_native_wiki.py` and
   `PYTHONPATH=pilotsuite python scripts/sync_native_app_openapi.py` from that
   source. Each may create a uniquely named `.bak` beside its output. Verify and
   move only those generator-created backups into a separate private backup
   directory **outside** the native package; never delete or commit them. The
   approved native inventory deliberately rejects unlisted files.
3. Run `python scripts/sync_native_build_identity.py --write` only after those
   generated outputs are final. At the explicit authorized freeze only, add
   the deliberate marker below before comprehensive candidate checks. Verify
   its closed schema, version pair, protocol and exact prior App/native source
   association with canonical main-before; review the full diff and commit the
   frozen candidate. Then run build identity, App asset, Wiki, Swagger/API,
   repository invariant and required local tests on that exact committed source,
   including the deliberate marker. Run the existing paired read-only preflight
   and `build_native_marketplace_zip.py --ref <exact SHA> --output-dir <scratch>`;
   verify candidate-only receipt/source reproduction before remote CI. Any fix
   requires a new exact candidate and corresponding checks. Do not create a local
   release/tag or change the historical release receipt to make a preflight pass.
   All six exact official tests remain mandatory.

Record the component tree as well as the app tree,
reproduce the native ZIP/receipt from that exact candidate, then verify both
artifacts against the same tested commit. App Store availability does not
prove that the matching component is installed. Do not call a partial
installation a combined release.

The current native CI artifact `pilotsuite-native-installable` contains the
exact `pilotsuite-native.zip` and `pilotsuite-native-receipt.json`. The receipt
binds the full candidate SHA, repository/App/native trees, App and native
versions, native domain, ZIP member count and SHA-256. It is reproducible source
evidence only, not CI success, release publication, Marketplace ownership or
installation. In disposable Core 2026.12.2 and .3, the actual Marketplace
content writer replaced the existing 0.1.7 domain using the exact 0.1.10 ZIP
bytes. A rejected wrong-domain ZIP restored the previous code byte-for-byte;
the successful upgrade and separately verified old-code rollback preserved
YAML ownership and the legacy scene. This was local-byte fixture delivery,
not Marketplace catalog ownership, remote availability, a household update
or a 0.1.9 adoption test.
Before a future Marketplace publication, obtain the artifact from the exact
passing run and check both files using the local already-approved release tag:

```sh
python scripts/native_marketplace_release_preflight.py --asset pilotsuite-native.zip \
  --receipt pilotsuite-native-receipt.json --tag NATIVE_VERSION --ci-commit CANDIDATE_SHA
```

The command reproduces the package and receipt from the cited commit and
requires the tag to peel to that commit, but does not check remote CI, create
a tag, publish, download to HA or restart Core. CI uses `--candidate-only` before
any tag exists. Never treat a sidecar or successfully extracted disposable
package as proof that the owner's existing integration is managed by Marketplace.

### Deliberate native delivery on canonical main

The conditional native-delivery job is separate from the existing six test
gates. Ordinary commits and PRs do not publish; a development candidate can
inherit a historical release-intent file, but unchanged intent is a no-op.
Only an authorized daily or manual release commit on canonical main may
add/change `docs/RELEASE_INTENT.json` together
with a new App version. The closed schema is:

```json
{
  "schema": "pilotsuite-release-intent/1",
  "mode": "manual",
  "app_version": "APP_VERSION",
  "native_version": "NATIVE_VERSION",
  "control_protocol": 3,
  "previous_app_source": "EXACT_PREVIOUS_PUBLISHED_APP_SHA",
  "previous_native_source": "EXACT_PREVIOUS_VERIFIED_NATIVE_SHA"
}
```

This is a schema example, **not an authorization or executable marker**.
Use `daily` for the agreed automatic release or `manual` only for an explicitly
requested release. The prior native source does not establish that the native
asset was published or installed. Both previous source product trees must
match main immediately before the push; merely naming an older ancestor is
insufficient. No version reuse for changed native bytes. For the next release,
the verified Alpha138 CI source artifact identifies exact tested commit
`91458229b681038e20fcfabd7aeac7edb0987069` (App 0.1.0-alpha.138, native manifest
0.1.10). This is historical source evidence, not proof that the commit is still
canonical main. Recheck canonical main and actual published App source before
preparing an authorized marker; main immediately before the release push is
the product-tree comparison authority, not a stale saved SHA, an installed
version or a claim of native publication or Marketplace ownership.

On a non-forced main push the delivery job waits on all six exact same-run
successful jobs, downloads that run's native ZIP and receipt, reproduces both
from the exact commit, checks the intent's source lineage and current main,
then uses job-scoped GitHub authentication to create a native-version tag and
release draft. It refuses to overwrite assets or alter a mismatched release;
readback of asset IDs and bytes precedes publication of the exact draft, and
another readback follows publication. An exact completed release is a no-op.
No external CLI login, personal token, new repository, parallel Store or generic
publisher is needed. Treat only the six named jobs `test`, `container`, `browser`,
`Zone operation and navigation on WebKit`, `Reproducible source checkout`, and
`Disposable Home Assistant protocol` as the test gate. The additional job is
`Native release delivery (conditional, not a test gate)`; its skipped/no-op
success is **not** release evidence. A successful actual delivery reports JSON
with `native_release` (`published_verified` or `already_published`), `native_version`,
`commit`, `release_id`, `asset_ids`, and `asset_sha256` for both ZIP and receipt.
Re-read the canonical release and peel the tag to the same full tested SHA;
verify published (not draft) status, exact asset IDs, and both downloaded SHA-256
values against that report and the reproduced candidate. Then independently
record the Store/Marketplace version offered, installed native version and
loaded runtime/build identity; none follows merely from successful delivery.
Repository permissions/tag protection can still deny the operation; a denied
or uncertain result is not proof of publication. GitHub
does not offer an atomic compare-and-swap spanning the main ref and release
publish APIs: serialize delivery jobs, recheck main before each mutation and
never force a tag or retry an uncertain release without verified state.

Before acting on the target, verify that Marketplace actually owns the canonical
repository/domain (or stop and record the unresolved adoption path). Keep the
original YAML/config-entry owner and agree a scoped configuration backup and
verified previous package/restore; use the existing integration's supported
update, never create a second entry, then one planned Core restart if code
changed. Verify exact loaded native build and existing zone/scene identity.
Use the existing native PilotSuite → Einstellungen (without selecting a zone)
→ Version und Sicherungen → PilotSuite-Status prüfen; this is an administrator's
read-only diagnostics action. Compare the loaded integration version and native
backend ID, and the frontend's advertised package stamp, to the expected exact
ZIP source and receipt. The entry stamp is not proof of every cached/imported
browser file. The diagnostics' installed/offered Store state concerns only the
Supervisor App; verify actual Marketplace native offer and installation
separately. The status screen cannot establish Marketplace ownership, the native version on
disk, the native version offered, a pending native restart, or publication.
A YAML/config-entry label describes the configuration owner, not the package
manager. The absence of a native update entity is not evidence that the native
package is current or absent: stock Marketplace creates update entities for
repositories it records as installed.

For the existing canonical repository in Home Assistant Marketplace, inspect
its installed version and offered version separately. If needed, use its
existing menu **Informationen aktualisieren** once; this refreshes repository
metadata, not the package, and does not restart Core. Do not retry a denied
metadata read through an undocumented route.

| Observed native package state | Next supported step |
| --- | --- |
| Marketplace ownership established; offered version is the exact verified newer release | Verify the existing configuration backup and rollback package; use the original Marketplace update action. |
| Exact new package already installed; restart pending and loaded backend still older | Verify staged identity and backup; perform one planned Core restart, not another installation. |
| Installed and offered versions both older | Refresh the existing repository metadata once, then inspect again. |
| Repository absent/uninstalled, ownership unclear, or reported versions contradictory | Stop. Preserve the current YAML/config-entry owner and plan a backed-up adoption or repair separately. |
| Loaded backend and expected native package match, but UI looks older | Reload the existing browser view and inspect its package stamp before considering a restart. |

The supported App Store and Marketplace are two package-manager operations,
not a single atomic installation. App-only updates do not require a Core restart;
loaded native Python code generally requires one after a confirmed package
change. Do not create another integration entry or use an App background file
writer to imitate Marketplace. Stock Core sources for this distinction:
[2026.12.2 installed update entities](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/marketplace/update.py),
[2026.12.3 installed update entities](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/marketplace/update.py),
[2026.12.3 repository metadata refresh](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/marketplace/websocket/repository.py)
and [2026.12.3 integration installer](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/marketplace/repositories/integration.py).

Rollback means the old build and same identities are verified again,
not just restoring a ZIP. The already documented ordinary-panel/browser/phone/chart
checks remain separate.

#### P0: one ordinary native entry and visible zone history

The accepted product target is one ordinary **PilotSuite** Home Assistant panel
using the current HA session, with the App retained as its background service.
Verify the actual registered native entry and full existing feature parity
before retiring the old App-facing entry. Hiding a sidebar item alone proves
neither parity nor one installation/update path. A normal App connection
check must not silently navigate to the native panel or prompt for a second
login. Containment which leaves the embedded App disconnected is not a
completed connection or migration.

Record the exact paired native artifact, delivery channel, backend source
identity and loaded native entry's package identity, separately from Store
metadata and the App runtime. An entry-reported package stamp is not evidence
of every cached/imported frontend byte. In the actual target HA session,
exercise the ordinary native entry over normal HTTP and HTTPS and in the real
iPhone Home Assistant App; record Back/reopen retaining the selected zone and
no additional login, popup or App-to-native redirect. Isolated Core and phone
viewport emulation are valuable prechecks, not a physical iPhone result.

In an opened native zone (and subroom), every eligible visible numeric sensor
must show its scoped history automatically, without a click. Check that the
permanent balloon on the final real Recorder point contains its value and
unit. A different or unknown current reading remains separately identified;
only an exact matching currently attested reading may replace its separate
number. Do not invent a current point, fill a history gap, mix units, or turn
missing/unauthorized history into zero. Show unavailable history explicitly.
Verify a permitted sensor, a missing/denied sample and a real gap on the exact
installed pair, with the existing bounded read and no household actuation.

Absent target proof keeps this P0 open; release notes must not call it fixed,
live or a complete migration on the basis of local tests, a build or Store
availability. The ordinary 06:00 and explicit manual release gates may still
consider independently eligible changes that meet their own checks. Incomplete
P0 work must not be counted as eligible or included under a claim that the
single native product is complete.

Before publishing a combined release, use the canonical five-strand matrix in
[NEXT_COMBINED_RELEASE_ACCEPTANCE.md](NEXT_COMBINED_RELEASE_ACCEPTANCE.md#fünf-prüfbare-lieferstränge).
Record the exact candidate and evidence tier for each path, including an explicit
open or not-applicable status and reason where functionality is unavailable. A
green CI run alone is not target-system acceptance. The following checks complement
that matrix, rather than replace any of its five strands:

- **Zones and scenes:** open the authenticated zone panel; verify all Habitus
  zones, aggregate summaries and the existing subroom links. Check that the
  real target bindings and permissions match the existing controls, scenes and
  zone-end actions. Test dispatch and feedback on disposable HA only. A scene
  call being accepted is not proof the physical scene was applied.
- **Brain and Styx:** use a real automation trace in disposable HA to verify
  correct trigger, executed branch, and the same receipt in Styx. An unmatched
  sensor or device event must not light a confirmed edge. Test an authorized,
  selected sensor against real Recorder data, including the no-data state.
- **Automation parameters:** from the panel, confirm a scoped write to an
  existing helper in disposable HA, reread the saved value, and verify that a
  stale proposal fails without a write. Editing a helper does not directly
  dispatch an actuator. Report unsupported values honestly; do not describe
  parameter editing as arbitrary automation editing.
- **Habitus and settings:** distinguish complete scoped observation, witnessed
  arrivals/actions, counterexamples and missing coverage; record settings and
  diagnostic access separately. An observation does not establish a quality
  rating, recommendation or automatic change.
- **Movement routes:** verify each direction independently, explicit unknown
  coverage, and the difference between configured topology, historical sequence
  and live activity. A proposal preview cannot save a rule or track a person.
- **Zone activity and Undo:** prove the scoped receipt, eligible individual
  reversal and preview; report unsupported or fenced recovery as such. Scene
  draft, durable save, live preview, reversal and physical effect are distinct
  outcomes.

For a change to the Habitus workspace, record separate desktop and iPhone-width
results through the registered user entry. Start without a zone selected and
exercise menu → zone → subroom → device tile → return without losing the zone.
On disposable HA only, prove an already authorized light uses one deliberate
gesture, an actual dimmable leaf accepts a brightness change, and an unavailable,
denied or non-dimmable device never offers the wrong action. Label any route
that still requires a separate panel; an opener link is not in-view operation.
Verify the existing HA dashboard through the installed Core's parsed interface,
including an aggregate and two nested subrooms; passing a mock with only a flat
dictionary does not establish that the real adapter works.

For the Brain, assert that the production entry can read the live endpoint
without a server error, the selected zone's input node lights directly in the
graphic, and only independently authenticated, current rule evidence marks a
directed edge as confirmed live. Configured topology and historical paths may
remain visible with their distinct styles, without implying current execution.
At phone width, verify silhouette, legible hit regions, semantic zoom and return
to the overview. Distinguish an unavailable stream, a quiet zone and the
optional example. Never use a simulation to pass the real-data acceptance.

The app-only backup below does not contain the native component or its storage.
Before paired deployment, independently back up and verify the component and
its state and establish a rollback for both parts. Any required Core restart
needs its own authorized scope. Verify the panel was loaded with the expected
protocol as well as the app version; check runtime and navigation without
targeting real devices. No test scene or test actuator call in the household.

## 3. Scoped backup: create, then verify through the native API

With auto_update enabled, complete a scoped backup before publishing a new version;
automatic installation could otherwise precede the manual step. Do not change that
option. Immediately before deployment, recheck installed version and backup freshness.

Read current hassio partial-service fields. Through ha_call_service:

```json
{
  "domain": "hassio",
  "service": "backup_partial",
  "data": {
    "name": "PilotSuite PREVIOUS before TARGET",
    "apps": ["0d79c5e8_pilotsuite"],
    "homeassistant": false,
    "homeassistant_exclude_database": true,
    "folders": []
  },
  "wait": false
}
```

Find the matching completed backup using ha_manage_backup:
`{"scope":"snapshot","action":"list","limit":5}`.
A successful service response is not completion. Do not use snapshot create/restore,
which are full-HA operations.

**Verified detail read**, through ha_call_service with the same configured credentials:

```json
{"ws_command":"backup/details","data":{"backup_id":"COMPLETED_BACKUP_ID"}}
```

Require result.agent_errors empty, except for the standing authorization below,
and independently verify result.backup:
- addons contains exactly PilotSuite's slug and the installed previous version;
- failed_addons, failed_agent_ids and failed_folders are empty;
- homeassistant_included and database_included false; folders empty;
- expected date and nonzero agents size; unprotected, or an available approved key.

Standing user authorization, 2026-09-30: “ja immer”, directly answering the
disclosed Alpha.73 local-backup exception. Additional Synology agents may report
only `Failed to list backups` when a fresh, completed local `hassio.local` backup
independently meets every scope/version/size/failed-component condition above.
Do not ask again for that same narrow exception. Record the errors and the local
verification in each release receipt; do not claim off-device resilience or a
successful restore test. Any other error, missing local confirmation or actual
failed component remains a stop condition. This grants no NAS/backup settings
changes and does not waive source, CI or runtime acceptance.

Standard app backup covers the app and its data/options. This is metadata
verification, not archive extraction or a live restore drill. Missing confirmation
stops deployment. Never publish options, household data, tokens or backup archives.
A backup may itself stop/start PilotSuite; verify health afterwards.

## 4. Store and update once

If target is already offered, do not refresh the Store. If a refresh is needed,
prefer the first-class HA-MCP action, verified working on 2026-09-23:

```json
{"action":"check_updates"}
```

Call this through ha_manage_app **without slug or repository**. It reloads Store
metadata and installs nothing. Then reread ha_get_app(slug="0d79c5e8_pilotsuite"):
compare installed `version` and offered `version_latest`; a successful refresh
alone does not prove the target is offered or installed. Ignore unrelated pending
app updates. If the native action returns an error, stop that route and record it.

The underlying Supervisor operation is POST /store/reload. The old custom bridge
was denied; the successful native action does not authorize retrying that bridge,
trying path variants, spoofing headers or changing permissions. If the native action
is unavailable, leave installation pending unless another already authorized,
documented supported session exists. Do not ask again for already granted scope.

After source/CI and backup gates, reread installed/offered versions. If target is
already installed, skip. Otherwise use exactly:

```json
{"slug":"0d79c5e8_pilotsuite","action":"update"}
```

through ha_manage_app. Do not add a speculative restart. On timeout, inspect version,
state and logs before any retry. Preserve all options, roles, consents and automations.

## 5. Runtime acceptance and scoped recovery

Read ha_get_app and ha_get_logs(source=supervisor, slug=0d79c5e8_pilotsuite).
Require target installed/started, target in startup log, unchanged authorized runtime
mode and execution gates, connected stream, fresh snapshot, readiness and resolved
zone. Compare mode to the fresh pre-update baseline and RELEASE_STATE; current
presence_adoption_review must not be mislabeled hard_read_only. Separately verify
READ_ONLY_RELEASE/general Apply and preserve already-existing bounded executors;
an update never grants new execution authority. Allow initial connection
setup to finish; do not misclassify its first not-ready line as a regression.

If a regression requires recovery, restore only the pre-update PilotSuite app/data
using ha_call_service with domain hassio, service restore_partial and:

```json
{"slug":"VERIFIED_BACKUP_ID","apps":["0d79c5e8_pilotsuite"],"homeassistant":false,"folders":[]}
```

This overwrites PilotSuite data since that backup; never do a live test restore.
No full restore, other app, HA/Core/Supervisor/host restart. Verify previous
version/data/health afterwards. If safe recovery cannot be established, stop and report.

## 6. Browser acceptance and durable handoff

In an authenticated real HA Ingress session, verify HTML, JS, CSS and APIs plus
navigation, guide and workbench. No role/consent/feedback edits, imports or actuator
calls for acceptance. An internal HTTP 200 is not browser acceptance. Never spoof
Ingress headers, expose a port or weaken access. With no session, mark UI pending;
do not undo a healthy installation merely because browser access is unavailable.

Update the public `published_source` in RELEASE_STATE.json and CURRENT_STATE
with exact publication/CI evidence. Preserve historical receipt and capability
ledger entries. Keep target backup, installation, loaded build, runtime and
browser acceptance separate in authorized private operational records; do not
copy target-specific telemetry or user information into public documentation.
Record one concrete next task. Keep final PR/main CI receipts in the PR; avoid creating another
documentation PR solely to record a documentation CI run. Keep current handoffs
concise; preserve historical ledgers separately and link them rather than repeatedly
prepending obsolete live versions and blockers.

## Verified operational facts (2026-09-23)

- Alpha.21: the native ha_manage_app(action="check_updates") succeeded and moved the
  offered version from alpha.18 to alpha.21. Fresh backup ae7a3fba completed and
  native backup/details verified only alpha.18 app/data/options, no failed components,
  no HA/database/folders, 53,964,800 bytes and no encryption-key requirement.
  Release CI 35914643847 and current-main CI 35915002481 passed; app tree remained
  3228fa2b5cae4d0db00dc7646aa6e39bb43b6b77. One normal update completed; Supervisor
  and startup/readiness logs verified alpha.21 started and hard_read_only, ready,
  connected, fresh and zone-resolved. Options matched before/after. No extra restart,
  permissions change, other-app update, role/consent change or actor call occurred.
  Authenticated live browser and app automation/config capability acceptance remain
  pending. This is a historical example, not current target acceptance.
- Alpha.18 update repeated the working routine: ha_get_app offered alpha.18 while
  alpha.17 ran; fresh hassio.backup_partial with apps [0d79c5e8_pilotsuite]; list
  completion; native backup/details verified b6c90eb0 and alpha.17 app/data/options;
  exact source CI and unchanged app tree checked; one ha_manage_app(action=update);
  ha_get_app and startup/readiness logs confirmed alpha.18, started, hard_read_only,
  connected stream, fresh snapshot and resolved zone. No separate restart needed.
- Store availability and installation permission are different gates. Alpha.18 was
  already offered at the successful deployment check; no Store refresh was needed
  or performed then. Alpha.21 now verifies the native refresh action, not the
  previously denied custom /store/reload bridge.
- Keep the live outcome and exact next action in the authorized private delivery
  record; keep public source evidence separate. Do not recreate this routine
  each turn.
- Native backup/details worked for d454e834 and 95bb73d4 with existing credentials.
- The earlier hassio/api backup-info call was denied. That gateway result did not
  establish a general backup permission failure. Do not repeat the old blocker.
- Store already offered alpha.16; no refresh was necessary.
- Fresh scoped backup followed by one ha_manage_app update succeeded.
- No automatic re-enabling of a paused recurring task is part of a release.

References: [HA partial backup](https://www.home-assistant.io/actions/hassio.backup_partial/),
[partial restore](https://www.home-assistant.io/actions/hassio.restore_partial/),
[native backup WebSocket handlers](https://github.com/home-assistant/core/blob/dev/homeassistant/components/backup/websocket.py).
Instance service schemas take precedence over examples; HA services use apps,
while some Supervisor HTTP schemas use addons.
