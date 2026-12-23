# Native action: observed Habitus-zone activity

`pilotsuite_single_action.get_zone_activity` is a response-only Home Assistant action requiring an explicit existing binary-sensor Habitus-zone anchor and a current human administrator in Core's invocation context. No system/unknown actor is promoted and no WebSocket connection is fabricated. Only an active native PilotSuite workspace is accepted.

The action uses existing workspace eligibility and native exact light binding revisions. It reads a single bounded two-hour Recorder window for the anchor and at most 31 readable confirmed lights (4,000-row projection bound). No unrelated Sensor, Scene, camera or provider request. It repeats human actor, workspace identity/generation, readable roster and exact binding proof after the read; any observed change discards the result. Unavailable or unconfirmed source does not generate an invented count.

Returned fields are observer-only aggregate counts and a fixed window duration: presence starts, light-entity on transitions, presence starts followed by a near light-on, near light-ons, light entities and series with known gaps. Coverage is never confirmed and origin remains unknown. No IDs, timestamps, real trace/causal attribution, undo, score, model, switching or learning write. An observed aggregate is not proof of physical actuation. An unavailable response carries no counters.

The local tests exercise the real service handler with inert HA boundaries. The pinned genuine Core fixture uses real service registration, Context, user authorization, registry and state, with a synthetic Recorder read adapter (not a live database); it is wired into the existing Core job. No household instance was accessed.
