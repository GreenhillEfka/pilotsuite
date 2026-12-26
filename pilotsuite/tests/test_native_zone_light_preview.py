"""Exercise the ordinary authenticated workspace from source. No Core or I/O."""
import ast
import asyncio
from collections import namedtuple
from collections.abc import Mapping
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import importlib
import json
from math import isfinite
from pathlib import Path
import re
import sys
from types import ModuleType, SimpleNamespace as N
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
pkg = ModuleType('ps_light_preview_fixture')
pkg.__path__ = [str(ROOT)]
sys.modules[pkg.__name__] = pkg
percent = importlib.import_module(pkg.__name__+'.percent_proof')
membership = importlib.import_module(pkg.__name__+'.zone_label_membership')
source_file = ROOT/'native.py'
tree = ast.parse(source_file.read_text())
handlers = {'admin_discovery_capability', 'workspace_listing', 'current', 'workspace_sensors',
            'workspace_readings', 'merge_unique_assigned_light_readings', 'lighting_preferences'}
functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in handlers]
register = next(node for node in tree.body if getattr(node, 'name', None)=='register')
workspace = next(node for node in register.body if getattr(node, 'name', None)=='workspace')
workspace.decorator_list = []
program = compile(ast.Module(body=[*functions, workspace], type_ignores=[]), str(source_file), 'exec')
NOW = datetime(2026, 12, 24, 7, tzinfo=timezone.utc)
ZONE, SENSOR, HELPER = 'binary_sensor.zone', 'sensor.meter', 'input_number.desired'
RULE, TAG = 'automation.light_owner', 'zone_tag'
Binding = namedtuple('Binding', 'zone_id registry_id revision member_id')


