"""Zone Audio HTTP contracts with real local revision storage."""
from dataclasses import replace
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import unittest
from unittest.mock import AsyncMock
from aiohttp import ClientConnectionError

from pilotsuite.core.organization import identity
from pilotsuite.soundcloud_lab import PIN, bundled_fixture
import test_zone_presence_runtime as runtime

PLAYER = {'entity_id': 'media_player.lab_speaker', 'platform': 'synthetic', 'unique_id': 'fixture-3', 'area_id': 'room'}
SPEC = {'manual_hold_seconds': 120, 'announcement_protection': True}


class ZoneAudioTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = runtime.ZonePresenceRuntimeTests.asyncSetUp
    asyncTearDown = runtime.ZonePresenceRuntimeTests.asyncTearDown

    async def bind(self, zid='room'):
        self.world['entities'].append(PLAYER.copy())
        await self.service.world.replace(self.world)
        self.service.client.snapshot = AsyncMock(return_value=self.world)
        body = {'name': 'Audio fixture', 'area_ids': ['room'], 'extra_entity_ids': [], 'enabled': True, 'profile': 'observe'}
        if zid == 'lab_north':
            with closing(sqlite3.connect(self.service.selections.path)) as db, db:
                db.execute('INSERT INTO habitus_zones VALUES (?, ?)', (zid, json.dumps(body)))
        rev = (await self.service.selection_inventory(zid))['revision']
        await self.service.zones.save(body, zid, rev, setup={'schema': 'pilotsuite-zone-structure-v1', 'label_id': 'room',
            'members': {}, 'ha_links': {'sound_player': {'entity_id': PLAYER['entity_id'], 'identity': identity(PLAYER)}}})
        return f'/api/v1/zones/{zid}/audio'

    async def read(self, path, *, status=200, **kwargs):
        response = await self.http.get(path, **kwargs)
        self.assertEqual(status, response.status, await response.text())
        return await response.json() if response.content_type == 'application/json' else None

    async def write(self, path, payload, status=200):
        response = await self.http.put(path, json=payload)
        self.assertEqual(status, response.status, await response.text())
        return await response.json()

    async def preview(self, path, payload):
        response = await self.http.post(path + '/preview', json=payload)
        self.assertEqual(200, response.status, await response.text())
        return {**payload, 'confirmation': (await response.json())['confirmation']}

    async def test_revisioned_settings_restore_without_any_ha_control(self):
        path = await self.bind()
        prior = await self.read(path)
        self.assertIsNone(prior['spec'])
        payload = {'revision': prior['revision'], 'basis': prior['basis'], 'spec': SPEC}
        await self.write(path, {**payload, 'spec': {**SPEC, 'manual_hold_seconds': True}}, 400)
        await self.write(path, payload, 409)
        payload = await self.preview(path, payload)
        await self.write(path, {**payload, 'spec': {**SPEC, 'manual_hold_seconds': 121}}, 409)
        # Change only the actual reader, deliberately retaining the old view/cache.
        fresh = {**self.world, 'entities': [dict(row, unique_id='replacement') if row['entity_id'] == PLAYER['entity_id'] else row
                 for row in self.world['entities']]}
        self.service.client.snapshot.return_value = fresh
        await self.write(path, payload, 409)
        self.assertEqual(prior, await self.read(path))
        self.service.client.snapshot.side_effect = ClientConnectionError('fixture outage')
        await self.write(path, payload, 503)
        self.service.client.snapshot.side_effect = None
        self.service.client.snapshot.return_value = self.world
        current = await self.write(path, payload)
        self.assertEqual(prior['revision'] + 1, current['revision'])
        self.assertEqual(SPEC, current['spec'])
        self.assertEqual(current, await self.read(path))
        await self.write(path, payload, 409)
        restored = await self.write(path, await self.preview(path, {'revision': current['revision'], 'basis': current['basis'], 'restore': True}))
        self.assertEqual(current['revision'] + 1, restored['revision'])
        self.assertIsNone(restored['spec'])
        self.service.client.zone_output_service.assert_not_awaited()

    async def test_lab_reports_remain_separate_from_recorded_calls(self):
        path = (await self.bind('lab_north')) + '/diagnosis'
        root = self.service.settings.data_dir
        self.service.settings = replace(self.service.settings, local_test_build=True, ha_lab_audio_sha256=PIN)
        fixture = root / 'ha-lab-audio.json'
        fixture.write_bytes(bundled_fixture())
        listing = await self.read(path)
        self.assertEqual('synthetic_soundcloud', listing['source'])
        self.assertEqual(3, len(listing['windows']))
        self.assertNotIn('report', listing)
        picked = [await self.read(path, params={'window': row['id']}) for row in listing['windows']]
        self.assertEqual(['reported', 'reported', 'missing'], sorted(
            (case['report_status'] for case in picked), reverse=True))
        for case in picked:
            self.assertEqual('media_player.media_pause', case['call']['service'])
            self.assertEqual('media_player.lab_speaker', case['call']['player'])
            if case['report']:
                self.assertEqual(case['call']['id'], case['report']['call_id'])
                self.assertNotEqual(case['call']['id'], case['report']['id'])
        await self.read(path, params={'window': 'wrong'}, status=404)
        self.service.client.snapshot.return_value = {**self.world, 'entities': [dict(row, unique_id='not-original') if row['entity_id'] == PLAYER['entity_id'] else row for row in self.world['entities']]}
        await self.read(path, params={'window': listing['windows'][0]['id']}, status=404)
        self.service.client.snapshot.return_value = self.world
        self.service.client.snapshot.side_effect = ClientConnectionError('fixture outage')
        unavailable = await self.read(path, status=503)
        self.assertIsNone(unavailable['report'])
        self.service.client.snapshot.side_effect = None
        await self.read('/api/v1/zones/room/audio/diagnosis', status=404)
        fixture.write_bytes(bundled_fixture() + b'\n')
        stale = await self.read(path, params={'window': listing['windows'][0]['id']}, status=503)
        self.assertEqual(('stale', None, None), (stale['report_status'], stale['call'], stale['report']))
        fixture.unlink()
        missing = await self.read(path, status=503)
        self.assertEqual('source_unavailable', missing['report_status'])
        # The other reviewed SoundCloud format is valid in its own reader, but
        # cannot substitute for this exact audio diagnostic capture.
        from pilotsuite import soundcloud_lab
        fixture.write_bytes(Path(soundcloud_lab.__file__).with_name('soundcloud_empty_window.json').read_bytes())
        other = await self.read(path, status=503)
        self.assertEqual('stale', other['report_status'])
        self.service.settings = replace(self.service.settings, local_test_build=False)
        await self.read(path, status=404)
