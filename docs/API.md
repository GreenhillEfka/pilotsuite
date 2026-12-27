# API

Browser routes are relative to the Home Assistant Ingress root. Responses are JSON
unless noted. Apart from explicitly scoped machine routes and the loopback `/health`
probe, the TCP peer must be an allowed Ingress peer; forwarded headers never grant access.

The method alone does not describe side effects. In particular, several `POST`
routes perform bounded read-only inspection, while configuration, feedback,
note, draft, savepoint and plan-apply routes can persist data or perform their
explicitly documented operation. Clients must not call a route merely because
it appears in this inventory.

**Stock Alpha.93:** PilotSuite can save its own local definitions and review
plans. Home Assistant mutations, including metadata apply/restore and helper or
output provisioning, are blocked in the shipped app. Descriptions of those
operations below are retained for separately configured development/lab profiles,
not instructions to make them available. The private Atlas Unix socket is not
connected by the shipped app; local guidance is available without it.

## Runtime and observations

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/status` | Consolidated runtime and connector status, including cached local Habitus learning-profile readiness and whether its separate historical light-review source is configured. |
| `GET` | `/api/v1/product-atlas` | Canonical Ingress: verified publication references, unknown count on loss and built-in offline help. No connection to Atlas. |
| `GET` | `/api/v1/product-atlas/current` | Canonical Ingress only, default off. One confirmed scoped lux reading as Atlas SDK/1 UTF-8 snapshot, manifest and one derivative. No query, cache, call to Atlas, or fallback on loss. |
| `GET` | `/api/v1/zones/{zone_id}/product-runs` | Canonical run catalogue for a requested exact zone revision. |
| `POST` | `/api/v1/zones/{zone_id}/product-runs/resolve` | Read-only exact run resolution shared by Inspector and Styx. Stock Alpha.93 does not supply an authoritative bound run source. |
| `POST` | `/api/v1/product-atlas/detail` | Canonical Ingress exact allowlisted original; read-only `{reference}` and `X-PilotSuite-Read: 1`. |
| `GET` | `/api/v1/architecture` | Immutable architecture and execution guardrails. |
| `GET` | `/api/v1/areas` | Home Assistant area inventory resolved by PilotSuite. |
| `GET` | `/api/v1/world` | Bounded world-model summary. |
| `GET` | `/api/v1/golden-zone` | Golden-zone entities and observations. |
| `GET` | `/api/v1/moods` | Deterministic mood scores and their evidence. |
| `GET` | `/api/v1/suggestions` | Current explainable suggestions. |
| `GET` | `/api/v1/audit` | Append-only PilotSuite audit tail; optional `limit` query. |
| `POST` | `/api/v1/refresh` | Refresh the read-only Home Assistant snapshot. |
| `GET` | `/api/v1/chat/models` | Opt-in development chat: installed eligible models, configured cloud choices and `archive_scopes` for imported, current zone revisions. |
| `GET` | `/api/v1/chat/settings` | Product chat only: primary/fallback resolved against the current admitted catalog, configuration revision, installed local and provisioned online models, and separate suggestions. `withheld` flags a saved but no longer admitted choice without returning its identifier; if the primary is withheld, no fallback is exposed as active. No provider credentials or online calls. |
| `PUT` | `/api/v1/chat/settings` | Same-origin Ingress with `X-PilotSuite-Chat: 1`: validate every non-null selection against the current admitted catalog, including otherwise unchanged choices; an unadmitted ID returns `409` without changing preferences. No inference. See [settings and fallback](STYX_CHAT_SETTINGS.md). |
| `GET` | `/api/v1/chat/connections` | Product admin Ingress: redacted connection status and saved cloud model IDs; never verifies an upstream key. |
| `PUT` | `/api/v1/chat/connections` | Product admin Ingress, `X-PilotSuite-Chat: 1`: bounded JSON `{key,models}` to store/replace Ollama Cloud only; never returns the key or contacts Ollama. |
| `DELETE` | `/api/v1/chat/connections` | Same admission; removes only the App-managed Ollama Cloud credential, not owner provisioning, model preferences or the upstream account. For either mutation, `503 credentials_commit_uncertain` means publication occurred but directory sync failed: re-read state; do not retry automatically. |
| `POST` | `/api/v1/chat/hermes-manual` | Staged manual Hermes Agent prompt; disabled until an exact, current human administrator HA session can be attested end-to-end. Catalogue configuration alone is not consent. No automated tasks, provider fallback, house context, attachments, tool instructions or direct device service. Hermes may itself act; no guarantee of read-only provider behavior. No Swagger execution. |
| `POST` | `/api/v1/native-session-handoff` | Deliberate same-origin Ingress check, `X-PilotSuite-Session-Handoff: 1`, no body/query. Exact supported Supervisor/Core versions, trusted peer and current human administrator before/after one fixed `get_panels` descriptor check of the explicitly visible administrative PilotSuite entry (not the hidden compatibility route). Returns availability only; no token, actor, URL, configuration or household data. Does not install a panel, authenticate, navigate the host or control devices. |
| `POST` | `/api/v1/app-host-session` | Canonical Ingress only, one exact `X-PilotSuite-Expected-Actor`, bodyless same-origin POST, no query or obsolete opening headers. Compares current trusted ingress actor and fresh human administrator; fixed availability/no-store only, no credential, token, identity data, navigation, native sidebar requirement or action grant. |
| `POST` | `/api/v1/chat/hermes-models` | Canonical Ingress only; explicit same-origin `X-PilotSuite-Chat: 1`, no body or query. Exact supported Supervisor/Core versions and current human administrator proof required. Reads only the fixed verified HTTPS Hermes GET /v1/models using the separately saved key and optional public CA. Returns status or bounded model count, never a secret or model identity. No inference or setting changes. See [Hermes catalogue boundary](HERMES_CATALOG_ADMIN_BOUNDARY.md). |
| `GET` | `/api/v1/chat/incidents/{window}` | Opt-in synthetic Styx evidence; no model or HA lookup. Reads one explicit server-defined window only for the configured loopback operator, matching customer, instance and time grant. Incident profile: typed events, causes, gaps and canonical receipt links; a push non-call requires a fully contained historical branch attestation. SoundCloud lab profile: `pilotsuite-soundcloud-reply-v1` with scope, window, freshness, typed stages and canonical receipt links. `player_report_missing` leaves the outcome unconfirmed; `media_report_rejected` requires a separate player report matched to the recorded call and target. Neither establishes a cause or audible effect. Missing or denied windows return the same `404`. |
| `GET` | `/api/v1/chat/brain` | Opt-in brain catalog (`pilotsuite-brain-v1`): logical zones, declared areas and available replay scopes. Only current, reviewed area readbacks can confirm a binding; ambiguous, missing, unavailable and unverified are separate outcomes. Adds `evidence_views` metadata only with the injected synthetic evidence source. No live feed. |
| `GET` | `/api/v1/brain/galaxy` | Canonical PilotSuite Ingress only. Bounded fresh Habitus projection: confirmed zone anchors and directly admitted entities with unique Core registry entry IDs, grouped by confirmed device association (or unassigned). Opaque entry keys are navigation, not grants; no client selectors. The typed current reading, native `last_reported` (if valid), and inventory read time are distinct. Group edges use only the HA group integration's reported member list and admitted endpoints in the same zone. Foreign group references are omitted; gaps are marked. No history, dispatch or Atlas export. `400` for selectors; `503` without data on source loss or size limit. |
| `GET` | `/api/v1/brain/decision-demo` | Canonical Ingress only. Fixed, explicitly synthetic presence example (`pilotsuite-decision-graph/1`); carries separate sensor, trace and device reports. Only the trace attests the branch edge; a device report does not attest physical effect. No query selectors, household data, dispatch or learning. |
| `POST` | `/api/v1/habitus-native-profile` | Same-origin, explicit preview then confirmation. Creates one local observation profile for a current exclusive native zone label and anchor; no learning consent or change to HA. |
| `GET` | `/api/v1/brain/reviewed-playback` | Lists reviewed archived timestamps for one currently bound native zone; optional opaque `selection` retrieves one deterministic recording. Exact active area and sensor membership are required. No model or dispatch; a trace edge requires separate reader attestation. |
| `GET` | `/api/v1/brain/live-signals` | Canonical Ingress only. Required `zone` is the stable key from Brain inventory. A bounded opt-in wait yields one observed sensor pulse or independently observed control-eligible device state change (`device_pulse`) by member key, an opaque `trace_recorded` reference to a freshly archived and separately attested branch, `waiting`, or `unavailable`. Optional `seen` avoids replaying the latest receipt. No raw state, raw trace, or output authority. |
| `GET` | `/api/v1/brain/sensor-history` | Canonical Ingress only, with `X-PilotSuite-Brain: 1` from the same origin. Requires exact opaque `zone` and `member` keys; checks numeric sensor membership before and after the Recorder read. One sensor and the past 24 hours; points contain only timestamp and numeric value or an explicit gap. No persisted copy, recorder import, raw attributes, learning permission or dispatch. |
| `POST` | `/api/v1/chat/brain/recorder` | Opt-in read-only lab path for a server-reviewed Recorder binding. JSON `{zone_id, area_id, zone_revision, start, end}`; requires `X-PilotSuite-Chat: 1`. |
| `POST` | `/api/v1/chat` | Opt-in development chat; explicit provider/model and no model tools or provider fallback. Optional `archive: {zone_id, area_id, as_of}`, `brain` replay, or `scoped_evidence` context is local only and mutually exclusive. With an explicitly injected disposable reader, an exact reviewed recording scope can request a redacted rule/trace check and emits `brain.trace_status`. A missing trace does not remove Recorder evidence or prove device effect. The normal entrypoint does not inject a reader. Cloud requires consent on each general chat request. |
| `POST` | `/api/v1/styx/assist` | Private, default-off Core-to-Styx machine API v1. Requires the exact configured TCP peer and dedicated bearer; Ingress grants no access. Accepts only `{text}` (German utterance, at most 500 characters); returns `{speech}` for one pinned saved zone. The configured choice is local Ollama or the separately authenticated private Hermes inference broker; no fallback. `400` invalid request, `403` denied, `409` unavailable/stale scope, `429` busy, `503` model unavailable. No history, live HA read, model tools or dispatch. |
| `GET` | `/api/v1/styx/openai/v1/models` | Optional private LiteLLM model discovery; exact TCP peer and a separate bearer; advertises only `pilotsuite-styx`. No Ingress authority. |
| `GET` | `/api/v1/styx/openai/v1/model/info` | Same admission as model discovery; advertises the `chat` mode only. |
| `POST` | `/api/v1/styx/openai/v1/chat/completions` | Same admission; non-streaming text-only LiteLLM compatibility. Uses only the final user turn for the exact saved zone and pinned Styx provider; no tools, audio, history forwarding, live HA data or actions. See [private setup and rollback](STYX_LITELLM.md). |

The Recorder route only uses an explicitly injected reader. It checks the zone and revision before and after the read, queries one server-bound binary sensor with a window of at most 15 minutes, and returns at most 20 timestamp/state rows without raw attributes. Invalid context returns `400`, denied or stale scope `403`, and an unavailable or unconfigured reader `503`; an empty eligible result is `no_evidence`. The response marks the synapse `static`: Recorder history alone does not confirm a rule branch or physical effect.

Archive questions use only the final user message and a selected archive snapshot (`as_of`: `YYYY-MM-DD`), not a historical reconstruction as of an arbitrary date. `archive.status` is `supported`, `no_evidence` or `unknown_scope`; `archive.evidence` lists dated notes by type and citation. The model may choose only the ordering emphasis (`archive.presentation`: `model` or `default`); it cannot change the evidence. Unknown and no-evidence responses do not run inference and have null presentation. No archive import/write is exposed by HTTP.

The deterministic synthetic `scoped_evidence: {view, revision, selected_at?}` turn uses the injected catalog and no model inference, Recorder or Trace transport. A Why turn requires an explicit UTC selection from `evidence_views[].times`; configuration and `history_30m` do not accept a run time. A bound history catalog entry adds `window: {start, end, display_timezone}` so the operator can select the precise interval before reading. A history turn returns `evidence_view.history` for a fixed 30-minute synthetic snapshot, with start report, covered changes, coverage and gaps separate. Unresolved or stale selection returns no evidence, never a fallback.

## Zones, selections and learning context

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/zones` | List saved PilotSuite zones and their latest derived results. |
| `GET` | `/api/v1/habitus-rule-graph` | Read one admitted native rule definition by `zone` and `rule`; return typed structural steps and reference resolution, not raw configuration or a run trace. |
| `GET` | `/api/v1/habitus-follow-on-review` | `zone`: nativer Anker, `rule`: native Automation. Nur geprüfte lokale Nachlaufbelege mit aktueller Bindung; Ergebnis ist niemals ausführbar. |
| `GET` | `/api/v1/habitus-routine-review` | `zone`: nativer Anker. Nur geprüfte lokale Routinebelege mit aktueller Bindung; keine Ausführung. |
| `POST` | `/api/v1/habitus-routine-review` | Same zone query; same-origin intent header `routine-feedback`. Stores reversible local feedback against an exact current candidate and receipt revision. Never applies a routine. |
| `POST` | `/api/v1/habitus-follow-on-review` | Dieselben Query-Parameter; JSON mit `candidate`, `revision`, `decision` (`accepted`, `rejected`, `later`, `unset`). Erfordert same-origin Ingress und `X-PilotSuite-Intent: follow-on-feedback`. Speichert ausschließlich eine reversible lokale Bewertung zur exakten Beleg- und Regelrevision; kein HA-Schaltbefehl und keine Regelfreigabe. |
| `GET` | `/api/v1/habitus-light-review` | Read-only evidence for manually added lights in one server-authorized zone and rule. No query or request body; no learning, configuration, or device action. Returns `403` when the exact scope is denied, `503` when source or evidence is unavailable. |
| `GET` | `/api/v1/habitus-inventory` | Explicit read of native area, device, entity and label registries plus the current state catalog for typed anchors and object discovery. `items` reconciles every direct `habitus_zone` entity anchor with the saved PilotSuite binding and lists direct HA area labels with separate provenance and conflict status. `native_objects` lists each automation, scene and script once, including unassigned and state-only objects. `native_membership` requires a complete `(domain, platform, unique_id)` unique across the registry catalog and a direct entity label used on exactly one area with exactly one valid anchor. A directly labelled object with incomplete or duplicate identity remains visible as `identity_missing` or `identity_ambiguous`; otherwise matching direct labels are `unresolved`, without a membership edge. Distinct labels can link one uniquely identified object to multiple zones, even outside those areas. `device_label_inheritance` and `area_location` provide context, not direct membership. Tags missing or shared on areas are not promoted. `unresolved_label_context` is a navigation-only relation for a stable directly labelled object when one valid anchor is the only marked entity carrying the shared area label and its area is the only marked area carrying it. It neither confirms membership nor enables evidence access. Saved links and roles stay separate and require the verified saved registry identity. HA Related, configured rule targets, execution and physical effects are not inferred. Missing marker or unavailable source yields no count; readable empty is distinct. Canonical App requires the exact trusted Ingress current human administrator before and after the read, independently of native component/panel availability. GET only; no history or writes. |
| `GET` | `/api/v1/habitus-guidance` | Fixed editorial reading help, no parameters; the private Atlas Unix socket is disabled in stock Alpha.93. A separate development profile can replace only this text with an operator-pinned excerpt or a live editorial publication. Disabled, unavailable or invalid sources leave the same local text with a distinct `atlas_status`. No HA credentials, state reads, store or cache; never evidence. Existing admin Ingress only. |
| `POST` | `/api/v1/zones` | Create a validated PilotSuite zone definition. |
| `GET` | `/api/v1/zones/{zone_id}` | Read one saved zone definition, revision and its assigned Home Assistant entities. |
| `PATCH` | `/api/v1/zones/{zone_id}` | Replace a zone definition with revision checking. |
| `GET` | `/api/v1/zones/export` | Export zone definitions and selections. |
| `GET` | `/api/v1/entity-catalog` | Read the bounded entity catalog used by zone configuration. |
| `POST` | `/api/v1/zone-candidates` | Read-only bounded member proposal from selected area_ids/entity_ids, including stable identities and existing roles. No selection or HA writes. |
| `GET` | `/api/v1/zone-labels` | Explicit HA label read plus counts including device membership and the canonical Habitus role vocabulary. No write. |
| `GET` | `/api/v1/zone-labels/{label_id}` | Propose up to 500 direct/device-inherited members with roles, identity and disabled status. Never starts analysis or control. |
| `GET` | `/api/v1/zones/{zone_id}/structure` | Read saved zone-label/member/role connection and explicit relevance decisions from existing stores. |
| `POST` | `/api/v1/zones/{zone_id}/structure/preview` | Preview the saved desired labels against the current registry. Durable `structure_labels` plan; apply and restore use the existing ontology endpoints. |
| `GET` | `/api/v1/selections/{area_id}` | Read an entity-selection inventory. The parameter is the historical selection scope and is normally a zone ID. |
| `PATCH` | `/api/v1/selections/{area_id}` | Save explicit entity decisions with revision checking. |
| `POST` | `/api/v1/motion-provenance` | Canonical direct App Ingress only, exact current human administrator before and after the read. Bounded `prepare` and `revalidate` against saved local multi-zone motion relevance mappings and exact revisions. Conditional mapping only: no live HA Registry, State or Recorder read by the mapping, local or HA write, raw registry unique IDs or journal rows, learning permission or action authority. |
| `POST` | `/api/v1/motion-relevance-choice` | Same canonical direct App Ingress and current administrator checks. `inspect` reads one zone’s saved relevance choices; deliberate `choose` or explicit confirmation against the current identity binding and revision can commit one local selection revision and journal entry (`relevant` or `ignored`). Unchanged choices or a missing required confirmation need not write. No HA write, role change, learning activation, device action or Recorder authority. Stale binding returns `409`; a possibly committed write can return `503 outcome_uncertain`: re-read, never retry automatically. |
| `GET` | `/api/v1/zones/{zone_id}/context` | Read roles, learning configuration, evidence summaries, patterns and drafts. |
| `GET` | `/api/v1/zones/{zone_id}/learning-entry` | Stock Ingress: read learning status for the exact saved zone, anchor ID and revision only after fresh, unique HA registry binding. No bootstrap, evidence maintenance or opt-in. |
| `POST` | `/api/v1/zones/{zone_id}/learning-entry` | Reserved for isolated consent tests. Stock rejects this operation with 403; the integrated stock entry is read-only. |
| `PATCH` | `/api/v1/zones/{zone_id}/learning-entry` | Local synthetic stop test only. Stock returns 403 (no production switch). With the test-only scope and the same Ingress and fresh binding checks as the read, explicitly turn both learning flags off for the pinned zone. No reset, evidence deletion, role change or HA write. |
| `GET` | `/api/v1/zones/{zone_id}/daily-brief` | Read only the existing brief projection for one saved zone revision. An explicitly injected synthetic source may additionally supply a bounded passive case window; no write, collection or device call. |
| `GET` | `/api/v1/zones/{zone_id}/zone-evidence` | Require exact `zone_revision` query (409 for unknown or changed scope); return `pilotsuite-zone-evidence-v1` with original source time/age, an event or explicit null, and typed optical evidence if bound. Stock reads process and cached sensor observations, not Recorder. An explicitly injected credential-free synthetic source may supply a bound run and a request/readback comparison. No mutation, collection, retry, or remote call. Not exposed by the isolated operator profile. |
| `GET` | `/api/v1/zones/{zone_id}/observation-draft` | Read the local draft and its revision, even if the original synthetic source is unavailable. A saved draft is not a fresh finding. |
| `PUT` | `/api/v1/zones/{zone_id}/observation-draft` | Explicitly save one synthetic deviation per zone. Accepts only `zone_revision`, `draft_revision`, `case_pin`; re-reads the bound source and rejects stale or missing evidence with 409. |
| `DELETE` | `/api/v1/zones/{zone_id}/observation-draft` | Withdraw the draft using `draft_revision`; the empty state gets a new revision. No source access or Home Assistant write. |
| `PATCH` | `/api/v1/zones/{zone_id}/context` | Save roles and explicit learning configuration; may reset owned evidence only when requested. |
| `GET` | `/api/v1/zones/{zone_id}/context/export` | Export the zone's owned learning evidence and configuration. |
| `POST` | `/api/v1/zones/{zone_id}/feedback` | Save a user decision for one owned pattern; does not change observation counts. |
| `POST` | `/api/v1/zones/{zone_id}/history` | Read a bounded historical view without importing it. Canonical App requires the exact trusted Ingress current human administrator before and after the read; no native panel dependency. |
| `POST` | `/api/v1/zones/{zone_id}/history/import` | Import explicitly selected historical observations into the owned learning store. |

