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

### Test authority and the historical pre-enrollment fixture

The optional `scripts/test_disposable_ha_managed_scene.py` is a historical
private-adapter experiment, **not** a supported installation or acceptance
fixture. Its bootstrap predates the shared full-HA helper in
`scripts/test_native_workspace_install_core.py`: it omits `frontend` and
`config`, expects the config flow to begin with a form rather than the current
menu, and calls a fixture-only command with `teststand=True` to permit saving
before enrollment. A bootstrap `KeyError` has been observed before any current
managed-scene save route was reached. Fixing bootstrap alone would not bring
its remaining assertions in line with today's contract. Do not count this
fixture as passing or use it to enable pre-enrollment writes.

The supported path instead requires `managed_scene_ws.entry_enabled`: an
explicitly enrolled, loaded scene entry with matching runtime identity. Before
that, production prepare/confirm/status deny; the ordinary capture remains a
preview. The current CI on both Core 2026.12.2 and 2026.12.3 runs
`scripts/check_core_scene_revision_recovery.py`, which uses the shared boot and
menu enrollment, invokes the actual authenticated create/confirm/status routes,
checks separate durable storage and live registration, and verifies that the
old create receipt is not evidence of a fenced or changed revision. The
separate registry and workspace setup fixtures establish platform lifecycle and
workspace ownership. None establish live household effects.

If additional coverage of the pre-enrollment boundary is needed, extend a
current shared-bootstrap fixture with explicit production-route denials and a
zero-storage/zero-service assertion before enrollment; then enroll through the
real menu and verify a new current receipt. Do not repair the historical test
by making its private pre-enrollment save a production path or relaxing its
old assertions.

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

## Editing an existing owned scene (staged revision seam)

The stock HA scene editor in pinned Core 2026.12.2/2026.12.3
(`homeassistant/components/config/scene.py`, `config/__init__.py`,
`homeassistant/components/homeassistant/scene.py`) saves YAML by ID and reloads
scenes; it does not offer a conditional write against the inspected revision.
PilotSuite therefore must not overwrite stock, service-created, or foreign
scenes using that editor. Only the private record owned by the enrolled
PilotSuite scene platform is eligible for the future edit.

The staged storage seam takes the exact previously inspected owned record,
including its stable UID, anchor, full contents and monotonic revision. The
first slice retains the exact target registry-ID set. It validates desired
states through the existing scoped edited-draft contract and requires a fresh
matching actor/session, scope, capability, explicit confirmation and short
deadline. The SQLite compare-and-swap is inside a write transaction. The first
successful edit upgrades the existing private database from schema 1 to 2 in
that same transaction (existing and newly created records start at revision 1).
No migration occurs on ordinary reads or creates. A→B→A still advances revision;
an outdated preview cannot overwrite a later save. No YAML, scene activation
or device service is involved.

**Not enabled:** `REVISION_EDIT_READY=False`; no WebSocket or browser route is
registered. A loaded managed scene retains its previous private record, and
existing invocation/grant proofs may refer to that revision. Updating storage
alone would leave stale executable intent. The next prerequisite is a trusted,
server-owned edit lifecycle that proves the exact loaded entity, excludes or
invalidates in-flight old-revision execution, atomically reconciles the native
scene and grant revision and denies activation on any partial failure. A
browser-supplied “unloaded” boolean is not proof; neither is a generic reload.
The current production create-new path remains unchanged.

The disposable Core fixture exercises the actual native EntityPlatform and
registry, with a staged local plan (synthetic principal, not a WebSocket auth
proof), explicitly resets the platform before the metadata update, then reloads
it. It checks stable scene entity ID/label, new revision, same original light
state, unrelated native scene untouched, stale/expired/changed/foreign intent
denied, and zero service calls. It does not prove a live online edit or grant
revocation, and does not provide a user-visible Save Existing action yet.


### Staged runtime coordination

