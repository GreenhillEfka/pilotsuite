# Explicit intention: existing-scene preview

The first supported intention is **Regen-Atmosphäre**. It is an explicit user
choice in a selected zone, independent of the current weather report. It
does not infer an emotion, occupancy, preference or desired actuator state.
The existing weather-based atmosphere suggestion remains a distinct choice
in the same scene area.

The native projection uses the already-configured exact HA label
`pilotsuite_atmosphare_regen` / `PilotSuite Atmosphäre Regen`, direct zone
membership and the same exact admitted native static scene selector as the
weather preview. No label, scene, mapping, preference store or automation is
created by choosing an intention. Missing, ambiguous, denied, foreign,
dashboard-only or otherwise unadmitted references return no suggestion;
names never select scenes. This first selector accepts the established
light-only static scene admission, not dynamically composed or mixed-scene
execution. Existing ordinary scene controls remain separate.

The deliberate selected-zone `workspace` request with
`include_intent_preview: "rain_atmosphere"` returns only the current scoped
matched scene's existing dry `scene_difference` descriptor (or no suggestion).
It uses the same two workspace inventory checks and no weather lookup. Mixed
scope requests are denied. The shared scene area opens the same existing
dry comparison without granting start, trial, save, copy or automation
authority. No background query or automatic execution.

The optional explicit **Arbeit** choice uses the same bounded selector with
`pilotsuite_absicht_arbeit` / `PilotSuite Absicht Arbeit`. It returns no
suggestion until an authorized administrator deliberately assigns that exact
native label to one otherwise admitted original scene in the selected zone.
No marker is created, assigned or guessed by PilotSuite. It has no automatic
weather, occupancy or time trigger. The deliberate workspace request is
`include_intent_preview: "work"`, preserving the existing dry descriptor.

Future explicit film/rest intentions may use a bounded, reviewed
vocabulary of native direct scene labels, e.g. proposed
`PilotSuite Absicht Film`,
`PilotSuite Absicht Ruhe` with their exact canonical IDs, only after those
labels and their intended meaning are explicitly selected/assigned in the
existing native label manager. These proposed names are **not** presently
registered or supported and are not inferred from user scenes. The same
strict unique zone assignment/current actor/admitted dry comparison
contract would apply; no separate intent engine, second mapping store or
background action.
