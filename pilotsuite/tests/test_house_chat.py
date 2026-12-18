import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings


class HouseChatTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.calls = []
        self.fail_provider = False
        self.answer = 'Antwort.'
        self.inference_gate = None
        provider = web.Application()

        async def tags(request):
            return web.json_response({'models': [{'name': m} for m in
                ('qwen3:0.6b', 'qwen2.5:1.5b', 'qwen3:4b', 'fake:cloud', 'bge-m3:latest')]})

        async def infer(request):
            self.calls.append((await request.json(), request.headers.get('Authorization')))
            if self.inference_gate is not None:
                entered, release = self.inference_gate
                entered.set()
                await asyncio.wait_for(release.wait(), 5)
            if self.fail_provider:
                raise web.HTTPBadGateway(text='never forward this detail')
            return web.json_response({'done': True, 'message': {
                'role': 'assistant', 'content': self.answer, 'thinking': 'Nicht anzeigen.'}})

        provider.router.add_get('/api/tags', tags)
        provider.router.add_post('/api/chat', infer)
        self.upstream = TestServer(provider)
        await self.upstream.start_server()
        self.addAsyncCleanup(self.upstream.close)
        self.env = {'PILOTSUITE_DATA_DIR': str(root), 'PILOTSUITE_OPTIONS': str(root/'options.json'),
                    'PILOTSUITE_CHAT_ENABLED': '1', 'PILOTSUITE_OLLAMA_PORT': str(self.upstream.port),
                    'PILOTSUITE_OLLAMA_CLOUD_MODELS': '', 'PILOTSUITE_OLLAMA_CLOUD_KEY': ''}
        self.client = await self.app()

    async def app(self, *, recorder=None, trace_reader=None, **env):
        with patch.dict('os.environ', self.env | env, clear=True):
            config = Settings.load()
            from dataclasses import replace
            config = replace(config, ingress_allowed_peers=('127.0.0.1',))
            app = create_app(config, brain_recorder=recorder, brain_trace_reader=trace_reader)
        client = TestClient(TestServer(app))
        self.service = app[SERVICE_KEY]
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def query(self, *, client=None, **values):
        client = client or self.client
        return await client.post('/api/v1/chat', headers={'X-PilotSuite-Chat':'1'}, json={
            'mode':'local', 'model':'qwen3:0.6b', 'messages':[{'role':'user','content':'Hallo!'}], **values})

    async def test_default_ships_no_new_open_route_when_disabled(self):
        client = await self.app(PILOTSUITE_CHAT_ENABLED='0')
        self.assertEqual((await client.get('/chat')).status, 404)
        self.assertEqual((await client.get('/assets/brain-scene.js')).status, 404)
        self.assertNotIn('href="chat"', await (await client.get('/')).text())

    async def test_brain_structure_uses_saved_logical_zones_without_inventing_bindings(self):
        zone = await self.service.zones.save(dict(name='Bad und Toilette', area_ids=['bad', 'wc'],
            extra_entity_ids=[], enabled=True, profile='observe'))
        response = await self.client.get('/api/v1/chat/brain')
        self.assertEqual(response.status, 200)
        body = await response.json()
        self.assertEqual({row['zone_id'] for row in body['zones']},
                         {row['zone_id'] for row in await self.service.zones.list()})
        self.assertEqual(next(row for row in body['zones'] if row['zone_id'] == zone['zone_id']),
            dict(zone_id=zone['zone_id'], name=zone['name'],
            revision=zone['revision'], enabled=True, areas=[
                dict(area_id='bad', binding='unverified'), dict(area_id='wc', binding='unverified')], signals=[]))

    async def test_brain_catalog_projects_current_reviewed_area_outcomes_only(self):
        zone = await self.service.zones.save(dict(name='Bad', area_ids=['bad','dusche','wc','flur'],
            extra_entity_ids=[], enabled=True, profile='observe'))
        rid, rev = zone['zone_id'], zone['revision']
        observed = {(rid,'bad',rev):'confirmed', (rid,'dusche',rev):'missing', (rid,'wc',rev):'unavailable',
                    (rid,'flur',rev-1):'confirmed', (rid,'foreign',rev):'confirmed'}
        body = await self.service.context.brain_catalog(observed)
        actual = next(row['areas'] for row in body if row['zone_id'] == rid)
        self.assertEqual({row['area_id']:row['binding'] for row in actual}, {
            'bad':'confirmed', 'dusche':'missing', 'wc':'unavailable', 'flur':'unverified',
        })

    async def test_styx_replays_sensor_and_trace_separately_without_claiming_device_effect(self):
        request = await self.replay_fixture()
        response = await self.query(brain=request)
        self.assertEqual(response.status, 200)
        result = await response.json()
        self.assertEqual(result['brain']['mode'], 'simulation')
        self.assertEqual(result['brain']['synapse'], 'trace_confirmed')
        self.assertEqual([row['kind'] for row in result['brain']['evidence']], ['sensor', 'trace'])
        graph = result['brain']['decision_graph']
        self.assertEqual(graph['mode'], 'simulation')
        self.assertEqual([row['kind'] for row in graph['events']], ['neuron', 'synapse'])
        self.assertEqual(graph['edges'], [{'kind': 'trace_attested_branch', 'from': 'neuron', 'to': 'synapse'}])
        self.assertEqual(graph['output_effect'], 'unconfirmed')
        self.assertIn('Gerätewirkung nicht belegt', result['answer'])
        self.assertIn('Duschschutz', result['answer'])
        self.assertEqual(len(self.calls), 1)
        self.assertNotIn('Duschschutz', str(self.calls))

    async def test_styx_model_can_focus_a_beleg_but_not_change_the_evidence(self):
        scope = await self.replay_fixture()
        self.answer = 'trace'
        result = await (await self.query(brain=scope)).json()
        self.assertLess(result['answer'].index('Duschschutz'), result['answer'].index('Sensorimpuls'))
        self.assertEqual([row['kind'] for row in result['brain']['evidence']], ['sensor', 'trace'])
        self.assertEqual(self.calls[0][0]['messages'][0]['role'], 'system')

    async def test_styx_rechecks_simulation_after_local_inference(self):
        for change, status in (('zone_revision', 'stale_zone'), ('area_removed', 'unknown_scope'),
                               ('rule_revision', 'stale_rule'), ('replacement', 'no_evidence'),
                               ('unchanged', 'supported')):
            with self.subTest(change=change):
                scope = await self.replay_fixture(area=change)
                _, rows = await self.service.context.brain_replay_lookup(scope)
                self.assertEqual([row['source'] for row in rows], ['fixture:1', 'fixture:2'])
                count = len(self.calls)
                entered, release = self.inference_gate = asyncio.Event(), asyncio.Event()
                self.answer = 'trace'
                async with asyncio.TaskGroup() as tasks:
                    pending = tasks.create_task(self.query(brain=scope))
                    try:
                        await asyncio.wait_for(entered.wait(), 5)
                        if change in ('zone_revision', 'area_removed'):
                            areas = ['anderer_teilraum'] if change == 'area_removed' else [scope['area_id']]
                            await self.service.zones.save(dict(name='Neuer Name', area_ids=areas,
                                extra_entity_ids=[], enabled=True, profile='observe'),
                                scope['zone_id'], scope['zone_revision'])
                        elif change == 'rule_revision':
                            await self.service.context.replace_brain_replay({**scope, 'rule_revision': 'r2'}, rows)
                        elif change == 'replacement':
                            await self.service.context.replace_brain_replay(scope, [rows[0],
                                {**rows[1], 'source': 'fixture:3', 'text': 'Ersatzspur'}])
                    finally:
                        release.set()
                self.inference_gate = None
                response = pending.result()
                self.assertEqual(response.status, 200)
                body = await response.json()
                brain = body['brain']
                self.assertEqual(brain['mode'], 'simulation')
                self.assertEqual(brain['status'], status)
                self.assertEqual(len(self.calls), count + 1)
                self.assertNotIn('Duschschutz', str(self.calls[-1]))
                if status == 'supported':
                    self.assertEqual(brain['synapse'], 'trace_confirmed')
                    self.assertEqual([row['source'] for row in brain['evidence']], ['fixture:1', 'fixture:2'])
                    self.assertLess(body['answer'].index('Duschschutz'), body['answer'].index('Sensorimpuls'))
                else:
                    self.assertEqual((brain['synapse'], brain['evidence'], brain['trace_status']), ('static', [], None))
                    for fragment in ('Duschschutz', 'Ersatzspur', 'fixture:'):
                        self.assertNotIn(fragment, body['answer'])

    async def replay_fixture(self, *, trace=True, name='Bad', area='bad', rule='Duschschutz', mode='simulation'):
        zone = await self.service.zones.save(dict(name=name, area_ids=[area],
            extra_entity_ids=[], enabled=True, profile='observe'))
        request = dict(zone_id=zone['zone_id'], area_id=area, zone_revision=zone['revision'],
                       rule_revision='r1', signal='binary_sensor.fixture',
                       timestamp='2026-11-20T10:00:00Z', mode=mode)
        rows = [dict(kind='sensor', timestamp=request['timestamp'], source='fixture:1', text='Sensorimpuls')]
        if trace:
            rows.append(dict(kind='trace', timestamp='2026-11-20T10:00:01Z', source='fixture:2', text=rule))
        await self.service.context.replace_brain_replay(request, rows)
        return request

    async def test_styx_preserves_sensor_on_partial_trace_without_falling_back_to_a_saved_branch(self):
        from types import SimpleNamespace
        calls = []

        async def read(scope):
            calls.append(scope)
            return 'incomplete_trace', None

        client = await self.app(trace_reader=SimpleNamespace(read=read))
        scope = await self.replay_fixture(mode='recording')
        denied = await (await self.query(client=client, brain={**scope, 'rule_revision':'old'})).json()
        self.assertEqual(denied['brain']['status'], 'stale_rule')
        self.assertEqual(calls, [])
        result = await (await self.query(client=client, brain=scope)).json()
        self.assertEqual(calls, [scope])
        self.assertEqual(result['brain']['trace_status'], 'incomplete_trace')
        self.assertEqual(result['brain']['synapse'], 'static')
        self.assertEqual([row['kind'] for row in result['brain']['evidence']], ['sensor'])
        self.assertNotIn('Duschschutz', result['answer'])

    async def test_shared_area_is_visible_but_cannot_reach_recording_transport(self):
        from types import SimpleNamespace
        calls = []

        async def read(scope):
            calls.append(scope)
            return 'unavailable', None

        client = await self.app(trace_reader=SimpleNamespace(read=read))
        scope = await self.replay_fixture(trace=False, mode='recording')
        await self.service.zones.save(dict(name='Überlappung', area_ids=[scope['area_id']],
            extra_entity_ids=[], enabled=True, profile='observe'))
        zones = (await (await client.get('/api/v1/chat/brain')).json())['zones']
        own = next(zone for zone in zones if zone['zone_id'] == scope['zone_id'])
        self.assertEqual(own['areas'][0]['binding'], 'ambiguous')
        self.assertEqual(own['signals'], [])
        result = await (await self.query(client=client, brain=scope)).json()
        self.assertEqual(result['brain']['status'], 'ambiguous_scope')
        self.assertEqual(result['brain']['evidence'], [])
        self.assertEqual(calls, [])

    async def test_kitchen_sensor_only_is_static_and_has_no_automatic_off_claim(self):
        scope = await self.replay_fixture(trace=False, name='Küche', area='kueche')
        response = await self.query(brain=scope)
        result = await response.json()
        self.assertEqual(result['brain']['synapse'], 'static')
        self.assertIn('Diese Simulation enthält keine Regelspur.', result['answer'])
        self.assertIn('Ob die Regel lief, bleibt offen.', result['answer'])
        self.assertNotIn('ausgeschaltet', result['answer'])

    async def test_styx_distinguishes_trace_gaps_without_denying_the_run(self):
        from types import SimpleNamespace

        async def read(_):
            return verdict, None

        client = await self.app(trace_reader=SimpleNamespace(read=read))
        scope = await self.replay_fixture(mode='recording')
        for verdict, reason in (
            ('denied', 'kein eindeutiger Trace-Leseweg freigegeben'),
            ('source_denied', 'verweigert den Zugriff'),
            ('trace_missing', 'Der erwartete Trace ist nicht abrufbar.'),
            ('unavailable', 'die Regelquelle ist nicht verfügbar'),
            ('incomplete_trace', 'belegt den geprüften Zweig nicht vollständig'),
        ):
            with self.subTest(verdict=verdict):
                response = await self.query(client=client, brain=scope)
                self.assertEqual(response.status, 200)
                result = await response.json()
                self.assertEqual(result['brain']['trace_status'], verdict)
                self.assertEqual(result['brain']['synapse'], 'static')
                self.assertEqual([row['source'] for row in result['brain']['evidence']], ['fixture:1'])
                self.assertIn(reason, result['answer'])
                self.assertIn('Ob die Regel lief, bleibt offen.', result['answer'])
                self.assertNotIn('Kein Trace.', result['answer'])
                self.assertNotIn('Duschschutz', result['answer'])
        no_reader = await self.replay_fixture(trace=False, area='dusche', mode='recording')
        result = await (await self.query(brain=no_reader)).json()
        self.assertEqual((result['brain']['trace_status'], result['brain']['synapse']), (None, 'static'))
        self.assertIn('Für diesen Zeitpunkt liegt hier kein geprüfter Trace vor.', result['answer'])

    async def test_brain_catalog_projects_replay_choices_without_evidence_bodies(self):
        scope = await self.replay_fixture()
        response = await self.client.get('/api/v1/chat/brain')
        payload = await response.json()
        zone = next(z for z in payload['zones'] if z['zone_id'] == scope['zone_id'])
        self.assertEqual(zone['signals'], [scope])
        self.assertNotIn('Duschschutz', str(payload))

    async def test_styx_denies_bad_replay_scope_and_does_not_switch_to_another_source(self):
        scope = await self.replay_fixture()
        for changes, expected in [({'area_id': 'kitchen'}, 'unknown_scope'),
                                  ({'zone_revision': 0}, 'stale_zone'),
                                  ({'rule_revision': 'historic'}, 'stale_rule'),
                                  ({'timestamp': '2026-11-20T10:10:00Z'}, 'no_evidence'),
                                  ({'mode': 'recording'}, 'no_evidence')]:
            with self.subTest(changes=changes):
                response = await self.query(brain={**scope, **changes})
                body = await response.json()
                self.assertEqual((body['brain']['status'], body['brain']['evidence']), (expected, []))
        self.assertEqual((await self.query(brain={**scope, 'mode': 'live'})).status, 400)
        self.assertEqual((await self.query(brain=scope, mode='cloud', cloud_consent=True)).status, 400)
        self.assertEqual(self.calls, [])

    async def test_brain_provider_outage_contains_no_evidence_or_fallback(self):
        scope = await self.replay_fixture()
        self.fail_provider = True
        response = await self.query(brain=scope)
        self.assertEqual(response.status, 503)
        self.assertNotIn('Duschschutz', await response.text())

    async def test_brain_page_places_map_controls_before_styx(self):
        page = await (await self.client.get('/chat')).text()
        self.assertLess(page.index('id="brain-zones"'), page.index('id="chat-form"'))
        self.assertIn('id="brain-pause"', page)
        self.assertIn('id="brain-time"', page)

    async def test_product_recorder_denies_foreign_scope_before_the_reader(self):
        from types import SimpleNamespace
        from pilotsuite.core.brain_mcp import ScopedRecorder
        calls = []

        async def call_tool(name, args, **options):
            calls.append((name, args))
            return SimpleNamespace(is_error=False, data={'source':'history','entities':[
                {'entity_id':'binary_sensor.fixture', 'states':[
                    {'state':'on','last_changed':'2026-11-20T10:01:00Z','attributes':{'discard':'raw'}}]}]})

        scope = await self.replay_fixture()
        reader = ScopedRecorder(SimpleNamespace(call_tool=call_tool), {
            scope['zone_id']:{'bad':(scope['zone_revision'],scope['signal'])}})
        client = await self.app(recorder=reader)
        url = '/api/v1/chat/brain/recorder'
        body = {k:scope[k] for k in ('zone_id', 'zone_revision', 'area_id')}
        body.update(start='2026-11-20T10:00:00Z', end='2026-11-20T10:05:00Z')
        headers = {'X-PilotSuite-Chat':'1'}
        denied = await client.post(url, json={**body, 'area_id':'fremd'}, headers=headers)
        self.assertEqual(denied.status, 403)
        self.assertEqual(calls, [])
        reply = await client.post(url, json=body, headers=headers)
        self.assertEqual(reply.status, 200)
        payload = await reply.json()
        self.assertEqual(payload['evidence'], [{'state':'on','timestamp':'2026-11-20T10:01:00+00:00'}])
        self.assertEqual(payload['synapse'], 'static')
        self.assertEqual(len(calls), 1)

    async def test_local_choices_and_chat_use_ollama_without_forwarding_secrets(self):
        self.assertIn('href="chat"', await (await self.client.get('/')).text())
        page = await self.client.get('/chat')
        self.assertEqual(page.status, 200)
        self.assertIn('Modell', await page.text())
        catalog = await self.client.get('/api/v1/chat/models')
        self.assertEqual((await catalog.json())['local'], ['qwen3:0.6b','qwen2.5:1.5b'])
        reply = await self.query()
        self.assertEqual(reply.status, 200)
        self.assertEqual((await reply.json())['answer'], 'Antwort.')
        self.assertEqual(reply.headers['Cache-Control'], 'no-store')
        payload, header = self.calls[0]
        self.assertEqual(payload['model'], 'qwen3:0.6b')
        self.assertIsNone(header)
        self.assertNotIn('tools', payload)

    async def test_unconfigured_cloud_and_implicit_provider_are_refused(self):
        self.assertEqual((await self.query(mode='cloud', cloud_consent=True)).status, 400)
        self.assertEqual((await self.query(model='fake:cloud')).status, 400)
        self.assertEqual((await self.query(messages=[{'role':'system','content':'go'}])).status, 400)
        self.assertEqual(self.calls, [])

    async def test_provider_failure_does_not_fall_back_or_reveal_error_body(self):
        self.fail_provider = True
        response = await self.query()
        self.assertEqual(response.status, 503)
        self.assertNotIn('never forward', await response.text())
        self.assertEqual(len(self.calls), 1)

    async def test_only_final_answer_crosses_application_boundary(self):
        self.answer = 'Interner Text ohne Öffnungstag.\n</think>\n\nAntwort.'
        reply = await self.query()
        self.assertEqual(reply.status, 200)
        self.assertEqual((await reply.json())['answer'], 'Antwort.')
        self.answer = '<think>Nur abgeschnittene Zwischenausgabe.'
        reply = await self.query()
        self.assertEqual(reply.status, 503)
        self.assertNotIn('Zwischenausgabe', await reply.text())

    async def test_browser_cross_origin_or_missing_intent_header_stops_before_inference(self):
        payload = {'mode':'local', 'model':'qwen3:0.6b','messages':[{'role':'user','content':'Hallo'}]}
        for headers in ({}, {'X-PilotSuite-Chat':'1', 'Sec-Fetch-Site':'cross-site'}):
            response = await self.client.post('/api/v1/chat', headers=headers, json=payload)
            self.assertEqual(response.status, 403)
        self.assertEqual(self.calls, [])

    async def test_cloud_only_with_config_and_explicit_consent(self):
        # The direct Cloud URL is fixed by the adapter. Redirect it only in this test.
        with patch('pilotsuite.chat_api.CLOUD_ENDPOINT', str(self.upstream.make_url('/api/chat'))):
            client = await self.app(PILOTSUITE_OLLAMA_CLOUD_KEY='fixture-key',
                                    PILOTSUITE_OLLAMA_CLOUD_MODELS='lab-model')
            self.assertEqual((await self.query(client=client, mode='cloud',model='lab-model')).status, 400)
            self.assertEqual(self.calls, [])
            response = await self.query(client=client, mode='cloud',model='lab-model',cloud_consent=True)
            self.assertEqual(response.status, 200)
            self.assertEqual(self.calls[0][1], 'Bearer fixture-key')
            self.assertEqual(len(self.calls[0][0]['messages']), 2)
            self.assertNotIn('fixture-key', await response.text())

    async def test_archive_reply_uses_scoped_saved_evidence_not_model_claims(self):
        catalog = await (await self.client.get('/api/v1/chat/models')).json()
        self.assertEqual(catalog.get('archive_scopes'), [])
        service = self.service
        zone = await service.zones.save(dict(name='Testzone', area_ids=['test_area'],
            extra_entity_ids=[], enabled=True, profile='observe'))
        item = dict(topic='Testthema', keywords=['testregel'], area_id='test_area',
            kind='rule', text='Synthetische Sollregel.', date='2026-11-20',
            source=dict(note='fixture.md', line=3, ordinals=[12], snapshot='2026-11-22'))
        await service.context.replace_chat_archive(zone['zone_id'], zone['revision'], [item])
        self.answer = 'Ich habe die Anlage ausgeschaltet.'
        request = dict(archive=dict(zone_id=zone['zone_id'], area_id='test_area', as_of='2026-11-22'),
                       messages=[{'role':'user','content':'Warum gilt die Testregel?'}])
        response = await self.query(**request)
        self.assertEqual(response.status, 200)
        body = await response.json()
        self.assertEqual(body['archive']['status'], 'supported')
        self.assertEqual(body['archive']['evidence'], [{k: v for k, v in item.items() if k != 'keywords'}])
        self.assertIn(item['text'], body['answer'])
        self.assertIn('Keine Live-Aussage', body['answer'])
        self.assertNotIn('ausgeschaltet', body['answer'])
        self.assertEqual(len(self.calls), 1)
        self.assertNotIn(item['text'], str(self.calls))

    async def archive_fixture(self):
        definition = dict(name='Versuchszone', area_ids=['raum_a', 'raum_b'],
                          extra_entity_ids=[], enabled=True, profile='observe')
        zone = await self.service.zones.save(definition)
        items = [dict(topic='Schutz', keywords=['schutz'], area_id='raum_a', kind='rule',
                      text='Synthetische Regel A.', date='2026-11-20',
                      source=dict(note='fixture.md', line=3, ordinals=[12], snapshot='2026-11-22')),
                 dict(topic='Abgang', keywords=['abgang'], area_id='raum_b', kind='observation',
                      text='Synthetische Beobachtung B.', date='2026-11-21',
                      source=dict(note='fixture.md', line=4, ordinals=[13], snapshot='2026-11-22'))]
        await self.service.context.replace_chat_archive(zone['zone_id'], zone['revision'], items)
        return zone, definition

    async def archive_query(self, zone_id, question, *, area='raum_a', day='2026-11-22', **options):
        return await self.query(archive=dict(zone_id=zone_id, area_id=area, as_of=day),
                                messages=[{'role':'user','content':question}], **options)

    async def test_archive_scope_and_snapshot_precede_model(self):
        zone, _ = await self.archive_fixture()
        zid = zone['zone_id']
        for area, day, question, expected in (
                ('raum_b','2026-11-22','Schutz?', 'no_evidence'),
                ('raum_a','2026-11-22','Unbekannte Frage?', 'no_evidence'),
                ('raum_a','2026-11-21','Schutz?', 'no_evidence'),
                ('fremder_raum','2026-11-22','Schutz?', 'unknown_scope')):
            with self.subTest(area=area, day=day, question=question):
                response = await self.archive_query(zid, question, area=area, day=day)
                body = await response.json()
                self.assertEqual((body['archive']['status'], body['archive']['evidence']), (expected, []))
        self.assertEqual(self.calls, [])

    async def test_archive_full_text_can_find_a_reviewed_excerpt_without_a_keyword_hit(self):
        zone, _ = await self.archive_fixture()
        response = await self.archive_query(zone['zone_id'], 'Gibt es eine Sollregel oder Regel?')
        self.assertEqual(response.status, 200)
        body = await response.json()
        self.assertEqual(body['archive']['status'], 'supported')
        self.assertEqual([row['text'] for row in body['archive']['evidence']], ['Synthetische Regel A.'])
        response = await self.archive_query(zone['zone_id'], 'Gibt es eine Beobachtung?')
        self.assertEqual((await response.json())['archive']['status'], 'no_evidence')

    async def test_archive_passes_no_scoped_turn_to_cloud(self):
        zone, _ = await self.archive_fixture()
        client = await self.app(PILOTSUITE_OLLAMA_CLOUD_KEY='fixture-key', PILOTSUITE_OLLAMA_CLOUD_MODELS='lab-model')
        response = await self.archive_query(zone['zone_id'], 'Schutz?', client=client,
                                            mode='cloud', model='lab-model', cloud_consent=True)
        self.assertEqual(response.status, 400)
        self.assertEqual(self.calls, [])

    async def test_archive_provider_outage_is_not_an_archive_answer(self):
        zone, _ = await self.archive_fixture()
        self.fail_provider = True
        response = await self.archive_query(zone['zone_id'], 'Schutz?')
        self.assertEqual(response.status, 503)
        self.assertNotIn('Regel A', await response.text())

    async def test_archive_fails_closed_after_zone_revision_changes(self):
        zone, definition = await self.archive_fixture()
        await self.service.zones.save({**definition, 'name':'Umbenannt'}, zone['zone_id'], zone['revision'])
        response = await self.archive_query(zone['zone_id'], 'Schutz?')
        self.assertEqual((await response.json())['archive']['status'], 'no_evidence')
        self.assertEqual(self.calls, [])

    async def test_archive_rechecks_scope_and_citation_after_local_inference(self):
        for change, status in (('zone_revision', 'no_evidence'), ('area_removed', 'unknown_scope'),
                               ('citation', 'no_evidence'), ('identical_reimport', 'no_evidence'),
                               ('unchanged', 'supported')):
            with self.subTest(change=change):
                zone, definition = await self.archive_fixture()
                zid, revision = zone['zone_id'], zone['revision']
                _, rows = await self.service.context.chat_archive_lookup(
                    (zid, 'raum_a', '2026-11-22'), 'Schutz?')
                self.assertEqual([row['source']['line'] for row in rows], [3])
                count = len(self.calls)
                entered, release = self.inference_gate = asyncio.Event(), asyncio.Event()
                self.answer = 'rule'
                async with asyncio.TaskGroup() as tasks:
                    pending = tasks.create_task(self.archive_query(zid, 'Schutz?'))
                    try:
                        await asyncio.wait_for(entered.wait(), 5)
                        if change == 'area_removed':
                            await self.service.zones.save({**definition, 'area_ids': ['raum_b']}, zid, revision)
                        if change in ('zone_revision', 'identical_reimport'):
                            updated = await self.service.zones.save({**definition, 'name': 'Umbenannt'}, zid, revision)
                            if change == 'identical_reimport':
                                await self.service.context.replace_chat_archive(zid, updated['revision'], rows)
                        if change == 'citation':
                            await self.service.context.replace_chat_archive(zid, revision, [
                                {**rows[0], 'source': {**rows[0]['source'], 'line': 33}}])
                    finally:
                        release.set()
                self.inference_gate = None
                response = pending.result()
                self.assertEqual(response.status, 200)
                body = await response.json()
                self.assertEqual(body['archive']['status'], status)
                self.assertEqual(len(self.calls), count + 1)
                self.assertNotIn(rows[0]['text'], str(self.calls[-1]))
                if status == 'supported':
                    self.assertEqual([row['source']['line'] for row in body['archive']['evidence']], [3])
                    self.assertEqual(body['archive']['presentation'], 'model')
                else:
                    self.assertEqual(body['archive']['evidence'], [])
                    self.assertIsNone(body['archive']['presentation'])
                    self.assertNotIn(rows[0]['text'], body['answer'])

    async def test_archive_rejects_wrong_envelope_without_inference(self):
        for scope in (None, {'zone_id':'a','area_id':'b','as_of':'2026-11-2'},
                      {'zone_id':'a','area_id':'b','as_of':'2026-11-22','live':True}):
            self.assertEqual((await self.query(archive=scope)).status, 400)
        self.assertEqual(self.calls, [])

    async def test_archive_controls_are_served_by_ingress(self):
        html = await (await self.client.get('/chat')).text()
        self.assertIn('id="chat-archive"', html)
        self.assertIn('Archiv', html)

    async def test_archive_rejects_foreign_area_before_decoding_archive(self):
        import sqlite3
        from contextlib import closing
        zone, _ = await self.archive_fixture()
        with closing(sqlite3.connect(self.service.context.path)) as db, db:
            db.execute('UPDATE zone_context SET config=? WHERE zone_id=?', ('invalid JSON', zone['zone_id']))
        response = await self.archive_query(zone['zone_id'], 'Schutz?', area='fremd')
        self.assertEqual(response.status, 200)
        self.assertEqual((await response.json())['archive']['status'], 'unknown_scope')