class PreviewTest(unittest.TestCase):
    def setUp(self):
        self.reads = []
        self.denied = set()
        self.changed_session = False
        self.bad_scope = None
        self.summary = None
        self.devices = {}
        self.rules = [(RULE, 'reg', 'rule', {'id':'rule','triggers':[{'trigger':'state','entity_id':HELPER}]}, True)]
        self.rows, self.states = {}, {}
        self.add(ZONE, 'on', {'device_class':'occupancy'}, {'habitus_zone'})
        self.add(SENSOR, '0', {'device_class':'illuminance', 'unit_of_measurement':'lx'})
        self.add(HELPER, '0', {'editable':True, 'min':0, 'max':100, 'step':1, 'unit_of_measurement':'%'},
                 {percent.ROLE, 'pilotsuite_control'})

    def add(self, entity, state, attrs, tags=()):
        kind = entity.split('.')[0]
        self.rows[entity] = N(id=f'{len(self.rows)+1:032x}', entity_id=entity, unique_id=entity, domain=kind,
            labels={TAG,*tags}, area_id='room' if kind=='input_number' else 'zone', device_id=None,
            platform='demo' if kind=='sensor' else kind, entity_category=None, hidden_by=None, disabled=False)
        self.states[entity] = N(entity_id=entity, name=entity, state=state, attributes=attrs,
            last_changed=NOW-timedelta(days=1), last_updated=NOW-timedelta(seconds=90),
            last_reported=NOW-timedelta(seconds=7, microseconds=300))

    def read(self, **kwargs):
        self.reads.clear()
        def state(eid):
            self.reads.append(('state', eid))
            return self.states.get(eid)
        def get(eid):
            self.reads.append(('registry', eid))
            return self.rows.get(eid)
        def loaded(_hass, anchor, entity):
            self.reads.append(('binding', entity))
            proof=percent.consumer_proof(entity, self.rules)
            if proof and percent.ROLE in self.rows[entity].labels:
                proof['scope']=[self.rows[anchor].id,'zone',self.rows[entity].id,'room',[TAG],sorted(self.rows[entity].labels)]
                if self.bad_scope is not None:
                    proof['scope'][self.bad_scope] = 'not_this_zone_or_target'
                return proof
        reg=N(entities=self.rows,async_get=get)
        user=N(id='fixture',is_admin=False,permissions=N(check_entity=lambda eid,policy:eid not in self.denied))
        async def principal(_):
            return user
        async def rooms(*a,**kw):
            if self.changed_session:
                conn.refresh_token_id='new'
            return [],self.summary,[],()
        hass=N(data={},states=N(get=state))
        responses=[]
        conn=N(refresh_token_id='first',send_result=lambda _,x:responses.append(x),send_error=self.fail)
        ns=dict(__package__=pkg.__name__, source=N(_principal=principal,_active=lambda:True), hass=hass,
            re=re, json=json, sha256=sha256, Mapping=Mapping, isfinite=isfinite, Binding=Binding,
            er=N(async_get=lambda _:reg),lr=N(async_get=lambda _:N(async_get_label=lambda tag:tag!='manual')),
            dr=N(async_get=lambda _:N(async_get=self.devices.get)),
            ar=N(async_get=lambda _:N(async_get_area=lambda key:N(labels={TAG},id=key),areas={})),
            existing_subrooms=rooms, POLICY_READ='read', MANUAL_LIGHTING_LABEL='manual', DOMAINS={'input_number'},
            CORE_VERSION='2026.12.3', ADMIN_ZONE_DISCOVERY_READY=False, NATIVE_MANAGEMENT_WATCH_READY=False,
            native_management_watches=None,managed_scenes=N(writable=lambda _:False),afterrun_cap_source=None,
            witness_buffer=None,finite_learning=None,timeline_run_preview=False,OVERVIEW_ACTIVE_PATHS_READY=False,
            HISTORICAL_PIN_READY=False,global_zone_status=None,scene_device_setup=None,visual_instance_metadata=lambda *a:{},
            selectable_presentation=lambda _:None,limits=lambda _:None,lux_limits=lambda _:None,
            percent_limits=lambda st:percent.grid(st.attributes,st.state),percent_source=loaded,
            PERCENT_ROLE=percent.ROLE,project_percent_trigger=percent.trigger_projection,
            project_zone_label_membership=membership.project_zone_label_membership,
            project_workspace_originals=membership.project_workspace_originals,
            project_device_original_identities=lambda *a,**kw:None)
        exec(program, ns)
        with patch.dict(sys.modules, {'homeassistant.util':N(dt=N(utcnow=lambda:NOW)),
                'homeassistant.components.schedule':N(ScheduleData=type('ScheduleData',(),{})),
                'homeassistant.components.schedule.const':N(DATA_SCHEDULE='fixture'),
                'homeassistant.components.schedule.entity':N(Schedule=object),
                pkg.__name__+'.zone_schedule_window':N(project_zone_schedule_windows=self.fail)}):
            asyncio.run(ns['workspace'](hass,conn,dict(id=1,type='fixture/workspace',anchor=ZONE,**kwargs)))
        return responses[0]

    def test_bound_zero_and_full_without_extra_reads(self):
        for target in ('0','100'):
            self.states[HELPER].state=target
            result=self.read()
            calls=list(self.reads)
            self.assertEqual([('binding',HELPER)]*2,[v for v in calls if v[0]=='binding'])
            self.assertNotIn('rule_parameters',result)
            p=result.get('light_preview')
            self.assertIsNotNone(p)
            self.assertEqual(p,dict(schema='pilotsuite/zone-light-preview/1',anchor=ZONE,
                owner_registry_id=self.rows[ZONE].id,calibration='open',
                target=dict(entity=HELPER,registry_id=self.rows[HELPER].id,percent=int(target),
                            binding_revision=p['target']['binding_revision']),
                reference=dict(entity=SENSOR,registry_id=self.rows[SENSOR].id,value=0,unit='lx',report_age_seconds=7)))
            self.assertRegex(p['target']['binding_revision'],r'^[a-f0-9]{64}$')
            self.assertNotIn(RULE,json.dumps(p))
            self.assertNotIn('light_preview',self.read(include_habitus_availability=True))
            self.assertEqual([v for v in calls if v[0]!='registry'],[v for v in self.reads if v[0]!='registry'])

    def test_cached_device_and_ha_report_age_boundary(self):
        row=self.rows[SENSOR]
        row.device_id, row.config_entry_id='4'*32, 'fixture'
        device=N(id=row.device_id,config_entry_id=row.config_entry_id,disabled_by=None,labels=set(),area_id='zone')
        self.devices[row.device_id]=device
        self.summary={SENSOR}
        self.states[SENSOR].state='31.5'
        self.states[SENSOR].last_updated=NOW-timedelta(days=1)
        self.states[SENSOR].last_reported=NOW-timedelta(seconds=120)
        ref=self.read()['light_preview']['reference']
        self.assertEqual((31.5,120),(ref['value'],ref['report_age_seconds']))
        self.states[SENSOR].last_reported=NOW
        self.assertEqual(self.read()['light_preview']['reference']['report_age_seconds'],0)
        device.disabled_by='user'
        self.assertNotIn('light_preview',self.read())

    def test_no_target_guess_or_extra_sensor_election(self):
        def duplicate_helper():
            self.add('input_number.conflict','20',{}, {percent.ROLE})
            self.denied.add('input_number.conflict')
        def foreign():
            self.add('binary_sensor.other','on',{'device_class':'occupancy'},{'habitus_zone','foreign'})
            self.rows['binary_sensor.other'].labels.remove(TAG)
            self.rows[SENSOR].labels.add('foreign')
        def old_stamp():
            self.states[SENSOR].last_updated=NOW-timedelta(seconds=130)
            self.states[SENSOR].last_reported=NOW-timedelta(seconds=120,microseconds=1)
        def other_meter():
            self.add('sensor.other','unavailable',self.states[SENSOR].attributes)
            self.summary={SENSOR}
        for key, change in {
            'wrong_anchor':lambda:setattr(self,'bad_scope',0),
            'wrong_area':lambda:setattr(self,'bad_scope',1),
            'wrong_helper':lambda:setattr(self,'bad_scope',2),
            'wrong_room':lambda:setattr(self,'bad_scope',3),
            'denied_rule':lambda:self.denied.add(RULE),'denied_target':lambda:self.denied.add(HELPER),
            'denied_sensor':lambda:self.denied.add(SENSOR),'no_proof':lambda:self.rules.clear(),
            'shared':foreign, 'duplicate':duplicate_helper, 'ambiguous_lux':other_meter,
            'changed_session':lambda:setattr(self,'changed_session',True),
            'same_id':lambda:setattr(self.rows[HELPER],'id',self.rows[SENSOR].id),
            'foreign_state':lambda:setattr(self.states[HELPER],'entity_id','input_number.other'),
            'restored':lambda:self.states[SENSOR].attributes.update(restored=True),
            'assumed':lambda:self.states[HELPER].attributes.update(assumed_state=True),
            'unit':lambda:self.states[SENSOR].attributes.update(unit_of_measurement='%'),
            'unknown':lambda:setattr(self.states[SENSOR],'state','unknown'),
            'offline':lambda:setattr(self.states[SENSOR],'state','unavailable'),
            'above_max':lambda:setattr(self.states[HELPER],'state','101'),
            'unavailable_target':lambda:setattr(self.states[HELPER],'state','unavailable'),
            'missing_time':lambda:setattr(self.states[SENSOR],'last_reported',None),
            'future':lambda:setattr(self.states[SENSOR],'last_reported',NOW+timedelta(seconds=1)),
            'stale':old_stamp,
            'hidden_summary':lambda:setattr(self,'summary',{'sensor.other_helligkeit'}),
            'missing_device':lambda:setattr(self.rows[SENSOR],'device_id','4'*32),
        }.items():
            with self.subTest(key):
                self.setUp()
                change()
                self.assertNotIn('light_preview',self.read())
