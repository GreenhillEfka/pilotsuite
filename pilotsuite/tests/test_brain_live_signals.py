import unittest
from datetime import datetime

from pilotsuite.core.brain_live_signals import LiveSignals


class LiveSignalTest(unittest.IsolatedAsyncioTestCase):
    async def test_only_fresh_valid_pulses_reach_matching_scope(self):
        source = LiveSignals()
        selected = source.open({'binary_sensor.example': 'stable'})
        other = source.open({'binary_sensor.other': 'elsewhere'})
        now = datetime.now().astimezone()
        event = {'entity_id': 'binary_sensor.example', 'old_state': {'state': 'off'},
                 'new_state': {'state': 'on', 'last_changed': now.isoformat()}}
        source.publish(event, now.timestamp() + 6)
        self.assertFalse(selected.done())
        source.publish({**event, 'old_state': {'state': 'unknown'}}, now.timestamp())
        self.assertFalse(selected.done())
        source.publish(event, now.timestamp())
        self.assertEqual(await selected, ('binary_sensor.example', 'stable', now.timestamp()))
        self.assertFalse(other.done())
        source.disconnect()
        self.assertIsNone(await other)
        self.assertEqual(source.generation, 1)
        source.close(selected)
        source.close(other)
        self.assertFalse(source.listeners)

    async def test_only_recent_attested_selection_in_exact_zone_revision(self):
        stream = LiveSignals()
        base = dict(zone_id='one', zone_revision=3, area_id='a',
                     signal='binary_sensor.a', mode='recording', rule_revision='x',
                     timestamp='2026-01-01T10:00:00Z')
        binding = ('one',3,{'a'},{'binary_sensor.a'})
        stream.recorded(base, 100)
        older = stream.last_trace(binding,101)
        ticket = stream.open({'binary_sensor.a':'opaque'})
        stream.recorded(dict(base,timestamp='2026-01-01T10:00:01Z'),102)
        self.assertEqual(await ticket, ('trace_ready',))
        newest = stream.last_trace(binding,103)
        self.assertNotEqual(older,newest)
        self.assertIsNone(stream.last_trace(binding,103,newest))
        self.assertIsNone(stream.last_trace(('one',4,{'a'},{'binary_sensor.a'}),103))
        self.assertIsNone(stream.last_trace(binding,123))
        stream.disconnect()
        self.assertIsNone(stream.last_trace(binding,103))

    async def test_device_pulse_requires_current_control_eligibility(self):
        import asyncio
        from pathlib import Path
        from types import SimpleNamespace
        from aiohttp import web
        from aiohttp.test_utils import TestClient, TestServer
        from pilotsuite.app import SERVICE_KEY
        from pilotsuite.brain_galaxy_api import register_brain_galaxy
        signals = LiveSignals()
        zone, member = 'a'*64, 'b'*64
        entry = {'entity_id':'light.fixture','key':member,'live_output':True}
        async def inventory(request):
            return 'current', {'zones':[{'key':zone,'devices':[{'entities':[entry.copy()]}]}]}
        app = web.Application()
        app[SERVICE_KEY] = SimpleNamespace(brain_live_signals=signals,_presence_inputs_fresh=lambda _ : True)
        register_brain_galaxy(app,Path('.'),inventory,shared_assets=True, service_key=SERVICE_KEY)
        async with TestClient(TestServer(app)) as client:
            for revoke in (False,True):
                pending = asyncio.create_task(client.get('/api/v1/brain/live-signals',params={'zone':zone}))
                async with asyncio.timeout(2):
                    while not signals.listeners:
                        await asyncio.sleep(.001)
                entry['live_output'] = not revoke
                now = datetime.now().astimezone()
                signals.publish({'entity_id':'light.fixture','old_state':{'state':'off'},
                                 'new_state':{'state':'on','last_changed':now.isoformat()}},
                                 now.timestamp())
                result = await (await pending).json()
                self.assertEqual(result, {'status':'unavailable'} if revoke else
                                 {'status':'device_pulse','key':member})
