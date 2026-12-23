# Staged global zone status action

**Gate closed:** `GLOBAL_ZONE_STATUS_READY=False`. No service, enrollment
route, Settings capability or policy is registered in the production
candidate. No existing response action or grant changes. No household zone
was enrolled.

An exact existing Habitus anchor may later be separately approved by an
active, authenticated human administrator in native Settings. This is
**global permission for every Core system caller**, not permission for
one named automation or inferred user. A user-triggered automation can
also run as a system caller. The enrollment view explicitly discloses it:
PilotSuite does not send data externally, but downstream automations can
use the local response arbitrarily. If that distinction is unacceptable,
do not enroll. Current direct human calls still require a root Context,
active administrator and original entity read permission. Ordinary users,
inherited human contexts and every actorless caller without the exact
active policy are denied. No user/credential impersonation.

The response-only action `pilotsuite_single_action.get_enrolled_zone_status`
accepts one exact previously enrolled binary-sensor anchor; it returns
only `{"scope_valid":true,"presence":"on"|"off"|"unknown"}` on success,
not entity names, IDs, devices, history, traces, raw states or person data.
Unavailable/restored/assumed presence is unknown, not a negative result.
It cannot switch, modify, query history, invoke a model or call another
service. Ordinary context actions remain separate.

The policy uses the private atomic Core Store and a serialized, revision-
checked enrollment/revoke operation. It stores only the exact anchor,
enrolling administrator ID, structural scope fingerprint and non-secret
revision nonce. No state/history, session, token, or provider is persisted.
Owner admin/read entitlement and exact current native workspace, registry
identity, direct label and area are checked on each read. A changed
scope/owner invalidates the boot-local active policy; no silent reactivation.
A revoke disables memory before attempting the atomic write. Even if that
write failed, **on every Core restart no stored enrollment becomes active
without explicit reconfirmation**. A failed or interrupted enrollment also
cannot become active from persistence alone. User/registry changes and
shutdown invalidate applicable current authority.

Core does not expose a trustworthy per-automation principal in service
calls. In [2026.12.2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/automation/entity.py#L449-L459)
and [2026.12.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/automation/entity.py#L449-L459)
the automation creates a Context carrying a parent ID, while
[script dispatch](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/helpers/script.py#L1220-L1243)
passes the context to the service, not an authorized automation identity.
Core's response-only dispatch is not a generic per-service permission
check; even its [admin-service helper](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/helpers/service.py#L918-L970)
permits system contexts. Trace IDs, caller-supplied rule IDs, and loaded
configuration hashes alone cannot establish per-automation authority.

The genuine pinned Core .2/.3 fixture is staged using actual loaded
automations and response variables, with a sentinel event carrying the
bounded result. It exercises no enrollment, explicit enrollment for one
anchor, foreign anchor denial, direct admin and denied ordinary/inherited
caller, unknown, real label removal/re-addition, owner demotion and revoke.
The local Store, policy and actual Native/packaged App browser Settings
fixtures separately check restart/inactive behavior, failure and stale
authority, explicit disclosure and consent, and no default requests.
No genuine Core run has been executed locally. Keep the product gate false
until both official fixture runs and the authority lifecycle are proven, and
the user separately chooses an enrollment. There is no per-automation
claim or general actorless fallback.