The single-zone GET returns the saved definition and `entity_assignment`.
`source: saved_selection` means the rows are the union of saved structure members
and explicitly saved `extra_entity_ids`, deduplicated by `saved_entity_id`.
The form may propose other entities from areas or labels, but those candidates
and decisions about relevance do not add membership. An explicitly empty member
selection still returns any explicit extras, but does not expand areas or labels.
The zone documentation renders only `/structure` → `profile.members`; it joins
these rows by saved ID only for the same zone and revision.
Definitions without saved structure retain `source: legacy_area_scope`: enabled
registry entities in the selected areas (including inherited device areas) plus
explicit extras. Legacy area membership is a current cached projection, not a
historical record of the entities once in an area.

Each item has `saved_entity_id`, resolved `entity_id` (or null), `name`, `status`,
`state` and `unit` (the optional HA unit of measurement). Structure members use
their stored stable identity; a reused old
ID does not replace a missing member. Extra IDs without a stored stable identity
match by entity ID only. Statuses are `bound`, `renamed`, `disabled`,
`identity_unresolved` (a saved stable identity cannot be resolved uniquely) and
`missing` (an extra ID is absent). `state` is the cached HA state, including
`unavailable` or `unknown`, or null without an observation for that resolved row.
`basis: cached_home_assistant_snapshot` does not attest live connectivity or
authorize control. The route makes no HA call or database write, uses
`Cache-Control: no-store`, and returns `404 zone_not_found` for unknown IDs.
Native-only zones are never materialized by this route; their distinct source
is `/api/v1/habitus-inventory` under the same existing Ingress boundary.