The runtime now owns one per-scene activation lease. The native manual dispatch
and the dedicated automation dispatcher both hold it over the entire service
await. An edit refuses a busy scene; a successfully fenced scene refuses new
dispatch and grant resolution/catalog publication until that platform has been
explicitly unloaded and reloaded. Unload itself refuses while activation is
in progress and closes the runtime against new dispatch while unloading.
The private coordinator uses the existing authenticated native adapter and its
guard, consumes one connection-bound receipt, rechecks target scope, takes the
enrollment lock, then fences the exact loaded entity before CAS. Storage failure
does not automatically un-fence the old runtime. After successful storage,
the outcome is **stored, reload required**, not live activation or registered
new contents. No automatic reload is performed.

The two existing grant fingerprints retain their historical value for revision
1, then include the monotonic revision for every edited record. This means old
grants become stale even when the edited content equals the old content; the
owner can revoke/re-enroll explicitly. Before the swap the runtime fence denies
old grant resolution and execution. There is no blanket deletion of grants
belonging to another owner or other scenes.

The fixture-only WS commands prove actual HA administrator session identity,
same-user different connection refusal, revoked administrator role, consumed
receipt, exclusion while an inert native light service is awaiting completion,
old entity fenced after storage and the exact edited record at reload. The
read-only legacy scene and the inert light state remain unchanged by the edit.
The actual dedicated automation fixture on its existing supported Core pin
also awaits an inert service and rejects edit fencing during that execution;
after reload, a persisted old grant is rejected solely by revision even for
identical content. The .2/.3 fixture only authorizes its own isolated callbacks,
not a real light or user's scene.

**Still staged:** no product route or automatic reload, no Save Existing UI.
Prove the full config-entry reload/rollback recovery, durable readback after
an uncertain CAS and reauthorization at the storage boundary before shipping
the feature. Real device calls may have physical effects after the native
service returns; this lease proves service-call exclusion, not physical
settling. Keep `REVISION_EDIT_READY=False`.

### Exact config-entry recovery (still private)

A staged save now ignores the storage runner's return as proof. It independently
reads the entire owned record by exact stable UID and compares it to either the
complete previously inspected revision or the complete expected successor.
A lost post-commit acknowledgement can therefore be identified as a committed
revision; a pre-commit failure can be identified as the unchanged original.
An unavailable or third-state readback remains explicitly unconfirmed. No
automatic rewrite, second CAS or reverse metadata write is attempted.

The coordinator retains a per-entry/UID quarantine across platform reloads
within the same Core process. A separate, explicit one-use recovery receipt
belongs to the same exact authenticated connection, actor and session, and
requires fresh original target/capability scope and scene permissions. It
also verifies the exact scene registry ID, entity ID and labels. It refuses
reload while any scene in that platform has an active native dispatch lease.
The only reload is the actual supported Core config-entry reload for that
specific managed-scene enrollment, not whole Core or the YAML scene
integration. It is not executed by the save operation. Successful reload
alone is insufficient: require the actual newly loaded native entity with
exact owned record, unchanged registry identity and labels, matching durable
readback, and renewed current actor/scope before clearing quarantine.
If the old record is proven unchanged after a failed write, a successful
recovery reports original available, not saved. If any verification fails,
the scene remains quarantined and requires a separately designed recovery
flow; never retry the write or reload automatically.

The new disposable genuine Core 2026.12.2/2026.12.3 fixture boots the actual
integration, enrolls through the normal config flow, uses current human HA
WebSocket authentication and calls real config_entries.async_reload for the
managed scene entry. Injected exceptions after actual SQLite commit, before
commit and during readback are reconciled exactly. It tests original/edited
record and registry identity, retained label, no duplicate record or entity,
other owned scene, stock YAML scene and unchanged inert light; zero device
service calls originate from the save or recovery. Changed target scope
denies reload, and a separate ordinary config-entry reload cannot clear an
unreconciled quarantine in the same process. Old device-grant revision
fingerprints remain invalid as already tested in the dedicated native fixture.

