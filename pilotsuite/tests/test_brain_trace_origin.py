"""The private source seam returns a verdict only, never a HA response body."""
import unittest
from types import SimpleNamespace
from typing import Any

from pilotsuite.core.brain_mcp import ReviewedRun, rule_revision


class TraceOriginTests(unittest.IsolatedAsyncioTestCase):
    async def test_exact_trigger_identity_and_historical_revision_are_required(self):
        from pilotsuite.core.brain_trace_origin import TraceOrigin, attest_source

        iso = '2026-11-22T23:12:03.123456+00:00'
        ctx = '01K00B1234ABCDEFGHIJKLMNOP'
        cfg = {'id':'ps_bad', 'variables':{'fixture_private':'omit'}}
        run_id = 'a' * 32
        signal = 'binary_sensor.lab_bad'
        area = 'bad'
        path = 'action/0/choose/0/sequence/0'
        scope = dict(zone_id='zone', area_id=area, zone_revision=1, signal=signal, mode='recording',
                     rule_revision=rule_revision(cfg), timestamp='2026-11-22T23:12:03Z')
        link = ReviewedRun(scope, 'automation.ps_bad', 'ps_bad', run_id, path, 'Duschschutz')
        expected = TraceOrigin('pilotsuite_lab', 'uid-bad', ctx, iso)
        registry = dict(entity_id=signal, unique_id='uid-bad', platform='pilotsuite_lab', area_id=area,
                        disabled_by=None, options={'fixture_private':'omit'})
        trigger: dict[str, Any] = {'platform':'state','entity_id':signal, 'to_state': {'entity_id':signal,'state':'on',
            'last_changed':iso,'context':{'id':ctx},'attributes':{'fixture_private':'omit'}}}
        raw: dict[str, Any] = dict(run_id=run_id, state='stopped', config=cfg, context={'parent_id':ctx},
                   trace={'trigger/0':[{'changed_variables':{'trigger':trigger}}],
                          path:[{'timestamp':iso,'result':{'fixture_private':'omit'}}]})
        self.assertEqual(attest_source(link, expected, registry, raw), 'attested')
        self.assertEqual(attest_source(link, expected, {**registry, 'unique_id':'replacement'}, raw),
                         'identity_mismatch')
        self.assertEqual(attest_source(link, expected, {**registry, 'area_id':'other'}, raw),
                         'identity_mismatch')
        self.assertEqual(attest_source(link, expected, registry, {**raw, 'config':{'id':'ps_bad'}}),
                         'stale_rule')
        self.assertEqual(attest_source(link, expected, registry, {**raw, 'context':{'parent_id':'different'}}),
                         'incomplete_trace')
        other_event = {**trigger, 'to_state':{**trigger['to_state'], 'context':{'id':'nearby'}}}
        distinct = {**raw, 'trace':{**raw['trace'], 'trigger/0':[{'changed_variables':{'trigger':other_event}}]}}
        self.assertEqual(attest_source(link, expected, registry, distinct), 'incomplete_trace')
        self.assertEqual(attest_source(link, expected, registry, None), 'unavailable')

        from contextlib import asynccontextmanager
        from pilotsuite.ha.client import HomeAssistantClient
        from pilotsuite.core.brain_trace_origin import SupervisorTraceSource

        calls = []
        client = HomeAssistantClient('http://supervisor/core/api/websocket', 'fixture', read_only=True)

        @asynccontextmanager
        async def socket(url, **kwargs):
            self.assertEqual(url, 'http://supervisor/core/api/websocket')
            yield object()

        async def auth(_):
            pass

        async def command(_, seq, req):
            calls.append(req)
            if seq == 7 and self.changed:
                return {**registry, 'unique_id':'replacement'}
            if req['type'] == 'trace/get':
                return raw
            if req['type'] == 'automation/config':
                return {'config':cfg}
            if req['entity_id'] == signal:
                return registry
            return dict(entity_id=link.automation, unique_id=link.config_id,
                        platform='automation', disabled_by=None)

        client._session = SimpleNamespace(closed=False, ws_connect=socket)
        client._authenticate = auth
        client._command = command
        source = SupervisorTraceSource(client, [(link, expected)])
        self.changed = False
        self.assertEqual(await source.read({**scope, 'area_id':'unrelated'}), ('denied', None))
        self.assertEqual(calls, [])
        status, receipt = await source.read(scope)
        self.assertEqual(status, 'available')
        self.assertEqual(receipt, dict(kind='trace', timestamp=scope['timestamp'],
            source='ha-native:trace', text=link.caption))
        self.assertEqual([x for x in calls if x['type'] == 'trace/get'], [
            {'type':'trace/get','domain':'automation','item_id':link.config_id,'run_id':link.run_id}])
        self.assertEqual(len(calls), 7)
        self.changed = True
        self.assertEqual(await source.read(scope), ('identity_mismatch', None))

    async def test_missing_source_attestation_cannot_request_the_formatted_trace(self):
        from pilotsuite.core.brain_mcp import ScopedRuleTrace

        cfg = {'id':'ps_bad'}
        scope: dict[str, Any] = dict(zone_id='zone', area_id='bad', zone_revision=1, signal='binary_sensor.lab_bad', mode='recording',
                     rule_revision=rule_revision(cfg), timestamp='2026-11-22T23:12:03Z')
        link = ReviewedRun(scope, 'automation.ps_bad', 'ps_bad', 'a' * 32, 'action/0', 'Duschschutz')
        calls = []

        async def tool(name, payload, **kw):
            calls.append(name)
            return SimpleNamespace(is_error=False, data=dict(success=True, automation_id=link.automation,
                config=cfg, config_hash=scope['rule_revision'][:16],
                entity={'entity_id':link.automation,'unique_id':link.config_id}))

        async def attest(_):
            calls.append('source')
            return 'incomplete_trace'

        reader = ScopedRuleTrace(SimpleNamespace(call_tool=tool), [link], source=SimpleNamespace(attest=attest))
        self.assertEqual(await reader.read({**scope, 'area_id':'other'}), ('denied', None))
        self.assertEqual(calls, [])
        self.assertEqual(await reader.read(scope), ('incomplete_trace', None))
        self.assertEqual(calls, ['ha_config_get_automation','source'])
        calls.clear()
        unconfigured = ScopedRuleTrace(SimpleNamespace(call_tool=tool), [link])
        self.assertEqual(await unconfigured.read(scope), ('unavailable', None))
        self.assertEqual(calls, [])
