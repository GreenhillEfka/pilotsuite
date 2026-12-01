import hashlib
import json
import unittest
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from pilotsuite.core.brain_mcp import ScopedRecorder


class ScopedRuleTraceTests(unittest.IsolatedAsyncioTestCase):
    async def test_reviewed_run_projects_only_the_exact_branch(self):
        from pilotsuite.core.brain_mcp import ReviewedRun, ScopedRuleTrace

        calls = []
        start = '2026-11-20T10:01:00Z'
        eid = 'automation.lab_bad'
        config = {'id':'lab-bad', 'variables':{'private':'omit'}}
        rev = hashlib.sha256(json.dumps(config, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        run = 'b' * 32

        config_body = dict(success=True, automation_id=eid, config_hash=rev[:16], config=config,
                           entity={'entity_id':eid, 'unique_id':'lab-bad'})
        trace_body = dict(success=True, automation_id=eid, run_id=run,
                          timestamp={'start':start, 'finish':start}, state='stopped',
                          trigger={'entity_id':'binary_sensor.bad', 'to_state':'on', 'description':'omit'},
                          action_trace=[{'path':'action/0/choose/0/sequence/0', 'timestamp':start,
                                         'variables':{'private':'omit'}}])
        queued = []

        async def call(name, arguments, **options):
            calls.append((name, arguments))
            item = queued.pop(0) if queued else (config_body if name == 'ha_config_get_automation' else trace_body)
            if isinstance(item, Exception):
                raise item
            data = item
            return SimpleNamespace(is_error=False, data=data)

        scope = dict(zone_id='zone', area_id='bad', zone_revision=4, rule_revision=rev,
                     signal='binary_sensor.bad', timestamp=start, mode='recording')
        link = ReviewedRun(scope, eid, 'lab-bad', run, 'action/0/choose/0/sequence/0', 'Duschschutz')
        async def attest(_):
            return 'attested'

        source = SimpleNamespace(attest=attest)
        reader = ScopedRuleTrace(SimpleNamespace(call_tool=call), [link], source=source)
        for denied in (dict(area_id='other'), dict(zone_revision=3), dict(rule_revision='old'),
                       dict(timestamp='2026-11-20T10:01:01Z'), dict(mode='simulation')):
            self.assertEqual(await reader.read({**scope, **denied}), ('denied', None))
        self.assertEqual(await ScopedRuleTrace(SimpleNamespace(call_tool=call), [link, link]).read(scope),
                         ('denied', None))
        self.assertEqual(calls, [])
        self.assertEqual(await reader.read(scope), ('available', {
            'kind':'trace', 'timestamp':start, 'source':'ha-mcp:trace:' + run, 'text':'Duschschutz',
        }))
        self.assertEqual([name for name, _ in calls], [
            'ha_config_get_automation', 'ha_get_automation_traces', 'ha_config_get_automation'])
        self.assertEqual(calls[1][1], dict(automation_id=eid, run_id=run, sections='trigger,actions,error',
                                          detailed=False, limit=1))
        changed = {**config, 'mode':'queued'}
        changed_hash = hashlib.sha256(json.dumps(changed, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
        samples = [
            ('replaced identity', [{**config_body, 'entity':{'unique_id':'replacement','entity_id':eid}}],
             'identity_mismatch', 1),
            ('stale before trace', [{**config_body, 'config':changed, 'config_hash':changed_hash[:16]}],
             'stale_rule', 1),
            ('race after trace', [config_body, trace_body, {**config_body, 'config':changed,
              'config_hash':changed_hash[:16]}], 'stale_rule', 3),
            ('partial timestamp', [config_body, {**trace_body, 'timestamp':{'start':start}}], 'incomplete_trace', 3),
            ('same time, wrong run', [config_body, {**trace_body, 'run_id':'c' * 32}], 'incomplete_trace', 3),
            ('only parent step', [config_body, {**trace_body, 'action_trace':[{'path':'action/0'}]}],
             'incomplete_trace', 3),
            ('tool failure body', [config_body, {'success':False, 'error':'do not reveal'}], 'unavailable', 2),
            ('transport exception', [config_body, ValueError('do not reveal')], 'unavailable', 2),
        ]
        for name, contents, verdict, count in samples:
            with self.subTest(name=name):
                calls.clear()
                queued.extend(contents)
                self.assertEqual(await reader.read(scope), (verdict, None))
                self.assertEqual(len(calls), count)


class ScopedRecorderTests(unittest.IsolatedAsyncioTestCase):
    async def test_scope_and_time_are_checked_before_any_transport_call(self):
        calls = []

        async def call(name, arguments, **options):
            calls.append((name, arguments))
            return SimpleNamespace(is_error=False, data={'success':True, 'data':{
                'source':'history', 'entities':[{'entity_id':'binary_sensor.bad', 'states':[
                    {'state':'on', 'last_changed':'2026-11-20T10:01:00+00:00', 'attributes':{'hidden':'raw'}},
                    {'state':'off','last_changed':'2026-11-20T09:59:00+00:00'},
                ]}, {'entity_id':'binary_sensor.foreign', 'states':[
                    {'state':'off','last_changed':'2026-11-20T10:01:00+00:00'}]}]}})

        at = datetime(2026, 11, 20, 10, tzinfo=UTC)
        reader = ScopedRecorder(SimpleNamespace(call_tool=call), {'zone': {'bad': (4, 'binary_sensor.bad')}})
        self.assertEqual(await reader.history('zone', 'foreign', 4, at, at+timedelta(minutes=2)), ('denied', []))
        self.assertEqual(await reader.history('zone', 'bad', 3, at, at+timedelta(minutes=2)), ('denied', []))
        self.assertEqual(await reader.history('zone', 'bad', 4, at, at+timedelta(hours=1)), ('denied', []))
        self.assertEqual(calls, [])
        status, rows = await reader.history('zone', 'bad', 4, at, at+timedelta(minutes=2))
        self.assertEqual(status, 'available')
        self.assertEqual(rows, [{'state':'on', 'timestamp':'2026-11-20T10:01:00+00:00'}])
        self.assertEqual(calls[0][0], 'ha_get_history')
        self.assertEqual(calls[0][1]['entity_ids'], ['binary_sensor.bad'])
        self.assertEqual(calls[0][1]['start_time'], at.isoformat())
        self.assertEqual(calls[0][1]['end_time'], (at+timedelta(minutes=2)).isoformat())
        self.assertTrue(calls[0][1]['minimal_response'])
