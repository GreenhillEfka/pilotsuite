# Installation and read-only acceptance

## Requirements

Home Assistant OS on `x86_64` (`amd64`) with the Apps panel and an administrator
session. This release intentionally does not offer an ARM migration or update.
The declared minimum HA version is in
[`pilotsuite/config.yaml`](../pilotsuite/config.yaml); declaration is not proof of
testing every HA version or architecture.

## First installation

1. In Home Assistant, open **Settings → Apps → Install app → ⋮ → Repositories**.
   Add `https://github.com/GreenhillEfka/pilotsuite` if it is not already registered.
2. Select **PilotSuite**. Verify the offered version against the corresponding GitHub
   release before installing. Supervisor builds the app from source; this requires
   HTTPS access to the pinned base image and dependency sources.
3. Set `golden_zone_area_ids` only for the initial bootstrap from actual HA area IDs.
4. Start the app manually and open **PilotSuite** from the HA sidebar, including on
   iPhone. Use the existing HA administrator session; no additional app password.

After bootstrap, the saved PilotSuite zones are authoritative. Do not split an
aggregate zone into HA areas or recreate existing zones from option values.
An existing installation uses [RELEASE_RUNBOOK.md](RELEASE_RUNBOOK.md), not these
first-install steps. Do not reinstall an already installed release.

## Acceptance without household writes

- Compare installed/offered metadata with the intended source/version receipt.
- Check startup/readiness, stream connection, projection freshness and zone resolution.
  A ready connection does not prove physical sensor coverage.
- In authenticated Ingress, confirm existing zones, current values, unknown states,
  open sections, focus and reading position after multiple passive refreshes.
- Keep presence calculation, an optional HA comparison and output publication distinct.
- Do not create helpers, rename entities, change learning fields, press Apply or
  switch devices to prove installation.

An internal HTTP response is not browser acceptance. Direct access returning
`403 Ingress access required` is expected; never weaken that boundary.
No browser session means that specific acceptance remains pending.

## Native sidebar candidate (isolated testing only)

The optional companion setting `native_sidebar: true`, together with
`native_zones: true`, presents the native **PilotSuite** entry to HA administrators.
It uses the active Home Assistant session for the daily device and zone views.
It does not change the default add-on entry or its permissions, install an update,
or provision a token.

Before promoting this entry, verify that only one primary sidebar entry is visible
in a genuine Supervisor installation and on the target iPhone. The stock
[Home Assistant app administration](https://contributors.home-assistant.io/apps/guides/ingress/)
can still open add-on maintenance as an authenticated administration task.
The native settings link is only shown when Supervisor is present. Remaining
app-only profile, learning, and Styx provider settings need separate parity
checks before the native entry can be the default.

### Navigation and normal HA authorization

The native house-icon panel uses the active Home Assistant session; it does not
perform an App login. Its canonical sidebar no longer offers a shortcut into a
second PilotSuite surface. The Supervisor App remains available through ordinary
HA app administration where installation or maintenance is needed.

Within the Supervisor App, Diagnose, documentation, Swagger and Styx open
without replacing the authenticated workspace. Return to PilotSuite (including
the browser's Back action) leaves the workspace and ongoing authorized connection
intact when that document is still alive. Normal HA authorization still applies
after reloading the document, closing the App or destroying the Supervisor
frame. No credentials or application tokens are kept to bypass that boundary.

## Data preservation and recovery

The app can own zones, selections, evidence, drafts, configuration and transaction
receipts. Removing its data is destructive, not a routine rollback. Separately
created HA helpers or metadata changes are not automatically undone by uninstalling.

Before a behavioral release, verify the documented native PilotSuite-only backup.
A restore overwrites app data/options since that backup and requires the authorized,
scope-checked recovery procedure. Local configuration savepoints are not a substitute
for the complete app/data backup. See the release runbook; do not test restoration
against the household.
