# PilotSuite release routine

Required entry point for every release/deployment (ADR-026). Read AI_CONTEXT.md,
CURRENT_STATE.md and docs/RELEASE_STATE.json first, then this procedure.
Latest receipts supersede older blockers. Never restart project discovery from chat.
One canonical repository, one app: GreenhillEfka/pilotsuite / 0d79c5e8_pilotsuite.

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

Already authorized: PilotSuite update/start/stop/restart, necessary Store refresh,
PilotSuite-only backup and regression recovery. Do not repeatedly ask for the same
authorization. This does not authorize other apps, HA Core/Supervisor/host changes,
config/automation edits, actor calls or enabling learning/autonomy.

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
Wait for exact PR CI: Python/JS, Chromium and amd64 container. Recheck base/open PRs,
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

### Paired app and native Home Assistant component

If the native zone panel protocol changes, the app and `pilotsuite_single_action` are
one release, even though Home Assistant installs them independently. Run the
source check with `--companion-version` and `--control-protocol`, record the
component tree as well as the app tree, and verify both artifacts against the
same tested commit. App Store availability does not prove that the matching
component is installed. Do not call a partial installation a combined release.

Before publishing a combined release, record a result for each user-facing path:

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
graphic, and only an authenticated, recorded rule path draws a directed edge.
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

Update RELEASE_STATE.json, CURRENT_STATE and IMPLEMENTATION_STATUS with source/CI,
backup, installation, runtime and browser results separately. Record one concrete
next task. Keep final PR/main CI receipts in the PR; avoid creating another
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
  pending. This is a historical example; RELEASE_STATE.json owns the latest receipt.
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
- Keep the live outcome and exact next action in RELEASE_STATE.json. Do not ask for
  already-granted update/backup authorization or recreate this routine each turn.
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
