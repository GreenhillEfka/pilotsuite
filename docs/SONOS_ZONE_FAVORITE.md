# Read-only Sonos favorites in a native zone

## Alpha 204 — explicit room candidate and household boundary

A deliberately requested, revision-bound native saver inspection can mark
one existing room selector as a candidate when the literal current
controller room key matches exactly one native saver trigger key and no
known conflicting claim remains after the bounded local review. This is
not a complete census of opaque or foreign consumers. The native Original opening and
separate live selection/stored-key recheck keep their existing owner
and human-user context checks. The room-key match is not proof that
the dynamic controller template consumes that helper. The review
explicitly identifies the missing binding: a witnessed loaded native
script/template read of the exact stored key, independently from
current selector/saved-value agreement or a reported start plan.
The catalogue/player household relation remains a separate missing
authority. No additional read or write path is introduced.

Sonos Core distinguishes households inside a config entry. One visible
catalogue and identical FV identifiers or titles do not prove the
player's household. The ordinary local player identity, zone membership
(including one player shared by zones) and reported player state stay
separate from an unverified catalogue-to-player household relation.
No new selection writer, playback/group operation or private source
binding is granted. The historical native route below is unchanged.

## Unreleased — Ingress App inspection of native choice persistence

Separate from the historical native inventory route below, the App's owner-only
`zone-services` modes review the current native music plan, catalogue choices
and existing favourite-choice saving mechanism. A valid current automation,
exact selected helper identities, option keys and the revision-bound review
are required. The native saver may depend on the actual HA user context;
an App service call cannot establish that context merely by changing a value.
Therefore the reviewed external selector can only be opened by explicit choice
in the existing native Original dialog after a current recheck. The App does
not add an input-select action or invoke a music command.

Current choice, central inheritance and separately stored FV key are read back
and shown without treating same-name favourites as identical. The existence of
a saver does not identify which dynamically referenced room helper is loaded
by a controller's external template, or prove what its next execution will
play. Native grouped/shared players remain separate from individual target
controls. Read-only inspection and synthetic readback tests do not establish
a true HA restart, room-to-controller link or household playback. No changes
to the historical native digest-bound input contract below.


The existing canonical workspace inventory GET (`/api/v1/habitus-inventory`) can render native Sonos configuration for **one** reviewed zone. The room selection, stored room value, central selection and stored central value are separate. A local PilotSuite profile is not needed and never supplies a value. The W38 synthetic SoundCloud view is unchanged.

## Owner's read binding

Without a reviewed binding the existing panel stays present and says `Unbekannt`. An operator-supplied binding, if available for a particular installation, uses the same local digest-pin pattern as the native light evidence. Canonical runtime only: `PILOTSUITE_ZONE_SONOS_FAVORITE_SHA256` is the lowercase 64-hex digest of `zone-sonos-favorite-evidence.json` under the application's data directory. No defaults, producer, options entry, public household metadata or deployment change are supplied here. The file is metadata, not imported HA values or fallback configuration.

Schema `pilotsuite-zone-sonos-favorite-v1` requires exactly:

| Field | Reviewed native metadata |
| --- | --- |
| `zone`, `label` | Exact active `binary_sensor` anchor, plus the HA zone label ID. Exactly one native zone must confirm that label and anchor. |
| `rules` | Three references in order: automation, controller script, executor script. Each carries its exact `revision` (lowercase SHA-256 of the current native config object encoded as UTF-8 by `json.dumps(config, sort_keys=True, separators=(',', ':'), allow_nan=False)`). |
| `sources` | `room_choice` and `central_choice` (distinct `input_select` helpers), `saved` (the existing `input_text`), `player` (target Sonos player), `catalog` (Sonos favorites sensor for the reviewed household). The last two must still belong to the same Sonos HA config entry. |
| `saved_keys` | Exact, distinct string keys `room` and `central` within the native saved helper's JSON state. Values are read separately; malformed/duplicate JSON supplies neither. |
| `valid_until` | Timezone-aware ISO timestamp for expiry of the owner-reviewed role binding. |
| `catalog_max_age_seconds` | Integer 1–86,400, based on the installation's catalog freshness evidence. The Sonos sensor's `last_reported` must qualify; an unavailable, stale or structurally unverified catalog yields no titles. The UI never triggers a refresh of the sensor. |

Every reference includes the exact HA `entity_id` and its stable 32-hex core `registry_id`; do not populate it from a display name, an old export or the version tag. The owner must review the source roles and household against the native configuration (A33/#1359 semantics); these roles cannot be inferred by instances with merely similar names. The viewer reads only the existing registry/states and the existing automation/script configuration commands, with a bounded definition read on both sides of the second inventory snapshot. Only the server-projected display text goes into the existing zone renderer. A missing helper or unbound field does not fill itself from another field. Complete inventory source loss does not show a zone from cache.

## Deliberate limit

Matching HA configuration revisions are not a trace. The native reader does not establish the external Jinja file's installed revision or an executed branch. Stock therefore shows `Wirksame Auswahl: Unbekannt` even when configured values are readable; it does not promote the central standard after a stale room favorite. W38's first-FV-candidate-before-catalog-validation semantics are retained. The separate shutdown delay (#1360) is not evidence of this branch. No service call, playback, configuration write, or additional sensor is needed or included.
