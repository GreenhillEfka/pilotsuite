"""Read the exact reviewed Nachlauf entities through the native Recorder."""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from math import isfinite
import json
import re

_LIMIT = 4000
_PATH = 'action/0/choose/6/sequence/0'
_DOMAINS = ('binary_sensor', 'automation', 'input_number')


@dataclass(frozen=True, slots=True)
class ReviewedRecorderScope:
    scope: tuple
    source: str
    timer: str
    latch: str
    usage_timer: str
    guard_entities: tuple
    helper_entities: tuple

    def ids(self):
        if (type(self.scope) is not tuple or len(self.scope) != 4 or self.scope[3] != _PATH
                or type(self.guard_entities) is not tuple or not 1 <= len(self.guard_entities) <= 4
                or type(self.helper_entities) is not tuple or len(self.helper_entities) != 4
                or not all(isinstance(e, str) for e in self.helper_entities)
                or len(set(self.helper_entities)) != 4 or self.scope[2] not in self.helper_entities):
            return None
        pairs = (*zip(self.scope[:3], _DOMAINS, strict=True), (self.source, 'binary_sensor'),
                 (self.timer, 'timer'), (self.usage_timer, 'timer'), (self.latch, 'input_boolean'),
                 *((e, 'input_boolean') for e in self.guard_entities),
                 *((e, 'input_number') for e in self.helper_entities if e != self.scope[2]))
        if any(not isinstance(e, str) or not re.fullmatch(d + r'\.[a-z0-9_]{1,128}', e) for e, d in pairs):
            return None
        ids = tuple(e for e, _ in pairs)
        return ids if len(set(ids)) == len(ids) else None


@dataclass(frozen=True, slots=True)
class NativeRecorderRow:
    entity: str
    at: float
    state: str
    duration: int | None
    explicit_user: bool
    seed: bool


def _duration(raw):
    if type(raw) not in (str, bytes) or len(raw) > 16384:
        return None
    obj = json.loads(raw)
    value = obj.get('duration') if type(obj) is dict else None
    if not isinstance(value, str) or not re.fullmatch(r'[0-2]:[0-5][0-9]:[0-5][0-9]', value):
        return None
    hour, minute, second = map(int, value.split(':'))
    seconds = hour * 3600 + minute * 60 + second
    return seconds if 1 <= seconds <= 7200 else None


def read_reviewed_rows(session, binding, start, end):
    from sqlalchemy import select
    from homeassistant.components.recorder.db_schema import SCHEMA_VERSION, StateAttributes, States, StatesMeta

    ids = binding.ids() if type(binding) is ReviewedRecorderScope else None
    if (SCHEMA_VERSION != 53 or not ids or not all(
            isinstance(d, datetime) and d.utcoffset() is not None for d in (start, end))
            or not timedelta(0) < end - start <= timedelta(hours=24)):
        return None
    start_ts, end_ts = start.timestamp(), end.timestamp()
    states, meta, attr = States.__table__, StatesMeta.__table__, StateAttributes.__table__
    base = states.join(meta, states.c.metadata_id == meta.c.metadata_id)
    batches = {}
    budget = _LIMIT
    for entity in ids:
        cols = (states.c.last_updated_ts, states.c.state, states.c.context_user_id_bin.is_not(None))
        timer = entity == binding.timer
        table = base.outerjoin(attr, states.c.attributes_id == attr.c.attributes_id) if timer else base
        stmt = select(*cols, attr.c.shared_attrs) if timer else select(*cols)
        stmt = stmt.select_from(table).where(meta.c.entity_id == entity)
        seed = session.execute(stmt.where(states.c.last_updated_ts <= start_ts)
                               .order_by(states.c.last_updated_ts.desc(), states.c.state_id.desc()).limit(2)).all()
        delta = session.execute(stmt.where(states.c.last_updated_ts > start_ts, states.c.last_updated_ts < end_ts)
                                .order_by(states.c.last_updated_ts, states.c.state_id).limit(budget + 1)).all()
        if len(delta) > budget or (len(seed) == 2 and seed[0][0] == seed[1][0]):
            return None
        budget -= len(delta)
        rows = []
        for i, row in enumerate(seed[:1] + delta):
            at, state, explicit = row[:3]
            if type(at) not in (int, float) or not isfinite(at) or (rows and at <= rows[-1].at):
                return None
            try:
                duration = _duration(row[3]) if timer and state == 'active' else None
            except (UnicodeError, ValueError, RecursionError):
                duration = None
            if timer and state == 'active' and duration is None:
                state = 'unknown'
            rows.append(NativeRecorderRow(entity, at, state, duration, bool(explicit), bool(seed) and i == 0))
        batches[entity] = tuple(rows)
    return batches


def read_active_run_rows(session, binding, start, end):
    """Do not evaluate across a known Recorder stop or run replacement."""
    from sqlalchemy import select
    from homeassistant.components.recorder.db_schema import RecorderRuns, SCHEMA_VERSION

    if SCHEMA_VERSION != 53:
        return None
    latest = session.execute(
        select(RecorderRuns.start, RecorderRuns.end, RecorderRuns.closed_incorrect)
        .order_by(RecorderRuns.start.desc(), RecorderRuns.run_id.desc()).limit(2)
    ).all()
    if not latest or latest[0].end is not None or latest[0].closed_incorrect is not False:
        return None
    if len(latest) == 2 and (latest[1].end is None or latest[1].end > latest[0].start):
        return None
    began = latest[0].start
    # Recorder persists UTC; SQLite may deserialize its timestamp without tzinfo.
    if began.utcoffset() is None:
        began = began.replace(tzinfo=timezone.utc)
    floor = max(start, began)
    if floor >= end:
        return None
    rows = read_reviewed_rows(session, binding, floor, end)
    if rows is None:
        return None
    rows = {entity: tuple(row for row in series if row.at >= began.timestamp())
            for entity, series in rows.items()}
    return floor, end, rows


async def read_native_reviewed_rows(hass, actor, binding, *, policy_read, get_now):
    from homeassistant.helpers.recorder import get_instance, session_scope
    from sqlalchemy.exc import SQLAlchemyError

    ids = binding.ids() if type(binding) is ReviewedRecorderScope else None
    if (not ids or not getattr(actor, 'is_active', False) or not getattr(actor, 'is_admin', False)
            or getattr(actor, 'system_generated', True)
            or any(actor.permissions.check_entity(entity, policy_read) is not True for entity in ids)):
        return None
    end = get_now()
    if not isinstance(end, datetime) or end.utcoffset() is None:
        return None
    end = end.astimezone(timezone.utc)
    start = end - timedelta(hours=24)

    def job():
        with session_scope(hass=hass, read_only=True) as session:
            return read_active_run_rows(session, binding, start, end)

    try:
        return await get_instance(hass).async_add_executor_job(job)
    except (RuntimeError, ValueError, KeyError, SQLAlchemyError):
        return None
