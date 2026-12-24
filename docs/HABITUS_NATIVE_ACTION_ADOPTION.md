# Review existing Habitus zone-end actions

The native companion keeps dashboard action evidence separate from permission to execute. The read-only `pilotsuite_single_action/review_end_adoption` command accepts up to 13 exact presence anchor IDs from the existing zone workspace. It uses the current authenticated Home Assistant administrator. It does not create labels, grants, scripts or tasks; it cannot switch a device. In the zone-end area, “Vorhandenes Abschaltskript prüfen” explicitly requests this review when the existing execution path is unavailable. The exact script, registry identity and missing roles are shown without writing anything. Registered shared tags that do not identify any area are metadata, not competing zone ownership; unknown and foreign area tags still fail closed.

- `dashboard_action_not_verified`: no single readable, correctly scoped action could be confirmed from the zone dashboard and registry.
- `explicit_role_not_verified`: the existing dashboard action was found; native role review is still required. Review the exact existing script instead of cloning it.
- `dashboard_and_native_role_differ`: do not proceed. Resolve the discrepancy with the owner.
- `review_stale`: re-read the dashboard and registry; do not retry an action automatically.
- `explicit_grant_required`: the existing dashboard and native role point to the same script. The returned binding can be reviewed for a separately authorized `end_zone` grant to this Home Assistant administrator. This is not a recommendation to reinstate a previously revoked grant.
- `grant_present`: the existing decision check passed at this read. It does not promise that later execution will be allowed.

If approved, adopt the **existing** script by assigning the dedicated native zone-end and control roles on that exact script, then explicitly grant the returned `end_zone` binding to the authorized Home Assistant user through the standard native decision interface. Review one actor-and-zone binding at a time; stop and revoke remain unchanged. No grant is installed with the companion. Repeat read-only review after any registry, dashboard or role change. Real execution still requires the regular current permission checks and a fresh single-use confirmation. A submitted script is not a device state receipt.

## Explicit adoption of the already existing original script

On the two reviewed December Core versions, an administrator can use “Originalskript für diese Zone übernehmen” after the read-only review identifies the exact script with missing roles. The one-time preview binds the current human session, registry identity, selected unique area tag, exact role labels, current off script and loaded content revision, and decision epoch. Only confirmation adds missing **already registered** `pilotsuite_zone_end`/`pilotsuite_control` labels. It does not create labels or a new script, replace script contents, remove existing labels or trigger the original.

A still-stored older grant for the same zone and registry identity, including another actor, blocks setup because restoring a role could revive old authority. A stop, revoke or any other decision change invalidates the preview epoch. The label update is synchronous in the native Core registry; the personal grant then uses the existing decision writer with an end-zone-only atomic expected-epoch check. These are separate durable stores: if the grant cannot be confirmed after roles were adopted, the UI says so and offers only a fresh zone status read, never automatic retry or role rollback. If the roles already exist, ordinary deliberate grant review remains separate; adoption does not regrant. Running the script still requires the separate current zone-end preview and confirmation.

## Returning from a light scene

A native scene has no universal off action. An explicitly existing restore shortcut in a directly associated subroom is a candidate for a separate, named future action only. Its exact script, zone membership and permissions must be reviewed independently. Restoring a saved lighting state is distinct from ending the whole zone, and must never be treated as permission to run arbitrary zone scripts.
