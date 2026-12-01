"""Both explicitly enabled local read lanes on the same real TCP app."""
from dataclasses import replace
from datetime import datetime, timedelta
import json
import os
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from test_bound_run import AT, AUTOMATION, LATER
from test_recorder_coverage_transition import START, CoverageSource
import test_rl110_product_knowledge as knowledge


class RecorderKnowledgeIntegrationTests(unittest.IsolatedAsyncioTestCase):
    async def start(self, *, both=False, knowledge_only=False, loopback_ingress=True):
        root = Path(self.enterContext(TemporaryDirectory()))
        env = {'PILOTSUITE_HOST': '127.0.0.1', 'PILOTSUITE_DATA_DIR': str(root),
               'PILOTSUITE_OPTIONS': str(root / 'absent.json'), 'PILOTSUITE_HA_WS_URL': 'ws://127.0.0.1:1'}
        token = secrets.token_urlsafe(32)
        if both or knowledge_only:
            env.update(PILOTSUITE_LOCAL_KNOWLEDGE_MODE='rw', PILOTSUITE_LOCAL_KNOWLEDGE_SCOPE=json.dumps(knowledge.SCOPE),
                       PILOTSUITE_LOCAL_KNOWLEDGE_POLICY=knowledge.POLICY, PILOTSUITE_LOCAL_KNOWLEDGE_TOKEN=token)
        if both:
            env['PILOTSUITE_CHAT_ENABLED'] = '1'
        with patch.dict(os.environ, env, clear=True):
            settings = Settings.load()
        if loopback_ingress:
            settings = replace(settings, ingress_allowed_peers=('127.0.0.1',))
        source = CoverageSource() if both else None
        app = create_app(settings, brain_evidence_source=source)
        client = await self.enterAsyncContext(TestClient(TestServer(app, host='127.0.0.1')))
        service = app[SERVICE_KEY]
        if source is not None:
            await source.seed(service)
        return client, source, service, root, {'Authorization': f'Bearer {token}'}

    async def send(self, client, path, status, *, body=None, headers=None):
        response = await (client.get(path, headers=headers) if body is None else
                          client.post(path, json=body, headers=headers))
        self.assertEqual(response.status, status, await response.text())
        if response.content_type == 'application/json':
            return await response.json()
        return await response.text()

    async def test_both_opt_ins_keep_results_and_authorities_separate(self):
        self.client, source, service, _, token = await self.start(both=True)
        if source is None:
            self.fail('Expected explicit synthetic source')
        selection = {'view': 'presence-run', 'revision': 'run-catalog-1', 'selected_at': AT}
        path = f'/api/v1/zones/{source.zone}/organization/run-evidence'
        inspector_body = {'automation_id': AUTOMATION, 'selection': selection}
        workspace = await self.send(self.client, '/', 200)
        self.assertIn('href="chat"', workspace)
        self.assertIn('assets/organization.js', workspace)
        prefix = knowledge.PREFIX
        old, new = knowledge.OLD, knowledge.NEW
        chat_headers = {'X-PilotSuite-Chat': '1'}
        await self.send(self.client, prefix + 'detail', 403, body={'reference': old['reference']}, headers=chat_headers)
        await self.send(self.client, path, 403, body=inspector_body, headers=token)
        self.assertEqual(source.reads, [])
        baseline = await self.send(self.client, prefix + 'baseline', 201, headers=token,
                                   body={'claim': knowledge.CLAIM, **old})
        self.assertEqual(baseline, {'revision': 1, 'reference': old['reference']})
        proposal = await self.send(self.client, prefix + 'proposals', 201, headers=token,
                                   body={'claim': knowledge.CLAIM, 'base_revision': 1,
                                         'base_reference': old['reference'], **new})
        decision = await self.send(self.client, prefix + f'proposals/{proposal["id"]}/decision', 200,
                                   headers=token, body={'action': 'approve'})
        self.assertEqual((decision['status'], decision['result_revision']), ('approved', 2))
        self.assertEqual(source.reads, [])
        approved_at = decision['decided_at']
        before_approval = (datetime.fromisoformat(approved_at) - timedelta(microseconds=1)).isoformat()
        early, effective = '2026-01-01T23:59:59Z', '2026-01-02T00:00:00Z'

        async def compare(left, right):
            def stand(label, when):
                return {'label': label, 'effective_at': when[0], 'as_known_at': when[1]}
            return await self.send(self.client, prefix + 'compare', 200, headers=token,
                                   body={'question': knowledge.FIXTURE['question'],
                                         'left': stand('before', left), 'right': stand('after', right)})

        async def recorder():
            styx = await self.send(self.client, '/api/v1/chat', 200, headers=chat_headers, body={
                'mode': 'local', 'model': 'qwen3:0.6b',
                'messages': [{'role': 'user', 'content': 'Warum blieb das Licht an?'}],
                'scoped_evidence': selection})
            inspector = await self.send(self.client, path, 200, headers=chat_headers, body=inspector_body)
            self.assertEqual(styx['evidence_view'], inspector['evidence_view'])
            return styx['evidence_view']

        initial = await recorder()
        self.assertEqual([e['ref'] for e in initial['evidence']], ['motion-1', 'reported-run-1'])
        effective_pair = await compare((early, approved_at), (effective, approved_at))
        source.covered_from = LATER
        gap = await recorder()
        self.assertEqual((gap['reason'], gap['evidence'], gap['claims'], gap['synapse'], gap['physical_effect']),
                         ('outside_coverage', [], {}, 'static', 'unconfirmed'))
        known_pair = await compare((effective, before_approval), (effective, approved_at))
        self.assertEqual(await compare((early, approved_at), (effective, approved_at)), effective_pair)
        for pair in (effective_pair, known_pair):
            self.assertEqual([row['hits'] for row in pair], [[old['reference']], [new['reference']]])
        for row in (old, new):
            self.assertEqual(await self.send(self.client, prefix + 'detail', 200, headers=token,
                                            body={'reference': row['reference']}), row)
        await self.send(self.client, prefix + 'restore', 404, body={}, headers=token)
        source.covered_from = START
        self.assertEqual(await recorder(), initial)
        self.assertEqual([candidate.run_id for candidate in source.reads], ['run-1'] * 6)
        for writer in (service.client.organization_set_name, service.client.call_bounded_service,
                       service.client.helper_create_timer, service.client.helper_delete_timer):
            self.assertEqual(getattr(writer, 'await_count', None), 0)

    async def test_default_app_does_not_mount_either_opt_in(self):
        client, _, _, root, token = await self.start()
        page = await self.send(client, '/', 200)
        self.assertNotIn('href="chat"', page)
        self.assertNotIn('assets/organization.js', page)
        for path in ('/chat', '/api/v1/chat/brain', '/api/v1/zones/example/organization/run-evidence'):
            await self.send(client, path, 404, headers=token)
        await self.send(client, knowledge.PREFIX + 'compare', 404, body={}, headers=token)
        self.assertFalse((root / knowledge.DB_NAME).exists())

    async def test_knowledge_loopback_exception_does_not_open_ingress(self):
        client, _, _, _, token = await self.start(knowledge_only=True, loopback_ingress=False)
        body = {'reference': knowledge.OLD['reference']}
        await self.send(client, knowledge.PREFIX + 'detail', 404, body=body, headers=token)
        await self.send(client, knowledge.PREFIX + 'detail', 403, body=body)
        await self.send(client, '/', 403, headers=token)
        await self.send(client, '/api/v1/chat/brain', 403, headers=token)
