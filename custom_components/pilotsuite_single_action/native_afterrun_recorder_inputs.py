"""Translate reviewed Recorder rows into indicative comparison inputs."""
from datetime import datetime
from math import isfinite

from .afterrun_recorder_projection import RecorderPoint
from .native_afterrun_recorder import NativeRecorderRow, ReviewedRecorderScope


def recorder_inputs(binding, batch, *, known_discontinuities):
    """Use only internally scoped rows; absence of a guard seed is unknown."""
    ids = binding.ids() if type(binding) is ReviewedRecorderScope else None
    if not ids or type(batch) is not tuple or len(batch) != 3:
        return None
    start, end, rows = batch
    if (not all(isinstance(d, datetime) and d.utcoffset() is not None for d in (start, end))
            or type(rows) is not dict or set(rows) != set(ids)):
        return None
    left, right = start.timestamp(), end.timestamp()
    if not 0 <= left < right <= left + 86400 or type(known_discontinuities) is not tuple:
        return None
    if any(type(x) not in (int, float) or not isfinite(x) or not left <= x <= right
           for x in known_discontinuities):
        return None
    gaps = set(known_discontinuities)
    for entity, series in rows.items():
        if type(series) is not tuple:
            return None
        before = None
        for i, row in enumerate(series):
            if (type(row) is not NativeRecorderRow or row.entity != entity
                    or type(row.at) not in (int, float) or not isfinite(row.at)
                    or type(row.seed) is not bool or type(row.explicit_user) is not bool
                    or (row.seed and (i != 0 or row.at > left))
                    or (not row.seed and not left < row.at < right)
                    or (before is not None and row.at <= before)):
                return None
            before = row.at
            if row.seed:
                continue
            if (row.explicit_user or row.state in ('unknown', 'unavailable')
                    or entity in binding.helper_entities):
                gaps.add(row.at)

    def series(entity, allowed, *, timer=False):
        result = []
        for row in rows[entity]:
            state = row.state if row.state in allowed else 'unknown'
            duration = row.duration if timer and state == 'active' else None
            if timer and state == 'active' and (type(duration) is not int or not 1 <= duration <= 7200):
                state, duration = 'unknown', None
            result.append(RecorderPoint(left if row.seed else row.at, state, duration))
        return result

    current = dict.fromkeys(binding.guard_entities)
    events = {}
    for entity in binding.guard_entities:
        for row in rows[entity]:
            if row.seed:
                current[entity] = row.state
            else:
                events.setdefault(row.at, []).append((entity, row.state))

    def guard_status():
        if any(state == 'on' for state in current.values()):
            return 'blocked'
        return 'clear' if all(state == 'off' for state in current.values()) else 'unknown'

    guard = [RecorderPoint(left, guard_status())]
    for at, updates in sorted(events.items()):
        current.update(updates)
        state = guard_status()
        if state != guard[-1].state:
            guard.append(RecorderPoint(at, state))
    latch = series(binding.latch, ('on', 'off'))
    usage = series(binding.usage_timer, ('idle', 'active', 'paused'))
    seen = {'latch': 'unknown', 'usage': 'unknown'}
    leave = {}
    for key, timeline in (('latch', latch), ('usage', usage)):
        for row in timeline:
            leave.setdefault(row.at, {})[key] = row.state

    leave_gate = []
    for at, updates in sorted(leave.items()):
        seen.update(updates)
        l, u = seen['latch'], seen['usage']
        status = ('blocked' if l == 'off' or u == 'active' else
                  'clear' if l == 'on' and u in ('idle', 'paused') else 'unknown')
        if not leave_gate or status != leave_gate[-1].state:
            leave_gate.append(RecorderPoint(at, status))
    return dict(start=left, end=right, source=series(binding.source, ('on', 'off')),
                timer=series(binding.timer, ('idle', 'active', 'paused'), timer=True),
                guard=guard, discontinuities=tuple(sorted(gaps)), leave_gate=leave_gate)
