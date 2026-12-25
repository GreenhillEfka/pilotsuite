"""Exercise the stock relationship API with a real loopback HA WebSocket."""
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer, make_mocked_request

from pilotsuite.app import SERVICE_KEY, _habitus_inventory, create_app
from pilotsuite.core.habitus_rule_graph import project_rule, reference_identities
from pilotsuite.core.settings import Settings
from pilotsuite.core.zone_light_configuration import project_zone_light_configuration
from pilotsuite.ha.client import HomeAssistantError


def entity(eid, *labels, **fields):
    domain = eid.split('.')[0]
    return dict(entity_id=eid, platform=domain, unique_id=eid, labels=list(labels), **fields)


def project(triggers, catalog=()):
    zone = {'anchor_id': 'binary_sensor.anchor', 'area_labels': [],
            'physical_inventory': {'devices': [], 'entities': []}}
    return project_rule({'triggers': triggers}, 'automation.fixture', zone, ['native_membership'],
                        {'native_objects': []}, catalog, {'devices': [], 'areas': [], 'labels': []})


def time_refs(step):
    return [(ref['slot'], ref['role'], ref['kind'], ref.get('id'), ref['resolution'])
            for ref in step['references']]


class TimerDurationProjectionTest(TestCase):
    def duration_steps(self, *values):
        zone = {'anchor_id': 'binary_sensor.anchor', 'area_labels': [],
                'physical_inventory': {'devices': [], 'entities': []}}
        actions = [{'action': 'timer.start', 'target': {'entity_id': 'timer.exit'},
                    'data': {'duration': value}} for value in values]
        config = {'actions': [{'choose': [{'conditions': [], 'sequence': actions[:1]}],
                               'default': actions[1:]}]}
        catalog = [entity('input_number.hold', in_registry=True),
                   entity('timer.exit', in_registry=True, remaining='00:00:17')]
        report = project_rule(config, 'automation.fixture', zone, ['native_membership'],
                              {'native_objects': []}, catalog, {'devices': [], 'areas': [], 'labels': []})
        self.assertFalse(report['execution_proven'])
        self.assertNotIn('00:00:17', str(report))
        return [s for s in report['steps'] if s['service'] == 'timer.start']

    def test_timer_branch_preserves_unit_and_helper_without_evaluating_it(self):
        steps = self.duration_steps({'minutes': "{{ states('input_number.hold') | int }}"}, {'seconds': 0})
        first, = [s for s in steps if s['path'] == 'actions[0].choose[0].sequence[0]']
        other, = [s for s in steps if s['path'] == 'actions[0].default[0]']
        self.assertIn(('data.duration.minutes', 'parameter', 'entity', 'input_number.hold', 'registered'), time_refs(first))
        self.assertIn(('data.duration.minutes', 'parameter', 'parameter', None, 'dynamic'), time_refs(first))
        self.assertIn(('data.duration.seconds', 'parameter', 'parameter', None, 'literal'), time_refs(other))
        self.assertNotIn('input_number.hold', str(other))
        self.assertNotIn('states(', str(first))

    def test_unknown_duration_never_becomes_a_fixed_value(self):
        for value in (None, {}, {'remaining': '00:01:00'}, {'minutes': True}, 'invalid', -1):
            with self.subTest(value=value):
                step, = self.duration_steps(value)
                self.assertEqual([r['resolution'] for r in step['references'] if r['role']=='parameter'], ['unresolved'])

    def test_remaining_is_not_configuration_and_a_template_reference_is_not_a_value(self):
        steps = self.duration_steps('00:02:00', {'minutes': 1, 'seconds': "{{ state_attr('timer.exit', 'remaining') }}"})
        by_path = {s['path']: s for s in steps}
        mixed = by_path['actions[0].default[0]']
        self.assertIn(('data.duration.minutes', 'parameter', 'parameter', None, 'literal'), time_refs(mixed))
        self.assertIn(('data.duration.seconds', 'parameter', 'parameter', None, 'dynamic'), time_refs(mixed))
        timer, = [r for r in mixed['references'] if r.get('id') == 'timer.exit' and r['role'] == 'parameter']
        self.assertEqual(timer['form'], 'template_literal')
        self.assertNotIn('remaining', str(mixed))
        self.assertIn(('data.duration', 'parameter', 'parameter', None, 'literal'),
                      time_refs(by_path['actions[0].choose[0].sequence[0]']))


