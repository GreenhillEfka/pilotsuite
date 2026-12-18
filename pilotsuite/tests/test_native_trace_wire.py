"""HA-compatible WebSocket fixture, deliberately not a household acceptance."""
import asyncio
from datetime import UTC, datetime
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock

from aiohttp.web import Application, WebSocketResponse
from aiohttp.test_utils import TestServer

from pilotsuite.core.brain_mcp import rule_revision
from pilotsuite.core.native_capture import CaptureBinding, NativeCapture
from pilotsuite.ha.client import HomeAssistantClient


class NativeTraceWireTests(IsolatedAsyncioTestCase):
    async def test_native_wire_rejects_nearby_context_and_emits_only_exact_trace(self):
        sensor, automation = 'binary_sensor.fixture', 'automation.fixture'
        ctx, close_ctx = '1'*26, '2'*26
        strong_id, near_id = 'a'*32, 'b'*32
        config = {'id':'fixture_id','private':'not in receipt'}
        now = datetime.now(UTC)
        when = now.isoformat()
        calls = []
        app = Application()

        def trace(run_id):
            source_ctx = ctx if run_id == strong_id else close_ctx
            transition = dict(entity_id=sensor,state='on',last_changed=when,context={'id':source_ctx})
            return dict(run_id=run_id,state='stopped',config=config,context={'parent_id':source_ctx},
                        trace={'trigger/0':[{'changed_variables':{'trigger':{
                            'platform':'state','entity_id':sensor,'to_state':transition}}}],
                               'action/0':[{'timestamp':when,'result':{'private':'discard'}}]})

        async def handler(request):
            socket = WebSocketResponse()
            await socket.prepare(request)
            await socket.send_json({'type':'auth_required','ha_version':'fixture'})
            self.assertEqual(await socket.receive_json(),{'type':'auth','access_token':'fixture-only'})
            await socket.send_json({'type':'auth_ok'})
            async for message in socket:
                msg = message.json()
                kind = msg['type']
                calls.append(kind)
                if kind == 'trace/list':
                    self.assertEqual((msg['domain'],msg['item_id']),('automation','fixture_id'))
                    result = [dict(domain='automation',item_id='fixture_id',state='stopped',run_id=run_id)
                              for run_id in (near_id,strong_id)]
                elif kind == 'automation/config':
                    self.assertEqual(msg['entity_id'],automation)
                    result = {'config':config}
                elif kind == 'trace/get':
                    self.assertEqual((msg['domain'],msg['item_id']),('automation','fixture_id'))
                    result = trace(msg['run_id'])
                elif kind == 'config/entity_registry/get':
                    self.assertIn(msg['entity_id'],(sensor,automation))
                    result = (dict(entity_id=sensor,platform='template',area_id='area',unique_id='fixture',disabled_by=None)
                              if msg['entity_id']==sensor else
                              dict(entity_id=automation,platform='automation',unique_id='fixture_id',disabled_by=None))
                else:
                    self.fail('unexpected wire method: '+kind)
                await socket.send_json(dict(id=msg['id'],type='result',success=True,result=result))
            return socket

        app.router.add_get('/api/websocket',handler)
        async with TestServer(app) as server:
            client = HomeAssistantClient(str(server.make_url('/api/websocket')), 'fixture-only', read_only=True)
            try:
                scope = CaptureBinding('zone',1,'area',sensor,'template','fixture',automation,'fixture_id',
                                       rule_revision(config),'action/0')
                archive = AsyncMock()
                capture = NativeCapture(client,archive,[scope],settle=0)
                capture.offer(dict(entity_id=sensor,old_state=dict(entity_id=sensor,state='off'),
                    new_state=dict(entity_id=sensor,state='on',last_changed=when,context={'id':ctx})))
                await asyncio.gather(*capture.tasks)
                archive.replace_brain_replay.assert_awaited_once()
                _, receipts = archive.replace_brain_replay.call_args.args
                self.assertEqual([row['kind'] for row in receipts],['sensor','trace'])
                self.assertNotIn(ctx,repr(receipts))
                self.assertNotIn('private',repr(receipts))
                self.assertEqual(calls.count('trace/list'),1)
                self.assertEqual(calls.count('trace/get'),2)
            finally:
                await client.close()
