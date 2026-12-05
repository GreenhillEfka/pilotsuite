"""Exercise the stock relationship API with a real loopback HA WebSocket."""
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer, make_mocked_request

from pilotsuite.app import SERVICE_KEY, _habitus_inventory, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.core.zone_light_configuration import project_zone_light_configuration


def entity(eid, *labels, **fields):
    domain = eid.split('.')[0]
    return dict(entity_id=eid, platform=domain, unique_id=eid, labels=list(labels), **fields)


class RuleGraphTest(IsolatedAsyncioTestCase):
    async def test_native_relationships_are_scoped_current_and_never_execute(self):
        anchor = 'binary_sensor.anchor'
        rule = 'automation.fixture'
        script = 'script.fixture'
        rows = [entity(anchor, 'habitus_zone', 'east', area_id='east'), entity(rule, 'east'),
                entity(script, area_id='east'), entity('automation.foreign', area_id='west'),
                entity('input_boolean.pause', area_id='west'), entity('input_number.limit', 'east'),
                entity('sensor.level', 'east')]
        snapshot = {'get_config': {}, 'get_states': [dict(entity_id=anchor, state='off',
                    attributes={'device_class': 'occupancy'})], 'config/entity_registry/list': rows,
                    'config/label_registry/list': [{'label_id': label} for label in ('east','habitus_zone')],
                    'config/device_registry/list': [{'id': 'test_device', 'labels': [], 'area_id': 'east'}],
                    'config/area_registry/list': [{'area_id': area, 'labels': ['east'] if area == 'east' else []}
                                                  for area in ('east', 'west')]}
        defs = {rule: {'triggers': [{'trigger':'numeric_state','entity_id':'sensor.level','below':'input_number.limit'}],
                       'conditions': [{'condition':'state','entity_id':'input_boolean.pause','state':'off'}],
                       'actions': [{'action':'script.fixture'}, {'action':'light.turn_on',
                           'target': {'device_id':'test_device','entity_id':['light.missing','{{ opaque_secret }}']}},
                          {'action':'timer.start','data': {'duration': "{{ states('input_number.limit') }}"}}]},
                script: {'sequence': [{'if': [{'condition':'state','entity_id':'input_boolean.pause','state':'off'}],
                    'then': [{'action':'switch.turn_on','target':{'area_id':'east'}}]}]}}
        commands = []
        replace_rule = False
        replace_helper = False
        preflight_down = False

        async def upstream(request):
            if preflight_down:
                raise web.HTTPServiceUnavailable()
            ws = web.WebSocketResponse()
            await ws.prepare(request)
            await ws.send_json({'type':'auth_required'})
            self.assertEqual((await ws.receive_json())['type'], 'auth')
            await ws.send_json({'type':'auth_ok'})
            async for message in ws:
                cmd = message.json()
                kind = cmd['type']
                commands.append(kind)
                if kind in ('automation/config', 'script/config'):
                    result = {'config': defs[cmd['entity_id']]}
                    if replace_rule:
                        rows[1] = rows[1] | {'unique_id': 'replacement'}
                    if replace_helper:
                        rows[4] = rows[4] | {'unique_id': 'another_helper'}
                else:
                    result = snapshot[kind]
                await ws.send_json({'id':cmd['id'],'type':'result','success':True,'result':result})
            return ws

        async def run(ha, root):
            settings = Settings(root, root/'options.json', canonical_build=True, supervisor_token='lab',
                                ha_ws_url=str(ha.make_url('/ws').with_scheme('ws')),
                                ingress_allowed_peers=('127.0.0.1',))
            app = create_app(settings)
            async with TestClient(TestServer(app)) as client:
                service = app[SERVICE_KEY]
                for task in service._tasks:
                    task.cancel()
                await asyncio.gather(*service._tasks, return_exceptions=True)
                service._tasks.clear()
                commands.clear()
                before = {p.name:p.read_bytes() for p in root.glob('*.sqlite*')}
                self.assertTrue(before)
                inventory_path = '/api/v1/habitus-inventory'
                response = await client.get(inventory_path)
                body = await response.json()
                self.assertEqual(response.status, 200)
                self.assertTrue(body['items'])
                self.assertIn('light_configuration', body['items'][0])
                command_count = commands.count('automation/config')
                self.assertEqual(command_count, 1)
                async with service._projection_lock:
                    locked = await _habitus_inventory(make_mocked_request('GET', inventory_path, app=app),
                                                      projection_locked=True)
                self.assertEqual(locked.status, 200)
                self.assertNotIn('light_configuration', locked.text or '')
                self.assertEqual(commands.count('automation/config'), command_count)

                # The cap must not look like a checked zone with no helper.
                with patch('pilotsuite.core.zone_light_configuration.MAX_RULES', 0):
                    limited_rules = await client.get(inventory_path)
                    self.assertEqual(limited_rules.status, 200)
                    limited_zone = (await limited_rules.json())['items'][0]
                    self.assertEqual(limited_zone['light_configuration'],
                                     {'state': 'limit', 'entries': [], 'rules': []})
                    self.assertEqual(limited_zone['member_coverage'], body['items'][0]['member_coverage'])
                self.assertEqual(commands.count('automation/config'), command_count)

                async def large_projection(data, snapshot, reader, reviewed):
                    await project_zone_light_configuration(data, snapshot, reader, reviewed)
                    data['items'][0]['light_configuration']['test_padding'] = 'x' * 100000

                with patch('pilotsuite.core.habitus_inventory.LIVE_INVENTORY_RESPONSE_BUDGET', 50000), patch(
                        'pilotsuite.core.zone_light_configuration.project_zone_light_configuration', large_projection):
                    trimmed = await client.get(inventory_path)
                    self.assertEqual(trimmed.status, 200)
                    trimmed_body = await trimmed.json()
                    self.assertNotIn('light_configuration', trimmed_body['items'][0])
                    self.assertEqual(trimmed_body['items'][0]['member_coverage'], body['items'][0]['member_coverage'])
                path = '/api/v1/habitus-rule-graph'
                for eid, relation in ((rule,'native_membership'), (script,'area_location')):
                    response = await client.get(path, params={'zone':anchor,'rule':eid})
                    self.assertEqual(response.status, 200)
                    self.assertEqual(response.headers['Cache-Control'],'no-store')
                    report = await response.json()
                    self.assertEqual(report['relations'], [relation])
                    self.assertIs(report['execution_proven'], False)
                    self.assertNotIn('opaque_secret', str(report))
                    refs = {(r['role'], r.get('id'), r['resolution']) for s in report['steps']
                            for r in s['references']}
                    self.assertIn(('condition','input_boolean.pause','registered'), refs)
                    if eid == rule:
                        self.assertIn(('parameter','input_number.limit','registered'), refs)
                        self.assertIn(('trigger','sensor.level','registered'), refs)
                        self.assertIn(('target',script,'registered'), refs)
                        self.assertIn(('target','test_device','registered'), refs)
                        self.assertIn(('target','light.missing','missing'), refs)
                        self.assertIn(('target',None,'dynamic'), refs)
                        self.assertTrue(any(r.get('form') == 'template_literal' and r.get('helper') is True
                                            for step in report['steps'] for r in step['references']))
                    else:
                        self.assertIn(('target','east','registered'), refs)
                count = commands.count('automation/config')
                denied = await client.get(path, params={'zone':anchor,'rule':'automation.foreign'})
                self.assertEqual(denied.status, 404)
                self.assertEqual(commands.count('automation/config'),count)
                nonlocal replace_rule, replace_helper, preflight_down
                replace_helper = True
                changed_ref = await client.get(path, params={'zone':anchor,'rule':rule})
                self.assertEqual(changed_ref.status, 409)
                self.assertEqual((await changed_ref.json())['status'],'references_changed')
                replace_helper = False
                replace_rule = True
                replaced = await client.get(path, params={'zone':anchor,'rule':rule})
                self.assertEqual(replaced.status,409)
                self.assertEqual((await replaced.json()).get('steps'),[])
                preflight_down = True
                failure = await client.get(path, params={'zone':anchor,'rule':rule})
                self.assertEqual(failure.status,503)
                self.assertEqual((await failure.json()).get('steps'),[])
                self.assertEqual(set(commands), set(snapshot) | {'automation/config','script/config'})
                self.assertEqual({p.name:p.read_bytes() for p in root.glob('*.sqlite*')},before)

        application = web.Application()
        application.router.add_get('/ws',upstream)
        async with TestServer(application) as ha:
            with TemporaryDirectory() as tmp:
                await run(ha,Path(tmp))
