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
