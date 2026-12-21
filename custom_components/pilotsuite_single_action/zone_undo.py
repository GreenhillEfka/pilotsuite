"""Read-only planning for zonal Undo. No HA access or device dispatch.

The caller supplies complete, ordered evidence from the trusted event source
and explicitly allowlisted, writable leaf lights. Groups and arbitrary outlets
must not enter that allowlist. Execute only through a guarded native adapter
that rechecks permissions, membership and revisions, reporting partial effects
without retry or automatic compensation.
"""
from dataclasses import dataclass
from datetime import datetime
import re
from collections.abc import Mapping, Sequence, Set


@dataclass(frozen=True)
class Snapshot:
    revision: str
    power: str
    brightness: int | None = None

    def valid(self) -> bool:
        return bool(self.revision) and (
            self.power == "off" and self.brightness is None
            or self.power == "on"
            and type(self.brightness) is int
            and 1 <= self.brightness <= 255
        )

    def value(self) -> tuple[str, int | None]:
        return self.power, self.brightness


@dataclass(frozen=True)
class Action:
    id: str
    zone: str
    entity: str
    at: datetime
    before: Snapshot | None
    after: Snapshot | None


@dataclass(frozen=True)
class Restore:
    entity: str
    expected: Snapshot
    desired: Snapshot


def recent_actions(zone: str, newest_first: Sequence[Action]) -> tuple[Action, ...]:
    """Trusted action records only; sensor timeline is a separate input."""
    return tuple(
        row for row in newest_first
        if row.zone == zone and row.at.utcoffset() is not None
    )[:5]


def plan_undo(
    zone: str,
    newest_first: Sequence[Action],
    selected: Sequence[str],
    current: Mapping[str, Snapshot],
    allowed_lights: Set[str],
    *,
    confirmed: bool = False,
) -> tuple[Restore, ...]:
    """Plan one stable-ID action or an explicitly confirmed newest-first prefix.

    Repeated contiguous changes to a light coalesce into one exact restoration;
    a gap in its snapshot chain or a stale live revision blocks the entire plan.
    """
    rows = recent_actions(zone, newest_first)
    ids = tuple(row.id for row in rows)
    selection = tuple(selected)
    if not selection or len(selection) > 5 or len(set(ids)) != len(ids):
        raise ValueError("invalid_selection")
    if len(selection) > 1 and (not confirmed or selection != ids[:len(selection)]):
        raise ValueError("batch_not_confirmed_or_changed")
    if any(key not in ids for key in selection):
        raise ValueError("unknown_action")
    by_id = {row.id: row for row in rows}
    restores: dict[str, Restore] = {}
    for key in selection:
        row = by_id[key]
        before, after = row.before, row.after
        if (
            row.entity not in allowed_lights
            or not re.fullmatch(r"light\.[a-z0-9_]+", row.entity)
            or not before or not after or not before.valid() or not after.valid()
            or before.revision == after.revision or before.value() == after.value()
        ):
            raise ValueError("not_reversible")
        newer = restores.get(row.entity)
        if newer:
            if newer.desired != after:
                raise ValueError("history_gap")
        elif current.get(row.entity) != after:
            raise ValueError("stale_state")
        restores[row.entity] = Restore(row.entity, newer.expected if newer else after, before)
    return tuple(row for row in restores.values() if row.expected.value() != row.desired.value())
