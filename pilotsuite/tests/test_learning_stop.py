"""Synthetic two-zone test of the actual canonical app and its Ingress guard."""
import asyncio
import copy
from datetime import UTC, datetime
import json
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
import threading
import unittest
from unittest.mock import AsyncMock, patch

from aiohttp import ClientSession, web
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings

PATH = '/api/v1/zones/test_a/learning-entry'
STOP = {'activity_learning': False, 'context_learning': False}
ANCHORS = ('binary_sensor.anchor_a', 'binary_sensor.anchor_b')


async def fixture(path, *, seed=True, grant=False, peers=('127.0.0.1',), independent_source=False):
    zones = ('test_a', 'test_b')
    app = create_app(Settings(path, path / 'options.json', supervisor_token='', canonical_build=True,
                              golden_zone_area_ids=zones, ingress_allowed_peers=peers))
    if grant:
        from pilotsuite.learning_entry_api import TEST_STOP_SCOPES
        app[TEST_STOP_SCOPES] = frozenset({('test_a', ANCHORS[0])})
    service = app[SERVICE_KEY]
    snapshot = {
        'areas': [{'area_id': z, 'name': z, 'labels': [z]} for z in zones], 'devices': [],
        'labels': [{'label_id': label, 'name': label} for label in ('habitus_zone', *zones)],
        'entities': [{'entity_id': a, 'platform': 'template', 'unique_id': z,
                      'area_id': z, 'labels': ['habitus_zone', z]} for z, a in zip(zones, ANCHORS)],
        'states': [{'entity_id': a, 'state': 'off', 'attributes': {'device_class': 'occupancy'}} for a in ANCHORS],
    }
    # For graph saves the zone anchor is an output, not a selectable input.
    sources = ANCHORS
    if independent_source:
        sources = tuple(f'binary_sensor.motion_{zone}' for zone in zones)
        for zone, source in zip(zones, sources):
            snapshot['entities'].append({'entity_id': source, 'platform': 'template', 'unique_id': source,
                                         'area_id': zone, 'labels': [zone]})
            snapshot['states'].append({'entity_id': source, 'state': 'off', 'attributes': {'device_class': 'motion'}})
    service.start = AsyncMock()
    service.client.snapshot = AsyncMock(side_effect=lambda **_: copy.deepcopy(snapshot))
    service.client.zone_labels = AsyncMock(side_effect=lambda: copy.deepcopy(snapshot['labels']))
    await service.world.replace(copy.deepcopy(snapshot))
    if seed:
        await service.selections.initialize()
        await service.zones.bootstrap(zones)
        for zone, anchor, source in zip(await service.zones.list(), ANCHORS, sources):
            zid = zone['zone_id']
            setup = {'schema': 'pilotsuite-zone-structure-v1', 'label_id': zid,
                     'members': {anchor: {'identity': {'entity_id': anchor, 'platform': 'template',
                                                       'unique_id': zid}, 'roles': ['Habitus Zone']}}}
            definition = {k: zone[k] for k in ('name', 'area_ids', 'extra_entity_ids', 'enabled', 'profile')}
            if independent_source:
                setup['members'][source] = {'identity': {'entity_id': source, 'platform': 'template',
                                                         'unique_id': source}, 'roles': ['Habitus Status']}
                definition['extra_entity_ids'] = sorted(set(definition['extra_entity_ids']) | {anchor, source})
            await service.zones.save(definition, zid, zone['revision'], setup=setup, relevant=[source])
            revision = (await service.selections.get(zid))['revision']
            await service.context.configure(zid, revision, {'presence': [source]}, True,
                                            now=time.time()-900, context_learning=True)
    return app, snapshot


def dump(service):
    with closing(sqlite3.connect(service.context.path)) as db:
        return list(db.iterdump())


