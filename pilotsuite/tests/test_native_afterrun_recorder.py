from datetime import datetime, timedelta, timezone
import importlib
import json
import os
import unittest
from unittest.mock import patch

from test_afterrun_review import package

m = importlib.import_module(package.__name__ + '.native_afterrun_recorder')


class RecorderSchemaTest(unittest.TestCase):
    def setUp(self):
        try:
            importlib.import_module('homeassistant.components.recorder.db_schema')
            importlib.import_module('sqlalchemy')
        except ModuleNotFoundError:
            if os.environ.get('PILOTSUITE_REQUIRE_CORE_RECORDER') == '1':
                raise
            self.skipTest('Needs the pinned Home Assistant Recorder test environment')

    def test_scoped_raw_rows_seed_rearm_user_and_budget(self):
        from sqlalchemy import create_engine
        from sqlalchemy.orm import Session
        from homeassistant.components.recorder.db_schema import Base, StateAttributes, States, StatesMeta

        a, r, c = 'binary_sensor.demo_zone', 'automation.demo', 'input_number.demo_cap'
        bound = m.ReviewedRecorderScope(
            (a, r, c, 'action/0/choose/6/sequence/0'), 'binary_sensor.demo_src', 'timer.demo',
            'input_boolean.demo_latch', 'timer.usage', ('input_boolean.override',),
            (c, 'input_number.base', 'input_number.step', 'input_number.extra'),
        )
        db = create_engine('sqlite://')
        self.addCleanup(db.dispose)
        Base.metadata.create_all(db)
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        end = start + timedelta(hours=1)
        ts = start.timestamp()
        with Session(db) as session:
            for i, entity in enumerate((*bound.ids(), 'light.foreign'), 1):
                session.add(StatesMeta(metadata_id=i, entity_id=entity))
                session.add(States(state_id=i, metadata_id=i, state='idle', last_updated_ts=ts - 5))
            session.add(StateAttributes(attributes_id=1, hash=1, shared_attrs=json.dumps({'duration': '0:11:00'})))
            j = bound.ids().index('timer.demo') + 1
            session.add(States(state_id=100, metadata_id=j, state='active', last_changed_ts=ts + 1,
                               last_updated_ts=ts + 1, attributes_id=1))
            session.add(States(state_id=101, metadata_id=j, state='active', last_changed_ts=ts + 1,
                               last_updated_ts=ts + 5, attributes_id=1, context_user_id_bin=b'X' * 16))
            session.flush()
            rows = m.read_reviewed_rows(session, bound, start, end)
            self.assertNotIn('light.foreign', rows)
            self.assertEqual([(x.seed, x.duration, x.explicit_user) for x in rows['timer.demo']],
                             [(True, None, False), (False, 660, False), (False, 660, True)])
            with patch.object(m, '_LIMIT', 1):
                self.assertIsNone(m.read_reviewed_rows(session, bound, start, end))

    def test_active_recorder_epoch_drops_pre_restart_seeds(self):
        from sqlalchemy import create_engine
        from sqlalchemy.orm import Session
        from homeassistant.components.recorder.db_schema import Base, RecorderRuns, States, StatesMeta

        a, r, c = 'binary_sensor.demo_zone', 'automation.demo', 'input_number.demo_cap'
        bound = m.ReviewedRecorderScope(
            (a, r, c, 'action/0/choose/6/sequence/0'), 'binary_sensor.demo_src', 'timer.demo',
            'input_boolean.demo_latch', 'timer.usage', ('input_boolean.override',),
            (c, 'input_number.base', 'input_number.step', 'input_number.extra'),
        )
        db = create_engine('sqlite://')
        self.addCleanup(db.dispose)
        Base.metadata.create_all(db)
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        restart = start + timedelta(minutes=10)
        end = start + timedelta(hours=1)
        with Session(db) as session:
            previous = RecorderRuns(run_id=1, start=start, end=restart - timedelta(seconds=1))
            active = RecorderRuns(run_id=2, start=restart)
            session.add_all((previous, active))
            session.add(StatesMeta(metadata_id=1, entity_id='input_boolean.override'))
            session.add(States(state_id=1, metadata_id=1, state='off', last_updated_ts=restart.timestamp() - 3))
            session.add(States(state_id=2, metadata_id=1, state='on', last_updated_ts=restart.timestamp() + 5))
            session.flush()
            floor, ceiling, rows = m.read_active_run_rows(session, bound, start, end)
            self.assertEqual((floor, ceiling), (restart, end))
            self.assertEqual([(x.state, x.seed) for x in rows['input_boolean.override']], [('on', False)])
            active.end = end
            session.flush()
            self.assertIsNone(m.read_active_run_rows(session, bound, start, end))