### Native Habitus attention projection

An ordinary canonical inventory GET can include `items[].light_configuration`.
It associates typed lux thresholds or brightness percentages with the currently
bound HA rule and native helper or a proven fixed value; zero is a value. Entries
describe configuration, not rule execution. Locked callers and standalone rule
graph reads do not request this projection. A `limit` state means the rule-read
budget was exceeded, not that no helper exists. If the inventory response byte
budget would be exceeded, PilotSuite can omit the optional light projection
while retaining the base zone inventory.

`GET /api/v1/habitus-rule-graph?zone=<anchor>&rule=<entity>` reads one native
automation or script definition for an admitted zone/registry relationship.
It returns structural steps and typed reference roles and resolution, not raw
configuration, an evaluated template, a run trace, or an execution receipt.
Unknown scope is 404, a scope/reference changed during the read is 409, and an
unavailable source is 503. The canonical UI requests it on explicit action only.

In the canonical app, the existing `/api/v1/habitus-inventory` response includes
`attention: {status, items}`. `current` with no items means no supported issue
was found in this read, not that every device was checked. On source loss, a
missing Habitus marker or a projection limit, the corresponding status has no
items; an old projection must not be shown. No additional HA command is issued.
If the existing response budget cannot fit even the limit status, the optional
`attention` field is absent so the native inventory can still be read.