def rows(service, zone):
    tables = ('activity_evidence', 'activity_context', 'pattern_feedback', 'coverage_checks',
              'history_provenance', 'history_imports', 'selection_journal', 'habitus_zones', 'zones')
    with closing(sqlite3.connect(service.context.path)) as db:
        return {table: db.execute(f'SELECT * FROM {table} WHERE zone_id=? ORDER BY rowid', (zone,)).fetchall()
                for table in tables}


async def connected_fixture(service):
    service._connected = service._stream_connected = True
    service._last_refresh_at = datetime.now(UTC).isoformat()
    async with service._projection_lock:
        await service._derive()


async def pulse(service, index=0, *, rise=True, source=None):
    entity_id = source or ANCHORS[index]
    def frame(state):
        return {'entity_id': entity_id, 'state': state, 'attributes': {'device_class': 'occupancy'},
                'last_changed': datetime.now(UTC).isoformat()}
    await service._on_state_change({'entity_id': entity_id, 'old_state': frame('off' if rise else 'on'),
                                    'new_state': frame('on' if rise else 'off')})


async def evidence_fixture(service, *, source=None):
    # A retained feedback row, seeded independently of pattern inference.
    with closing(sqlite3.connect(service.context.path)) as db, db:
        db.execute('INSERT INTO pattern_feedback VALUES (?,?,?,?)', ('test_a', 'synthetic-pattern', 'later', time.time()))
    await connected_fixture(service)
    await pulse(service, source=source)
    assert len(rows(service, 'test_a')['activity_evidence']) == 1


