# Review existing Habitus zone-end actions

The native companion keeps dashboard action evidence separate from permission to execute. The read-only `pilotsuite_single_action/review_end_adoption` command accepts up to 13 exact presence anchor IDs from the existing zone workspace. It uses the current authenticated Home Assistant administrator. It does not create labels, grants, scripts or tasks; it cannot switch a device.

- `dashboard_action_not_verified`: no single readable, correctly scoped action could be confirmed from the zone dashboard and registry.
- `explicit_role_not_verified`: the existing dashboard action was found; native role review is still required. Review the exact existing script instead of cloning it.
- `dashboard_and_native_role_differ`: do not proceed. Resolve the discrepancy with the owner.
- `review_stale`: re-read the dashboard and registry; do not retry an action automatically.
- `explicit_grant_required`: the existing dashboard and native role point to the same script. The returned binding can be reviewed for a separately authorized `end_zone` grant to this Home Assistant administrator. This is not a recommendation to reinstate a previously revoked grant.
- `grant_present`: the existing decision check passed at this read. It does not promise that later execution will be allowed.

If approved, adopt the **existing** script by assigning the dedicated native zone-end and control roles on that exact script, then explicitly grant the returned `end_zone` binding to the authorized Home Assistant user through the standard native decision interface. Review one actor-and-zone binding at a time; stop and revoke remain unchanged. No grant is installed with the companion. Repeat read-only review after any registry, dashboard or role change. Real execution still requires the regular current permission checks and a fresh single-use confirmation. A submitted script is not a device state receipt.

## Returning from a light scene

A native scene has no universal off action. An explicitly existing restore shortcut in a directly associated subroom is a candidate for a separate, named future action only. Its exact script, zone membership and permissions must be reviewed independently. Restoring a saved lighting state is distinct from ending the whole zone, and must never be treated as permission to run arbitrary zone scripts.