A hint has `anchor_id`, `reason`, and an optional `entity_id`. Only explicit
native associations or saved member identities in a confirmed native zone are
considered, never area location or inherited labels alone. `state_missing`,
`state_unknown` and `state_unavailable` remain distinct. `binding_missing` and
`binding_ambiguous` do not imply the device is off. `identity_replaced` requires
a previously saved stable identity absent from the current registry and a
different, uniquely identified registry entry at its former entity ID.

An optional `destination` names the existing zone (`anchor_id`), and only for
a currently admitted direct member also its current `entity_id`. These are
selection keys for the existing zone and entity detail within **the same
inventory response**, not URLs or durable bookmarks. Do not use the hint's
top-level `entity_id` to navigate. A later response invalidates earlier keys;
discard the hints and revalidate membership on refresh. No renderer is added.
If a saved anchor no longer matches, the hint has no destination; the native
inventory can still independently show the current anchor.

`measurement_stale` requires a typed numeric sensor reading, a real HA
`last_reported` timestamp and an independently known reporting limit for the
stable identity. The projection accepts that evidence internally; the stock
connector does not supply a default interval. Silence is not a failure for
event sensors. No value is copied into hints, and a valid zero is not missing.

## Live shadow comparison

Zone create/update optionally accepts `setup: {label_id, entity_ids,
relevant_entity_ids, roles?}`. `roles` maps selected entity IDs to Habitus role names.
The definition, stable member identities, roles and explicit relevance decisions
commit together under one zone revision in the existing SQLite transaction.
Omitting setup preserves older clients and stored structure. Identical saves are
no-ops. Duplicate zone-label ownership, replaced identities, disabled members,
multiple anchors and an anchor selected as its own evidence are rejected.
This save does not write HA, change learning, create helpers or enable a module.
The existing structure GET additionally returns `member_identities`, each with
`saved_entity_id`, currently resolved `entity_id` (or null), `name` and `status`.
Statuses reuse Organization's resolver (`bound`, `renamed`, `identity_unresolved`)
plus explicit `disabled`. `identity_basis: cached_registry_not_live_state` separates
registry identity from runtime state/freshness. Profile and relevance remain the
saved canonical values; this projection performs no HA network read or migration.
The editor opens definition/structure only with matching revisions.

