"""Read exact, already scoped timeline state transitions from Recorder."""
from datetime import datetime, timezone
import re

from .native_timeline_run import TimelineLightEvent
from .native_undo_recorder import _context_bin


_LIGHT = re.compile(r"light\.[a-z0-9_]{1,128}")


def exact_timeline_events(session, events):
    """Run on a read-only Recorder session. No context or row data is returned."""
    from sqlalchemy import and_, select
    from homeassistant.components.recorder.db_schema import SCHEMA_VERSION, States, StatesMeta

    if SCHEMA_VERSION != 53 or not 1 <= len(events) <= 24:
        return frozenset()
    states = States.__table__
    old = states.alias("timeline_predecessor")
    meta = StatesMeta.__table__
    joined = states.join(meta, meta.c.metadata_id == states.c.metadata_id).outerjoin(
        old, and_(states.c.old_state_id == old.c.state_id, states.c.metadata_id == old.c.metadata_id))
    confirmed = set()
    for event in events:
        if (not isinstance(event, TimelineLightEvent) or not isinstance(event.entity, str)
                or not _LIGHT.fullmatch(event.entity) or event.user_initiated is not False
                or not isinstance(event.at, datetime) or event.at.utcoffset() is None
                or (event.before, event.after) not in (("off", "on"), ("on", "off"))):
            continue
        context = _context_bin(event.context)
        if context is None:
            continue
        stamp = event.at.timestamp()
        query = select(states.c.state, states.c.last_changed_ts, states.c.context_id_bin,
                       states.c.context_user_id_bin, old.c.state, old.c.last_updated_ts,
                       states.c.last_updated_ts).select_from(joined)
        # Core conversion and datetime.timestamp can round the same microsecond
        # differently. Fetch a tiny bounded superset, then require exact UTC
        # microsecond equality before checking uniqueness, context and state.
        query = query.where(meta.c.entity_id == event.entity,
                            states.c.last_updated_ts.between(stamp-0.000001, stamp+0.000001)).limit(8)
        rows = session.execute(query).all()
        if len(rows) == 8:
            continue
        def same_microsecond(value):
            return datetime.fromtimestamp(value, timezone.utc) == event.at
        exact = [row for row in rows if same_microsecond(row[-1])]
        if len(exact) != 1:
            continue
        after, changed, cid, user, before, previous_at, _ = exact[0]
        if (after == event.after and (changed is None or same_microsecond(changed)) and cid == context and user is None
                and before == event.before and isinstance(previous_at, (int, float)) and previous_at < stamp):
            confirmed.add(event)
    return frozenset(confirmed)
