from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from pilotsuite.core.brain_reviewed_playback import available_playbacks, playback


class ReviewedPlaybackTests(IsolatedAsyncioTestCase):
    async def test_scope_and_current_separate_attestation(self):
        scope = dict(zone_id='sample', zone_revision=1, area_id='sample_area',
                     mode='recording', signal='binary_sensor.sample', rule_revision='x',
                     timestamp='2026-01-01T00:00:00Z')
        def evidence(kind, second):
            return dict(kind=kind, source='fixture.'+kind,
                        timestamp=f'2026-01-01T00:00:{second:02}Z', text=kind)
        sensor, trace, device = (evidence(kind, i) for i,kind in enumerate(('sensor','trace','device')))
        archive = AsyncMock()
        archive.brain_native_trace.return_value = None
        archive.brain_catalog.return_value = [dict(enabled=True,zone_id='sample',revision=1,signals=[
            scope,dict(scope, signal='binary_sensor.private'),dict(scope, mode='simulation')])]
        selected = await available_playbacks(archive, ('sample',1,{'sample_area'},{scope['signal']}))
        self.assertEqual(list(selected.values()), [scope])
        archive.brain_replay_lookup.return_value = ('supported',[sensor,trace,device])
        result = await playback(archive, scope, None)
        self.assertEqual(result['edges'], [])
        self.assertEqual([row['kind'] for row in result['events']], ['neuron','output_report'])
        reader = AsyncMock()
        reader.read.return_value = ('available',trace)
        result = await playback(archive, scope, reader)
        self.assertEqual(result['edges'][0]['kind'], 'trace_attested_branch')
        self.assertEqual(result['output_effect'], 'unconfirmed')
        archive.brain_replay_lookup.side_effect = [('supported',[sensor,trace,device]),('stale_zone',[])]
        self.assertIsNone(await playback(archive, scope, reader))

    async def test_canonical_view_requires_exact_current_opaque_selection(self):
        from pathlib import Path
        from types import SimpleNamespace
        from aiohttp import web
        from aiohttp.test_utils import TestClient, TestServer
        from pilotsuite.app import SERVICE_KEY
        from pilotsuite.brain_galaxy_api import register_brain_galaxy
        scope = dict(zone_id='sample', zone_revision=1, area_id='sample_area',
                     mode='recording', signal='binary_sensor.sample', rule_revision='x',
                     timestamp='2026-01-01T00:00:00Z')
        archive = AsyncMock()
        archive.brain_native_trace.return_value = None
        archive.brain_catalog.return_value = [dict(enabled=True,zone_id='sample',revision=1,signals=[scope])]
        archive.brain_replay_lookup.return_value = ('supported',[dict(kind='sensor',source='fixture.sensor',
            timestamp=scope['timestamp'],text='Synthetic witness')])
        binding = ('sample',1,{'sample_area'},{scope['signal']})
        authority = AsyncMock(return_value=binding)
        app = web.Application()
        app[SERVICE_KEY] = SimpleNamespace(context=archive)
        register_brain_galaxy(app, Path('.'), None, shared_assets=True, service_key=SERVICE_KEY, read_playback_binding=authority)
        async with TestClient(TestServer(app)) as client:
            url = '/api/v1/brain/reviewed-playback'
            zone = '1'*64
            self.assertEqual((await client.get(url, params={'zone':'bad'})).status,400)
            listed = await (await client.get(url, params={'zone':zone})).json()
            key = listed['runs'][0]['key']
            self.assertEqual(set(listed['runs'][0]), {'key','observed_at'})
            lookup = await (await client.get(url, params={'zone':zone,'selection':key})).json()
            self.assertEqual(lookup['graph']['events'][0]['kind'], 'neuron')
            self.assertEqual(lookup['graph']['edges'], [])
            authority.side_effect = [binding,None]
            rejected = await (await client.get(url, params={'zone':zone,'selection':key})).json()
            self.assertEqual(rejected, {'status':'binding_changed'})