Metadata synchronization preserves unrelated labels, names and physical location.
Removing a member stops its selected analysis but does not delete HA labels blindly.
One concrete preview/apply covers the selected changes. HA and SQLite are not an
atomic system; operation readback and conflict/unknown outcomes remain visible.

When a zone has saved structure, the existing presence-package/single-helper
preview includes readable names and the zone/Habitus labels for its newly created
objects. Creation, stable-identity receipt, metadata before/after and readback use
the same durable plan. A lost metadata response requires independent readback,
never duplicate helper creation. Manual metadata changes block recovery rather
than being overwritten. Full-package binding includes its five own members in
the zone structure and scope in the existing configuration transaction, with
publication still in comparison mode. Historical callers without a label
connection retain their separate explicit ontology workflow.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/zones/{zone_id}/presence-shadow` | Read latest confirmed shadow state without starting collection or advancing its checkpoint. |
| `POST` | `/api/v1/zones/{zone_id}/presence-shadow` | Explicit revision-bound start/stop. Persists only settings/latest checkpoint, never learning consent, history or HA actions. |

## Foundations and presence adoption

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/v1/zones/{zone_id}/helpers/inspect` | Inspect selected helpers without changing them. |
| `POST` | `/api/v1/zones/{zone_id}/helpers/provision` | Execute the explicit helper-provisioning contract after its own validation. |
| `GET` | `/api/v1/zones/{zone_id}/presence-runtime` | Read the presence-foundation runtime configuration. |
| `PATCH` | `/api/v1/zones/{zone_id}/presence-runtime` | Save presence runtime configuration with the endpoint's consent and revision checks. |
| `POST` | `/api/v1/zones/{zone_id}/presence-runtime/replay` | Replay one allowlisted synthetic presence scenario without reading or changing HA, consent or stored runtime state. |
| `POST` | `/api/v1/zones/{zone_id}/lighting-preview` | Preview one allowlisted synthetic daylight/mood scenario without reading or changing HA, consent or stored state. `zone_inputs` separates configured/currently usable lights, indoor illuminance and binary brightness; `daylight_basis` states that scenario lux is synthetic and no configured signal is thereby confirmed as an outdoor daylight reference. The legacy aggregate `configured_reference_count` is only a configured-signal count, not provenance evidence. |
| `PUT` | `/api/v1/zones/{zone_id}/lighting` | Save revision-bound light comparison settings in the existing ContextStore. Requires configured primary zone presence and stable relevant targets/sources. Compare or pause only; no actuator calls. Current proposals are part of the existing presence GET. |
| `GET` | `/api/v1/zones/{zone_id}/audio` | Read the local Audio draft, current zone revision and the saved player's identity fingerprint if it resolves uniquely. Does not read player telemetry. |
| `POST` | `/api/v1/zones/{zone_id}/audio/preview` | Validate `revision`, `basis`, and `spec` (`manual_hold_seconds`, `announcement_protection`), or `restore: true` instead of `spec`. Return the comparison and a short-lived confirmation bound to the exact operation; persist nothing. |
| `PUT` | `/api/v1/zones/{zone_id}/audio` | Confirm the same previewed operation plus `confirmation`. Recheck the actual registry binding and atomically save or restore the local draft; conflicts return 409. No Home Assistant or media writes. |
| `GET` | `/api/v1/zones/{zone_id}/audio/diagnosis` | Optional digest-pinned synthetic `lab_north` capture. Without `window`, lists choices only; an exact `window` returns separate call/report evidence. Unknown scope, choice or disabled option returns 404; missing or changed source returns 503 without previous evidence. No live inference. |
| `POST` | `/api/v1/zones/{zone_id}/lighting-decision` | Explicit transient check of the current canonical zone roles, cached observations and freshly read related automation structures. Returns exactly one next step, never treats indoor lux as confirmed outdoor daylight, never infers physical measurement freshness from transport freshness, persists nothing and cannot execute. |
| `POST` | `/api/v1/zones/{zone_id}/presence-adoption/review` | Explicit read-only structural review. Saved organization bindings select existing-control mode; otherwise the legacy review remains compatible. No execution. |