The fixture commands are not registered by the product. A missing/expired
recovery receipt, Core process termination or failed reload still needs a
durable recovery design and separately authorized re-enrollment/recovery UI;
the in-memory quarantine is not a crash-persistent authority record.
Physical state settling, automatic reversal of an existing device action and
a conditional commit atomically coupled to an HA user's role lifecycle are
not established. REVISION_EDIT_READY remains false. No user-visible Save
Existing action or hidden restart is added.

### Durable crash quarantine (staged)

The private scene DB now has a schema-3 recovery journal, migrated only during
an explicit staged edit. The exact old and expected successor records, entry
and registry identities, scene labels, original editing actor and a digest of
the scoped registry/capability contract are written in a separate durable
SQLite transaction **before** the revision CAS. The operation ID is not a
bearer token. No access token, refresh token, connection identity or old
browser confirmation receipt is persisted. Ordinary reads/creates do not
migrate the store. A journaled scene's CAS must match the exact durable
operation and successor; it cannot be overwritten by the older offline
mutation seam. The quarantine survives separate Core processes. Native scene
setup fences the UID even if the owning entry has changed, rather than
assuming a new enrollment permits activation. Unknown/unreadable journal data
fails closed. The final clear operation compares the exact journal and actual
old/new record within the same private transaction.

After a restart or expired/consumed receipt, recovery preparation requires
the same original editing actor in a **fresh** authenticated admin session,
the same enrolled entry and exact current target/capability/scene scope,
and independent durable old/new readback. A different administrator cannot
take over another actor's pending edit. A new one-use recovery receipt is
issued; the persisted operation ID alone cannot authorize anything. The
existing explicit config-entry reload and verified registration path then
clears only that exact durable journal. No rewrite, automatic activation,
reload or full-Core restart is triggered by restart, preparation, or failure.

The genuine two-pin crash fixture launches separate processes for initial
enrollment, abrupt os._exit just before/after actual CAS, and subsequent boot
on the same private storage. The abrupt process does not run final-write
cleanup. It verifies pre/post-commit revision and durable quarantine,
the same scene entity/registry ID and label, foreign admin denial, fresh
owner recovery and zero device calls. An important **independent** constraint
is the existing global Decisions unclean-exit fence: after an abrupt Core
exit it correctly prevents the ordinary authorized native adapter from
serving scene recovery. The test verifies this denial, then separately
invokes the existing authenticated admin reset in its empty disposable
fixture only. That existing reset discards prior decision grants and is NOT
performed or suggested automatically by the scene recovery code. Even after
the fixture reset, the individual scene remains fenced until its own
authorized recovery. No code weakens or silently resets that protection.

#### Read-only quarantine metadata (no recovery authority)

The existing native admin socket command `pilotsuite_single_action/managed_scene_catalog`, with its exact `anchor`, may now return `status: recovery_required` only while the global unclean-exit fence is still active and the authenticated editing actor, current direct zone/capability digest, loaded original scene entry, UID, registry entity and labels all independently match. The `recovery` rows contain the exact scene identity/name and previous, intended and actually stored revision numbers. Neither stored target state, operation ID, token nor recovery receipt is returned. Foreign admins, readers, changed or unavailable scopes, unreadable/ambiguous journals and changed entries receive no recovery metadata.

The existing scene file is queried in SQLite read-only mode, without creating, migrating or rewriting it. Journal and exact old/new record are read in one transaction; the independent readback and fresh owner/session/scope checks must agree. No grants, ledger, journal, registry, runtime fence or scene availability are modified. The ordinary workspace remains globally fenced, so this is a native metadata contract, not a reachable replacement editor or recovery button during quarantine. Actual edit/reload still requires the separate verified process, and the explicit global reset is not initiated by this path.

The genuine before/after-CAS abrupt Core fixture expands the existing isolated restart proof with the normal registered catalog command *before* any explicit fixture-only reset. It checks exact old/new status, foreign/reader/changed-scope denial, unchanged storage and decisions-fence bytes, blocked ordinary workspace/recovery and no device calls. `REVISION_EDIT_READY` remains false; no edit/recovery route or automatic recovery is enabled.
