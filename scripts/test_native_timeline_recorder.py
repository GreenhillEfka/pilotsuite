"""Use the installed Core Recorder schema with synthetic SQLite rows only."""
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from math import inf, nextafter
from pathlib import Path
import sys

from homeassistant.components.recorder.db_schema import Base, States, StatesMeta
from homeassistant.components.recorder.models import ulid_to_bytes_or_none
from homeassistant.core import Context
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action.native_timeline_recorder import exact_timeline_events
from custom_components.pilotsuite_single_action.native_timeline_run import TimelineLightEvent


def main():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    at = datetime(2026, 12, 21, 17, tzinfo=timezone.utc)
    parent = at-timedelta(seconds=2)
    zone = "binary_sensor.testzone"
    events = []
    with Session(engine) as session:
        for i, (before, after) in enumerate((("off", "on"), ("on", "off"), ("off", "on"), ("off", "on"))):
            entity = f"light.fixture_{i}"
            meta = StatesMeta(entity_id=entity)
            session.add(meta)
            session.flush()
            old = States(metadata_id=meta.metadata_id, state=before, last_updated_ts=parent.timestamp())
            session.add(old)
            session.flush()
            context = Context().id
            recorded = Context().id if i == 2 else context
            # Recorder and datetime may differ by one representable float for
            # the same datetime; do not broaden to adjacent real timestamps.
            reported = nextafter(nextafter(at.timestamp(), inf), inf) if i == 0 else at.timestamp()
            row = States(metadata_id=meta.metadata_id, state=after, last_updated_ts=reported,
                         old_state_id=old.state_id, context_id_bin=ulid_to_bytes_or_none(recorded),
                         context_user_id_bin=bytes(16) if i == 3 else None)
            session.add(row)
            events.append(TimelineLightEvent(f"event_{i}", zone, entity, at, context, before, after, False))
        session.flush()
        assert exact_timeline_events(session, events) == frozenset(events[:2])
        assert not exact_timeline_events(session, [replace(events[0], at=at+timedelta(microseconds=1))])
        assert not exact_timeline_events(session, [replace(events[0], user_initiated=True)])
        meta = session.query(StatesMeta).filter_by(entity_id=events[0].entity).one()
        session.add(States(metadata_id=meta.metadata_id, state="on", last_updated_ts=at.timestamp()))
        session.flush()
        assert exact_timeline_events(session, events) == frozenset((events[1],))
    print("Core Recorder schema: exact on and off verified; duplicate, unrelated and manual records rejected")


if __name__ == "__main__":
    main()