The existing zone-presence GET includes `lighting.current.daylight.status` when a
comparison is available: `valid`, `not_configured`, `connection_unconfirmed`,
`provenance_unconfirmed`, `time_unknown`, `stale`, `unit_invalid` or `value_invalid`.
This explains the first failing existing gate; only `valid` accompanies a numeric
lux value. `manual_sources` retains the observed state per configured entity.
Diagnosis is read-only and does not relax proposal gates or authorize execution.

## Routine drafts, comparisons and review notes

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/zones/{zone_id}/drafts` | List derived routine drafts for the current zone revision. |
| `POST` | `/api/v1/zones/{zone_id}/drafts` | Create a draft from one owned pattern; never executes it. |
| `PATCH` | `/api/v1/zones/{zone_id}/drafts/{draft_id}` | Save user-authored draft fields with revision checking. |
| `DELETE` | `/api/v1/zones/{zone_id}/drafts/{draft_id}` | Delete one PilotSuite draft after revision validation. |
| `POST` | `/api/v1/zones/{zone_id}/drafts/{draft_id}/automation-review` | Read and compare selected existing automations. |
| `POST` | `/api/v1/zones/{zone_id}/drafts/{draft_id}/automation-inspection` | Re-read one selected automation for a current detailed inspection. |
| `POST` | `/api/v1/zones/{zone_id}/automations/import` | Import one existing automation as a detached, non-executable review snapshot. |
| `GET` | `/api/v1/zones/{zone_id}/drafts/{draft_id}/review-notes` | Read the saved personal review note and its reference state. |
| `PUT` | `/api/v1/zones/{zone_id}/drafts/{draft_id}/review-notes` | Re-inspect the referenced automation, then save the note only if revisions still match. |
| `DELETE` | `/api/v1/zones/{zone_id}/drafts/{draft_id}/review-notes` | Delete the note with note, draft and zone revision checks. |

## Existing-inventory organization

Alpha.61 adds optional `presence_output` (one occupancy/presence binary sensor) to
the existing organization assignments. `GET .../presence` projects these canonical
bindings under `existing`: owner/timer/sensor observations, identity/availability,
actual timer deadline, comparison and Boolean/sensor consistency. GET performs no
HA I/O and unavailable never becomes off. PATCH saves mapping only, preserving the
zone behavior, mode, other zones, legacy roles and consents. Outputs cannot be inputs.
With saved status/timer/output/automation bindings, `presence-adoption/review` reads
related and selected automations, bounded to 50, without legacy runtime setup.
`mode=existing_control`, `control_changed=false`, `persisted=false`, `checked_at`
and per-row `usage`/`observed_enabled` describe the dated read. Configuration-read
failure or changed basis invalidates the result; coverage is explicitly incomplete.
The historical endpoint name and `conflict` classification do not grant takeover;
`usage` distinguishes expected existing writers from consumers/mixed logic.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/zones/{zone_id}/organization` | Read role bindings, eligible inventory, naming proposals and existing plans. |
| `PATCH` | `/api/v1/zones/{zone_id}/organization` | Save explicit role bindings and timing with revision checking. |
| `POST` | `/api/v1/zones/{zone_id}/organization/{operation}` | Run one allowed operation: `analyze`, `names` or `repair-preview`. Analysis is read-only; the preview operations create review plans but do not apply them. |
| `GET` | `/api/v1/zones/{zone_id}/organization/run-evidence` | List eligible synthetic run-choice times for this zone; no detail read. Registered only with an in-process synthetic registry/evidence fixture. |
| `POST` | `/api/v1/zones/{zone_id}/organization/run-evidence` | Read one explicitly chosen synthetic presence-rule frame through the Styx resolver; does not modify or attest the current automation configuration. Same-origin JSON and `X-PilotSuite-Chat: 1` required. |
| `GET` | `/api/v1/zones/{zone_id}/organization/plans/{plan_id}` | Read a specific organization plan. |
| `POST` | `/api/v1/zones/{zone_id}/organization/plans/{plan_id}/{operation}` | Run `restore-preview`. Confirmed HA `apply` is unavailable in stock Alpha.93. |
| `POST` | `/api/v1/zones/{zone_id}/native-lab-automation/preview` | Synthetic loopback only (not registered by default): preview one fixed disabled automation. |
| `POST` | `/api/v1/zones/{zone_id}/native-lab-automation/{plan_id}/{decision}` | Synthetic loopback only: exact digest and current server-side write-session binding required; proof rotation, revocation or session change require a fresh preview and confirmation. No activation, execution, existing-object modification or rollback. |

