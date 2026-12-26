from pathlib import Path
from runpy import run_path
from types import SimpleNamespace
import unittest

project = run_path(str(Path(__file__).resolve().parents[2] /
                        'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_devices']


class DeviceScopeTests(unittest.TestCase):
    def test_exact_scope_survives_grouping_and_deduplication(self):
        rows={key:SimpleNamespace(entity_id=key,device_id=device,hidden_by=hidden) for key,device,hidden in [
            ('light.desk','device',None),('sensor.lux','device',None),('sensor.foreign','device',None),
            ('sensor.hidden','device','user'),('input_boolean.hold',None,None)]}
        hardware=SimpleNamespace(id='device',name='Desk',name_by_user=None)
        result=project(['light.desk','light.desk','sensor.lux','sensor.hidden','input_boolean.hold'],
                       rows.get,{'device':hardware}.get)
        self.assertEqual(result,{'devices':[{'id':'device','name':'Desk',
                                            'entities':['light.desk','sensor.lux']}],
                                 'standalone':['input_boolean.hold']})

    def test_exact_authorized_standalone_climate_vacuum_grouping(self):
        # The workspace already admits these exact typed members. A registry
        # row without a device belongs to standalone, not a synthetic device.
        rows={key:SimpleNamespace(entity_id=key,device_id=device,hidden_by=hidden) for key,device,hidden in [
            ('climate.standalone',None,None),('vacuum.standalone',None,None),
            ('climate.grouped','device',None),('vacuum.grouped','device',None),
            ('vacuum.hidden',None,'user'),('climate.foreign',None,None)]}
        hardware=SimpleNamespace(id='device',name='Device',name_by_user=None)
        result=project(['climate.standalone','vacuum.standalone','climate.standalone',
                        'climate.grouped','vacuum.grouped','vacuum.hidden','climate.missing'],
                       rows.get,{'device':hardware}.get)
        self.assertEqual(result,{'devices':[{'id':'device','name':'Device',
                                             'entities':['climate.grouped','vacuum.grouped']}],
                                 'standalone':['climate.standalone','vacuum.standalone']})

    def test_media_requires_exact_direct_zone_and_read_permission(self):
        scope = run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_players']
        def row(entity, area, tags, **kw):
            return SimpleNamespace(entity_id=entity, domain=entity.split('.')[0],
                                   area_id=area, labels=set(tags), device_id=kw.get('device'),
                                   hidden_by=kw.get('hidden'), disabled=False)
        zone = row('binary_sensor.work', 'work', ['habitus_zone', 'w'])
        players = [row('media_player.good', None, ['w'], device='radio'),
                   row('media_player.untagged', 'work', []),
                   row('media_player.wrong', 'else', ['w']),
                   row('media_player.denied', 'work', ['w']),
                   row('media_player.hidden', 'work', ['w'], hidden='user')]
        areas = {'work': SimpleNamespace(labels={'w'}), 'else': SimpleNamespace(labels={'x'})}
        devices = {'radio': SimpleNamespace(area_id='work')}
        args = (areas.get, devices.get, lambda tag: tag == 'w', lambda entity: not entity.endswith('.denied'))
        self.assertEqual(scope(zone.entity_id, [zone, *players], *args), ['media_player.good'])
        dup = row('binary_sensor.other', 'work', ['habitus_zone', 'w'])
        self.assertEqual(scope(zone.entity_id, [zone, dup, *players], *args), [])

    def test_explicit_manual_scope_requires_unique_owner_helper_and_readable_light(self):
        scope = run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_manual_lighting']
        marker='pilotsuite_manual_lighting'
        def row(entity, *tags, hidden=False):
            return SimpleNamespace(entity_id=entity, domain=entity.split('.')[0],
                                   area_id='work', labels=set(tags), disabled=False, hidden_by=hidden)
        zone=row('binary_sensor.work','habitus_zone','w')
        helper=row('input_boolean.hold','w',marker)
        target=row('light.desk','w',marker)
        hidden=row('light.hidden','w',marker,hidden=True)
        untagged=row('light.other','w')
        foreign=row('light.foreign','w',marker)
        members={'light.desk','light.hidden','light.other'}
        area=lambda _: SimpleNamespace(labels={'w'})
        read=lambda _: True
        valid=lambda t: t in {'w',marker}
        rows=[zone,helper,target,hidden,untagged,foreign]
        self.assertEqual(scope(zone.entity_id,rows,area,valid,read,members),
                         {'helper':'input_boolean.hold','targets':['light.desk']})
        self.assertIsNone(scope(zone.entity_id,rows,area,valid,lambda k:k!='input_boolean.hold',members))
        self.assertIsNone(scope(zone.entity_id,rows,area,valid,lambda k:k!='light.desk',members))
        self.assertIsNone(scope(zone.entity_id,[*rows,row('input_boolean.second','w',marker)],area,valid,read,members))
        self.assertIsNone(scope(zone.entity_id,[*rows,row('binary_sensor.extra','habitus_zone','w')],area,valid,read,members))


    def test_camera_watch_keys_only_confirmed_dependencies_do_not_disclose_other_registry_rows(self):
        module=run_path(str(Path(__file__).resolve().parents[2] /
                           'custom_components/pilotsuite_single_action/brain_device_scope.py'))
        keys=module['camera_membership_keys']
        owner=SimpleNamespace(entity_id='binary_sensor.work', id='anchor-id', area_id='work',
                              labels={'habitus_zone','w','other'}, device_id=None)
        camera=SimpleNamespace(entity_id='camera.office',id='camera-id',area_id=None,
                               labels={'w','secret-other'},device_id='camera-device')
        areas={'work':SimpleNamespace(labels={'w'}),'private-area':SimpleNamespace(labels={'private'})}
        devices={'camera-device':SimpleNamespace(area_id='work'),'other-device':SimpleNamespace(area_id='private-area')}
        rows={owner.entity_id:owner,camera.entity_id:camera}
        self.assertEqual(keys(owner.entity_id,camera.entity_id,rows.get,areas.get,devices.get,lambda _:True),
                         {'schema':'pilotsuite/camera-watch/1','entity_ids':['binary_sensor.work','camera.office'],
                          'registry_ids':['anchor-id','camera-id'],'area_ids':['work'],'device_ids':['camera-device'],
                          'label_ids':['habitus_zone','w']})
        camera.area_id='work'
        self.assertEqual(keys(owner.entity_id,camera.entity_id,rows.get,areas.get,devices.get,lambda _:True)['device_ids'],[])
        camera.labels={'secret-other'}
        self.assertIsNone(keys(owner.entity_id,camera.entity_id,rows.get,areas.get,devices.get,lambda _:True))

    def test_manual_control_projection_requires_exact_existing_binding_but_no_grant(self):
        from datetime import datetime, timezone
        scope = run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_manual_control']
        anchor='binary_sensor.work';helper='input_boolean.manual';mapping={'helper':helper,'targets':['light.desk']}
        bound=SimpleNamespace(member_id=helper,zone_id=anchor,revision='a'*64)
        state=SimpleNamespace(entity_id=helper,state='off',attributes={},last_updated=datetime(2026,1,1,tzinfo=timezone.utc))
        def project(members={helper},can_control=True,found=(bound,state)):
            return scope(mapping,anchor=anchor,zone_members=members,can_read=lambda _:True,
                         can_control=lambda _:can_control,resolve=lambda *_:found)
        self.assertEqual(project(),{**mapping,'control':{'revision':'a'*64,'value':'off','reported':'2026-01-01T00:00:00+00:00'}})
        self.assertNotIn('grant',project()['control'])
        self.assertEqual(project(members=set()),mapping)
        self.assertEqual(project(can_control=False),mapping)
        self.assertEqual(project(found=None),mapping)
        self.assertEqual(project(found=(SimpleNamespace(member_id='input_boolean.foreign',zone_id=anchor,revision='a'*64),state)),mapping)
        state.attributes['restored']=True
        self.assertEqual(project(),mapping)


class PassiveTimerProjectionTests(unittest.TestCase):
    def setUp(self):
        module=run_path(str(Path(__file__).resolve().parents[2] /
                            'custom_components/pilotsuite_single_action/brain_device_scope.py'))
        self.project=module['project_passive_timer_helpers']
        self.anchor=self.row('binary_sensor.work',0,labels={'habitus_zone','w'},platform='template')
        self.timer=self.row('timer.good',1,labels={'w','generic'})
        self.areas=[SimpleNamespace(id='work',labels={'w'}),SimpleNamespace(id='else',labels={'x'})]
        self.rows=[self.anchor,self.timer]
        self.states={self.timer.entity_id:SimpleNamespace(entity_id=self.timer.entity_id,state='idle',attributes={'duration':'secret'})}
        self.allowed={self.anchor.entity_id,self.timer.entity_id}
        self.registry_calls=[];self.state_calls=[];self.runtime_calls=[]

    @staticmethod
    def row(entity,index,*,labels,area='work',platform='timer',**changes):
        row=SimpleNamespace(entity_id=entity,id=f'{index:032x}',domain=entity.split('.')[0],
            platform=platform,unique_id=f'id{index}',area_id=area,labels=set(labels),
            disabled=False,hidden_by=None,entity_category=None,name='Timer '+str(index),original_name=None)
        for key,value in changes.items():setattr(row,key,value)
        return row

    def result(self, **kwargs):
        lookup={row.entity_id:row for row in self.rows}
        def current(entity):self.registry_calls.append(entity);return lookup.get(entity)
        def state(entity):self.state_calls.append(entity);return self.states.get(entity)
        def runtime(row,sample):self.runtime_calls.append(row.entity_id);return True
        return self.project(self.anchor.entity_id,self.rows,self.areas,registry_lookup=current,
            valid_label=lambda tag:tag in {'habitus_zone','w','x','generic','orphan'},can_read=self.allowed.__contains__,
            state_lookup=state,stock_timer_matches=runtime,**kwargs)

    def test_exact_current_report_no_raw_payload_or_control(self):
        result=self.result()
        self.assertEqual(result,{'schema':'pilotsuite/passive-original-timers/1','anchor':self.anchor.entity_id,
            'items':[{'entity':'timer.good','name':'Timer 1','state':'idle'}],'truncated':False})
        self.assertEqual(self.state_calls,['timer.good']);self.assertEqual(self.runtime_calls,['timer.good'])
        self.states['timer.good'].state='paused';self.assertEqual(self.result()['items'][0]['state'],'paused')
        self.assertNotIn('secret',repr(result));self.assertNotIn('grant',repr(result))

    def test_optional_identity_sidecar_is_exact_and_v1_unchanged(self):
        identities={}
        original=self.result()
        self.assertEqual(self.result(identities_out=identities),original)
        witness={'anchor':self.anchor.entity_id,'entity':self.timer.entity_id,
          'registry_id':self.timer.id,'owner_registry_id':self.anchor.id,'area_id':'work','label_id':'w'}
        self.assertEqual(identities,{'schema':'pilotsuite/passive-timer-identities/1',
            'anchor':self.anchor.entity_id,'items':[witness],'truncated':False})
        self.assertNotIn(self.timer.unique_id,repr(identities))
        self.assertNotIn('secret',repr(identities))
        # Same entity ID but replacement registry identity is not equal.
        self.timer.id='f'*32;replacement={};self.result(identities_out=replacement)
        self.assertNotEqual(replacement['items'][0],witness)
        self.timer.labels.add('x');denied={};self.result(identities_out=denied)
        self.assertEqual(denied['items'],[])

    def test_foreign_shared_hidden_disabled_unknown_unassigned_and_acl_before_state(self):
        for index,(entity,changes) in enumerate([
            ('foreign',dict(area_id='else')),('shared',dict(labels={'w','x'})),
            ('hidden',dict(hidden_by='user')),('disabled',dict(disabled=True)),
            ('diagnostic',dict(entity_category='diagnostic')),('unknown',dict(labels={'w','unknown'})),
            ('unassigned',dict(area_id=None)),('wrong',dict(platform='template')),
            ('denied',dict())],2):
            row=self.row('timer.'+entity,index,labels={'w'})
            for key,value in changes.items():setattr(row,key,value)
            self.rows.append(row)
            if entity!='denied':self.allowed.add(row.entity_id)
            self.states[row.entity_id]=SimpleNamespace(entity_id=row.entity_id,state='active',attributes={})
        self.assertEqual([x['entity'] for x in self.result()['items']],['timer.good'])
        self.assertEqual(self.state_calls,['timer.good'])

    def test_hidden_competing_owner_and_duplicate_area_fail_closed(self):
        self.rows.append(self.row('binary_sensor.other',3,labels={'habitus_zone','w'},hidden_by='user',area='else',platform='template'))
        self.assertIsNone(self.result());self.assertEqual(self.state_calls,[])
        self.rows.pop();self.areas.append(SimpleNamespace(id='other',labels={'w'}))
        self.assertIsNone(self.result());self.assertEqual(self.state_calls,[])

    def test_orphan_marked_owner_unknown_scope_and_foreign_area_deny(self):
        self.rows.append(self.row('binary_sensor.orphan',3,labels={'habitus_zone','orphan'},area=None,platform='template'))
        self.timer.labels.add('orphan')
        self.assertEqual(self.result()['items'],[]);self.assertEqual(self.state_calls,[])
        self.timer.labels.remove('orphan');self.anchor.labels.add('x')
        self.assertIsNone(self.result())

    def test_duplicate_registry_id_entity_or_live_identity_deny(self):
        self.rows.append(self.row('timer.other',1,labels={'w'}))
        self.assertEqual(self.result()['items'],[]);self.assertEqual(self.state_calls,[])
        self.rows.pop();self.rows.append(self.row('timer.good',2,labels={'w'}))
        self.assertEqual(self.result()['items'],[])
        self.rows.pop();self.states['timer.good'].entity_id='timer.other'
        self.assertEqual(self.result()['items'],[]);self.assertEqual(self.runtime_calls,[])

    def test_unavailable_restored_assumed_and_scope_loss(self):
        state=self.states['timer.good']
        for value,attrs in [('unavailable',{}),('unknown',{}),('idle',{'restored':True}),('active',{'assumed_state':True}),('paused',{'restored':None}),('active',None),('active','invalid')]:
            state.state=value;state.attributes=attrs
            self.assertEqual(self.result()['items'],[])
        self.assertEqual(self.runtime_calls,[])
        self.allowed.remove(self.anchor.entity_id);self.assertIsNone(self.result())

    def test_truncation_counts_only_current_authorized_reports(self):
        for index in range(2,35):
            entity=f'timer.fixture_{index:02}'
            self.rows.append(self.row(entity,index,labels={'w'}));self.allowed.add(entity)
            self.states[entity]=SimpleNamespace(entity_id=entity,state='active',attributes={})
        self.allowed.remove('timer.fixture_02')
        sidecar={};result=self.result(identities_out=sidecar);self.assertEqual(len(result['items']),32);self.assertTrue(result['truncated'])
        self.assertEqual([row['entity'] for row in sidecar['items']],[row['entity'] for row in result['items']]);self.assertTrue(sidecar['truncated'])
        self.assertNotIn('timer.fixture_02',self.state_calls);self.assertEqual(len(self.runtime_calls),33)


class NativePassiveTimerHookTests(unittest.TestCase):
    def setUp(self):
        import ast,sys
        from types import ModuleType
        from unittest.mock import patch
        root=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
        self.tree=ast.parse((root/'native.py').read_text())
        definition=next(node for node in self.tree.body if isinstance(node,ast.FunctionDef) and node.name=='native_passive_timer_helpers')
        package='native_timer_hook_fixture'
        self.TimerData=type('TimerData',(),{})
        self.Timer=type('Timer',(),{})
        self.data_key=object()
        modules={}
        for name in ['homeassistant.components.timer','homeassistant.components.timer.const','homeassistant.components.timer.entity',package,package+'.parameters',package+'.brain_device_scope']:
            modules[name]=ModuleType(name)
        modules[package].__path__=[]
        modules['homeassistant.components.timer'].TimerData=self.TimerData
        modules['homeassistant.components.timer.const'].DATA_TIMER=self.data_key
        modules['homeassistant.components.timer.entity'].Timer=self.Timer
        modules[package+'.parameters'].native_component=lambda hass,domain:hass.component if domain=='timer' else None
        modules[package+'.brain_device_scope'].project_passive_timer_helpers=run_path(str(root/'brain_device_scope.py'))['project_passive_timer_helpers']
        self.patch=patch.dict(sys.modules,modules);self.patch.start();self.addCleanup(self.patch.stop)
        self.fixture=PassiveTimerProjectionTests();self.fixture.setUp()
        self.registry=SimpleNamespace(async_get={r.entity_id:r for r in self.fixture.rows}.get)
        self.hass=SimpleNamespace()
        self.hass.component=SimpleNamespace(get_entity=lambda entity:self.loaded if entity==self.fixture.timer.entity_id else None)
        self.loaded=self.Timer();self.loaded.hass=self.hass;self.loaded.entity_id=self.fixture.timer.entity_id
        self.loaded.unique_id=self.fixture.timer.unique_id;self.loaded.registry_entry=self.fixture.timer
        self.loaded.available=True;self.loaded.state='idle'
        data=self.TimerData();data.component=self.hass.component;self.hass.data={self.data_key:data}
        self.hass.states=SimpleNamespace(get=self._state)
        self.user=SimpleNamespace(is_active=True,system_generated=False,permissions=SimpleNamespace(check_entity=self._read))
        self.namespace={'__name__':package+'.native','__package__':package,'CORE_VERSION':'2026.12.2','POLICY_READ':'read',
            'ar':SimpleNamespace(async_get=lambda hass:SimpleNamespace(areas={a.id:a for a in self.fixture.areas})),
            'lr':SimpleNamespace(async_get=lambda hass:SimpleNamespace(async_get_label=lambda tag:tag in {'habitus_zone','w','x','generic'}))}
        exec(compile(ast.Module(body=[definition],type_ignores=[]),'<actual-native-function>','exec'),self.namespace)

    def _state(self,entity):
        self.fixture.state_calls.append(entity)
        return self.fixture.states.get(entity)

    def _read(self,entity,policy):
        self.assertEqual(policy,'read')
        return entity in self.fixture.allowed

    def result(self,**kwargs):
        return self.namespace['native_passive_timer_helpers'](self.hass,self.registry,self.fixture.rows,self.fixture.anchor.entity_id,self.user,**kwargs)

    def test_exact_loaded_timer_identity_both_pinned_versions_only(self):
        for version in ('2026.12.2','2026.12.3'):
            self.namespace['CORE_VERSION']=version
            self.assertEqual(self.result()['items'][0]['entity'],'timer.good')
        self.namespace['CORE_VERSION']='2026.12.4'
        self.assertIsNone(self.result())

    def test_mismatch_and_unavailable_runtime_withheld(self):
        for attr,value in [('hass',object()),('entity_id','timer.foreign'),('unique_id','wrong'),('registry_entry',object()),('available',False),('state','active')]:
            before=getattr(self.loaded,attr);setattr(self.loaded,attr,value)
            try:self.assertEqual(self.result()['items'],[],attr)
            finally:setattr(self.loaded,attr,before)
        exact=self.loaded
        self.loaded=type('DifferentTimer',(self.Timer,),{})()
        self.loaded.__dict__.update(exact.__dict__)
        self.assertEqual(self.result()['items'],[])
        self.loaded=exact;self.hass.data[self.data_key].component=object()
        self.assertIsNone(self.result())

    def test_read_only_acl_before_state_and_active_user(self):
        self.fixture.allowed.remove('timer.good')
        self.assertEqual(self.result()['items'],[]);self.assertEqual(self.fixture.state_calls,[])
        self.fixture.allowed.add('timer.good')
        self.user.system_generated=True;self.assertIsNone(self.result())
        self.user.system_generated=False;self.user.is_active=False;self.assertIsNone(self.result())
        self.assertEqual(self.fixture.state_calls,[])

    def test_captured_current_timer_sample_reuses_validator_without_state_lookup(self):
        self.loaded.state='active';sample=self.fixture.states['timer.good'];sample.state='active'
        captured={'timer.good':sample};identities={}
        self.assertEqual(self.result(captured_states=captured,identities_out=identities)['items'][0]['state'],'active')
        self.assertEqual(self.fixture.state_calls,[])
        live_identity=identities['items'][0]
        self.assertEqual(live_identity['registry_id'],self.fixture.timer.id)
        self.assertEqual(live_identity['owner_registry_id'],self.fixture.anchor.id)
        self.fixture.timer.labels.add('x');invalid={}
        self.assertEqual(self.result(captured_states=captured,identities_out=invalid)['items'],[])
        self.assertEqual(invalid['items'],[]);self.assertEqual(self.fixture.state_calls,[])
        self.fixture.timer.labels.remove('x');self.loaded.registry_entry=object();invalid={}
        self.assertEqual(self.result(captured_states=captured,identities_out=invalid)['items'],[])
        self.assertEqual(invalid['items'],[]);self.assertEqual(self.fixture.state_calls,[])
        self.loaded.registry_entry=self.fixture.timer;missing={}
        self.assertEqual(self.result(captured_states={},identities_out=missing)['items'],[])
        self.assertEqual(missing['items'],[]);self.assertEqual(self.fixture.state_calls,[])

    def test_existing_timer_settings_reuses_actual_stock_projector_only_when_requested(self):
        import ast
        workspace=next(node for node in ast.walk(self.tree) if isinstance(node,ast.AsyncFunctionDef) and node.name=='workspace')
        hook=next(node for node in ast.walk(workspace) if isinstance(node,ast.If) and ast.unparse(node.test)=="msg.get('include_device_scope') or existing_timers")
        self.registry.entities={row.entity_id:row for row in self.fixture.rows}
        actual=compile(ast.Module(body=[hook],type_ignores=[]),'<actual-existing-timer-settings-hook>','exec')
        for offered,expected in ((False,False),(True,True)):
            listing={};self.fixture.state_calls.clear()
            ns={**self.namespace,'msg':{},'existing_timers':offered,'registry':self.registry,'hass':self.hass,
                'anchor':self.fixture.anchor.entity_id,'latest':self.user,'listing':listing}
            exec(actual,ns)
            self.assertEqual('existing_timer_observation' in listing,expected)
            if offered:
                self.assertEqual(listing['existing_timer_observation']['items'],[{'entity':self.fixture.timer.entity_id,'name':self.fixture.timer.name,'state':'idle'}])
                self.assertEqual(listing['existing_timer_identities']['items'][0]['entity'],self.fixture.timer.entity_id)
            else:self.assertEqual(self.fixture.state_calls,[])
        self.loaded.available=False;listing={}
        ns={**self.namespace,'msg':{},'existing_timers':True,'registry':self.registry,'hass':self.hass,
            'anchor':self.fixture.anchor.entity_id,'latest':self.user,'listing':listing};exec(actual,ns)
        self.assertEqual(listing['existing_timer_observation']['items'],[])

    def test_existing_timer_settings_closed_request_modes(self):
        import ast,asyncio
        workspace=next(node for node in ast.walk(self.tree) if isinstance(node,ast.AsyncFunctionDef) and node.name=='workspace')
        start=next(i for i,node in enumerate(workspace.body) if isinstance(node,ast.Assign) and ast.unparse(node.targets[0])=='existing_timers')
        stmts=workspace.body[start:start+3]
        ns={};wrapper=ast.parse('async def validate(msg,connection):\n    return True')
        wrapper.body[0].body=stmts+wrapper.body[0].body;ast.fix_missing_locations(wrapper);exec(compile(wrapper,'<actual-settings-request-guard>','exec'),ns)
        base={'id':1,'type':'pilotsuite_single_action/workspace','anchor':self.fixture.anchor.entity_id,'include_existing_timers':True}
        for changes,ok in (({},True),({'include_rule_parameters':True,'include_zone_membership_review':True},True),
                ({'include_existing_timers':False},False),({'anchor':None},False),
                ({'include_device_scope':True},False),({'include_history_sources':True},False),
                ({'include_rule_parameters':True},False),({'include_rule_parameters':False,'include_zone_membership_review':True},False)):
            errors=[];connection=SimpleNamespace(send_error=lambda *args:errors.append(args))
            result=asyncio.run(ns['validate']({**base,**changes},connection))
            self.assertEqual(result is True,ok)
            self.assertEqual(bool(errors),not ok)

    def test_workspace_hook_only_existing_selected_device_scope_and_no_generic_members(self):
        import ast
        workspace=next(node for node in ast.walk(self.tree) if isinstance(node,ast.AsyncFunctionDef) and node.name=='workspace')
        calls=[node for node in ast.walk(workspace) if isinstance(node,ast.Call) and isinstance(node.func,ast.Name) and node.func.id=='native_passive_timer_helpers']
        self.assertEqual(len(calls),1)
        parents={child:parent for parent in ast.walk(workspace) for child in ast.iter_child_nodes(parent)}
        current=calls[0];guards=[]
        while current in parents:
            current=parents[current]
            if isinstance(current,ast.If):guards.append(ast.unparse(current.test))
        self.assertIn("msg.get('include_device_scope') or existing_timers",guards);self.assertIn('anchor',guards)
        assignments=[ast.unparse(node.targets[0]) for node in ast.walk(workspace) if isinstance(node,ast.Assign) and 'passive_original_timers' in ast.unparse(node.targets[0])]
        self.assertEqual(assignments,["listing['device_scope']['passive_original_timers']"])
        self.assertTrue(any('passive_timer_identities' in ast.unparse(node.targets[0]) for node in ast.walk(workspace) if isinstance(node,ast.Assign)))

class DirectHelperOriginalIdentityTests(unittest.TestCase):
    def setUp(self):
        self.project=run_path(str(Path(__file__).resolve().parents[2] /
            'custom_components/pilotsuite_single_action/brain_device_scope.py'))['project_direct_helper_original_identities']
        self.anchor='binary_sensor.work';self.boolean='input_boolean.ready';self.number='input_number.limit'
        self.registry='a'*32;self.other='b'*32;self.owner='d'*32
        self.members=[{'entity':self.boolean},{'entity':self.number}]
        self.membership={'truncated':False,'items':[{'entity':entity,'relation':'assignment','label_ids':['work']} for entity in (self.boolean,self.number)]}
        self.claims=[(self.boolean,self.registry),(self.number,self.other)]

    def get(self,members=None,membership=None,claims=None):
        return self.project(self.anchor,self.owner,self.members if members is None else members,
                            self.membership if membership is None else membership,self.claims if claims is None else claims)

    def test_exact_admitted_read_identity_and_same_id_tag_replacement(self):
        expected={'schema':'pilotsuite/helper-original-identities/1','anchor':self.anchor,'owner_registry_id':self.owner,
                  'items':[{'entity':self.boolean,'registry_id':self.registry,'label_id':'work'},
                           {'entity':self.number,'registry_id':self.other,'label_id':'work'}]}
        self.assertEqual(self.get(),expected)
        replaced=self.get(claims=[(self.boolean,'c'*32),(self.number,self.other)])
        self.assertNotEqual(replaced,expected)
        self.assertNotEqual(self.project(self.anchor,'e'*32,self.members,self.membership,self.claims),expected)
        self.assertEqual(replaced['items'][0]['registry_id'],'c'*32)
        self.assertEqual(self.get(claims=[self.claims[1]])['items'],expected['items'][1:])  # read ACL/current inventory denied first

    def test_missing_shared_generic_manual_or_ambiguous_never_emitted(self):
        self.assertFalse(self.get(membership={'truncated':True,'items':self.membership['items']})['items'])
        self.assertFalse(self.get(membership={'truncated':False,'items':[]})['items'])
        self.assertFalse(self.get(members=[])['items'])
        self.assertFalse(self.get(claims=[])['items'])
        self.assertFalse(self.get(claims=[(self.boolean,self.registry),(self.number,self.registry)])['items'])
        self.assertFalse(self.get(claims=[(self.boolean,self.owner)])['items'])
        self.assertFalse(self.get(claims=[(self.boolean,self.registry),(self.boolean,self.registry)])['items'])
        shared={'truncated':False,'items':[{'entity':self.boolean,'label_ids':['work'],'relation':'shared_assignment'}]}
        self.assertFalse(self.get(membership=shared)['items'])
        for entity in ('timer.ready','sensor.ready','input_text.ready'):
            self.assertFalse(self.get(members=[{'entity':entity}],membership={'truncated':False,'items':[{'entity':entity,'relation':'assignment','label_ids':['work']}]},claims=[(entity,self.registry)])['items'])
        for bad in ('', 'bad', None, 'A'*32):
            self.assertFalse(self.get(claims=[(self.boolean,bad)])['items'])

    def test_production_claims_come_from_same_admitted_inventory_and_both_listing_reads(self):
        source=(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py').read_text()
        # This is a source contract assertion; actual HA runtime is separate.
        self.assertIn("MANUAL_LIGHTING_LABEL not in row.labels",source)
        self.assertIn("result[0].registry_id==row.id and result[1].entity_id==row.entity_id",source)
        self.assertIn("helper_claims.append((row.entity_id,row.id))",source)
        self.assertIn("project_direct_helper_original_identities(anchor,getattr(registry.async_get(anchor),'id',None),members,direct_membership,helper_claims)",source)
        self.assertIn("fresh!=listing",source)
        self.assertGreaterEqual(source.count("'include_helper_identities':True"),2)


class GatewayScopeTests(unittest.TestCase):
    """Each call gets just the selected zone's existing actor-filtered IDs."""
    def setUp(self):
        self.rows, self.devices = {}, {}
        for i, key in enumerate(('a', 'b', 'bridge', 'hub', 'other'), 1):
            self.add(key, i)
        self.devices[self.id_for('a')].via_device_id = self.id_for('bridge')
        for key in ('bridge', 'b'):
            self.devices[self.id_for(key)].via_device_id = self.id_for('hub')

    def add(self, key, i):
        e, d = 'sensor.' + key, f'{i:032x}'
        self.rows[e] = SimpleNamespace(entity_id=e, id=f'{1000+i:032x}', device_id=d,
                                       disabled=False, hidden_by=None)
        self.devices[d] = SimpleNamespace(id=d, name=key, disabled_by=None, via_device_id=None,
                                          parent_device_id='5'.zfill(32))

    def id_for(self, key):
        return self.rows['sensor.' + key].device_id

    def links(self, *keys):
        ids = sorted({'sensor.' + key for key in keys})
        reads, lookups = [], []
        def lookup(key):
            reads.append(key)
            return self.rows[key]
        def hardware(d):
            lookups.append(d)
            return self.devices.get(d)
        answer = project(ids, lookup, hardware)
        self.assertEqual(reads, ids)
        self.assertEqual(lookups, [self.rows[e].device_id for e in ids
                                   if not self.rows[e].disabled and not self.rows[e].hidden_by])
        for row in answer['devices']:
            self.assertLessEqual(row.keys(), {'id', 'name', 'entities', 'via_device_id'})
        return {r['id']:r['via_device_id'] for r in answer['devices'] if 'via_device_id' in r}

    def test_two_zones_nested_shared_direct_only_no_parent_or_foreign_lookup(self):
        a, b, relay, hub = map(self.id_for, ('a', 'b', 'bridge', 'hub'))
        self.assertEqual(self.links('a','bridge','hub','other'), {a:relay, relay:hub})
        self.assertEqual(self.links('b','hub','other'), {b:hub})
        self.assertEqual(self.links('a','hub','other'), {})  # no transitive shortcut
        self.assertEqual(self.links('b','other'), {})  # another actor cannot read hub
        self.assertEqual(self.links('hub','other'), {})  # and vice versa
        self.assertEqual(self.links('b','hub'), {b:hub})

    def test_missing_disabled_ambiguous_self_and_cycle_are_not_evidence(self):
        for key in ('b','hub'):
            for field, value in (('hidden_by','user'),('disabled',True),('id','bad')):
                with self.subTest(key=key,field=field):
                    row = self.rows['sensor.' + key]
                    previous = getattr(row,field)
                    setattr(row,field,value)
                    self.assertEqual(self.links('b','hub'), {})
                    setattr(row,field,previous)
            d = self.id_for(key)
            device = self.devices.pop(d)
            self.assertEqual(self.links('b','hub'), {})
            self.devices[d] = device
            for field, value in (('disabled_by','user'),('id',self.id_for('other')),('entry_type','service')):
                previous = getattr(device,field,None)
                setattr(device,field,value)
                self.assertEqual(self.links('b','hub'), {})
                setattr(device,field,previous)
        b, hub = map(self.id_for, ('b','hub'))
        self.rows['sensor.hub'].id = self.rows['sensor.b'].id
        self.assertEqual(self.links('b','hub'), {})
        self.rows['sensor.hub'].id = 'f'*32
        for target in (None, b, 'bad', [hub], hub.upper()+' '):
            self.devices[b].via_device_id = target
            self.assertEqual(self.links('b','hub'), {})
        self.devices[b].via_device_id = hub
        for target in (hub,b,self.id_for('a')):
            self.devices[hub].via_device_id = target
            self.assertEqual(self.links('a','bridge','hub','b'), {})

    def test_only_endpoints_within_sorted_brain_bounds(self):
        keys = ['b','hub']
        for i in range(126):
            key = f'c{i:03}'
            self.add(key, i+10)
            keys.append(key)
        self.assertEqual(self.links(*keys), {self.id_for('b'):self.id_for('hub')})
        self.add('first', 200)
        self.assertEqual(self.links('first', *keys), {})
        for key in keys[2:] + ['first','other']:
            self.rows['sensor.' + key].device_id = self.id_for('hub')
        self.assertEqual(self.links(*keys,'first','other'), {})

    def test_workspace_uses_latest_read_acl_for_both_endpoints(self):
        from textwrap import dedent
        root = Path(__file__).resolve().parents[2] / 'custom_components/pilotsuite_single_action'
        source = (root / 'native.py').read_text()
        start = source.index("                surface=[item for key in ('members','vacuums','thermostats','scenes','covers')")
        body = dedent(source[start:source.index("                listing['device_scope']['cameras']=", start)])
        for allowed in ({'sensor.b','sensor.hub'}, {'sensor.b'}, {'sensor.hub'}, set()):
            lookups = []
            listing = dict(members=[], vacuums=[], thermostats=[], scenes=[], covers=[],
                           sensors={'items':[{'entity':'sensor.b'},{'entity':'sensor.hub'}]})
            acl = SimpleNamespace(check_entity=lambda e,policy: policy == 'read' and e in allowed)
            adapter = SimpleNamespace(async_get=lambda _:SimpleNamespace(
                async_get=lambda d:lookups.append(d) or self.devices[d], async_get_area=None, async_get_label=None))
            exec(body, dict(run_path(str(root / 'brain_device_scope.py')), listing=listing, latest=SimpleNamespace(
                is_admin=False, permissions=acl), registry=SimpleNamespace(async_get=self.rows.get), registry_rows=[],
                hass=None, dr=adapter, ar=adapter, lr=adapter, anchor='binary_sensor.zone_b', POLICY_READ='read'))
            self.assertEqual(lookups, [self.rows[e].device_id for e in sorted(allowed)])
            hops = [r['via_device_id'] for r in listing['device_scope']['devices'] if 'via_device_id' in r]
            self.assertEqual(hops, [self.id_for('hub')] if len(allowed)==2 else [])

    def test_duplicate_device_facts_and_total_bound_do_not_grant_a_hop(self):
        hub, b = self.id_for('hub'), self.id_for('b')
        self.rows['sensor.other'].device_id = b
        repeated = SimpleNamespace(id=b, name='b', via_device_id=None, disabled_by=None)
        answers = iter((self.devices[b], self.devices[hub], repeated))
        rows = project(['sensor.b','sensor.hub','sensor.other'], self.rows.get, lambda _:next(answers))
        self.assertFalse(any('via_device_id' in r for r in rows['devices']))
        for i in range(767):
            self.add(f'z{i}', i+50)
        keys = ['b','hub'] + [f'z{i}' for i in range(767)]
        self.assertEqual(self.links(*keys[:-1]), {b:hub})
        self.assertEqual(self.links(*keys), {})
