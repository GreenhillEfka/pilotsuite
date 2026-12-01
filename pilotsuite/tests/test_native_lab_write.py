"""Real product HTTP and a disposable, atomic loopback connector double."""
from __future__ import annotations

import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import asdict, replace
from pathlib import Path
from tempfile import TemporaryDirectory
from time import time
from typing import Any, cast
import unittest
from unittest.mock import patch
from uuid import uuid4

from aiohttp import web, ClientError, ClientSession, ClientTimeout
from aiohttp.test_utils import TestClient, TestServer
from yarl import URL

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.organization_store import NATIVE_LAB_KIND
from pilotsuite.core.settings import Settings
from pilotsuite.ha.client import HomeAssistantError
from pilotsuite.native_lab_write import NativeLabAuthority

ZONE = 'native-lab'
OBJECT = 'pilotsuite_native_lab_inert'
ENTITY = f'automation.{OBJECT}'
SOURCE = 'binary_sensor.pilotsuite_native_lab_input'
ALIAS = 'PilotSuite Native Lab Inert'
ROOT = f'/api/v1/zones/{ZONE}/native-lab-automation'
DEFINITION = {
    'id': OBJECT, 'alias': ALIAS, 'initial_state': False, 'mode': 'single',
    'triggers': [{'trigger': 'state', 'entity_id': SOURCE, 'to': 'on'}],
    'conditions': [], 'actions': [],
}


class ConnectorDouble:
    """Separate socket; all preconditions and first observable state are atomic here."""

    def __init__(self):
        self.basis: dict[str, Any] = dict(instance_id=uuid4().hex, source_entity=SOURCE,
                          source_identity='native-lab-input-v1', binding_revision=1, policy_revision=1,
                          permitted=True, stopped=False, vacant=True)
        self.events = []
        self.ingress = []
        self.definition = None
        self.runtime = None
        self.manifest: dict[str, dict[str, Any]] = {'foreign': {'id': 'unrelated-fixture'}}
        self.before_create: Callable[[], Awaitable[None]] | None = None
        self.before_inspect: Callable[[], Awaitable[None]] | None = None
        self.after_create: Callable[[], None] | None = None
        self.lose_ack = False
        self.lose_before_insert = False
        self.unavailable_preflight = False
        self.unavailable_readback = False

    def app(self):
        @web.middleware
        async def record(request, handler):
            self.ingress.append((request.method, request.path))
            if 'Authorization' in request.headers:
                raise web.HTTPBadRequest(text='Unexpected authorization on connector')
            return await handler(request)

        app = web.Application(middlewares=[record])
        app.router.add_get('/basis', self.inspect)
        app.router.add_post('/create-disabled', self.create)
        app.router.add_get('/definition', self.read_definition)
        app.router.add_get('/runtime', self.read_runtime)
        return app

    async def inspect(self, request):
        self.events.append('preflight')
        if self.before_inspect:
            await self.before_inspect()
        if self.unavailable_preflight:
            raise web.HTTPServiceUnavailable()
        return web.json_response(self.snapshot())

    def snapshot(self):
        vacant = (OBJECT not in self.manifest and self.definition is None and self.runtime is None
                  and not any(item.get('alias') == ALIAS for item in self.manifest.values()))
        return {**self.basis, 'vacant': vacant}

    async def create(self, request):
        self.events.append('create-request')
        data = await request.json()
        if set(data) != {'basis', 'attempt_id', 'expires_at', 'definition'} or data['definition'] != DEFINITION:
            raise web.HTTPBadRequest()
        if self.before_create:
            await self.before_create()
        if self.lose_before_insert:
            request.transport.abort()
            return web.Response(status=503)
        # This check and insertion have no await. A collision may arrive *after* preflight.
        latest = self.snapshot()
        if (latest != data['basis'] or not latest['vacant'] or not latest['permitted'] or latest['stopped']
                or time() >= data['expires_at']):
            self.events.append('create-rejected')
            raise web.HTTPConflict()
        self.definition = dict(attempt_id=data['attempt_id'], object_id=OBJECT,
                               instance_id=self.basis['instance_id'], definition=data['definition'])
        self.runtime = dict(attempt_id=data['attempt_id'], object_id=OBJECT, entity_id=ENTITY,
                            instance_id=self.basis['instance_id'], state='off')
        self.manifest[OBJECT] = self.definition
        self.events.append('insert-off')
        if self.after_create:
            self.after_create()
        if self.lose_ack:
            request.transport.abort()
        return web.Response(status=201)

    async def read_definition(self, request):
        self.events.append('definition')
        if self.unavailable_readback:
            raise web.HTTPServiceUnavailable()
        return web.json_response(self.definition)

    async def read_runtime(self, request):
        self.events.append('runtime')
        return web.json_response(self.runtime)


