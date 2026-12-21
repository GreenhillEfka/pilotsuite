# Companion-owned scenes: preferred integration

The shipped Companion owns the scene records and exposes native scene entities
via the [Home Assistant scene entity platform](https://contributors.home-assistant.io/core/entities/scene/).
The earlier separate YAML include is not the recommended installation path.
No custom directory, extra MCP permission, scenes.yaml rewrite, or household
scene reload is needed for this optional Companion path.

1. An administrator adds managed scenes once through the Home Assistant
   integration UI: **Settings → Devices & services → Add integration → PilotSuite Single Action Decisions**, then confirm the managed scene platform. Existing Companion panel and original YAML scenes remain
   unchanged. Removing the scene platform does not remove the panel or change
   appliance state.
2. Save stores the selected scoped states, including explicit Off and supported
   brightness/color. The native entity gets its own stable ID. A successful
   storage commit is distinct from confirmed registration. Neither is activation.
3. Starting a scene requires an explicit request. Resolve target registry IDs to
   their current entities, recheck zone, rights, and supported actions, and do
   not silently retarget to entities that reused a name. Initial activation is
   limited to direct authenticated HA service calls; actorless or derived
   contexts are refused.
4. Automation support is a separate acceptance gate. Prove an authorized
   native service path in isolated Core, including a scheduled automation without
   a user context; do not treat absence of a user, an arbitrary context parent,
   or a native scene timestamp as authorization or successful actuation.

Release checks: repeat enrollment is idempotent; unload/reload and restart
preserve identity; saving or listing scenes sends zero device actions; existing
scene config is unchanged; native discovery shows only scoped records; denied
or changed bindings do not submit commands. Without the loaded entry and native
workspace authority, the capture stays a read-only preview with a copyable draft.
No verified device effect is claimed for activation or a scene timestamp.

## Why stock automation calls remain unavailable

Home Assistant Core 2026.12.2 builds an automation-run context from the
initiating context ID, but does not include that initiating user or a stable
automation/action identity in the service call. A scheduled run can have
neither user nor parent. A context parent or a nearby trace/event therefore
cannot act as a grant from the automation's author. The manual scene path
does not try to deduce or assign an actor.

A future automation path needs its own explicit, revocable authorization for
the exact rule revision, action step, managed scene UID, zone, and target
registry IDs. The runtime must prove it is executing that enrolled action,
recheck the grant and current Home Assistant scope before turning any light
on or off, and preserve the original service context without impersonating
the grant author. Generic `scene.turn_on` and an automation name typed into a
payload do not carry that proof. There is no automation fallback.

The native Companion now supports metadata enrollment for an existing exact
relationship. The admin-only WebSocket command
`pilotsuite_single_action/managed_scene_automation_link` accepts
`anchor`, `automation`, `scene_uid`, a zero-based top-level `step`, and
`operation` (`preview`, `confirm`, `status`, or `revoke`). A confirmation
consumes the preview proof once; revocation requires explicit confirmation.
This is available only for one literal `scene.turn_on` target with the managed
scene's entity. Rule contents and the owned light bindings are rechecked
without returning their configuration. An owner can revoke a stale association
but must explicitly enroll again after a revision changes. This metadata route
does not edit rules or scenes, launch a scene, or authorize any dispatcher.
It reports `execution_supported: false`; ordinary actorless calls remain denied.

### Dedicated device-action direction

The private provenance seam has been exercised on Core 2026.12.2 using the
actual AutomationEntity → Script → device-automation loader → inert callback.
It can distinguish an active top-level action from a copied configuration,
an unrelated automation, a nested step, or a call after the rule finishes.
It requires the live trace, exact running action object, original context
object, and original rule configuration, and rejects other Core versions.
These are private Core implementation details, so an upgrade requires a
fresh compatibility check.

This evidence is not owner authorization and is not wired to dispatch.
Existing literal `scene.turn_on` metadata links are not device-action grants.
A separate explicitly enrolled dedicated action must bind this proof to
the current authorized scene and targets before any dispatcher is considered.

The separate `pilotsuite_single_action/managed_scene_device_grant` command
prepares, confirms, reads, and revokes an owner grant for the literal dedicated
device action. It uses a different private store and receipt namespace than the
older metadata-link route. Confirmation requires a registered Companion action
device owned by the exact installed scene entry, matching editable and loaded
native rule revision, the same approved step and managed scene, and current
owner and target permissions. Stored data explicitly records the original
rule revision; changed revisions are stale rather than silently replaced.

No action device is auto-provisioned and the adapter advertises no selectable
action until runtime authority and dispatch are implemented and tested. Direct
dispatch currently fails closed even when its native config validates. Nothing
changes or starts existing automations or scenes.

The dedicated device-action adapter also has an internal, fail-closed connector.
Its current acceptance covers one exact managed-scene light target. The
disposable Core test uses an actual automation and device-action call, private
durable grant storage, current real fixture registry, real HA owner, and an
inert light service. It rechecks the initiating action and original context,
uses the light-only native reproducer, and refuses duplicate, stale,
ambiguous and revoked grants. A claimed step is not retried.

The native Companion now installs the private connector using the same concrete
authority resolver for enrollment and execution. Both use the normal HA
automation editor's current rule plus the loaded rule revision, exact registered
Companion action device, current managed-scene platform entity and saved scene
record, and current owner/leaf permissions. The resolver uses private durable
owner authorization and does not create an authenticated browser session for a
scheduled rule. Grant confirmation, revocation and execution share one lock.

There is still no default action-device provisioning, action discovery or
conversion of old automations. Nothing can run unless the exact owned device
and dedicated rule step already exist and a current owner has enrolled it.
Only scenes with one controllable leaf light qualify. The isolated Core fixture
uses explicitly installed synthetic fixtures. Live household operation and a
user-facing setup flow are not verified.

### Optional virtual device setup

After the managed scene integration is enrolled, an administrator can open
**PilotSuite → Einstellungen → Szenenaktionen** and explicitly confirm
**Virtuelles Gerät anlegen**. This creates only a native Home Assistant service
device under that exact config entry; nothing is switched and no rule, scene or
authorization is created. Reopening setup returns the same device identity.
Conflicting existing identities are shown without adopting or changing them.
The action picker still does not advertise any candidates, and existing
`scene.turn_on` rules are not converted.