These isolated lab paths are absent in the default app.

The run-evidence POST accepts exactly `automation_id` and `selection` (`view`,
`revision`, optional `selected_at` in UTC with seconds). Without an unambiguous
explicit time it reads no run detail. The synthetic `evidence_view` projection is
identical to the corresponding scoped Styx turn; `run_id` and `event_ref` name
the selection, not a finding that the rule executed. Only an exact historical
trace sets `trace_confirmed` and supplies `rule_revision`; Recorder-only can
show a report but no cause or confirmed physical effect. An explicitly selected,
still-bound run can include `evidence_view.passive_comparison`: `matched` or
`deviation` (separately attested expectation vs. reported state), or `not_checked`
with a reason. The two clocks and evaluation window belong to the server-side
synthetic catalog, not the POST payload. Stale/invalid bindings return no
comparison or old IDs. The synthetic inspector displays `deviation` and
`not_checked`; Styx explains the same finding only in an explicitly requested
scoped turn. Neither presentation changes the projection or executes a device
action.

## Maintenance and savepoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/maintenance` | Read database, migration and savepoint status. |
| `GET` | `/api/v1/maintenance/savepoint-summary` | Read savepoint counts and the latest valid timestamp via authorized App Ingress, without IDs, settings, or restore. |
| `POST` | `/api/v1/maintenance/savepoints` | Create an application-data savepoint. |
| `POST` | `/api/v1/maintenance/savepoints/{point_id}/preview` | Preview the bounded effects of restoring a savepoint. |
| `POST` | `/api/v1/maintenance/savepoints/{point_id}/restore` | Restore after the endpoint's explicit confirmation and freshness checks. |

## Legacy dry-run plan boundary

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/v1/plans` | Create a dry-run plan; never executes it. |
| `POST` | `/api/v1/transactions/{plan_id}/apply` | Retained hard read-only boundary; returns `409` in this release. |

## Non-API routes

`GET /health`, `GET /health/ready` and `GET /version` provide liveness,
readiness and version metadata. The Ingress workspace, maintenance page and
static assets are intentionally not part of the JSON API inventory above.
`GET /belege` is the canonical Ingress workspace entry for run inspection,
Styx and PilotSuite knowledge publication. It shares the existing Ingress peer
guard. The page adds no login, does not initiate a connection to Atlas, and
never selects or substitutes a historical run on entry.
`GET /brain` is the canonical Ingress 3D Brain view. It uses the same scene as the
development chat but reads the native Habitus projection without starting chat, a
model, or a historical replay. Fragment links resolve only in a freshly admitted
read; changing an entity name preserves a Core identity, recreating the entry does not.

## Error format

```json
{
  "error": "read_only_release",
  "message": "The active release cannot execute this transaction",
  "request_id": "..."
}
```

Domain conflicts and invalid input use structured `4xx` responses. Bounded
upstream failures use endpoint-specific `503` responses without echoing Home
Assistant credentials or partial household data. Unexpected failures use the
generic `internal_error` response and a request ID.

## Current readiness and capability contract

`ready` and `/health/ready` describe transport readiness only: connected
snapshot, live event stream and recent reconciliation. Zone resolution is
reported independently. A current transport snapshot is not proof that a
physical measurement is current.

`capabilities` reports per-kind status as `available`, `partial`, `unavailable`
or `not_present`, with entity and valid counts. These are observation states,
not permissions, safety certificates or implemented automation capabilities.
Mood `score` is nullable for missing evidence; clients must not convert null to
zero. Climate uncertainty counts observed climate sensors only.

## Learning and decision-model separation

Activity candidates expose independent `statistics`, `rule_strength`, nullable
`confidence`, `risk`, and `preference` fields. `rule_strength` is a deterministic
threshold relation, not a probability. Feedback changes only `preference`, never
stored evidence or observation counts. Review notes and execution rights are
separate again; neither a note nor a positive preference authorizes execution.

Origin counts contain coarse categories only. PilotSuite does not export Home
Assistant user or context identifiers. A correlated service context is not proof
of a specific person, automation or script. Correlation is memory-only and
consent-gated.

Zone context configuration accepts optional `context_learning` and detector
settings such as an IANA `timezone` and `day_mode`. Context consent requires
activity consent. Local-day statistics expose their timezone and day group;
clients must not label local windows as UTC. See
[RHYTHMS_AND_CONTEXT.md](RHYTHMS_AND_CONTEXT.md) for sampling, retention and
reset semantics.

## Stability

The `/api/v1` prefix is stable, but alpha response fields may grow. Existing
fields are not silently repurposed. Every explicitly registered `/api/v1` method and
canonical path must be present in the endpoint inventory; the repository validator
fails when implementation and documentation drift.

## Zone presence configurator and relevance-authorized data (Alpha.49 candidate)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/zones/{zone_id}/presence` | Current typed presence, relevant live sources and configuration; `last_motion` is a session-only, scope-bound `{entity_id, observed_at}` or `null`. No HA writes. |
| `PUT` | `/api/v1/zones/{zone_id}/presence` | Revision-bound behavior save; publish requires an owned verified output package. |
| `POST` | `/api/v1/zones/{zone_id}/data` | Relevant raw history and numerical/state visualizations, no extra data consent. |
| `POST` | `/api/v1/zones/{zone_id}/presence/package` | Prepare an explicitly reviewable owned output package or one missing Boolean/timer; no HA write. |
| `POST` | `/api/v1/zones/{zone_id}/presence/package/{plan_id}/apply` | Lab/development only: confirm exact helper-creation plan with durable receipts and no blind replay. Stock Alpha.93 blocks HA provisioning. |
| `GET` | `/api/v1/zones/{zone_id}/ontology` | Current entity/label inventory and canonical Habitus roles. |
| `POST` | `/api/v1/zones/{zone_id}/ontology` | Preview custom display name and exact role labels; ID migration remains blocked. |
| `POST` | `/api/v1/zones/{zone_id}/ontology/{plan_id}/apply` | Lab/development only: apply exact metadata plan; no physical area or entity-ID mutation. Stock Alpha.93 blocks HA metadata writes. |

