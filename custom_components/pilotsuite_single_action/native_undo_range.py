"""Read-only admission preview for 2–5 distinct witnessed leaf lights.

Not an execution ticket. The trusted caller joins recent Recorder actions to
in-session native witnesses using exact context and observed state. A future
route must hold the native ownership fence, check current actor/grants per
leaf, and freshly validate each dispatch. This module has no HA service calls.
"""
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
import re

from . import Binding

_LIGHT = re.compile(r"light\.[a-z0-9_]{1,128}")
_ID = re.compile(r"[A-Za-z0-9_-]{32}")


@dataclass(frozen=True, slots=True)
class RecentSwitch:
    """Trusted, permission-scoped action; None witness keeps a row visible only."""
    id: str
    zone: str
    entity: str
    at: datetime
    witness: str | None


@dataclass(frozen=True, slots=True)
class LiveLeaf:
    """Returned only after live ownership, grant and leaf capability checks."""
    binding: Binding
    reported: datetime
    state: object
    grant_epoch: int


@dataclass(frozen=True, slots=True)
class PlannedLeaf:
    switch_id: str
    entity: str
    at: datetime
    binding: Binding
    reported: datetime
    grant_epoch: int
    context: str


@dataclass(frozen=True, slots=True)
class UndoRangePreview:
    rows: tuple[PlannedLeaf, ...]

    def display(self):
        return {
            "status": "preview_only",
            "confirmation_required": True,
            "execution_available": False,
            "atomic": False,
            "actions": [
                {"id": row.switch_id, "entity": row.entity, "at": row.at.isoformat(),
                 "from": "on", "to": "off"} for row in self.rows
            ],
        }


def preview_undo_range(
    *, zone: str, newest_first: Sequence[RecentSwitch], selected: Sequence[str],
    resolve_live: Callable[[RecentSwitch], LiveLeaf | None],
    verify_witness: Callable[[str, Binding, object], bool],
) -> UndoRangePreview | None:
    """Plan a prefix; repeated targets, gaps and stale evidence deny all rows.

    Verify must be non-consuming and bound to the exact active HA connection;
    Recorder-only evidence must never synthesize an eligible witness.
    """
    if not isinstance(zone, str) or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",zone):
        return None
    if isinstance(selected,(str,bytes)) or not 2 <= len(selected) <= 5:
        return None
    rows = tuple(newest_first[:5])
    if len(rows) < len(selected) or any(
        type(row) is not RecentSwitch or type(row.id) is not str or not 1<=len(row.id)<=256
        or row.zone!=zone or not isinstance(row.at,datetime) or row.at.utcoffset() is None
        for row in rows
    ):
        return None
    if (len({row.id for row in rows}) != len(rows)
        or any(new.at <= old.at for new,old in zip(rows,rows[1:]))
        or tuple(selected)!=tuple(row.id for row in rows[:len(selected)])):
        return None
    plan=[]
    devices=set()
    entities=set()
    contexts=set()
    try:
        for row in rows[:len(selected)]:
            if (not isinstance(row.entity,str) or not _LIGHT.fullmatch(row.entity)
                or row.entity in entities or not isinstance(row.witness,str) or not _ID.fullmatch(row.witness)):
                return None
            live=resolve_live(row)
            if type(live) is not LiveLeaf or type(live.binding) is not Binding or not live.binding.valid():
                return None
            binding,state=live.binding,live.state
            if (binding.zone_id!=zone or binding.member_id!=row.entity or binding.registry_id in devices
                or type(live.grant_epoch) is not int or live.grant_epoch<0
                or not isinstance(live.reported,datetime) or live.reported.utcoffset() is None
                or getattr(state,"entity_id",None)!=row.entity or getattr(state,"state",None)!="on"
                or getattr(state,"last_updated",None)!=live.reported
                or getattr(state,"last_changed",None)!=row.at or live.reported!=row.at
                or state.attributes.get("assumed_state") or state.attributes.get("restored")
                or "entity_id" in state.attributes
                or not verify_witness(row.witness,binding,state)):
                return None
            context=state.context.id
            if type(context) is not str or not context or context in contexts:
                return None
            devices.add(binding.registry_id)
            contexts.add(context)
            entities.add(row.entity)
            plan.append(PlannedLeaf(row.id,row.entity,row.at,binding,live.reported,live.grant_epoch,context))
    except (AttributeError,TypeError,ValueError,RuntimeError):
        return None
    return UndoRangePreview(tuple(plan))