class TimeParameterProjectionTest(TestCase):
    def test_native_time_list_with_literal_and_helper_does_not_collapse(self):
        wake = 'input_datetime.wake'
        report = project([{'trigger': 'time', 'at': ['06:30', wake]}], [entity(wake, in_registry=True)])
        self.assertEqual(time_refs(report['steps'][0]), [
            ('at[0]', 'parameter', 'parameter', None, 'literal'),
            ('at[1]', 'parameter', 'entity', wake, 'registered'),
        ])
        self.assertNotIn('references_unresolved', report['limitations'])

    def test_native_time_list_projects_each_anchor_without_confirming_unknowns(self):
        wake, ambiguous, collision, disabled, missing, unregistered, identity_missing = (
            f'input_datetime.{name}' for name in (
                'wake', 'ambiguous', 'collision', 'disabled', 'missing', 'unregistered', 'identity_missing'))
        catalog = [entity(eid, in_registry=True) for eid in (wake, ambiguous, collision, disabled)]
        catalog.extend([catalog[1] | {'entity_id': 'input_datetime.copy', 'disabled': True},
                        catalog[2] | {'unique_id': 'different_key'},
                        entity(unregistered), entity(identity_missing, in_registry=True) | {'unique_id': None}])
        catalog[3]['disabled'] = True
        report = project([{'platform': 'time', 'at': [
            '06:30:00', wake, missing, "{{ states('input_datetime.wake') }}", ambiguous, collision,
            disabled, unregistered, identity_missing, ['07:00'], {'entity_id': wake}, '24:00', wake,
        ]}], catalog)
        self.assertEqual(time_refs(report['steps'][0]), [
            (f'at[{i}]', 'parameter', kind, eid, status)
            for i, (kind, eid, status) in enumerate([
                ('parameter', None, 'literal'), ('entity', wake, 'registered'), ('entity', missing, 'missing'),
                ('parameter', None, 'dynamic'), ('entity', ambiguous, 'ambiguous'),
                ('entity', collision, 'ambiguous'), ('entity', disabled, 'disabled'),
                ('entity', unregistered, 'unregistered'), ('entity', identity_missing, 'identity_missing'),
                ('parameter', None, 'unresolved'), ('parameter', None, 'unresolved'),
                ('parameter', None, 'unresolved'), ('entity', wake, 'registered'),
            ])
        ])
        self.assertEqual(set(reference_identities(report, catalog)), {wake})
        self.assertIn('references_unresolved', report['limitations'])
        self.assertIn('templates_not_evaluated', report['limitations'])
        self.assertIs(report['execution_proven'], False)

    def test_scalar_time_and_non_time_lists_keep_existing_shape(self):
        wake = 'input_datetime.wake'
        report = project([{'trigger': 'time', 'at': wake}, {'trigger': 'time', 'at': '06:30'},
                          {'trigger': 'event', 'at': [wake, '06:30']}], [entity(wake, in_registry=True)])
        self.assertEqual([time_refs(step) for step in report['steps']], [
            [('at', 'parameter', 'entity', wake, 'registered')],
            [('at', 'parameter', 'parameter', None, 'literal')],
            [('at', 'parameter', 'parameter', None, 'literal')],
        ])

    def test_time_entries_share_the_existing_graph_budget(self):
        anchors = ['06:30'] * 499
        triggers = [{'trigger': 'state', 'entity_id': 'sensor.level'},
                    {'trigger': 'time', 'at': anchors}]
        report = project(triggers)
        self.assertEqual(sum(len(s['references']) for s in report['steps']), 500)
        anchors.append('input_datetime.wake')
        with self.assertRaisesRegex(HomeAssistantError, 'relationship limit exceeded'):
            project(triggers)
        anchors *= 4
        with self.assertRaisesRegex(HomeAssistantError, 'complexity limit exceeded'):
            project(triggers)

    def test_native_time_lists_do_not_bypass_step_or_size_limits(self):
        for triggers, error in (
            ([{'trigger': 'time', 'at': ['06:30']}] * 201, 'step limit exceeded'),
            ([{'trigger': 'time', 'at': ['x' * (120 * 1024)]}], 'configuration too large'),
        ):
            with self.subTest(error=error), self.assertRaisesRegex(HomeAssistantError, error):
                project(triggers)