| `POST` | `/api/v1/zones/{zone_id}/ontology/{plan_id}/restore-preview` | Prepare a guarded metadata rollback only if the current after-image still matches. |

The package preview accepts `{revision}` for the complete owned output package.
Alpha.71 additionally accepts exactly `{revision, helper_role, duration_seconds}`:
`helper_role` is `presence_status` (duration null) or `presence_timer` (integer
1–86400 seconds). A `presence_helper` plan creates one unconnected helper through
the same confirmed apply endpoint. Existing/unresolved role bindings, owned packages
and registry collisions block creation. It does not require a PilotSuite presence
configuration and does not alter assignments, automations or publication. Durable
identity receipts are historical creation evidence, not current functionality;
lost responses never authorize blind replay or ownership inferred from a name.


### Connected zone setup (Alpha.75 candidate)

The optional zone `setup` accepts an existing `label_id`, or `label_id: null` plus
`label_name` (1–80 characters) to plan a new zone label. This saves intent only.
`entity_ids`, `relevant_entity_ids` and optional per-member `roles` are validated
against stable registry identities. Areas/extra candidates are read-only proposals.
`ha_links` is an optional map of existing, registry-backed Home Assistant entities:
`light_group` (`light`), `light_automation` (`input_boolean`),
`shutdown_script` (`script`), `sound_player` (`media_player`),
`sound_presence` (`input_boolean`), `sound_cloud_switch` (`switch`),
`sound_favorite` (`input_select`) and `sound_daytime_volume` (`input_boolean`).
Omission preserves previous links; an explicit empty map removes them. A light
automation link requires a light group; Sound-Cloud settings require a player.
The server saves platform/unique-ID identities, refuses disabled or ambiguous
links and detects duplicate light groups or players across PilotSuite zones.
Fresh structure readback reports each link's bound/renamed/disabled/unresolved
state. Links document HA-owned behavior only: they grant no actuator, media,
automation, presence or analysis permission and do not change HA configuration.
Pending names cannot duplicate another planned zone or an existing HA label.
An unbound pending label can be explicitly replaced with an existing label after
an unresolved creation; name equality never silently establishes ownership.

`structure/preview` can describe a new label and member metadata, but stock
Alpha.93 cannot apply or restore those HA changes. In a separate write-enabled
development profile, the preview includes new label creation and member metadata in the
same durable `structure_labels` plan (maximum 500 members plus one label). Native
create response, independent readback and final SQLite binding are separate proofs.
The immutable proposal uses an internal label reference; only the actual returned
label ID is sent with member metadata. Apply may resume confirmed pending steps;
uncertain metadata is read back only, never repeated. A lost creation response
without a durable receipt remains unknown. `binding` records the resulting zone
revision. Reverse metadata plans preserve the created label and its zone binding;
there is no automatic deletion of an object that other HA consumers may now use.

Fresh labels, device membership, anchors and shared roles are checked before
application, sensitive anchor edits and completion. Each changed entity retains
an exact before/after image; final readback detects intervening edits. HA registry
writes and SQLite are not an atomic distributed transaction. Unresolved/partial
outcomes remain inspectable in the existing organization plan history.

### Habitus-Zonen ohne bestätigte Mitglieder

Das 3D-Brain zeigt einen gültigen, stabil identifizierten nativen Zonenanker
auch dann, wenn noch keine eindeutige Mitgliederzuordnung belegt ist
(`coverage.status: anchor_only`). In diesem Fall werden keine Regeln,
Szenen, Helfer oder zusätzlichen Sensoren aus Namensähnlichkeit oder
Bereichszugehörigkeit abgeleitet. Unbekannte Zuordnungszahlen sind `null`
und nicht null zugeordnete Entitäten. Der Zonenanker ist ein Signal, keine
Bestätigung der vollständigen Übernahme oder eines ausgeführten Regelpfads.

### Evidenz für die Nachlaufprüfung

Das private, SHA-256-gepinnte `reviewed-follow-on.json` akzeptiert
`pilotsuite-reviewed-follow-on-v2` für strukturierte Belege. Ein Datensatz
enthält den Scope, die aktuelle und vorgeschlagene Wartezeit, den Zonenanker,
den unabhängigen Präsenzsensor, das Licht und die Episoden. Eine Episode
braucht den bestätigten nativen Ausschaltzweig (`action/0`), eine separate
Zustandsänderung des Lichts mit passendem Aktionskontext und eine lückenlose
unabhängige Abwesenheitsbeobachtung. Ohne Kontextverknüpfung reicht
zeitliche Nähe nicht. Manuelle Bedienung, Schutzregeln und Rückkehr in das
Beobachtungsfenster verhindern die Auswertung.

Die Eingabedatei muss aus einem privat geprüften Export stammen. Der
Compiler prüft Form, Konsistenz und Scope, ist aber keine automatische
Recorder-Anbindung und kann die Herkunft der Eingabedaten nicht selbst
attestieren. Nur die getrennte menschliche Bewertung wird gespeichert; die
Evidenzdatei und die Home-Assistant-Automation bleiben unverändert.