class LearningStopTest(unittest.IsolatedAsyncioTestCase):
    async def open(self, **kwargs):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        app, self.snapshot = await fixture(Path(tmp.name), **kwargs)
        self.service = app[SERVICE_KEY]
        client = TestClient(TestServer(app))
        await client.start_server()
        self.addAsyncCleanup(client.close)
        self.pin = {'anchor_id': ANCHORS[0], 'revision': str((await self.service.selections.get('test_a'))['revision'])}
        self.headers = {'X-PilotSuite-Intent': 'activity-learning-stop-v1', 'Origin': str(client.make_url('/').origin())}
        return client

    async def test_stock_active_status_has_no_stop_authority(self):
        client = await self.open()
        before = dump(self.service)
        result = await client.get(PATH, params=self.pin)
        self.assertEqual(result.status, 200)
        status = await result.json()
        self.assertEqual((status['learning'], status['context_learning']), (True, True))
        self.assertFalse(status['can_consent'])
        blocked = await client.patch(PATH, params=self.pin, json=STOP, headers=self.headers)
        self.assertEqual(dump(self.service), before)
        self.assertEqual((blocked.status, await blocked.text()),
                         (403, '{"error": "stop_unavailable"}'))
        self.assertEqual((await client.post(PATH, params=self.pin,
                                          headers={'X-PilotSuite-Intent': 'activity-learning-consent-v1'},
                                          json={**STOP, 'activity_learning': True})).status, 403)

    async def test_stop_preserves_roles_and_evidence_and_never_grants(self):
        client = await self.open(grant=True)
        await evidence_fixture(self.service)
        a = await self.service.context.get('test_a')
        b = await self.service.context.get('test_b')
        old_a, old_b = (rows(self.service, z) for z in ('test_a', 'test_b'))
        before = dump(self.service)
        status = await (await client.get(PATH, params=self.pin)).json()
        self.assertEqual((status['collection_state'], status['context_learning'], status['can_stop']),
                         ('collecting', True, True))
        self.assertEqual(dump(self.service), before)
        responses = await asyncio.gather(*(client.patch(PATH, params=self.pin, json=STOP, headers=self.headers)
                                           for _ in range(2)))
        self.assertEqual(sorted(r.status for r in responses), [200, 409])
        ack = await next(r for r in responses if r.status == 200).json()
        self.assertEqual(int(ack['revision']), int(self.pin['revision']) + 1)
        current_pin = {**self.pin, 'revision': ack['revision']}
        current = await (await client.get(PATH, params=current_pin)).json()
        self.assertEqual((current['collection_state'], current['learning'], current['context_learning'],
                          current['can_consent'], current['can_stop']), ('off', False, False, False, False))
        self.assertEqual(await self.service.context.get('test_a'), {**a, 'learning': False, 'context_learning': False})
        self.assertEqual(await self.service.context.get('test_b'), b)
        self.assertEqual(rows(self.service, 'test_b'), old_b)
        new_a = rows(self.service, 'test_a')
        self.assertEqual({k:v for k,v in new_a.items() if k not in ('zones', 'selection_journal')},
                         {k:v for k,v in old_a.items() if k not in ('zones', 'selection_journal')})
        self.assertEqual(new_a['selection_journal'][:-1], old_a['selection_journal'])
        self.assertIs(json.loads(new_a['selection_journal'][-1][3])['$context']['reset'], False)
        committed = dump(self.service)
        self.assertEqual((await client.patch(PATH, params=current_pin, json=STOP, headers=self.headers)).status, 409)
        self.assertEqual((await client.post(PATH, params=current_pin,
                                          headers={'X-PilotSuite-Intent': 'activity-learning-consent-v1'},
                                          json={**STOP, 'activity_learning': True})).status, 403)
        self.assertEqual(dump(self.service), committed)
        # A fresh, otherwise eligible pulse outside the five-minute dedupe gap.
        now = time.time() + 301
        self.assertFalse(await self.service.context.record('test_a', ANCHORS[0], now, 'unknown', now=now))
        self.assertTrue(await self.service.context.record('test_b', ANCHORS[1], now, 'unknown', now=now))
        self.assertEqual(rows(self.service, 'test_a')['activity_evidence'], old_a['activity_evidence'])

    async def test_denials_leave_entire_sqlite_unchanged(self):
        client = await self.open(grant=True)
        before = dump(self.service)
        b_pin = {'anchor_id': ANCHORS[1], 'revision': str((await self.service.selections.get('test_b'))['revision'])}
        for path, query, payload, headers, expected in (
            (PATH, self.pin, STOP, {}, 403),
            (PATH, self.pin, STOP, {**self.headers, 'X-PilotSuite-Intent': 'activity-learning-consent-v1'}, 403),
            (PATH, self.pin, STOP, {**self.headers, 'Origin': 'http://127.0.0.1:1'}, 403),
            (PATH, self.pin, STOP, {**self.headers, 'Sec-Fetch-Site': 'cross-site'}, 403),
            (PATH, self.pin, {**STOP, 'activity_learning': True}, self.headers, 400),
            (PATH, self.pin, {**STOP, 'reset': True}, self.headers, 400),
            (PATH, {**self.pin, 'revision': '0'}, STOP, self.headers, 409),
            (PATH, {**self.pin, 'anchor_id': ANCHORS[1]}, STOP, self.headers, 403),
            (PATH.replace('test_a', 'test_b'), b_pin, STOP, self.headers, 403),
        ):
            with self.subTest(path=path, pin=query, payload=payload, headers=headers):
                result = await client.patch(path, params=query, json=payload, headers=headers)
                self.assertEqual(result.status, expected)
                self.assertEqual(dump(self.service), before)
        result = await client.patch(PATH, params=self.pin, headers={**self.headers, 'Content-Type': 'application/json'},
                                    data='{"activity_learning":false,"activity_learning":false,"context_learning":false}')
        self.assertEqual(result.status, 400)
        self.assertEqual(dump(self.service), before)

        original = copy.deepcopy(self.snapshot['entities'])
        for changed in ([dict(original[0], labels=['habitus_zone']), original[1]],
                        [original[1]], [*original, dict(original[0], entity_id='binary_sensor.duplicate', disabled_by='user')]):
            self.snapshot['entities'] = copy.deepcopy(original)
            self.assertEqual((await client.get(PATH, params=self.pin)).status, 200)
            self.snapshot['entities'] = changed
            self.assertEqual((await client.patch(PATH, params=self.pin, json=STOP, headers=self.headers)).status, 409)
            self.assertEqual(dump(self.service), before)

    async def test_ingress_peer_is_required_even_with_nominal_fixture_grant(self):
        client = await self.open(grant=True, peers=('127.0.0.2',))
        before = dump(self.service)
        response = await client.patch(PATH, params=self.pin, json=STOP,
                                      headers={**self.headers, 'X-Forwarded-For': '127.0.0.2'})
        self.assertEqual((response.status, await response.text()), (403, 'Ingress access required'))
        self.assertEqual(dump(self.service), before)

    async def test_registry_revocation_while_stop_waits_for_writer_is_seen(self):
        client = await self.open(grant=True)
        self.assertEqual((await client.get(PATH, params=self.pin)).status, 200)
        before = dump(self.service)
        queued = asyncio.Event()

        class ObservedLock(asyncio.Lock):
            async def acquire(self):
                if self.locked():
                    queued.set()
                return await super().acquire()

        self.service._projection_lock = lock = ObservedLock()
        async with lock:
            submit = asyncio.create_task(client.patch(PATH, params=self.pin, json=STOP, headers=self.headers))
            await asyncio.wait_for(queued.wait(), 4)
            self.snapshot['entities'][0]['labels'] = ['habitus_zone']
        self.assertEqual((await asyncio.wait_for(submit, 4)).status, 409)
        self.assertEqual(dump(self.service), before)

    async def test_stop_at_full_journal_never_prunes_other_zone(self):
        client = await self.open(grant=True)
        # Fill exactly to the real retention bound; B owns the oldest row.
        with closing(sqlite3.connect(self.service.context.path)) as db, db:
            count = db.execute('SELECT COUNT(*) FROM selection_journal').fetchone()[0]
            db.execute('INSERT INTO selection_journal(id,zone_id,revision,changes) VALUES (0,?,?,?)', ('test_b', 0, '{}'))
            db.executemany('INSERT INTO selection_journal(zone_id,revision,changes) VALUES (?,?,?)',
                           [('test_a', 0, '{}')] * (self.service.selections.journal_limit - count - 1))
        before_b = rows(self.service, 'test_b')
        result = await client.patch(PATH, params=self.pin, json=STOP, headers=self.headers)
        self.assertEqual(result.status, 200)
        self.assertEqual(rows(self.service, 'test_b'), before_b)

    async def test_event_queued_behind_stop_commit_is_not_collected(self):
        client = await self.open(grant=True)
        await connected_fixture(self.service)
        reached_commit, release_commit = threading.Event(), threading.Event()
        stop = self.service.context._stop_learning

        def held(*args):
            reached_commit.set()
            assert release_commit.wait(5)
            return stop(*args)

        with patch.object(self.service.context, '_stop_learning', side_effect=held):
            submit = asyncio.create_task(client.patch(PATH, params=self.pin, json=STOP, headers=self.headers))
            try:
                self.assertTrue(await asyncio.to_thread(reached_commit.wait, 3))
                event = asyncio.create_task(pulse(self.service))
                await asyncio.sleep(0)
                self.assertFalse(event.done())
                self.assertTrue(self.service._projection_lock.locked())
                self.assertTrue((await self.service.context.get('test_a'))['learning'])
            finally:
                release_commit.set()
            self.assertEqual((await asyncio.wait_for(submit, 4)).status, 200)
            await asyncio.wait_for(event, 4)
        self.assertEqual(rows(self.service, 'test_a')['activity_evidence'], [])
        await pulse(self.service, 1)
        self.assertEqual(len(rows(self.service, 'test_b')['activity_evidence']), 1)

    @unittest.skipUnless(os.getenv('PILOTSUITE_LEARNING_STOP_BROWSER') == '1', 'explicit Chromium check')
    async def test_canonical_ingress_browser_and_cold_process(self):
        with tempfile.TemporaryDirectory() as work:
            node = await asyncio.create_subprocess_exec(
                'node', str(Path(__file__).with_name('learning_stop_browser.cjs')), sys.executable, work,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
            try:
                output, _ = await asyncio.wait_for(node.communicate(), 85)
            finally:
                if node.returncode is None:
                    node.terminate()
                    await node.wait()
            print(output.decode(), end='')
            self.assertEqual(node.returncode, 0, output.decode())


async def serve(path, mode):
    """Test-only process and prefix proxy; no external client or product route added."""
    app, snapshot = await fixture(path, seed=mode != 'restart', grant=mode != 'stock',
                                  independent_source=mode == 'integrated')
    service = app[SERVICE_KEY]
    native_attempts = []
    def forbidden(name):
        async def reject(*args, **kwargs):
            native_attempts.append(name)
            raise AssertionError(f'Unexpected HA transport: {name}')
        return reject
    for name in ('history', 'listen', 'helper_create_timer', 'helper_delete_timer', 'call_bounded_service',
                 'zone_set_metadata', 'zone_create_label', 'zone_output_service', 'zone_create_storage_helper',
                 'zone_create_binary_sensor', '_zone_ws', '_zone_template_flow'):
        setattr(service.client, name, forbidden(name))
    if mode == 'restart':
        await connected_fixture(service)
    else:
        await evidence_fixture(service, source='binary_sensor.motion_test_a' if mode == 'integrated' else None)
    prefix = '/api/hassio_ingress/synthetic-w19'
    ledger = []
    proxy = web.Application()

    async def inspect(_request):
        return web.json_response({'sql': dump(service), 'native_attempts': native_attempts, 'ledger': ledger,
                                  'a': await service.context.get('test_a'), 'b': await service.context.get('test_b'),
                                  'rows_a': rows(service, 'test_a'), 'rows_b': rows(service, 'test_b'), 'pid': os.getpid()})

    async def control(request):
        if request.match_info['operation'] == 'revoke':
            snapshot['entities'][0]['labels'] = ['habitus_zone']
        elif request.match_info['operation'] == 'pulse' and mode == 'restart':
            # Use explicit synthetic time after the eligibility/dedupe boundary.
            now = time.time() + 301
            a = await service.context.record('test_a', ANCHORS[0], now, 'unknown', now=now)
            b = await service.context.record('test_b', ANCHORS[1], now, 'unknown', now=now)
            await pulse(service)  # real restarted runtime event handler as well
            assert 'test_a' not in service._learning_sources
            return web.json_response({'a': a, 'b': b})
        else:
            raise web.HTTPNotFound()
        return web.json_response({'ok': True})

    async with TestServer(app) as upstream, ClientSession() as session:
        async def forward(request):
            url = str(upstream.make_url('/')).rstrip('/') + request.raw_path[len(prefix):]
            headers = {k:v for k,v in request.headers.items()
                       if k.lower() not in ('content-length', 'transfer-encoding', 'connection')}
            async with session.request(request.method, url, headers=headers,
                                       data=await request.read(), allow_redirects=False) as response:
                ledger.append({'method': request.method, 'path': request.path, 'status': response.status})
                return web.Response(body=await response.read(), status=response.status,
                                    headers={k:v for k,v in response.headers.items() if k.lower() not in
                                             ('content-length', 'transfer-encoding', 'connection', 'content-encoding')})

        proxy.router.add_get('/__fixture', inspect)
        proxy.router.add_post('/__fixture/{operation}', control)
        proxy.router.add_route('*', prefix + '/{tail:.*}', forward)
        async with TestServer(proxy) as listener:
            print(listener.make_url(prefix + '/'), flush=True)
            await asyncio.to_thread(sys.stdin.readline)


if __name__ == '__main__':
    asyncio.run(serve(Path(sys.argv[1]), sys.argv[2]))