class RuleGraphTest(IsolatedAsyncioTestCase):
    async def test_native_relationships_are_scoped_current_and_never_execute(self):
        anchor = 'binary_sensor.anchor'
        rule = 'automation.fixture'
        script = 'script.fixture'
        rows = [entity(anchor, 'habitus_zone', 'east', area_id='east'), entity(rule, 'east'),
                entity(script, area_id='east'), entity('automation.foreign', area_id='west'),
                entity('input_boolean.pause', area_id='west'), entity('input_number.limit', 'east'),
                entity('sensor.level', 'east'), entity('input_number.hold', 'east'), entity('input_datetime.wake', 'east')]
        snapshot = {'get_config': {}, 'get_states': [dict(entity_id=anchor, state='off',
                    attributes={'device_class': 'occupancy'})], 'config/entity_registry/list': rows,
                    'config/label_registry/list': [{'label_id': label} for label in ('east','habitus_zone')],
                    'config/device_registry/list': [{'id': 'test_device', 'labels': [], 'area_id': 'east'}],
                    'config/area_registry/list': [{'area_id': area, 'labels': ['east'] if area == 'east' else []}
                                                  for area in ('east', 'west')]}
        time_anchors = ['06:30:00', 'input_datetime.wake', '{{ opaque_time }}']
        defs = {rule: {'triggers': [{'trigger':'numeric_state','entity_id':'sensor.level','below':'input_number.limit'},
                                   {'trigger':'time','at':time_anchors}],
                       'conditions': [{'condition':'state','entity_id':'input_boolean.pause','state':'off'}],
                       'actions': [{'action':'script.fixture'}, {'action':'light.turn_on',
                           'target': {'device_id':'test_device','entity_id':['light.missing','{{ opaque_secret }}']}},
                          {'action':'timer.start','data': {'duration': "{{ states('input_number.limit') }}"}},
                          {'if': [], 'then': [{'action':'timer.start','data': {'duration': {
                              'seconds': "{{ states('input_number.hold') | int }}"}}}]}]},
                script: {'sequence': [{'if': [{'condition':'state','entity_id':'input_boolean.pause','state':'off'}],
                    'then': [{'action':'switch.turn_on','target':{'area_id':'east'}}]}]}}
        commands = []
        replace_rule = False
        replace_helper = None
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
                    if replace_helper is not None:
                        rows[replace_helper] = rows[replace_helper] | {'unique_id': 'replacement_helper'}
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
                # Loopback stock projection fixture has no Supervisor ingress authority.
                # Mock only the explicit actor lookup for these existing inventory reads.
                async def verified_inventory():
                    from pilotsuite import hermes_catalog_api as authority
                    from unittest.mock import AsyncMock
                    with patch.object(authority,'ingress_actor',return_value='a'*32), patch.object(authority,'verify_admin',AsyncMock(return_value=True)) as verify:
                        response=await client.get(inventory_path)
                        self.assertEqual(verify.await_count,2)
                        return response
                response = await verified_inventory()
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
                    limited_rules = await verified_inventory()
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
                    trimmed = await verified_inventory()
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
                        time_step, = [step for step in report['steps'] if step['kind'] == 'time']
                        self.assertEqual(time_refs(time_step), [
                            ('at[0]', 'parameter', 'parameter', None, 'literal'),
                            ('at[1]', 'parameter', 'entity', 'input_datetime.wake', 'registered'),
                            ('at[2]', 'parameter', 'parameter', None, 'dynamic'),
                        ])
                        self.assertNotIn('opaque_time', str(report))
                        timed, = [s for s in report['steps'] if s['path'] == 'actions[3].then[0]']
                        self.assertIn(('data.duration.seconds','parameter','entity','input_number.hold','registered'), time_refs(timed))
                        self.assertNotIn('states(', str(report))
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
                for replace_helper in (4, -1, -2):  # condition, time list, nested timer parameter
                    with self.subTest(replaced_helper=rows[replace_helper]['entity_id']):
                        changed_ref = await client.get(path, params={'zone':anchor,'rule':rule})
                        self.assertEqual(changed_ref.status, 409)
                        changed_body = await changed_ref.json()
                        self.assertEqual(changed_body['status'], 'references_changed')
                        self.assertEqual(changed_body['steps'], [])
                replace_helper = None
                time_anchors[:] = ['06:30'] * 501
                oversized = await client.get(path, params={'zone':anchor,'rule':rule})
                self.assertEqual(oversized.status, 503)
                self.assertEqual((await oversized.json())['steps'], [])
                replace_rule = True
                time_anchors[:] = ['06:30:00', 'input_datetime.wake', '{{ opaque_time }}']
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
