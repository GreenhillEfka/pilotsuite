# Witnessed per-zone Undo (staged)

The ordinary Recorder event timeline remains observational. It cannot provide an
Undo token. The separate witnessed-action list derives exclusively from the
existing native scene trial's in-memory, independently observed Off→On witness.
Both directions must have already been granted at trial time. At each list or
selection preview the native actor, exact WS session, admin role, scoped registry
binding, capabilities, unchanged exact observed state and paired grant epoch
are revalidated. Up to five recent distinct receipts are retained for the zone
within their existing 60-second lifetime. No receipt is durable or transferable.

Select one or more eligible actions. The server produces a dry inverse preview
for the exact selection. Even several individually reversible actions do not
prove safe composition; multi execution is not offered. A single explicit
confirmation uses the existing one-use native scene Undo route, including the
paired grant fence and independent effect readback. There is no automatic
rollback, scene save or home-wide rewind.

The new route and rendering capability are behind
`ZONE_UNDO_TIMELINE_READY=False` in addition to the existing false
`SCENE_LIVE_TEST_READY` product gate. The disposable pinned Core fixture proves
only the synthetic leaf capability when run. Ordinary recorded state changes
and manually operated lights do not become reversible by this staged feature,
and stock-only App transport does not acquire native authority.

## Direct light commands (separate closed product gate)

The same store may also admit an explicitly confirmed native direct Off→On
command, including zone and Brain actions using the ordinary native
preview/confirm endpoint. The original command is still dispatched only by
the existing executor. Before confirmation, the existing paired grant
snapshot must match the ordinary command's already-issued grant epoch. The
executor revalidates that epoch, actor, connection, scope and binding under its
normal decision guard at dispatch. On return, observation additionally checks
that the native witness's actual before-state object is the very same object
as the paired snapshot, and that the current effect context is the command
context. A missing pair or stale observation never becomes a reversible
candidate even if a grant is added later. Uncertain observations cannot
change or retry the original explicit command.

`DIRECT_UNDO_TIMELINE_READY=False` is a third gate. If all three are enabled
in a disposable fixture, legacy reverse admission is disabled in favor of
the exact same single-use paired receipt workflow for scene and direct
actions. This avoids an alternate path that could enroll an old witness
using a later inverse grant. Stock-only App and commands from outside the
native executor remain observation-only.