class LoopbackAdapter:
    def __init__(self, server: TestServer, session: ClientSession, instance_id: str):
        self.server, self.session, self.instance_id = server, session, instance_id

    async def _call(self, method, path, **kwargs) -> Any:
        from pilotsuite.native_lab_write import CreateRejected
        try:
            async with self.session.request(method, self.server.make_url(path),
                                            allow_redirects=False, **kwargs) as result:
                if method == 'POST' and result.status == 409:
                    raise CreateRejected()
                if method == 'POST' and result.status == 201:
                    return None
                if method == 'GET' and result.status == 200:
                    return await result.json()
                raise HomeAssistantError('isolated connector unavailable')
        except (ClientError, TimeoutError) as exc:
            raise HomeAssistantError('isolated connector unavailable') from exc

    async def inspect(self):
        from pilotsuite.native_lab_write import LabBasis
        return LabBasis(**await self._call('GET', '/basis'))

    async def create_disabled(self, command):
        return await self._call('POST', '/create-disabled', json={
            'basis': asdict(command.basis), 'attempt_id': command.attempt_id,
            'expires_at': command.expires_at, 'definition': command.definition(),
        })

    async def read_definition(self):
        from pilotsuite.native_lab_write import LabDefinition
        row = await self._call('GET', '/definition')
        return LabDefinition(**row) if row is not None else None

    async def read_runtime(self):
        from pilotsuite.native_lab_write import LabRuntime
        row = await self._call('GET', '/runtime')
        return LabRuntime(**row) if row is not None else None


class NativeLabWriteTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.settings = Settings(data_dir=root, options_path=root / 'options.json',
                                 refresh_interval_seconds=3600, supervisor_token='',
                                 ingress_allowed_peers=('127.0.0.1',), golden_zone_area_ids=(ZONE,))
        self.double = ConnectorDouble()
        lab = TestServer(self.double.app())
        await lab.start_server()
        self.addAsyncCleanup(lab.close)
        session = ClientSession(timeout=ClientTimeout(total=3))
        self.addAsyncCleanup(session.close)
        self.adapter = LoopbackAdapter(lab, session, self.double.basis['instance_id'])
        self.authority = NativeLabAuthority()
        self.headers = {'X-PilotSuite-Native-Lab': '1'}
        self.use_proof(self.authority.begin_session())
        self.origins = {lab.make_url('/').origin()}
        self.denied_network = []
        original_request = ClientSession._request
        test = self

        async def guarded_request(session, method, url, *args, **kwargs):
            if URL(url).origin() not in test.origins:
                test.denied_network.append(method)
                raise AssertionError('Unexpected non-fixture HTTP origin')
            return await original_request(session, method, url, *args, **kwargs)

        self.enterContext(patch.object(ClientSession, '_request', guarded_request))
        native_ws = self.enterContext(patch.object(ClientSession, 'ws_connect', side_effect=AssertionError('Unexpected HA WebSocket')))
        self.addCleanup(native_ws.assert_not_called)
        self.addCleanup(lambda: self.assertEqual(self.denied_network, []))

    def use_proof(self, proof):
        self.headers['Authorization'] = 'Bearer ' + proof

    async def start(self, *, default=False):
        if default:
            app = create_app(self.settings)
        else:
            app = create_app(self.settings, native_lab_adapter=self.adapter, native_lab_authority=self.authority)
        self.client = TestClient(TestServer(app))
        self.addAsyncCleanup(self.client.close)
        # Even background product paths must not use a real HA transport.
        await self.client.start_server()
        self.origins.add(self.client.make_url('/').origin())
        self.service = app[SERVICE_KEY]
        self.revision = (await self.service.selections.get(ZONE))['revision']

    async def post(self, path, body, status=200, *, headers=None) -> Any:
        response = await self.client.post(path, json=body, headers=self.headers if headers is None else headers)
        text = await response.text()
        self.assertEqual(response.status, status, text)
        return json.loads(text) if response.content_type == 'application/json' else text

    async def preview(self):
        return await self.post(ROOT + '/preview', {'revision': self.revision})

    def confirmation(self, plan):
        return {'sha256': plan['sha256'], 'confirm': True}

    async def confirm(self, plan, status=200, **kwargs):
        return await self.post(f"{ROOT}/{plan['id']}/confirm", self.confirmation(plan), status, **kwargs)

    async def test_http_create_once_and_verify_exact_off_definition(self):
        await self.start()
        plan = await self.preview()
        self.assertEqual(plan['operations'][0]['definition'], DEFINITION)
        self.assertEqual(plan['operations'][0]['entity_id'], ENTITY)
        self.assertEqual(plan['state'], 'preview')
        self.assertEqual(self.double.events, ['preflight'])
        self.assertEqual(self.double.manifest, {'foreign': {'id': 'unrelated-fixture'}})
        result = await self.confirm(plan)
        self.assertEqual(result['state'], 'verified')
        self.assertEqual(result['operations'][0]['receipt']['definition']['definition'], DEFINITION)
        self.assertEqual(result['operations'][0]['receipt']['runtime']['state'], 'off')
        self.assertEqual(result['operations'][0]['receipt']['runtime']['entity_id'], ENTITY)
        self.assertEqual(result['operations'][0]['receipt']['definition']['attempt_id'], plan['id'])
        self.assertIs(result['operations'][0]['write_response_confirmed'], True)
        self.assertEqual(self.double.events[:4], ['preflight', 'preflight', 'create-request', 'insert-off'])
        self.assertCountEqual(self.double.events[4:], ['definition', 'runtime'])
        print('API positive:', {'state': result['state'], 'outcome': result['operations'][0]['outcome'],
                                'object': ENTITY, 'attempt': plan['id'], 'digest': plan['sha256'],
                                'runtime': result['operations'][0]['receipt']['runtime']['state'],
                                'events': self.double.events})

    async def test_default_application_exposes_no_lab_route(self):
        await self.start(default=True)
        await self.post(ROOT + '/preview', {'revision': self.revision}, 404)
        self.assertEqual(self.double.events, [])

    def test_cannot_enable_lab_with_only_one_argument_or_ha_credential(self):
        for adapter, authority in ((self.adapter, None), (None, self.authority),
                                   (self.adapter, cast(NativeLabAuthority, object()))):
            with self.subTest(adapter_present=adapter is not None, authority_present=authority is not None), self.assertRaises(ValueError):
                create_app(self.settings, native_lab_adapter=adapter, native_lab_authority=authority)
        # Test-only sentinel; no credential is loaded, logged, sent, or stored.
        with self.assertRaises(ValueError):
            create_app(replace(self.settings, supervisor_token='fixture-deny'),
                       native_lab_adapter=self.adapter, native_lab_authority=self.authority)

    def no_create(self):
        self.assertNotIn(('POST', '/create-disabled'), self.double.ingress)
        self.assertNotIn('create-request', self.double.events)
        self.assertEqual(self.double.manifest, {'foreign': {'id': 'unrelated-fixture'}})

    async def test_preview_and_discard_never_contact_create(self):
        await self.start()
        draft = await self.preview()
        discarded = await self.post(f"{ROOT}/{draft['id']}/discard", {'sha256': draft['sha256']})
        self.assertEqual(discarded['state'], 'discarded')
        self.assertFalse(discarded['write_attempted'])
        replay = await self.confirm(draft)
        self.assertTrue(replay['replayed'])
        self.assertEqual(replay['state'], 'discarded')
        self.assertEqual(self.double.events, ['preflight'])
        self.no_create()

    async def test_rejects_unauthenticated_or_cross_origin_before_adapter(self):
        await self.start()
        for headers in ({}, {'X-PilotSuite-Native-Lab': '1', 'X-Hass-User': 'synthetic-lab-operator'},
                        {**self.headers, 'Authorization': 'Bearer different'},
                        {**self.headers, 'Origin': 'https://example.invalid'},
                        {**self.headers, 'Sec-Fetch-Site': 'same-site'},
                        {**self.headers, 'Host': 'other.invalid'}):
            await self.post(ROOT + '/preview', {'revision': self.revision}, 403, headers=headers)
        self.assertEqual(self.double.events, [])
        plan = await self.preview()
        self.double.events.clear()
        await self.confirm(plan, 403, headers={})
        self.assertEqual(self.double.events, [])
        self.no_create()

    async def test_foreign_zone_target_activate_execute_edit_and_rollback_denied(self):
        await self.start()
        await self.post(ROOT.replace(ZONE, 'foreign') + '/preview', {'revision': self.revision}, 404)
        await self.post(ROOT + '/preview', {'revision': self.revision, 'entity_id': 'automation.foreign'}, 400)
        self.assertEqual(self.double.events, [])
        plan = await self.preview()
        self.assertEqual(plan['details']['rollback'], 'blocked')
        for action in ('activate', 'execute', 'rollback', 'modify'):
            await self.post(f"{ROOT}/{plan['id']}/{action}", self.confirmation(plan), 404)
            await self.post(f"{ROOT}/{plan['id']}/confirm", {**self.confirmation(plan), action: True}, 400)
        standard = f"/api/v1/zones/{ZONE}/organization/plans/{plan['id']}"
        read = await self.client.get(standard)
        self.assertEqual(read.status, 404)
        await self.post(standard + '/apply', self.confirmation(plan), 400)
        self.assertEqual(await self.service.plans.organization_plans(ZONE), [])
        self.no_create()

    async def test_stale_digest_and_expired_approval_do_not_send(self):
        await self.start()
        plan = await self.preview()
        self.double.events.clear()
        path = f"{ROOT}/{plan['id']}/confirm"
        await self.post(path, {'sha256': 'f' * 64, 'confirm': True}, 409)
        await self.post(path, {'sha256': plan['sha256'], 'confirm': 1}, 400)
        with patch('pilotsuite.native_lab_write.time', return_value=plan['expires_at']):
            await self.confirm(plan, 409)
        self.assertEqual(self.double.events, [])
        self.no_create()

    async def test_real_zone_revision_is_revalidated_after_preview(self):
        await self.start()
        plan = await self.preview()
        changed = await self.service.zones.save(dict(name='Renamed fixture', area_ids=[ZONE],
                                                    extra_entity_ids=[], enabled=True, profile='observe'),
                                               ZONE, self.revision)
        self.assertNotEqual(changed['revision'], self.revision)
        await self.confirm(plan, 409)
        self.no_create()

    async def test_wrong_revision_is_denied_before_preview_connector_reads(self):
        await self.start()
        await self.post(ROOT + '/preview', {'revision': self.revision + 1}, 409)
        self.assertEqual(self.double.events, [])

    async def test_zone_revision_change_during_preflight_is_seen_at_claim(self):
        await self.start()
        plan = await self.preview()

        async def change_zone():
            # Out-of-band store writer, intentionally bypasses the app projection lock.
            await self.service.zones.save(dict(name='Revised during preflight', area_ids=[ZONE],
                                               extra_entity_ids=[], enabled=True, profile='observe'),
                                          ZONE, self.revision)

        self.double.before_inspect = change_zone
        await self.confirm(plan, 409)
        self.no_create()

    async def test_changed_binding_revision_or_replaced_identity_cannot_send(self):
        await self.start()
        plan = await self.preview()
        self.double.basis['binding_revision'] += 1
        await self.confirm(plan, 409)
        self.double.basis['binding_revision'] -= 1
        # Entity ID and display alias could still be identical.
        self.double.basis['source_identity'] = 'replaced-lab-input'
        await self.confirm(plan, 409)
        self.no_create()

    async def test_preflight_detects_name_collision(self):
        await self.start()
        plan = await self.preview()
        self.double.manifest['name-owner'] = {'id': 'different-object', 'alias': ALIAS}
        await self.confirm(plan, 409)
        self.assertNotIn('create-request', self.double.events)
        self.assertEqual(self.double.manifest['name-owner']['id'], 'different-object')

    async def test_stop_and_revoked_grant_block_pending_confirmation(self):
        await self.start()
        plan = await self.preview()
        ingress = list(self.double.ingress)
        self.double.basis.update(stopped=True, policy_revision=2)
        await self.confirm(plan, 403)
        self.double.basis.update(stopped=False, permitted=False, policy_revision=3)
        await self.confirm(plan, 403)
        self.assertEqual(self.double.ingress[len(ingress):], [('GET', '/basis'), ('GET', '/basis')])
        self.double.basis.update(permitted=True, policy_revision=4)
        await self.confirm(plan, 409)
        self.no_create()
        await self.verify_fresh_attempt(plan)

    async def test_old_preview_stays_invalid_after_stop_is_cleared(self):
        await self.start()
        plan = await self.preview()
        self.double.basis.update(stopped=True, policy_revision=2)
        self.double.basis.update(stopped=False, policy_revision=3)
        await self.confirm(plan, 409)
        self.no_create()

    async def test_same_operator_new_proof_cannot_confirm_old_digest(self):
        await self.start()
        plan = await self.preview()
        old_headers = dict(self.headers)
        self.use_proof(self.authority.rotate_proof())
        ingress = self.double.ingress.copy()
        await self.confirm(plan, 403, headers=old_headers)
        await self.confirm(plan, 403)
        self.assertEqual(self.double.ingress, ingress)
        self.no_create()
        await self.verify_fresh_attempt(plan)

    async def test_new_session_cannot_confirm_old_digest(self):
        await self.start()
        plan = await self.preview()
        old_headers = dict(self.headers)
        await self.client.close()
        self.authority = NativeLabAuthority()
        await self.start()
        ingress = self.double.ingress.copy()
        await self.confirm(plan, 403, headers=old_headers)
        self.use_proof(self.authority.begin_session())
        await self.confirm(plan, 403)
        await self.post(f"{ROOT}/{plan['id']}/discard", {'sha256': plan['sha256']}, 403)
        self.assertEqual(self.double.ingress, ingress)
        self.no_create()
        await self.verify_fresh_attempt(plan)

    async def verify_fresh_attempt(self, old_plan):
        fresh = await self.preview()
        self.assertNotEqual(fresh['sha256'], old_plan['sha256'])
        self.assertEqual(fresh['details']['actor'], old_plan['details']['actor'])
        self.assertNotIn('approval_id', fresh['details'])
        stored = await self.service.plans.organization_plan_get(ZONE, fresh['id'])
        proof = self.headers['Authorization'].removeprefix('Bearer ')
        self.assertTrue(all(proof not in json.dumps(row) for row in (fresh, stored)),
                        'Session credential must never be serialized')
        # New ticket ID plus old digest is not a new confirmation.
        await self.post(f"{ROOT}/{fresh['id']}/confirm", self.confirmation(old_plan), 409)
        self.no_create()
        result = await self.confirm(fresh)
        self.assertEqual(result['state'], 'verified')
        self.assertEqual(result['operations'][0]['receipt']['runtime']['state'], 'off')
        ingress = self.double.ingress.copy()
        self.assertTrue((await self.confirm(fresh))['replayed'])
        self.assertEqual(self.double.ingress, ingress)
        self.assertEqual(ingress.count(('POST', '/create-disabled')), 1)
        self.assertEqual(self.double.events.count('insert-off'), 1)

    async def test_revoked_writer_can_read_but_cannot_preview_or_confirm(self):
        await self.start()
        plan = await self.preview()
        self.authority.revoke()
        ingress = self.double.ingress.copy()
        read = await self.client.get('/api/v1/zones', headers=self.headers)
        self.assertEqual(read.status, 200)
        self.assertIn(ZONE, [zone['zone_id'] for zone in (await read.json())['items']])
        await self.confirm(plan, 403)
        await self.post(ROOT + '/preview', {'revision': self.revision}, 403)
        await self.confirm(plan, 403, headers={'X-PilotSuite-Native-Lab': '1', 'X-Hass-User': 'synthetic-lab-operator'})
        self.assertEqual(self.double.ingress, ingress)
        self.no_create()
        self.use_proof(self.authority.begin_session())
        await self.confirm(plan, 403)
        self.assertEqual(self.double.ingress, ingress)
        await self.verify_fresh_attempt(plan)

    async def test_legacy_ticket_without_server_binding_denied_without_connector(self):
        await self.start()
        plan = await self.preview()
        legacy = await self.service.plans.organization_plan_create(
            ZONE, self.revision, plan['operations'], kind=NATIVE_LAB_KIND, details=plan['details'])
        ingress = self.double.ingress.copy()
        await self.confirm(legacy, 403)
        self.assertEqual(self.double.ingress, ingress)
        self.no_create()

    async def test_revocation_during_preflight_skips_claim_and_create(self):
        await self.start()
        plan = await self.preview()

        async def revoke():
            self.authority.revoke()

        self.double.before_inspect = revoke
        ingress = self.double.ingress.copy()
        await self.confirm(plan, 403)
        self.assertEqual(self.double.ingress[len(ingress):], [('GET', '/basis')])
        stored = await self.service.plans.organization_plan_get(ZONE, plan['id'])
        self.assertEqual(stored['state'], 'preview')
        self.no_create()

    async def test_replaced_authority_after_durable_claim_does_not_send_or_fence_fresh_ticket(self):
        await self.start()
        plan = await self.preview()
        store = self.service.plans
        consume = store.organization_lab_consume

        async def rotate_after_claim(*args, **kwargs):
            result = await consume(*args, **kwargs)
            self.use_proof(self.authority.rotate_proof())
            return result

        with patch.object(store, 'organization_lab_consume', rotate_after_claim):
            await self.confirm(plan, 403)
        stored = await store.organization_plan_get(ZONE, plan['id'])
        self.assertEqual(stored['operations'][0]['receipt'], {'reason': 'approval_changed_before_send'})
        self.no_create()
        await self.verify_fresh_attempt(plan)

    async def test_stop_after_preflight_prevents_atomic_insert(self):
        await self.start()
        plan = await self.preview()

        async def stop():
            self.double.basis.update(stopped=True, policy_revision=2)

        self.double.before_create = stop
        result = await self.confirm(plan)
        self.assertEqual(result['operations'][0]['outcome'], 'conflict')
        self.assertEqual(self.double.events[-2:], ['create-request', 'create-rejected'])
        self.assertEqual(self.double.manifest, {'foreign': {'id': 'unrelated-fixture'}})

    async def test_unavailable_preflight_never_sends(self):
        await self.start()
        plan = await self.preview()
        self.double.unavailable_preflight = True
        await self.confirm(plan, 503)
        self.no_create()

    async def test_atomic_connector_refuses_late_collision_without_upsert(self):
        await self.start()
        plan = await self.preview()

        async def collide():
            self.double.manifest['late'] = {'id': 'not-ours', 'alias': ALIAS}

        self.double.before_create = collide
        result = await self.confirm(plan)
        self.assertEqual(result['operations'][0]['receipt']['reason'], 'atomic_create_rejected')
        self.assertEqual(self.double.events, ['preflight', 'preflight', 'create-request', 'create-rejected'])
        self.assertEqual(self.double.manifest['late'], {'id': 'not-ours', 'alias': ALIAS})
        self.assertNotIn(OBJECT, self.double.manifest)

    async def test_parallel_replay_same_ticket_never_resends(self):
        await self.start()
        plan = await self.preview()
        first, second = await asyncio.gather(self.confirm(plan), self.confirm(plan))
        self.assertEqual(sorted([first['replayed'], second['replayed']]), [False, True])
        self.assertEqual(self.double.events.count('create-request'), 1)
        self.assertEqual(self.double.events.count('insert-off'), 1)

    async def test_two_app_instances_share_the_durable_attempt_fence(self):
        await self.start()
        approved, competing = await self.preview(), await self.preview()
        arrived, release = asyncio.Event(), asyncio.Event()

        async def hold_create():
            arrived.set()
            await release.wait()

        self.double.before_create = hold_create
        first = asyncio.create_task(self.confirm(approved))
        try:
            async with asyncio.timeout(2):
                await arrived.wait()
                await self.start()
                await self.confirm(competing, 409)
                self.assertEqual(self.double.events.count('create-request'), 1)
                self.assertEqual(self.double.events.count('insert-off'), 0)
        finally:
            release.set()
            result = await first
        self.assertEqual(result['state'], 'verified')
        self.assertEqual(self.double.events.count('insert-off'), 1)

    async def test_lost_ack_is_resolved_by_readback_not_another_create(self):
        await self.start()
        plan = await self.preview()
        self.double.lose_ack = True
        result = await self.confirm(plan)
        self.assertEqual(result['state'], 'verified')
        self.assertIs(result['operations'][0]['write_response_confirmed'], False)
        self.assertEqual(result['operations'][0]['receipt']['runtime']['state'], 'off')
        ingress = self.double.ingress.copy()
        self.assertEqual(ingress[:3], [('GET', '/basis'), ('GET', '/basis'), ('POST', '/create-disabled')])
        self.assertCountEqual(ingress[3:], [('GET', '/definition'), ('GET', '/runtime')])
        self.assertTrue((await self.confirm(plan))['replayed'])
        self.assertEqual(self.double.ingress, ingress)
        self.assertEqual(self.double.events.count('create-request'), 1)
        print('API lost ACK:', {'state': result['state'], 'ack': result['operations'][0]['write_response_confirmed'],
                                'events': self.double.events})

    async def test_unavailable_readback_is_reconciled_after_application_restart(self):
        await self.start()
        plan = await self.preview()
        self.double.unavailable_readback = True
        result = await self.confirm(plan)
        self.assertEqual(result['operations'][0]['outcome'], 'unknown')
        await self.client.close()
        await self.start()
        self.double.unavailable_readback = False
        result = await self.confirm(plan)
        self.assertTrue(result['replayed'])
        self.assertFalse(result['write_attempted'])
        self.assertEqual(result['state'], 'verified')
        self.assertEqual(self.double.events.count('create-request'), 1)
        self.assertEqual(self.double.events.count('runtime'), 2)

    async def test_unknown_outcome_stays_fenced_across_new_session(self):
        await self.start()
        plan = await self.preview()
        self.double.lose_before_insert = True
        result = await self.confirm(plan)
        self.assertEqual(result['operations'][0]['outcome'], 'unknown')
        self.use_proof(self.authority.begin_session())
        ingress = self.double.ingress.copy()
        await self.confirm(plan, 403)
        self.assertEqual(self.double.ingress, ingress)
        await self.post(ROOT + '/preview', {'revision': self.revision}, 409)
        self.assertEqual(self.double.ingress[len(ingress):], [('GET', '/basis')])
        self.assertEqual(self.double.ingress.count(('POST', '/create-disabled')), 1)
        self.assertNotIn(OBJECT, self.double.manifest)

    async def test_ambiguous_absence_blocks_other_preexisting_ticket_after_restart(self):
        await self.start()
        plan, parallel = await self.preview(), await self.preview()
        self.double.lose_before_insert = True
        result = await self.confirm(plan)
        self.assertEqual(result['operations'][0]['outcome'], 'unknown')
        await self.client.close()
        await self.start()
        await self.confirm(parallel, 409)
        await self.post(ROOT + '/preview', {'revision': self.revision}, 409)
        result = await self.confirm(plan)
        self.assertTrue(result['replayed'])
        self.assertEqual(result['operations'][0]['outcome'], 'unknown')
        self.assertEqual(self.double.events.count('create-request'), 1)
        self.assertEqual(self.double.events.count('insert-off'), 0)

    async def test_matching_definition_with_on_runtime_is_not_success(self):
        await self.start()
        plan = await self.preview()

        def active():
            if self.double.runtime is None:
                self.fail('Missing inserted control fixture')
            self.double.runtime['state'] = 'on'

        self.double.after_create = active
        result = await self.confirm(plan)
        self.assertEqual(result['operations'][0]['outcome'], 'conflict')
        self.assertEqual(result['operations'][0]['receipt'], {'reason': 'readback_mismatch',
                                                             'definition_matches': True,
                                                             'runtime_matches': False})
        self.assertEqual(self.double.events.count('create-request'), 1)

    async def test_off_runtime_with_foreign_provenance_is_not_success(self):
        await self.start()
        plan = await self.preview()

        def foreign():
            if self.double.definition is None:
                self.fail('Missing inserted control fixture')
            self.double.definition['attempt_id'] = 'foreign'

        self.double.after_create = foreign
        result = await self.confirm(plan)
        self.assertEqual(result['operations'][0]['outcome'], 'conflict')
        self.assertEqual(result['operations'][0]['receipt'], {'reason': 'readback_mismatch',
                                                             'definition_matches': False,
                                                             'runtime_matches': True})
        self.assertEqual(self.double.events.count('create-request'), 1)
