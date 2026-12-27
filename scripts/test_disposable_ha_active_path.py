"""Real HA Core and inert fixture only; no Supervisor or device effects."""
import asyncio, json, re, shutil, socket, sys, tempfile
from datetime import timedelta
from itertools import count
from unittest.mock import patch
from aiohttp import ClientSession
from homeassistant.auth.const import GROUP_ID_ADMIN, GROUP_ID_USER
from homeassistant.helpers import area_registry, entity_registry, label_registry
from homeassistant.components.network import network
from runpy import run_path
from pathlib import Path
from homeassistant.util.dt import utcnow
from homeassistant.helpers.entity_component import DATA_INSTANCES
proof_module=run_path(str(Path(__file__).resolve().parents[1] / "custom_components/pilotsuite_single_action/brain_provenance.py"))
from homeassistant import loader
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.const import __version__
from homeassistant.core import HomeAssistant, Context
from homeassistant.components.light import LightEntity, DATA_COMPONENT, ColorMode
from homeassistant.components.switch import SwitchEntity, DATA_COMPONENT as SWITCH_COMPONENT
from homeassistant.components.trace.util import async_get_trace, async_list_traces

class InertLight(LightEntity):
    _attr_name='Chain fixture'
    _attr_unique_id='chain_fixture_only'
    _attr_is_on=False
    _attr_supported_color_modes={ColorMode.ONOFF}
    _attr_color_mode=ColorMode.ONOFF
    async def async_turn_on(self,**kwargs):
        self._attr_is_on=True
        self.async_write_ha_state()
    async def async_turn_off(self,**kwargs):
        self._attr_is_on=False
        self.async_write_ha_state()

class InertSwitch(SwitchEntity):
    _attr_name='Chain fixture'
    _attr_unique_id='chain_fixture_only'
    _attr_is_on=False
    async def async_turn_on(self,**kwargs):
        self._attr_is_on=True
        self.async_write_ha_state()
    async def async_turn_off(self,**kwargs):
        self._attr_is_on=False
        self.async_write_ha_state()

class DepartureOutlet(InertSwitch):
    """Actual loaded inert original outlet, no service invocation in review."""
    def __init__(self,name,on=False):
        from homeassistant.components.switch import SwitchDeviceClass
        self._attr_name=name
        self._attr_unique_id=name.lower().replace(" ","_")+"_only"
        self._attr_device_class=SwitchDeviceClass.OUTLET
        self._attr_is_on=on


class AltInertLight(InertLight):
    _attr_name='Alternate fixture'
    _attr_unique_id='alternate_fixture_only'
    async def async_turn_off(self,**kwargs):
        # Only the staged disposable after-check denial fixture toggles these.
        if getattr(self,'aftercheck_delay',False):
            self.aftercheck_delay=False
            await asyncio.sleep(2.2)
        if getattr(self,'aftercheck_wrong_context',False):
            self.aftercheck_wrong_context=False
            self.async_set_context(Context())
        await super().async_turn_off(**kwargs)


class UndoFixtureLight(InertLight):
    def __init__(self,index):
      self._attr_name=f'Undo fixture {index}'
      self._attr_unique_id=f'undo_fixture_{index}_only'


async def run_mixed_scene_dry(hass,temp,comp,light,admin,token,url,labels,tag,area,reg):
    from custom_components.pilotsuite_single_action.scene_scope import native_scene,mixed_scene_dry
    from test_native_workspace_install_core import assert_disposable_modules
    from homeassistant.components.homeassistant.scene import DATA_PLATFORM
    from homeassistant.core import State
    assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.scene_scope')
    anchor='binary_sensor.anchor';scene='scene.mixed_fixture';normal='scene.ordinary_fixture';switch='switch.chain_fixture'
    control=labels.async_create('PilotSuite Control').label_id;scene_label=labels.async_create('PilotSuite Zone Scene').label_id
    before={entity:reg.async_get(entity) for entity in (scene,normal,switch)}
    live_before=hass.states.get(switch)
    scene_obj=hass.data[DATA_PLATFORM].entities[scene];target_before=scene_obj.scene_config.states[switch]
    reader=None;unsubscribe=None
    try:
      for entity in (scene,normal):reg.async_update_entity(entity,area_id=area.id,labels={tag,control,scene_label})
      reg.async_update_entity(switch,area_id=area.id,labels={tag})
      await hass.async_block_till_done()
      events=[]
      unsubscribe=hass.bus.async_listen('call_service',lambda event:events.append(event.data))
      async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as sock:
        await sock.receive_json();await sock.send_json({'type':'auth','access_token':token});assert (await sock.receive_json())['type']=='auth_ok'
        sequence=count(1)
        async def ask(command,ok=True,**extra):
          await sock.send_json({'id':next(sequence),'type':comp+'/'+command,'anchor':anchor,**extra})
          reply=await sock.receive_json();assert reply.get('success') is ok,reply
          return reply.get('result')
        data=await ask('workspace');assert len(data.get('dry_scenes',[]))==1,data
        mixed=data['dry_scenes'][0];assert mixed['entity']==scene and mixed['dry_only'] and not any(r['entity']==scene for r in data['scenes'])
        args={'entity':scene,'revision':mixed['revision']};got=await ask('scene_difference',**args,mixed_dry_only=True)
        assert got['dry_only'] and set(got)=={'entity','revision','dry_only','rows'}
        assert {r['entity']:r['status'] for r in got['rows']}=={light:'unchanged',switch:'changed'},got
        await ask('scene_difference',False,**args)
        await ask('scene_preview',False,**args)
        await ask('scene_existing',False,**args,view='fixture_local_zone',execute=True)
        await ask('scene_difference',False,**args,mixed_dry_only=True,include_overlap_review=True)
        await ask('scene_difference',False,**args,mixed_dry_only=True,include_scene_aftercheck=True)
        foreign_id=next(sequence)
        await sock.send_json({'id':foreign_id,'type':comp+'/scene_difference','anchor':'binary_sensor.foreign',**args,'mixed_dry_only':True})
        assert (await sock.receive_json()).get('success') is False
        obj=hass.data[DATA_PLATFORM].entities[scene];target=obj.scene_config.states[switch]
        obj.scene_config.states[switch]=State(switch,'off',{})
        await ask('scene_difference',False,**args,mixed_dry_only=True)
        obj.scene_config.states[switch]=target
        live=hass.states.get(switch);hass.states.async_set(switch,'unavailable',{})
        got=await ask('scene_difference',**args,mixed_dry_only=True)
        assert next(r for r in got['rows'] if r['entity']==switch)['current'] is None
        hass.states.async_set(switch,live.state,live.attributes)
        reg.async_update_entity(switch,labels=set())
        await ask('scene_difference',False,**args,mixed_dry_only=True)
        reg.async_update_entity(switch,labels={tag})
        hass.states.async_set(switch,'off',{'entity_id':['switch.unrelated']})
        await ask('scene_difference',False,**args,mixed_dry_only=True)
        hass.states.async_set(switch,live.state,live.attributes)
        normal_binding=native_scene(hass,anchor,normal,admin)[0]
        ordinary=await ask('scene_difference',entity=normal,revision=normal_binding.revision)
        assert ordinary['entity']==normal and 'dry_only' not in ordinary
        from homeassistant.auth.const import GROUP_ID_READ_ONLY
        reader=await hass.auth.async_create_user('Scoped dry reader',group_ids=[GROUP_ID_READ_ONLY])
        from homeassistant.auth.permissions.const import POLICY_READ,POLICY_CONTROL
        assert reader.permissions.check_entity(switch,POLICY_READ) and not reader.permissions.check_entity(switch,POLICY_CONTROL)
        refresh=await hass.auth.async_create_refresh_token(reader,client_id=url+'/')
        async with web.ws_connect(url+'/api/websocket') as read_sock:
          await read_sock.receive_json();await read_sock.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
          assert (await read_sock.receive_json())['type']=='auth_ok'
          await read_sock.send_json({'id':1,'type':comp+'/scene_difference','anchor':anchor,**args,'mixed_dry_only':True})
          assert (await read_sock.receive_json()).get('success') is True
          await read_sock.send_json({'id':2,'type':comp+'/scene_preview','anchor':anchor,**args})
          assert (await read_sock.receive_json()).get('success') is False
        from unittest.mock import patch
        original=type(admin.permissions).check_entity
        with patch.object(type(admin.permissions),'check_entity',lambda self,entity,access:False if entity==switch else original(self,entity,access)):
          await ask('scene_difference',False,**args,mixed_dry_only=True)
        assert hass.states.get(light).state==hass.states.get(switch).state=='off'
        assert not events,events
    finally:
      if unsubscribe:unsubscribe()
      scene_obj.scene_config.states[switch]=target_before
      hass.states.async_set(switch,live_before.state,live_before.attributes,context=live_before.context)
      for entity,prior in before.items():
        reg.async_update_entity(entity,area_id=prior.area_id,labels=prior.labels)
      if reader is not None:await hass.auth.async_remove_user(reader)
      labels.async_delete(scene_label);labels.async_delete(control)
      await hass.async_block_till_done()
      assert scene_obj.scene_config.states[switch] is target_before
      current=hass.states.get(switch)
      assert (current.state,current.attributes)==(live_before.state,live_before.attributes)
      assert all((reg.async_get(entity).area_id,reg.async_get(entity).labels)==(prior.area_id,prior.labels) for entity,prior in before.items())
      assert labels.async_get_label(scene_label) is None and labels.async_get_label(control) is None
    print('PASS genuine mixed dry-only scene comparison, static exact revision, denied/unknown/group/scope and light path, zero services; own fixture restored',flush=True)


async def run_departure_coverage(hass,temp,comp,light,admin,token,url,labels,tag,area,reg):
    """Genuine pinned HA static scene/selected exact originals, no services."""
    from homeassistant.auth.const import GROUP_ID_READ_ONLY
    from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
    from homeassistant.components.homeassistant.scene import DATA_PLATFORM, HomeAssistantScene
    from homeassistant.core import State
    from homeassistant.helpers.entity_registry import RegistryEntryHider
    from custom_components.pilotsuite_single_action.scene_scope import native_scene, mixed_scene_dry
    from custom_components.pilotsuite_single_action.parameters import native_component
    from custom_components.pilotsuite_single_action import native_departure_coverage as coverage_adapter
    from test_native_workspace_install_core import assert_disposable_modules
    assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.scene_scope','.native_departure_coverage')
    anchor='binary_sensor.anchor'
    normal='scene.departure_normal_fixture';mixed='scene.departure_mixed_fixture'
    mixed_on=None
    if '--departure-coverage-app-mixed-target-negative' in sys.argv:
      mixed_on=reg.async_get_entity_id('scene','homeassistant','departure_mixed_on_fixture')
      assert mixed_on and reg.async_get(mixed_on).unique_id=='departure_mixed_on_fixture'
    target='switch.departure_target';active='switch.departure_charger';exempt='switch.departure_exempt'
    unknown='switch.departure_unknown';foreign='switch.departure_foreign';outside_off='light.alternate_fixture'
    assert 'recorder' not in hass.config.components, 'no Recorder setup for departure choice/coverage'
    control=labels.async_create('PilotSuite Control').label_id;scene_label=labels.async_create('PilotSuite Zone Scene').label_id
    foreign_tag=labels.async_create('Fixture foreign zone').label_id
    foreign_area=area_registry.async_get(hass).async_create('Fixture foreign area',labels={foreign_tag})
    foreign_anchor=reg.async_get_or_create('binary_sensor','proof_test','departure_foreign_anchor',
                                          suggested_object_id='departure_foreign_anchor')
    top=labels.async_get_label('habitus_zone').label_id
    reg.async_update_entity(foreign_anchor.entity_id,area_id=foreign_area.id,labels={top,foreign_tag})
    hass.states.async_set(foreign_anchor.entity_id,'off',{'device_class':'occupancy'})
    for entity in (normal,mixed,*([mixed_on] if mixed_on else [])):reg.async_update_entity(entity,area_id=area.id,labels={tag,control,scene_label})
    for entity in (target,active,exempt,unknown,outside_off):reg.async_update_entity(entity,area_id=area.id,labels={tag})
    reg.async_update_entity(foreign,area_id=foreign_area.id,labels={foreign_tag})
    await hass.async_block_till_done()
    for scene,expected in ((normal,{light}),(mixed,{light,target})):
      obj=hass.data[DATA_PLATFORM].entities[scene];row=reg.async_get(scene);sample=hass.states.get(scene)
      assert type(obj) is HomeAssistantScene and obj.hass is hass and obj.entity_id==scene
      assert obj.from_service is False and row.unique_id==obj.unique_id==sample.attributes['id']
      assert set(obj.scene_config.states)==set(sample.attributes['entity_id'])==expected
      assert all(s.state=='off' and s.entity_id==key for key,s in obj.scene_config.states.items())
    if mixed_on:
      obj=hass.data[DATA_PLATFORM].entities[mixed_on];row=reg.async_get(mixed_on);sample=hass.states.get(mixed_on)
      assert type(obj) is HomeAssistantScene and obj.hass is hass and obj.entity_id==mixed_on
      assert obj.from_service is False and row.unique_id==obj.unique_id==sample.attributes['id']=='departure_mixed_on_fixture'
      assert set(obj.scene_config.states)==set(sample.attributes['entity_id'])=={light,target}
      assert {key:s.state for key,s in obj.scene_config.states.items()}=={light:'off',target:'on'}
    originals={}
    for entity in (light,target,active,exempt,unknown,foreign,outside_off):
      row=reg.async_get(entity);obj=native_component(hass,row.domain).get_entity(entity);sample=hass.states.get(entity)
      assert obj.hass is hass and obj.entity_id==entity and obj.unique_id==row.unique_id and obj.registry_entry is row
      assert sample.entity_id==entity and row.area_id==(foreign_area.id if entity==foreign else area.id)
      if entity.startswith('switch.'):assert sample.attributes.get('device_class')=='outlet',sample
      originals[entity]=(row,obj,sample)
    assert hass.states.get(light).state==hass.states.get(target).state==hass.states.get(outside_off).state=='off'
    assert hass.states.get(active).state==hass.states.get(exempt).state=='on'
    events=[];unsubscribe=hass.bus.async_listen('call_service',lambda event:events.append(event.data))
    reader=None
    if '--departure-coverage-browser' in sys.argv:
      try:
        from secrets import token_urlsafe
        from homeassistant.components.http.config import async_get_and_load_store
        http_store=await async_get_and_load_store(hass)
        if http_store.pending is not None:await http_store.async_promote_pending()
        provider=next(item for item in hass.auth.auth_providers if item.type=='homeassistant')
        username='fixture-native-admin';password=token_urlsafe(24)
        await provider.async_add_auth(username,password)
        credential=await provider.async_get_or_create_credentials({'username':username})
        await hass.auth.async_link_user(admin,credential)
        if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
        if '--departure-coverage-app-browser' in sys.argv:
          from homeassistant.components import frontend
          frontend.async_register_built_in_panel(hass,'app',frontend_url_path='fixture_pilot_app',
              sidebar_title='Fixture PilotSuite App',sidebar_icon='mdi:brain',require_admin=True,
              config={'addon':'fixture_pilot_app'},update=True)
        print('PILOTSUITE_PROTOCOL:'+json.dumps({'port':int(url.rsplit(':',1)[1]),'username':username,'password':password,
            'version':__version__,'anchor':anchor,'foreign_anchor':foreign_anchor.entity_id,'normal':normal,'mixed':mixed,
            'normal_revision':native_scene(hass,anchor,normal,admin)[0].revision,
            'mixed_revision':mixed_scene_dry(hass,anchor,mixed,admin)[0]['revision'],
            **({'mixed_on':mixed_on,'mixed_on_revision':mixed_scene_dry(hass,anchor,mixed_on,admin)[0]['revision']} if mixed_on else {}),
            'light':light,'target':target,'active':active,'exempt':exempt,'unknown':unknown,'outside_off':outside_off,
            'tag':tag,'owner_registry_id':reg.async_get(anchor).id,
            'registry_ids':{entity:row.id for entity,(row,obj,sample) in originals.items()}}),flush=True)
        while line:=await hass.async_add_executor_job(sys.stdin.readline):
          op=json.loads(line).get('op')
          if op=='unknown':
            obj=originals[unknown][1];obj._attr_available=False;obj.async_write_ha_state()
          elif op in ('state_off','restore'):
            obj=originals[active][1];obj._attr_is_on=op=='restore';obj.async_write_ha_state()
            if op=='restore':reg.async_update_entity(active,area_id=area.id,labels={tag})
          elif op=='registry_revoke':reg.async_update_entity(active,labels=set())
          elif op=='session_revoke':
            for refresh in list(admin.refresh_tokens.values()):hass.auth.async_remove_refresh_token(refresh)
          elif op!='audit':raise ValueError('unsupported departure UI fixture operation')
          await hass.async_block_till_done()
          print('PILOTSUITE_ACK:'+json.dumps({'op':op,'service_calls':len(events),'recorder':'recorder' in hass.config.components,
              'active_state':hass.states.get(active).state,'unknown_state':hass.states.get(unknown).state,
              'active_labels':sorted(reg.async_get(active).labels)}),flush=True)
      finally:
        unsubscribe()
      return
    async def authenticated(web,auth):
      sock=await web.ws_connect(url+'/api/websocket')
      await sock.receive_json();await sock.send_json({'type':'auth','access_token':auth})
      assert (await sock.receive_json())['type']=='auth_ok'
      return sock
    sequence=count(1)
    async def ask(sock,scene,revision,ok=True,anchor_id=anchor,mixed_mode=False,**extra):
      request={'id':next(sequence),'type':comp+'/scene_difference','anchor':anchor_id,
          'entity':scene,'revision':revision,**({'mixed_dry_only':True} if mixed_mode else {}),**extra}
      await sock.send_json(request);reply=await sock.receive_json()
      assert reply.get('success') is ok,{'request_type':request['type'],'scene':scene,'reply':reply}
      if not ok:
        assert 'result' not in reply
        return None
      return reply['result']
    def selection(choices,roles):
      sidecar=choices['departure_choices'];proofs={row['entity']:row['proof'] for row in sidecar['choices']}
      return {'scene_proof':sidecar['scene_proof'],'selected':[
          {'entity':entity,'proof':proofs[entity],'role':role} for entity,role in roles.items()]}
    try:
      normal_revision=native_scene(hass,anchor,normal,admin)[0].revision
      mixed_revision=mixed_scene_dry(hass,anchor,mixed,admin)[0]['revision']
      assert normal_revision!=mixed_revision
      async with ClientSession() as web:
        sock=await authenticated(web,token)
        async with sock:
          # Ordinary routes remain unchanged. Candidate discovery is a
          # deliberate explicit read, not an extension of these normal reads.
          baseline=await ask(sock,normal,normal_revision)
          assert set(baseline)=={'entity','revision','rows'}
          baseline=await ask(sock,mixed,mixed_revision,mixed_mode=True)
          assert set(baseline)=={'entity','revision','dry_only','rows'}
          assert all(row['status']=='unchanged' for row in baseline['rows'])
          candidates=[light,target,active,exempt,unknown,foreign,outside_off]
          choices=await ask(sock,normal,normal_revision,departure_choices={'candidates':candidates})
          assert set(choices)=={'entity','revision','departure_choices'}
          sidecar=choices['departure_choices'];assert set(sidecar)=={'schema','scene_proof','expires_in_seconds','choices'}
          assert sidecar['schema']=='pilotsuite/departure-choices/1' and sidecar['expires_in_seconds']==120
          assert {row['entity'] for row in sidecar['choices']}==set(candidates)-{foreign}
          assert all(set(row)=={'entity','proof'} and len(row['proof'])==64 for row in sidecar['choices'])
          assert foreign not in json.dumps(choices) and all(originals[e][0].unique_id not in json.dumps(choices) for e in candidates)
          assert all('current_state' not in row and 'name' not in row for row in sidecar['choices'])
          roles={light:'check',active:'check',exempt:'exempt',unknown:'check',outside_off:'check'}
          selected=selection(choices,roles)
          # A genuinely loaded original changes its State after discovery.
          # Its registry/instance identity remains exact, so UNKNOWN is
          # distinct from an off command or a vanished unrelated entity.
          unknown_obj=originals[unknown][1];unknown_obj._attr_available=False;unknown_obj.async_write_ha_state()
          await hass.async_block_till_done()
          assert hass.states.get(unknown).state=='unavailable' and reg.async_get(unknown) is originals[unknown][0]
          answer=await ask(sock,normal,normal_revision,departure_coverage=selected)
          assert set(answer)=={'entity','revision','departure_coverage'}
          rows=answer['departure_coverage']
          assert set(rows)=={'schema','basis','rows'} and rows['schema']=='pilotsuite/departure-coverage/1'
          assert rows['basis']=='explicit_selected_zone_leaves_only'
          assert {r['entity']:(r['status'],r['current_state'],r['scene_target']) for r in rows['rows']}=={
              light:('covered','off','off'),active:('outside-on','on',None),exempt:('exempt','on',None),
              unknown:('unknown',None,None),outside_off:('outside-off','off',None)},rows
          assert target not in json.dumps(answer) and foreign not in json.dumps(answer)
          assert all(set(row)=={'entity','status','current_state','scene_target'} for row in rows['rows'])
          # Session-local proof may support another explicit read before
          # expiry; it is not an actuator grant or one-use action receipt.
          # The live selected original must be recomputed, not replayed.
          active_obj=originals[active][1];active_obj._attr_is_on=False;active_obj.async_write_ha_state()
          await hass.async_block_till_done()
          current=await ask(sock,normal,normal_revision,departure_coverage=selected)
          assert next(row for row in current['departure_coverage']['rows'] if row['entity']==active)['status']=='outside-off'
          active_obj._attr_is_on=True;active_obj.async_write_ha_state();await hass.async_block_till_done()
          # Separate deliberate mixed proof: a static mixed scene may be
          # covered without granting scene execution or implicit device rights.
          mixed_choices=await ask(sock,mixed,mixed_revision,mixed_mode=True,
                departure_choices={'candidates':[active,target,foreign]})
          assert {r['entity'] for r in mixed_choices['departure_choices']['choices']}=={active,target}
          mixed_selected=selection(mixed_choices,{active:'check'})
          mixed_answer=await ask(sock,mixed,mixed_revision,mixed_mode=True,departure_coverage=mixed_selected)
          assert mixed_answer['departure_coverage']['rows']==[
              {'entity':active,'status':'outside-on','current_state':'on','scene_target':None}]
          await ask(sock,mixed,mixed_revision,False,mixed_mode=True,departure_coverage=selected)
          await ask(sock,normal,normal_revision,False,anchor_id=foreign_anchor.entity_id,departure_coverage=selected)
          forged={**selected,'scene_proof':selected['scene_proof'][:-64]+'0'*64}
          await ask(sock,normal,normal_revision,False,departure_coverage=forged)
          forged={**selected,'selected':[dict(selected['selected'][0],proof='0'*64),*selected['selected'][1:]]}
          await ask(sock,normal,normal_revision,False,departure_coverage=forged)
          forged={**selected,'selected':[dict(selected['selected'][0],entity=foreign),*selected['selected'][1:]]}
          await ask(sock,normal,normal_revision,False,departure_coverage=forged)
          await ask(sock,normal,normal_revision,False,departure_coverage=selection(choices,{light:'exempt'}))
          await ask(sock,normal,normal_revision,False,departure_choices={'candidates':[active,active]})
          await ask(sock,normal,normal_revision,False,departure_choices={'candidates':[active]},include_overlap_review=True)
          await ask(sock,normal,normal_revision,False,departure_coverage=selected,include_scene_aftercheck=True)
          # Real current native static content revision, not the ordinary
          # scene membership proof. Mutate only this isolated loaded object.
          obj=hass.data[DATA_PLATFORM].entities[normal];original=obj.scene_config.states[light]
          try:
            obj.scene_config.states[light]=State(light,'off',{'fixture_revision':'changed'})
            assert native_scene(hass,anchor,normal,admin)[0].revision==normal_revision
            await ask(sock,normal,normal_revision,False,departure_coverage=selected)
            obj.scene_config.states[light]=State(light,'on',{})
            assert native_scene(hass,anchor,normal,admin)[0].revision==normal_revision
            await ask(sock,normal,normal_revision,False,departure_choices={'candidates':[active]})
          finally:obj.scene_config.states[light]=original
          assert obj.scene_config.states[light] is original
          obj.from_service=True
          try:await ask(sock,normal,normal_revision,False,departure_coverage=selected)
          finally:obj.from_service=False
          # The deadline check uses the actual adapter monotonic clock;
          # advance only that test clock to its signed expiry, not HA time.
          deadline=int(selected['scene_proof'].split('.')[1])
          with patch.object(coverage_adapter,'monotonic',return_value=deadline):
            await ask(sock,normal,normal_revision,False,departure_coverage=selected)
          # Fresh separate refresh session for the same actual actor must
          # not use the prior short-lived proof.
          other_refresh=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
          other=await authenticated(web,hass.auth.async_create_access_token(other_refresh))
          async with other:await ask(other,normal,normal_revision,False,departure_coverage=selected)
          reader=await hass.auth.async_create_user('Scoped departure reader',group_ids=[GROUP_ID_READ_ONLY])
          assert reader.permissions.check_entity(active,POLICY_READ) and not reader.permissions.check_entity(active,POLICY_CONTROL)
          refresh=await hass.auth.async_create_refresh_token(reader,client_id=url+'/')
          read_sock=await authenticated(web,hass.auth.async_create_access_token(refresh))
          async with read_sock:
            await ask(read_sock,mixed,mixed_revision,False,mixed_mode=True,departure_coverage=mixed_selected)
            read_choices=await ask(read_sock,mixed,mixed_revision,mixed_mode=True,departure_choices={'candidates':[active]})
            assert (await ask(read_sock,mixed,mixed_revision,mixed_mode=True,
                departure_coverage=selection(read_choices,{active:'check'})))['departure_coverage']['rows'][0]['status']=='outside-on'
            await ask(read_sock,normal,normal_revision,False,departure_choices={'candidates':[active]})
          # Revoke the exact selected leaf's current ACL, physical area and
          # direct native membership; every replay now fails closed.
          original_check=type(admin.permissions).check_entity
          with patch.object(type(admin.permissions),'check_entity',
              lambda self,entity,access:False if entity==active else original_check(self,entity,access)):
            await ask(sock,normal,normal_revision,False,departure_coverage=selected)
            denied=await ask(sock,normal,normal_revision,departure_choices={'candidates':[active]})
            assert denied['departure_choices']['choices']==[]
          reg.async_update_entity(active,area_id=foreign_area.id);await hass.async_block_till_done()
          await ask(sock,normal,normal_revision,False,departure_coverage=selected)
          reg.async_update_entity(active,area_id=area.id,labels={tag,foreign_tag});await hass.async_block_till_done()
          await ask(sock,normal,normal_revision,False,departure_coverage=selected)
          reg.async_update_entity(active,labels={tag},hidden_by=RegistryEntryHider.USER);await hass.async_block_till_done()
          await ask(sock,normal,normal_revision,False,departure_coverage=selected)
          reg.async_update_entity(active,hidden_by=None);await hass.async_block_till_done()
          # Group-like state isn't admitted as one original even when the
          # domain and local tag are otherwise valid.
          old=hass.states.get(outside_off)
          hass.states.async_set(outside_off,'off',{**old.attributes,'entity_id':[light]})
          denied=await ask(sock,normal,normal_revision,departure_choices={'candidates':[outside_off]})
          assert denied['departure_choices']['choices']==[]
          hass.states.async_set(outside_off,old.state,old.attributes,context=old.context)
          assert not events,events
          print(f'PASS genuine Core {__version__}: selected static all-off normal/mixed scene departure review; exact loaded native originals, explicit chosen/exempt/unknown outside, dedicated current content revision, signed expiry/actor/session/scope/ACL, no unselected disclosure, no service/Recorder',flush=True)
    finally:
      unsubscribe()
      if reader is not None:await hass.auth.async_remove_user(reader)


async def run_passive_timer_projection(hass,temp,comp,admin,token,url,labels,tag,area,reg):
    """Genuine stock Core selected-zone passive Timer reports, no control."""
    from homeassistant.auth.const import GROUP_ID_READ_ONLY
    from homeassistant.auth.models import Group
    from homeassistant.auth.permissions.const import POLICY_READ, POLICY_CONTROL
    from homeassistant.components.timer import TimerData
    from homeassistant.components.timer.const import DATA_TIMER
    from homeassistant.components.timer.entity import Timer
    from homeassistant.helpers.entity_registry import RegistryEntryHider, RegistryEntryDisabler
    from custom_components.pilotsuite_single_action.parameters import native_component
    from test_native_workspace_install_core import assert_disposable_modules
    assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.brain_device_scope')
    anchor='binary_sensor.anchor';timer='timer.chain_fixture'
    component=native_component(hass,'timer');data=hass.data[DATA_TIMER]
    assert type(data) is TimerData and data.component is component
    async def exact(entity):
        await hass.async_block_till_done()
        row=reg.async_get(entity);obj=component.get_entity(entity);state=hass.states.get(entity)
        assert type(obj) is Timer and obj.registry_entry is row and obj.hass is hass and obj.available is True
        assert obj.entity_id==row.entity_id==state.entity_id and obj.unique_id==row.unique_id and obj.state==state.state
        return obj
    live=await exact(timer)
    assert live.state=='idle'
    events=[];unsubscribe=hass.bus.async_listen('call_service',lambda event:events.append(event.data))
    reader=None
    async def auth(sock,access):
        assert (await sock.receive_json())['type']=='auth_required'
        await sock.send_json({'type':'auth','access_token':access})
        assert (await sock.receive_json())['type']=='auth_ok'
    try:
      async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as sock:
        await auth(sock,token);sequence=count(1)
        async def ask(peer,kind,ok=True,**extra):
            req={'id':next(sequence),'type':kind,**extra}
            await peer.send_json(req);response=await peer.receive_json(timeout=20)
            assert response['id']==req['id'] and response['success'] is ok,(kind,response)
            return response.get('result')
        async def scope(peer=sock):
            body=await ask(peer,comp+'/workspace',anchor=anchor,include_device_scope=True)
            projection=body['device_scope']['passive_original_timers']
            assert projection['schema']=='pilotsuite/passive-original-timers/1' and projection['anchor']==anchor
            assert not any(row['entity'].startswith('timer.') for row in body['members'])
            assert not any(entity.startswith('timer.') for group in body['device_scope']['devices'] for entity in group['entities'])
            assert not any(entity.startswith('timer.') for entity in body['device_scope']['standalone'])
            assert all(set(row)=={'entity','name','state'} for row in projection['items'])
            return projection
        def ids(result):return {row['entity'] for row in result['items']}
        initial=await scope();assert ids(initial)=={timer} and initial['truncated'] is False,initial
        assert initial['items'][0]['state']=='idle'
        plain=await ask(sock,comp+'/workspace',anchor=anchor)
        assert 'passive_original_timers' not in plain.get('device_scope',{})
        overview=await ask(sock,comp+'/workspace',include_device_scope=True)
        assert 'passive_original_timers' not in overview.get('device_scope',{})
        await ask(sock,comp+'/inspect',False,anchor=anchor,entity=timer)
        print('PASS genuine selected stock YAML Timer, exact loaded identity, no generic member/device/standalone or inspect/control',flush=True)
        # Supported HA storage timer creation/deletion, isolated fixture only.
        created=await ask(sock,'timer/create',name='Passive storage fixture',duration='00:02:00')
        storage_id=created['id']
        await hass.async_block_till_done()
        storage_row=next(row for row in reg.entities.values() if row.domain=='timer' and row.platform=='timer' and row.unique_id==storage_id)
        storage_entity=storage_row.entity_id
        reg.async_update_entity(storage_entity,area_id=area.id,labels={tag})
        await exact(storage_entity)
        assert ids(await scope())=={timer,storage_entity}
        await ask(sock,'timer/delete',timer_id=storage_id)
        await hass.async_block_till_done()
        assert reg.async_get(storage_entity) is None and component.get_entity(storage_entity) is None
        assert ids(await scope())=={timer}
        print('PASS genuine public storage Timer create, current exact identity, delete and passive withdrawal',flush=True)
        # Restrictive real read-only HA actor. No client-supplied scope.
        reader=await hass.auth.async_create_user('Scoped passive timer reader',group_ids=[GROUP_ID_READ_ONLY])
        refresh=await hass.auth.async_create_refresh_token(reader,client_id=url+'/')
        read_token=hass.auth.async_create_access_token(refresh)
        assert reader.permissions.check_entity(timer,POLICY_READ) and not reader.permissions.check_entity(timer,POLICY_CONTROL)
        async with web.ws_connect(url+'/api/websocket') as rs:
            await auth(rs,read_token);assert ids(await scope(rs))=={timer}
            groups=reader.groups
            try:
                reader.groups=[Group(name='Fixture anchor only',policy={'entities':{'entity_ids':{anchor:{POLICY_READ:True}}}})]
                assert reader.permissions.check_entity(anchor,POLICY_READ) and not reader.permissions.check_entity(timer,POLICY_READ)
                assert ids(await scope(rs))==set()
            finally:
                reader.groups=groups
            assert ids(await scope(rs))=={timer}
        print('PASS actual scoped read-only actor and revoked exact read ACL, restored reader role',flush=True)
        # Existing timer state reports must agree with the exact loaded entity.
        for value,attrs in [('unavailable',{}),('unknown',{}),('idle',{'restored':True}),('idle',{'assumed_state':True}),('active',{})]:
            hass.states.async_set(timer,value,attrs)
            assert ids(await scope())==set(),(value,attrs)
            live.async_write_ha_state();await exact(timer)
            assert ids(await scope())=={timer}
        # Existing registry scope mutations, all within this inert fixture.
        foreign_tag=labels.async_create('Passive foreign label').label_id
        generic=labels.async_create('Passive generic metadata').label_id
        orphan=labels.async_create('Passive orphan tag').label_id
        areas=area_registry.async_get(hass)
        foreign_area=areas.async_create('Passive foreign area',labels={foreign_tag})
        reg.async_update_entity(timer,area_id=area.id,labels={tag,generic});await exact(timer)
        assert ids(await scope())=={timer}
        for change in (dict(labels={tag,foreign_tag}),dict(area_id=foreign_area.id,labels={tag}),dict(area_id=None,labels={tag}),dict(area_id=area.id,labels=set())):
            reg.async_update_entity(timer,**change);await hass.async_block_till_done()
            assert ids(await scope())==set(),change
            reg.async_update_entity(timer,area_id=area.id,labels={tag});await exact(timer)
            assert ids(await scope())=={timer}
        competing=reg.async_get_or_create('binary_sensor','proof_test','passive_orphan',suggested_object_id='passive_orphan')
        reg.async_update_entity(competing.entity_id,labels={'habitus_zone',orphan})
        reg.async_update_entity(timer,labels={tag,orphan});await hass.async_block_till_done();assert ids(await scope())==set()
        reg.async_update_entity(timer,labels={tag});reg.async_remove(competing.entity_id);await exact(timer)
        assert ids(await scope())=={timer}
        reg.async_update_entity(timer,hidden_by=RegistryEntryHider.USER);await hass.async_block_till_done()
        assert ids(await scope())==set()
        reg.async_update_entity(timer,hidden_by=None);await exact(timer)
        assert ids(await scope())=={timer}
        # Disabled separate stock timer: no service or loaded-state assumption.
        disabled='timer.passive_fixture_00'
        reg.async_update_entity(disabled,area_id=area.id,labels={tag});await exact(disabled)
        assert disabled in ids(await scope())
        reg.async_update_entity(disabled,disabled_by=RegistryEntryDisabler.USER);await hass.async_block_till_done()
        assert disabled not in ids(await scope())
        print('PASS genuine unavailable/restored/assumed/wrong live state, registry foreign/shared/unassigned/orphan/hidden/disabled denied',flush=True)
        for i in range(1,35):
            entity=f'timer.passive_fixture_{i:02}'
            reg.async_update_entity(entity,area_id=area.id,labels={tag})
        await hass.async_block_till_done()
        bounded=await scope()
        assert bounded['truncated'] is True and len(bounded['items'])==32
        assert ids(bounded)=={timer,*(f'timer.passive_fixture_{i:02}' for i in range(1,32))}
        assert disabled not in ids(bounded)
        assert not events,events
        print('PASS genuine 32 authorized reports with explicit truncation, no control or any service call, Core '+__version__,flush=True)
    finally:
      unsubscribe()
      if reader is not None:await hass.auth.async_remove_user(reader)


async def run_timer_identity_sidecar(hass,temp,comp,admin,token,url,labels,tag,area,reg,motion,timer,light):
    """Actual stock timer and native selected paths; optional identity only."""
    from homeassistant.components.timer import TimerData
    from homeassistant.components.timer.const import DATA_TIMER
    from homeassistant.components.timer.entity import Timer
    from homeassistant.helpers.entity_registry import RegistryEntryHider
    from custom_components.pilotsuite_single_action import native
    from custom_components.pilotsuite_single_action.parameters import native_component
    from test_native_workspace_install_core import assert_disposable_modules
    assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.brain_device_scope','.brain_provenance')
    anchor='binary_sensor.anchor'
    component=native_component(hass,'timer');data=hass.data[DATA_TIMER];loaded=component.get_entity(timer)
    assert type(data) is TimerData and data.component is component and type(loaded) is Timer
    assert loaded.hass is hass and loaded.registry_entry is reg.async_get(timer)
    assert native.OVERVIEW_ACTIVE_PATHS_READY is False
    def identity():
        return {'anchor':anchor,'entity':timer,'registry_id':reg.async_get(timer).id,
                'owner_registry_id':reg.async_get(anchor).id,'area_id':area.id,'label_id':tag}
    async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as sock:
      assert (await sock.receive_json())['type']=='auth_required'
      await sock.send_json({'type':'auth','access_token':token});assert (await sock.receive_json())['type']=='auth_ok'
      sequence=count(1)
      async def ask(op,ok=True,**extra):
        ident=next(sequence);await sock.send_json({'id':ident,'type':comp+'/'+op,**extra})
        response=await sock.receive_json(timeout=20)
        assert response['id']==ident and response['success'] is ok,(op,response)
        return response.get('result')
      async def scope():
        response=await ask('workspace',anchor=anchor,include_device_scope=True)
        scope=response['device_scope']
        assert not any(row['entity'].startswith('timer.') for row in response['members'])
        assert not any(entity.startswith('timer.') for group in scope['devices'] for entity in group['entities'])
        assert not any(entity.startswith('timer.') for entity in scope['standalone'])
        return scope
      def check(scope,state=None,witness=True):
        passive=scope.get('passive_original_timers')
        if passive is not None:
          assert set(passive)=={'schema','anchor','items','truncated'} and passive['schema']=='pilotsuite/passive-original-timers/1'
          assert passive['anchor']==anchor and passive['truncated'] is False
          if state is None:assert passive['items']==[],passive
          else:
            assert len(passive['items'])==1 and set(passive['items'][0])=={'entity','name','state'}
            assert passive['items'][0]['entity']==timer and passive['items'][0]['state']==state,passive
        else:assert state is None,scope
        sidecar=scope.get('passive_timer_identities')
        if witness:
          assert sidecar=={'schema':'pilotsuite/passive-timer-identities/1','anchor':anchor,'items':[identity()],'truncated':False},sidecar
        elif sidecar is not None:assert sidecar['items']==[],sidecar
      def check_historical(result):
        assert set(result)=={'runs','active_paths'}
        assert 'timer_identity' not in json.dumps(result['runs'])
      check(await scope(),'idle')
      for request in ({'anchor':anchor},{'include_device_scope':True}):
        body=await ask('workspace',**request)
        assert 'passive_timer_identities' not in body.get('device_scope',{}) and 'passive_original_timers' not in body.get('device_scope',{})
      await ask('inspect',False,anchor=anchor,entity=timer)
      initial=await ask('brain_runs',anchor=anchor);check_historical(initial);assert initial['active_paths']==[]
      await ask('brain_overview_active_paths',False,anchors=[anchor])
      print('PASS genuine idle stock TimerData/Timer, exact passive identity, unchanged V1 report and no implicit overview/ordinary-scope sidecar',flush=True)

      # Only the existing local inert automation produces the current proof.
      hass.states.async_set(motion,'off',{'device_class':'motion'});await hass.async_block_till_done()
      hass.states.async_set(motion,'on',{'device_class':'motion'},context=Context());await hass.async_block_till_done()
      sample=hass.states.get(timer);assert sample.state=='active' and hass.states.get(light).state=='on'
      original_helper=native.native_passive_timer_helpers
      original_get=type(hass.states).get
      captured_calls=[]
      def observed_helper(*args,**kwargs):
        captured=kwargs.get('captured_states')
        if captured is None:return original_helper(*args,**kwargs)
        assert captured=={timer:sample} and captured[timer] is sample
        extra=[]
        def record(self,entity):
          extra.append(entity);return original_get(self,entity)
        with patch.object(type(hass.states),'get',record):
          result=original_helper(*args,**kwargs)
        assert extra==[],extra
        captured_calls.append(captured[timer])
        return result

      events=[];unsubscribe=hass.bus.async_listen('call_service',lambda event:events.append(event.data))
      try:
        with patch.object(native,'native_passive_timer_helpers',observed_helper):
          positive=await ask('brain_runs',anchor=anchor)
        assert len(captured_calls)==1 and captured_calls[0] is sample
        check_historical(positive);assert positive['runs'] and len(positive['active_paths'])==1,positive
        path=positive['active_paths'][0]
        assert path['timer']==timer and path['light']==light and path['timer_identity']==identity(),path
        old_path={key:value for key,value in path.items() if key!='timer_identity'}
        check(await scope(),'active')
        native.OVERVIEW_ACTIVE_PATHS_READY=True
        aggregate=await ask('brain_overview_active_paths',anchors=[anchor])
        assert aggregate['schema']=='pilotsuite/overview-active-paths/1'
        assert aggregate['zones']==[{'anchor':anchor,'status':'observed','paths':[{
          'timer':timer,'output':light,'finishes_at':path['finishes_at'],'timer_updated':path['timer_updated'],
          'output_updated':path['light_updated'],'timer_context':path['timer_context'],'output_context':path['light_context']}]}],aggregate
        assert 'timer_identity' not in json.dumps(aggregate)
        native.OVERVIEW_ACTIVE_PATHS_READY=False
        print('PASS genuine selected active receipt matches exact passive identity and captured same State, zero extra State.get, historical and staged overview unchanged',flush=True)

        async def verify_missing(*,lane=True):
          check(await scope(),None,witness=False)
          result=await ask('brain_runs',anchor=anchor);check_historical(result)
          assert result['runs'],result
          assert all('timer_identity' not in row for row in result['active_paths']),result
          if lane:
            # Stock registry updates can refresh last_updated even when the
            # same admitted automation context and timer countdown persist.
            current=hass.states.get(timer);expected={**old_path,'timer_updated':current.last_updated.isoformat()}
            assert result['active_paths']==[expected],result
        foreign=labels.async_create('Identity foreign label').label_id
        generic=labels.async_create('Identity generic label').label_id
        foreign_area=area_registry.async_get(hass).async_create('Identity foreign area',labels={foreign})
        reg.async_update_entity(timer,labels={tag,generic});await hass.async_block_till_done()
        check(await scope(),'active');assert (await ask('brain_runs',anchor=anchor))['active_paths'][0]['timer_identity']==identity()
        for change in (dict(labels={tag,foreign}),dict(area_id=foreign_area.id,labels={tag}),dict(area_id=None,labels={tag})):
          reg.async_update_entity(timer,**change);await hass.async_block_till_done()
          await verify_missing()
          reg.async_update_entity(timer,area_id=area.id,labels={tag});await hass.async_block_till_done()
          check(await scope(),'active')
        # A real registry update replaces the RegistryEntry object. Simulate
        # only a loaded-entity stale reference to that former actual row.
        before=reg.async_get(timer)
        reg.async_update_entity(timer,name='Identity renamed timer');await hass.async_block_till_done()
        after=reg.async_get(timer);assert before is not after and before.id==after.id and loaded.registry_entry is after
        loaded.registry_entry=before
        try:await verify_missing()
        finally:loaded.registry_entry=after
        check(await scope(),'active')
        reg.async_update_entity(timer,hidden_by=RegistryEntryHider.USER);await hass.async_block_till_done()
        await verify_missing(lane=False)
        reg.async_update_entity(timer,hidden_by=None);await hass.async_block_till_done()
        check(await scope(),'active')
        # Malformed/restored active state must not gain identity.
        live=hass.states.get(timer)
        hass.states.async_set(timer,'active',{**live.attributes,'restored':True},context=live.context)
        await verify_missing(lane=False)
        assert not events,events
        print(f'PASS genuine missing sidecar for shared/foreign/unassigned timer, stale loaded registry replacement, hidden and restored State. Original lane retained only while existing proof valid; no service calls · Core {__version__}',flush=True)
      finally:
        native.OVERVIEW_ACTIVE_PATHS_READY=False
        unsubscribe()


async def run_historical_spur_revision(hass,temp,comp,admin,tokens,url,tag,area,reg,motion,timer,light):
    """Real retained traces and current loaded rule; deliberate adversarial test interventions only."""
    from homeassistant.components.automation.entity import AutomationEntity
    from homeassistant.components.trace import util as trace_util
    from custom_components.pilotsuite_single_action import native
    from custom_components.pilotsuite_single_action.parameters import native_component
    from custom_components.pilotsuite_single_action.automation_yaml import revision
    from test_native_workspace_install_core import assert_disposable_modules
    assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.brain_provenance','.automation_yaml')
    anchor='binary_sensor.anchor';rule='automation.chain_fixture';trace_key='automation.chain_fixture'
    row=reg.async_get(rule);owner=reg.async_get(anchor)
    runtime=native_component(hass,'automation').get_entity(rule)
    assert type(runtime) is AutomationEntity and runtime.hass is hass and runtime.registry_entry is row
    assert row.labels=={tag} and owner.area_id==area.id and runtime.entity_id==rule
    assert hass.states.get(rule).attributes['id']==runtime.unique_id==row.unique_id
    # Two independent real state transitions, which execute solely inert
    # local fixture outputs. No proof request is allowed to call a service.
    for _ in range(2):
      hass.states.async_set(motion,'off',{'device_class':'motion'});await hass.async_block_till_done()
      hass.states.async_set(motion,'on',{'device_class':'motion'},context=Context());await hass.async_block_till_done()
    raw_config=runtime.raw_config
    traces=await async_list_traces(hass,'automation',trace_key)
    assert len(traces)==2,traces
    for candidate in traces:
      retained=await async_get_trace(hass,trace_key,candidate['run_id'])
      assert retained['config']==raw_config and retained['script_execution']=='finished'
    assert hass.states.get(timer).state=='active' and hass.states.get(light).state=='on'
    events=[];unsub=hass.bus.async_listen('call_service',lambda event:events.append(event.data))
    before_state={entity:hass.states.get(entity) for entity in (timer,light,motion,rule)}
    async with ClientSession() as web:
      async def connect(token):
        socket=await web.ws_connect(url+'/api/websocket')
        assert (await socket.receive_json())['type']=='auth_required'
        await socket.send_json({'type':'auth','access_token':token})
        assert (await socket.receive_json())['type']=='auth_ok'
        return socket
      serial=count(1)
      async def ask(socket,op,*,ok=True,**args):
        ident=next(serial);await socket.send_json({'id':ident,'type':comp+'/'+op,**args})
        reply=await socket.receive_json(timeout=20)
        assert reply['id']==ident and reply['success'] is ok,(op,reply)
        return reply.get('result')
      def rule_row(topology):
        rows=[item for item in topology['rules'] if item['entity']==rule]
        assert len(rows)==1,topology
        return rows[0]
      def marked(body):
        return [item for item in body['runs'] if 'historical_pin_revision' in item]
      def strip(body):
        return [{key:value for key,value in item.items() if key!='historical_pin_revision'} for item in body['runs']]
      fields={'anchor':anchor,'historical_pin_rule':rule}
      sock=await connect(tokens[0])
      try:
        ordinary_top=await ask(sock,'brain_topology',anchor=anchor)
        ordinary_runs=await ask(sock,'brain_runs',anchor=anchor)
        assert 'historical_pin_revision' not in rule_row(ordinary_top) and not marked(ordinary_runs)
        assert len(ordinary_runs['runs'])==2,ordinary_runs
        top=await ask(sock,'brain_topology',**fields)
        token=rule_row(top)['historical_pin_revision']
        assert re.fullmatch('[a-f0-9]{64}',token) and token!=revision(raw_config)
        selected=await ask(sock,'brain_runs',**fields)
        assert len(marked(selected))==2 and all(r['historical_pin_revision']==token for r in marked(selected)),selected
        assert strip(selected)==ordinary_runs['runs']
        assert selected['active_paths']==ordinary_runs['active_paths']
        assert {k:v for k,v in rule_row(top).items() if k!='historical_pin_revision'}==rule_row(ordinary_top)
        serialized=json.dumps({'topology':top,'historical':selected['runs']})
        for candidate in traces:assert candidate['run_id'] not in serialized
        assert revision(raw_config) not in serialized and 'raw_config' not in serialized and 'parent_id' not in serialized
        print('PASS two genuine retained runs match the loaded raw config; topology/run opaque same-session revision, old response shape and no raw trace/config/run ID',flush=True)
        # A second real refresh token represents a different session.
        refresh=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
        other=await connect(hass.auth.async_create_access_token(refresh))
        try:
          assert rule_row(await ask(other,'brain_topology',**fields))['historical_pin_revision']!=token
        finally:await other.close()
        denied=await connect(tokens[1])
        try:
          await ask(denied,'brain_topology',ok=False,**fields)
          await ask(denied,'brain_runs',ok=False,**fields)
        finally:await denied.close()
        # Deterministic test-only intervention on the real loaded runtime,
        # not a claimed stock config-editor/reload or persistence test.
        try:
          runtime.raw_config=dict(raw_config,alias='Fixture changed after retained runs')
          assert rule_row(await ask(sock,'brain_topology',**fields))['historical_pin_revision']!=token
          mismatch=await ask(sock,'brain_runs',**fields)
          assert not marked(mismatch) and strip(mismatch)==ordinary_runs['runs'],mismatch
        finally:runtime.raw_config=raw_config
        original_read=trace_util.async_get_trace;changes=[]
        async def held_read(*args,**kwargs):
          raw=await original_read(*args,**kwargs)
          if not changes:
            runtime.raw_config=dict(raw_config,alias='Changed during held genuine trace read')
            changes.append(True)
          return raw
        try:
          with patch.object(trace_util,'async_get_trace',held_read):
            held=await ask(sock,'brain_runs',**fields)
          assert changes and not marked(held) and strip(held)==ordinary_runs['runs'],held
        finally:runtime.raw_config=raw_config
        print('PASS explicit held loaded-revision mismatch denies only historical pin proof, regular retained receipts unchanged; separate refresh token and reader denied',flush=True)
        # Both genuine retained run IDs remain distinct. Induce only their
        # projected candidate timestamp collision (not a real clock claim).
        original_candidates=native.recent_native_trace_candidates
        def duplicate_candidates(*args,**kwargs):
          rows=original_candidates(*args,**kwargs)
          assert len(rows)==2 and len({run for _,_,run in rows})==2
          return [(rows[0][0],name,run) for _,name,run in rows]
        with patch.object(native,'recent_native_trace_candidates',duplicate_candidates):
          duplicate=await ask(sock,'brain_runs',**fields)
        assert len(duplicate['runs'])==2 and not marked(duplicate),duplicate
        assert duplicate['runs'][0]==duplicate['runs'][1],duplicate
        # Real registry revocation through stock update, no grant or command.
        reg.async_update_entity(rule,labels=set());await hass.async_block_till_done()
        revoked_top=await ask(sock,'brain_topology',**fields)
        assert not any(item['entity']==rule for item in revoked_top['rules'])
        revoked=await ask(sock,'brain_runs',**fields);assert not revoked['runs'] and not marked(revoked),revoked
        assert not events,events
        assert all(hass.states.get(entity) is before_state[entity] for entity in (timer,light,motion))
        print('PASS deterministic sanitized duplicate collision with distinct real runs; real registry scope withdrawal; zero proof service calls or fixture output/input changes',flush=True)
      finally:
        await sock.close();unsub()


async def run_historical_pin_browser(hass,temp,comp,admin,tokens,url,reg,motion,timer,light):
    """Stock Core only, stage readiness in actual copied isolated module."""
    from secrets import token_urlsafe
    from homeassistant.components.automation.const import EVENT_AUTOMATION_RELOADED
    from homeassistant.components.automation.entity import AutomationEntity
    from homeassistant.components.http.config import async_get_and_load_store
    from custom_components.pilotsuite_single_action import native, automation_yaml
    from custom_components.pilotsuite_single_action.parameters import native_component
    from test_native_workspace_install_core import assert_disposable_modules
    assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.brain_provenance','.automation_yaml')
    anchor='binary_sensor.anchor';rule='automation.chain_fixture';other='automation.historical_reload_fixture'
    assert type(native_component(hass,'automation').get_entity(rule)) is AutomationEntity
    assert type(native_component(hass,'automation').get_entity(other)) is AutomationEntity
    owner_browser='--historical-pin-owner-browser' in sys.argv
    natural_ready='--historical-pin-natural-ready' in sys.argv
    source_ready=native.HISTORICAL_PIN_READY
    assert type(source_ready) is bool and admin.is_owner is owner_browser
    if natural_ready:assert source_ready is True
    viewers=[user for user in await hass.auth.async_get_users() if user.name=='Scoped test viewer']
    assert len(viewers)==1 and viewers[0] is not admin and not viewers[0].is_admin
    viewer=viewers[0]
    async def query(token,kind='workspace',**fields):
      async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as sock:
        assert (await sock.receive_json())['type']=='auth_required';await sock.send_json({'type':'auth','access_token':token})
        assert (await sock.receive_json())['type']=='auth_ok';await sock.send_json({'id':1,'type':comp+'/'+kind,**fields})
        return await sock.receive_json(timeout=20)
    events=[];notices=[];unsubscribe=reload_unsubscribe=None
    try:
      if not natural_ready:
        # Explicit test-only historical staged/off scenario on the discarded
        # copied integration. Natural-ready mode never changes this flag.
        native.HISTORICAL_PIN_READY=False
        initial=await query(tokens[0]);assert initial['success'] and 'historical_pin_supported' not in initial['result']
        native.HISTORICAL_PIN_READY=True
      staged=await query(tokens[0]);assert staged['success'] and staged['result']['historical_pin_supported'] is True
      if natural_ready:
        reader=await query(tokens[1]);assert not reader.get('success') or 'historical_pin_supported' not in reader['result']
        denied=await query(tokens[1],'historical_pin_watch',anchor=anchor,rule=rule,nonce='a'*32)
        assert not denied['success'] and 'result' not in denied
      unsubscribe=hass.bus.async_listen('call_service',lambda event:events.append((event.data['domain'],event.data['service'])))
      reload_unsubscribe=hass.bus.async_listen(EVENT_AUTOMATION_RELOADED,lambda _event:notices.append(True))
      assert staged['result']['zones'][0]['anchor']==anchor and len(staged['result']['zones'])==1
      store=await async_get_and_load_store(hass)
      if store.pending is not None:await store.async_promote_pending()
      provider=next(item for item in hass.auth.auth_providers if item.type=='homeassistant')
      username='fixture-native-admin';password=token_urlsafe(24)
      await provider.async_add_auth(username,password)
      credential=await provider.async_get_or_create_credentials({'username':username})
      await hass.auth.async_link_user(admin,credential)
      if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
      if '--historical-pin-app-browser' in sys.argv:
        from homeassistant.components import frontend
        frontend.async_register_built_in_panel(hass,'app',frontend_url_path='fixture_pilot_app',sidebar_title='Fixture PilotSuite App',
            sidebar_icon='mdi:brain',require_admin=True,config={'addon':'fixture_pilot_app'},update=True)
      async def run():
        hass.states.async_set(motion,'off',{'device_class':'motion'});await hass.async_block_till_done()
        hass.states.async_set(motion,'on',{'device_class':'motion'},context=Context());await hass.async_block_till_done()
        assert hass.states.get(timer).state=='active' and hass.states.get(light).state=='on'
      await run();events.clear()
      if natural_ready:
        for kind in ('brain_topology','brain_runs'):
          plain=await query(tokens[0],kind,anchor=anchor);assert plain['success'],plain
          rows=plain['result']['rules' if kind=='brain_topology' else 'runs']
          assert rows and not any('historical_pin_revision' in row for row in rows),plain
          # Legacy nonce-less opt-in and nonce without a matching watch are
          # denied, never silently downgraded or treated as authority.
          for fields in ({'historical_pin_rule':rule},{'historical_pin_rule':rule,'historical_pin_nonce':'b'*32}):
            denied=await query(tokens[0],kind,anchor=anchor,**fields)
            assert not denied['success'] and denied['error']['code']=='unavailable',denied
        assert not events
        print('PASS natural-ready exact stock admin/owner capability; reader/watch denied, ordinary topology/runs intact, legacy nonce-less and unmatched watch denied',flush=True)
      def output_snapshot():
        return tuple((hass.states.get(entity).state,hass.states.get(entity).context.id) for entity in (timer,light,motion))
      print('PILOTSUITE_PROTOCOL:'+json.dumps({'port':int(url.rsplit(':',1)[1]),'username':username,'password':password,
          'version':__version__,'anchor':anchor,'rule':rule,'default_gate_off':not natural_ready,'source_ready':source_ready,'natural_ready':natural_ready,'natural_ready_checks':natural_ready,'owner':admin.is_owner}),flush=True)
      while line:=await hass.async_add_executor_job(sys.stdin.readline):
        op,_,opaque=line.strip().partition(' ');before=output_snapshot()
        assert not events,'unexpected browser service call before fixture command'
        if op=='reload':
          assert type(native_component(hass,'automation').get_entity(other)) is AutomationEntity
          count=len(notices)
          # Real stock single-rule reload with exact persisted local config.
          await hass.services.async_call('automation','reload',{'id':'historical_reload_fixture'},blocking=True,context=Context())
          await hass.async_block_till_done()
          assert len(notices)==count+1 and events==[('automation','reload')],events
          assert output_snapshot()==before
          assert type(native_component(hass,'automation').get_entity(other)) is AutomationEntity
        elif op=='run':await run();assert events and all(domain in ('timer','light') for domain,_ in events),events
        elif op=='unrelated_user':
          await hass.auth.async_update_user(viewer,group_ids=[GROUP_ID_ADMIN]);assert viewer.is_admin
          await hass.auth.async_update_user(viewer,group_ids=[GROUP_ID_USER]);assert not viewer.is_admin and admin.is_admin
        elif op=='remove_owner_token':
          from homeassistant.auth.models import TOKEN_TYPE_NORMAL,User
          from time import time
          assert owner_browser and type(admin) is User and admin.is_owner and re.fullmatch('[a-f0-9]{32}',opaque)
          # Browser's synthetic token issuer ID was captured only from the
          # actual stock authenticated socket. No bearer secret is sent or logged.
          exact=hass.auth.async_get_refresh_token(opaque)
          assert exact and exact.user is admin and exact.token_type==TOKEN_TYPE_NORMAL
          assert isinstance(exact.expire_at,(int,float)) and exact.expire_at>time()+15
          assert exact is not hass.auth.async_validate_access_token(tokens[0])
          before_ids=set(admin.refresh_tokens)
          hass.auth.async_remove_refresh_token(exact)  # stock revocation closes associated actual WS
          assert hass.auth.async_get_refresh_token(opaque) is None and set(admin.refresh_tokens)==before_ids-{opaque}
        elif op=='revoke':
          assert not owner_browser;await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER]);assert not admin.is_admin
        elif op=='restore_admin':await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN]);assert admin.is_admin
        elif op!='audit':raise ValueError('unsupported historical pin fixture command')
        await hass.async_block_till_done()
        if op not in ('reload','run'):assert not events and output_snapshot()==before
        print('PILOTSUITE_ACK:'+json.dumps({'op':op,'admin':admin.is_admin,'reload_events':len(notices),'service_count':len(events),'viewer_admin':viewer.is_admin,'owner_token_removed':op=='remove_owner_token'}),flush=True)
        events.clear()
      assert not events,'unexpected browser service call'
    finally:
      if not natural_ready:native.HISTORICAL_PIN_READY=source_ready
      else:assert native.HISTORICAL_PIN_READY is source_ready
      if unsubscribe:unsubscribe()
      if reload_unsubscribe:reload_unsubscribe()


async def run_configured_wait_core_fixture(hass,admin,anchor,motion,guard,gate,timer,light,call_fixture):
    from custom_components.pilotsuite_single_action.brain_provenance import BrainBinding,configured_active_pairs,project_literal_global_condition,retained_literal_condition_review
    from custom_components.pilotsuite_single_action.parameters import native_component
    rule='automation.chain_fixture'
    loaded=native_component(hass,'automation').get_entity(rule)
    assert loaded is not None and loaded.entity_id==rule and loaded.hass is hass
    assert configured_active_pairs(loaded.raw_config)==()
    binding=BrainBinding(anchor,rule,'chain_fixture',frozenset({motion,guard}))
    readable=lambda e:e in binding.inputs and admin.permissions.check_entity(e,'read')
    def snap():
      states={k:hass.states.get(k) for k in (rule,light,timer,guard,gate)}
      assert all(v is not None and v.entity_id==k for k,v in states.items())
      r=states[rule];current=r.attributes.get('current')
      assert type(current) is int and current in (0,1)
      return {'ruleState':r.state,'current':current,'output':hass.states.get(light).state,
              'timer':hass.states.get(timer).state,'guard':hass.states.get(guard).state,'gate':hass.states.get(gate).state}
    def expected(current,output,timer_state,guard_state='on',gate_state='off'):
      return {'ruleState':'on','current':current,'output':output,'timer':timer_state,'guard':guard_state,'gate':gate_state}
    off=expected(0,'off','idle','off');held=expected(1,'off','idle')
    completed=expected(0,'on','active','on','on');timed_out=expected(0,'off','idle')
    async def observe(wanted,seconds):
      limit=asyncio.get_running_loop().time()+seconds
      while snap()!=wanted and asyncio.get_running_loop().time()<limit:
        await asyncio.sleep(.025)
      actual=snap();assert actual==wanted,actual
      return actual
    async def run_ids():
      rows=await async_list_traces(hass,'automation',rule)
      return {row['run_id'] for row in rows}
    async def begin(guard_state):
      assert snap()['current']==0
      await call_fixture('light','turn_off',light)
      await call_fixture('timer','cancel',timer)
      hass.states.async_set(guard,guard_state,{'friendly_name':'Fixture wait guard'})
      hass.states.async_set(gate,'off',{'friendly_name':'Fixture wait gate'})
      hass.states.async_set(motion,'off',{'device_class':'motion','friendly_name':'Fixture wait trigger'})
      await hass.async_block_till_done()
      assert snap()==expected(0,'off','idle',guard_state)
      before=await run_ids()
      hass.states.async_set(motion,'on',{'device_class':'motion','friendly_name':'Fixture wait trigger'},context=Context())
      return before
    async def new_trace(before):
      fresh=await run_ids()-before;assert len(fresh)==1
      run=next(iter(fresh))
      raw=await async_get_trace(hass,rule,run)
      assert raw['run_id']==run and raw['item_id']==binding.native_rule_id and raw['state']=='stopped'
      return raw,run
    assert snap()==off
    receipts=[]
    for op in ('wait_start','wait_release','wait_start_timeout','wait_timeout','wait_blocked'):
      trace=None
      if op in ('wait_start','wait_start_timeout'):
        before=await begin('on')
        state=await observe(held,2)
      elif op=='wait_release':
        assert snap()==held
        hass.states.async_set(gate,'on',{'friendly_name':'Fixture wait gate'})
        state=await observe(completed,4)
        await hass.async_block_till_done()
        raw,run=await new_trace(before)
        assert raw['script_execution']=='finished' and raw['last_step']=='action/2'
        assert {'action/0','action/1','action/2'}<=set(raw['trace'])
        trace='finished'
      elif op=='wait_timeout':
        assert snap()==held
        state=await observe(timed_out,12)
        await hass.async_block_till_done()
        raw,run=await new_trace(before)
        review=retained_literal_condition_review([raw],binding,loaded.raw_config,readable)
        assert review['observed_wait_timeout_stops']['count']==1 and review['coverage']=='retained_qualified_only'
        assert raw['last_step']=='action/0' and not set(raw['trace'])&{'action/1','action/2'}
        trace='timeout'
      else:
        before=await begin('off')
        await hass.async_block_till_done()
        state=snap();assert state==off
        raw,run=await new_trace(before)
        blocked=project_literal_global_condition(raw,binding,run,loaded.raw_config,readable)
        assert blocked and blocked['outcome']=='blocked' and blocked['condition']==guard
        trace='blocked'
      assert state==snap()
      receipts.append({'op':op,'state':state,'trace':trace})
    return receipts


async def main():
  wait_core='--configured-wait-core' in sys.argv
  if wait_core:
    # Core-only: do not run the inherited stock browser transport.
    assert sys.argv[1:]==['--configured-wait-core'] and __version__=='2026.12.3'
  with tempfile.TemporaryDirectory() as temp:
    comp='pilotsuite_single_action'
    src=Path(__file__).resolve().parents[1]/'custom_components'/comp
    shutil.copytree(src,Path(temp)/'custom_components'/comp,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
    # The mixed/saved-scene fixture attests the actual disposable copy.
    # CI intentionally inherits the checkout on PYTHONPATH for other tests;
    # place this fixture's copied integration first before Core imports it.
    if wait_core or '--scene-overlap' in sys.argv or '--mixed-scene-dry' in sys.argv or '--departure-coverage' in sys.argv or '--departure-coverage-browser' in sys.argv or '--passive-timer-projection' in sys.argv or '--overview-reenable-proof' in sys.argv or '--timer-identity-sidecar' in sys.argv or '--overview-live-browser' in sys.argv or '--scene-aftercheck-browser' in sys.argv or '--historical-spur-revision' in sys.argv or '--historical-pin-browser' in sys.argv:
      sys.path.insert(0,temp)
    staged_undo='--direct-undo-timeline' in sys.argv
    direct_undo=staged_undo or '--direct-undo-timeline-default' in sys.argv
    if direct_undo:
      # Both modes must import the disposable integration before Core sees the checkout on PYTHONPATH.
      sys.path.insert(0,temp)
    if staged_undo:
      from custom_components.pilotsuite_single_action import native_direct_undo_timeline
      assert Path(native_direct_undo_timeline.__file__).resolve().parent==(Path(temp)/'custom_components'/comp).resolve()
      assert native_direct_undo_timeline.DIRECT_WITNESSED_UNDO_READY is False
      native_direct_undo_timeline.DIRECT_WITNESSED_UNDO_READY=True
    natural_aftercheck='--scene-aftercheck-natural-ready' in sys.argv
    runtime_aftercheck='--scene-aftercheck-runtime' in sys.argv
    default_aftercheck='--scene-aftercheck' in sys.argv
    assert sum((natural_aftercheck,runtime_aftercheck,default_aftercheck))<=1
    staged_aftercheck=natural_aftercheck or runtime_aftercheck
    source_aftercheck_ready=None;aftercheck_source_sha=None
    if natural_aftercheck or runtime_aftercheck or default_aftercheck:
      # Exact copied integration before boot, never checkout namespace.
      # Natural mode only attests the loaded true flag, never assigns it.
      from hashlib import sha256
      sys.path.insert(0,temp)
      from custom_components.pilotsuite_single_action import native_scene_aftercheck
      copied=Path(native_scene_aftercheck.__file__).resolve()
      assert copied==(Path(temp)/'custom_components'/comp/'native_scene_aftercheck.py').resolve()
      source_bytes=(src/'native_scene_aftercheck.py').read_bytes()
      assert copied.read_bytes()==source_bytes
      aftercheck_source_sha=sha256(source_bytes).hexdigest()
      source_aftercheck_ready=native_scene_aftercheck.SCENE_AFTERCHECK_READY
      assert type(source_aftercheck_ready) is bool
      if natural_aftercheck:
        assert source_aftercheck_ready is True
      else:
        # These explicit negative/staged modes still prove the copied disabled
        # baseline, even on a ready candidate; never describe that as source-off.
        native_scene_aftercheck.SCENE_AFTERCHECK_READY=False
        assert native_scene_aftercheck.SCENE_AFTERCHECK_READY is False
        if runtime_aftercheck:native_scene_aftercheck.SCENE_AFTERCHECK_READY=True
      assert native_scene_aftercheck.SCENE_AFTERCHECK_READY is staged_aftercheck
      print(f'PASS exact copied scene observer source sha256={aftercheck_source_sha} source_ready={source_aftercheck_ready} natural_ready={natural_aftercheck} explicit_test_override={not natural_aftercheck}',flush=True)
    async def no_external_adapters(): return []
    network.async_load_adapters=no_external_adapters
    with socket.socket() as sock:
      sock.bind(('127.0.0.1',0))
      port=sock.getsockname()[1]
    hass=HomeAssistant(temp)
    loader.async_setup(hass)
    domain='switch' if '--switch' in sys.argv else 'light'
    motion='binary_sensor.chain_fixture';light=f'{domain}.chain_fixture';timer='timer.chain_fixture'
    config={'homeassistant':{'name':'Independent fixture','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
      'http':{'server_host':'127.0.0.1','server_port':port}, 'websocket_api':{}, 'frontend':{},
      comp:{'native_zones':True}, domain:{},'timer':{'chain_fixture':{'duration':'00:22:00'}},
      'automation':[{'id':'chain_fixture','alias':'Chain Fixture','triggers':[{'trigger':'state','entity_id':motion,'to':'on'}],
      'actions':[{'action':'timer.start','target':{'entity_id':timer}},{'action':f'{domain}.turn_on','target':{'entity_id':light}}]}]}
    passive_timer='--passive-timer-projection' in sys.argv
    if passive_timer:
      config['timer'].update({f'passive_fixture_{i:02}':{'duration':'00:03:00'} for i in range(35)})
    reenable_proof='--overview-reenable-proof' in sys.argv
    overview_browser='--overview-live-browser' in sys.argv
    overview='--overview-current-paths' in sys.argv or reenable_proof or overview_browser
    if overview:
      assert domain=='light'
      config['timer']['overview_fixture']={'duration':'00:12:00'}
      config['automation'].append({'id':'overview_fixture','alias':'Overview Fixture',
          'triggers':[{'trigger':'state','entity_id':'binary_sensor.overview_motion','to':'on'}],
          'actions':[{'action':'timer.start','target':{'entity_id':'timer.overview_fixture'}},
                     {'action':'light.turn_on','target':{'entity_id':'light.alternate_fixture'}}]})
    wait_guard='binary_sensor.wait_guard_fixture';wait_gate='binary_sensor.wait_gate_fixture'
    if wait_core:
      # One literal state condition, one real conditional wait with abort
      # timeout, then the existing inert timer/light actions. This recipe
      # is deliberately NOT a configured_active_pairs candidate.
      config['automation'][0]['conditions']=[{'condition':'state','entity_id':wait_guard,'state':'on'}]
      config['automation'][0]['actions'].insert(0,{'wait_template':"{{ is_state('binary_sensor.wait_gate_fixture', 'on') }}",
        'timeout':'00:00:10','continue_on_timeout':False})
    timeline_route='--timeline-route' in sys.argv
    timeline_proof=timeline_route or '--timeline-proof' in sys.argv
    if timeline_proof:
      assert domain=='light'
      config['recorder']={'commit_interval':0}
    choose='--choose' in sys.argv
    assert not choose or domain=='light'
    guarded='--guarded' in sys.argv or choose
    delayed='--delayed' in sys.argv
    sequential='--sequence' in sys.argv
    multi='--multi' in sys.argv or sequential
    assert not delayed or (not guarded and '--native-browser' not in sys.argv)
    assert not multi or (domain=='light' and not choose and (sequential or not guarded) and not delayed)
    if delayed:
      config['automation'][0]['actions'].append({'delay':'00:00:04'})
    guard_entity='binary_sensor.guard_fixture'
    alt_timer,alt_light='timer.alt_fixture','light.alternate_fixture'
    if sequential:
      config['automation'][0]['actions'].append({'action':'light.turn_on','target':{'entity_id':alt_light}})
    elif multi:
      config['automation'][0]['actions'][1]['target']['entity_id']=[light,alt_light]
    if guarded:
      actions=config['automation'][0]['actions']
      guard={'condition':'state','entity_id':guard_entity,'state':'on'}
      if choose:
        config['timer']['alt_fixture']={'duration':'00:12:00'}
        first={'conditions':[dict(guard,state='off')],'sequence':[
          {'action':'timer.start','target':{'entity_id':alt_timer}},
          {'action':'light.turn_on','target':{'entity_id':alt_light}}]}
        config['automation'][0]['actions']=[{'choose':[first,{'conditions':[guard],'sequence':actions}]}]
      else:
        config['automation'][0]['actions']=[{'if':[guard],'then':actions}]
    stops='--rule-stops' in sys.argv
    if stops:
      config['automation'][0]['conditions']=[{'condition':'state','entity_id':guard_entity,'state':'on'}]
      config['automation'].append({'id':'nested_fixture','alias':'Nested Fixture','triggers':[{'trigger':'state','entity_id':motion,'to':'on'}],
        'conditions':[{'condition':'or','conditions':[{'condition':'state','entity_id':guard_entity,'state':'off'},
          {'condition':'state','entity_id':guard_entity,'state':'on'}]}],
        'actions':[{'action':'timer.start','target':{'entity_id':timer}}]})
    aftercheck='--scene-aftercheck' in sys.argv or staged_aftercheck
    if aftercheck:
      assert domain=='light' and not multi and not overview and not choose
      config['scene']=[{'id':'aftercheck_fixture','name':'Aftercheck fixture',
        'entities':{light:{'state':'on','color_mode':'onoff'},alt_light:'off'}}]
    overlap='--scene-overlap' in sys.argv
    departure='--departure-coverage' in sys.argv or '--departure-coverage-browser' in sys.argv
    mixed_dry='--mixed-scene-dry' in sys.argv or overlap
    if mixed_dry:
      assert domain=='light'
      config['switch']={}
      config['scene']=[{'id':'mixed_fixture','name':'Mixed fixture','entities':{light:'off','switch.chain_fixture':'on'}},
                       {'id':'ordinary_fixture','name':'Ordinary fixture','entities':{light:'off'}}]
    if departure:
      assert domain=='light' and not mixed_dry and not aftercheck and not overview
      config['switch']={}
      config['scene']=[{'id':'departure_mixed_fixture','name':'Departure mixed fixture','entities':{
          light:'off','switch.departure_target':'off'}},
          {'id':'departure_normal_fixture','name':'Departure normal fixture','entities':{light:'off'}}]
      if '--departure-coverage-app-mixed-target-negative' in sys.argv:
        config['scene'].append({'id':'departure_mixed_on_fixture','name':'Departure mixed on/off fixture','entities':{light:'off','switch.departure_target':'on'}})
    if overlap:
      config['scene'].append({'id':'saved_overlap_fixture','name':'Saved overlap fixture','entities':{light:'off'}})
      config['scene'].append({'id':'copy_overlap_fixture','name':'Copy overlap fixture','entities':{light:'off',alt_light:'off'}})
      config['automation'][0]['actions']=[{'action':'light.turn_on','target':{'entity_id':light}}]
      for key,actions in [('same',[{'action':'light.turn_off','target':{'entity_id':light}}]),
                          ('ambiguous',[{'action':'light.turn_on','target':{'entity_id':light}},{'action':'light.turn_off','target':{'entity_id':light}}]),
                          ('group',[{'action':'light.turn_on','target':{'area_id':'fixture'}}]),
                          ('toggle',[{'action':'light.toggle','target':{'entity_id':light}}]),
                          ('disabled',[{'action':'light.turn_on','target':{'entity_id':light}}]),
                          ('foreign',[{'action':'light.turn_on','target':{'entity_id':light}}]),
                          ('homonym',[{'action':'light.turn_on','target':{'entity_id':'light.homonym'}}])]:
        config['automation'].append({'id':key,'alias':key.title()+' fixture','triggers':[{'trigger':'state','entity_id':motion,'to':'on'}],'actions':actions})
    historical_pin_browser='--historical-pin-browser' in sys.argv
    if historical_pin_browser:
      import yaml
      config['automation'].append({'id':'historical_reload_fixture','alias':'Historical Reload Fixture',
          'triggers':[{'trigger':'state','entity_id':'binary_sensor.untriggered_fixture','to':'on'}],
          'actions':[{'delay':'00:00:01'}]})
      # Only the disposable configuration file; stock reload reads this file.
      with (Path(temp)/'configuration.yaml').open('x') as stream:yaml.safe_dump(config,stream)
    await async_from_config_dict(config,hass)
    if domain=='switch':await hass.data[SWITCH_COMPONENT].async_add_entities([InertSwitch()])
    else:
      fixtures=[InertLight(),AltInertLight()] if choose or multi or overview or aftercheck or overlap or departure else [InertLight()]
      if direct_undo:fixtures.extend(UndoFixtureLight(i) for i in range(7))
      await hass.data[DATA_COMPONENT].async_add_entities(fixtures)
    if mixed_dry:await hass.data[SWITCH_COMPONENT].async_add_entities([InertSwitch()])
    if departure:
      await hass.data[SWITCH_COMPONENT].async_add_entities([DepartureOutlet(name,on) for name,on in (
          ('Departure target',False),('Departure charger',True),('Departure exempt',True),
          ('Departure unknown',False),('Departure foreign',True))])

    await hass.async_start()
    historical_pin_owner='--historical-pin-owner-browser' in sys.argv
    scene_aftercheck_owner='--scene-aftercheck-owner-browser' in sys.argv
    if aftercheck and not scene_aftercheck_owner or direct_undo or (mixed_dry and not overlap) or overview_browser or wait_core or departure or historical_pin_browser and not historical_pin_owner:await hass.auth.async_create_user('Fixture owner',group_ids=[GROUP_ID_ADMIN])
    admin=await hass.auth.async_create_user('Scoped test admin',group_ids=[GROUP_ID_ADMIN])
    if aftercheck and not scene_aftercheck_owner or direct_undo or (mixed_dry and not overlap) or overview_browser or wait_core or departure or historical_pin_browser and not historical_pin_owner:assert not admin.is_owner
    if historical_pin_owner:assert historical_pin_browser and admin.is_owner
    if scene_aftercheck_owner:assert aftercheck and '--scene-aftercheck-browser' in sys.argv and admin.is_owner
    viewer=await hass.auth.async_create_user('Scoped test viewer',group_ids=[GROUP_ID_USER])
    url=f'http://127.0.0.1:{port}'
    tokens=[]
    for user in (admin,viewer):
      refresh=await hass.auth.async_create_refresh_token(user,client_id=url+'/')
      tokens.append(hass.auth.async_create_access_token(refresh))
    labels=label_registry.async_get(hass)
    top=labels.async_create('Habitus Zone').label_id
    tag=labels.async_create('Fixture Local Zone').label_id
    area=area_registry.async_get(hass).async_create('Fixture area',labels={tag})
    reg=entity_registry.async_get(hass)
    if '--update-original-modal' in sys.argv:
      # An inert state/registry projection only. Never connect Supervisor and
      # fail loudly if the browser were to invoke the install action.
      from homeassistant.components.update import UpdateEntityFeature
      update=reg.async_get_or_create('update','hassio','0d79c5e8_pilotsuite_version_latest',suggested_object_id='pilotsuite_fixture_renamed')
      assert update.entity_id=='update.pilotsuite_fixture_renamed'
      async def forbidden_install(_call):
        raise AssertionError('Original update dialog must not invoke install')
      if not hass.services.has_service('update','install'):
        hass.services.async_register('update','install',forbidden_install)
      hass.states.async_set(update.entity_id,'on',{'friendly_name':'PilotSuite inert update','title':'PilotSuite inert update',
        'installed_version':'0.1.0-alpha.136','latest_version':'0.1.0-alpha.999','in_progress':False,
        'supported_features':int(UpdateEntityFeature.INSTALL)})
    for name in ('anchor','chain_fixture'):
      entry=reg.async_get_or_create('binary_sensor','proof_test',name,suggested_object_id=name)
      reg.async_update_entity(entry.entity_id,area_id=area.id,labels={top,tag} if name=='anchor' else {tag})
    hass.states.async_set('binary_sensor.anchor','off',{'device_class':'occupancy'})
    if wait_core:
      for name,friendly in (('wait_guard_fixture','Fixture wait guard'),('wait_gate_fixture','Fixture wait gate')):
        entry=reg.async_get_or_create('binary_sensor','proof_test',name,suggested_object_id=name)
        reg.async_update_entity(entry.entity_id,area_id=area.id,labels={tag})
        hass.states.async_set(entry.entity_id,'off',{'friendly_name':friendly})
    for entity in ('automation.chain_fixture',motion,timer,light)+((alt_timer,alt_light) if choose else (alt_light,) if multi or aftercheck else ()):
      reg.async_update_entity(entity,area_id=area.id,labels={tag})
    if direct_undo:
      direct_lights=[f'light.undo_fixture_{i}' for i in range(7)]
      for entity in direct_lights:reg.async_update_entity(entity,area_id=area.id,labels={tag})
    await hass.async_block_till_done()

    def expected_timer_identity(entity):
      # Independently attest the exact current loaded stock timer/registry
      # identity used by the additive selected-path receipt, not a wildcard.
      from homeassistant.components.timer import TimerData
      from homeassistant.components.timer.const import DATA_TIMER
      from homeassistant.components.timer.entity import Timer
      anchor=reg.async_get('binary_sensor.anchor');row=reg.async_get(entity)
      timer_data=hass.data[DATA_TIMER];loaded=timer_data.component.get_entity(entity)
      assert type(timer_data) is TimerData and type(loaded) is Timer
      assert loaded.hass is hass and loaded.entity_id==entity and loaded.registry_entry is row
      assert row.area_id==anchor.area_id==area.id and row.labels=={tag} and anchor.labels=={top,tag}
      return {'anchor':anchor.entity_id,'entity':entity,'registry_id':row.id,
              'owner_registry_id':anchor.id,'area_id':area.id,'label_id':tag}

    async def query(token, anchor='binary_sensor.anchor'):
      async with ClientSession() as session, session.ws_connect(url+'/api/websocket') as ws:
        assert (await ws.receive_json())['type']=='auth_required'
        await ws.send_json({'type':'auth','access_token':token})
        assert (await ws.receive_json())['type']=='auth_ok'
        await ws.send_json({'id':1,'type':comp+'/brain_runs','anchor':anchor})
        return await ws.receive_json()

    if wait_core:
      from custom_components.pilotsuite_single_action import native
      from test_native_workspace_install_core import assert_disposable_modules
      try:
        assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.brain_provenance')
        assert native.OVERVIEW_ACTIVE_PATHS_READY is False and admin.is_admin and not admin.is_owner
        hass.states.async_set(motion,'off',{'device_class':'motion','friendly_name':'Fixture wait trigger'})
        await hass.async_block_till_done()
        async def call_fixture(domain,action,entity):
          assert (domain,action,entity) in {('light','turn_off',light),('timer','cancel',timer)}
          await hass.services.async_call(domain,action,{'entity_id':entity},blocking=True,context=Context())
          await hass.async_block_till_done()
        result=await run_configured_wait_core_fixture(hass,admin,'binary_sensor.anchor',motion,wait_guard,wait_gate,timer,light,call_fixture)
        assert native.OVERVIEW_ACTIVE_PATHS_READY is False
      finally:await hass.async_stop()
      print('PILOTSUITE_CONFIGURED_WAIT_CORE:'+json.dumps({'version':__version__,'stages':result,'overview_gate_enabled':False,'browser':False}),flush=True)
      return

    if historical_pin_browser:
      try:await run_historical_pin_browser(hass,temp,comp,admin,tokens,url,reg,motion,timer,light)
      finally:await hass.async_stop()
      return

    if '--historical-spur-revision' in sys.argv:
      from custom_components.pilotsuite_single_action import native
      source_ready=native.HISTORICAL_PIN_READY
      try:
        # Explicit old at-read-only fixture branch, not natural readiness.
        native.HISTORICAL_PIN_READY=False
        await run_historical_spur_revision(hass,temp,comp,admin,tokens,url,tag,area,reg,motion,timer,light)
      finally:
        native.HISTORICAL_PIN_READY=source_ready
        await hass.async_stop()
      return

    if '--timer-identity-sidecar' in sys.argv:
      try:await run_timer_identity_sidecar(hass,temp,comp,admin,tokens[0],url,labels,tag,area,reg,motion,timer,light)
      finally:await hass.async_stop()
      return

    if passive_timer:
      try:await run_passive_timer_projection(hass,temp,comp,admin,tokens[0],url,labels,tag,area,reg)
      finally:await hass.async_stop()
      return

    if direct_undo:
      from custom_components.pilotsuite_single_action import native_scene_live_test,native_direct_undo_timeline
      from custom_components.pilotsuite_single_action.native import current
      from test_native_workspace_install_core import assert_disposable_modules
      assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.executor','.native_direct_undo_timeline')
      assert native_scene_live_test.SCENE_LIVE_TEST_READY is native_scene_live_test.DIRECT_UNDO_TIMELINE_READY is native_scene_live_test.ZONE_UNDO_TIMELINE_READY is False
      assert native_direct_undo_timeline.DIRECT_WITNESSED_UNDO_READY is staged_undo
      anchor='binary_sensor.anchor';bindings={entity:current(hass,anchor,entity)[0] for entity in direct_lights}
      try:
        async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as sock:
          async def auth(s,token):
            assert (await s.receive_json())['type']=='auth_required';await s.send_json({'type':'auth','access_token':token});assert (await s.receive_json())['type']=='auth_ok'
          await auth(sock,tokens[0]);sequence=count(1)
          async def ask(op,*,ok=True,ws=sock,**extra):
            ident=next(sequence);await ws.send_json({'id':ident,'type':comp+'/'+op,**extra});answer=await ws.receive_json(timeout=8)
            assert answer['id']==ident and answer['success'] is ok,(op,answer)
            return answer.get('result')
          async def grant(entity,verb,operation='grant'):
            binding=bindings[entity]
            return await ask('change',operation=operation,user_id=admin.id,zone_id=anchor,registry_id=binding.registry_id,
                            binding_revision=binding.revision,member_id=entity,action=verb)
          async def forward(entity):
            state=hass.states.get(entity);assert state.state=='off'
            proof=await ask('preview',anchor=anchor,entity=entity,revision=bindings[entity].revision,reported=state.last_updated.isoformat(),action='turn_on')
            result=await ask('confirm',proof=proof['proof']);assert result['status']=='submitted' and result['undo_candidate'],result
            await hass.async_block_till_done();assert hass.states.get(entity).state=='on' and hass.states.get(entity).context.id==result['context']
            return result
          async def force(entity,power):
            await hass.services.async_call('light','turn_'+power,{'entity_id':entity},blocking=True,context=Context(user_id=admin.id));await hass.async_block_till_done()
          async def listing(ws=sock):return await ask('zone_witnessed_undo',anchor=anchor,ws=ws)
          async def selection(ids):return await ask('zone_witnessed_undo',anchor=anchor,selected=ids)
          async def undo(id,ws=sock):return await ask('zone_witnessed_undo_confirm',anchor=anchor,receipt=id,confirmed=True,ws=ws)
          for entity in direct_lights:await grant(entity,'turn_on')
          for entity in direct_lights[1:]:await grant(entity,'turn_off')
          first=await forward(direct_lights[0])
          if not staged_undo:
            await ask('zone_witnessed_undo',ok=False,anchor=anchor)
            await grant(direct_lights[0],'turn_off')
            # Original direct action and current individual legacy Undo still
            # work; no direct-only timeline route is registered by default.
            proof=await ask('light_undo_preview',anchor=anchor,entity=direct_lights[0],candidate=first['undo_candidate'])
            assert (await ask('confirm',proof=proof['proof']))['status']=='submitted'
            await hass.async_block_till_done();assert hass.states.get(direct_lights[0]).state=='off'
            print(f'PASS genuine Core {__version__}: direct Undo timeline gate false, original individual light Undo intact',flush=True)
            return
          assert (await listing())['actions']==[]
          await grant(direct_lights[0],'turn_off');assert (await listing())['actions']==[] # no retroactive inverse grant
          submissions=[await forward(entity) for entity in direct_lights[1:]]
          newest=direct_lights[-1];await force(newest,'off');await force(newest,'on')
          result=await listing();rows=result['actions'];assert result['status']=='observed' and result['partial'] is False
          assert [row['entity'] for row in rows]==list(reversed(direct_lights[1:6])),rows
          assert not any(row['id']==raw['undo_candidate'] for row in rows for raw in submissions)
          assert all(raw['context'] not in json.dumps(result) for raw in submissions)
          assert all(row['from']=='on' and row['to']=='off' for row in rows)
          chosen=rows[-1]['id'];multi=await selection([rows[0]['id'],chosen]);assert multi['status']=='preview_only' and len(multi['actions'])==2 and multi['batch_execution_available'] is False
          assert (await undo(chosen))['status']=='unavailable' and hass.states.get(direct_lights[1]).state=='on'
          single=await selection([chosen]);assert single['actions']==[rows[-1]]
          async with web.ws_connect(url+'/api/websocket') as other,web.ws_connect(url+'/api/websocket') as denied:
            await auth(other,tokens[0]);await auth(denied,tokens[1]);assert (await listing(other))['actions']==[]
            assert (await undo(chosen,other))['status']=='unavailable'
            await ask('zone_witnessed_undo',ok=False,anchor=anchor,ws=denied)
          assert (await undo(chosen))['status']=='restored';assert hass.states.get(direct_lights[1]).state=='off'
          assert (await undo(chosen))['status']=='unavailable'
          assert all(hass.states.get(entity).state=='on' for entity in direct_lights[2:])
          rows=(await listing())['actions'];row=rows[0];assert (await selection([row['id']]))['status']=='preview_only'
          await grant(row['entity'],'turn_off','revoke');assert (await undo(row['id']))['status']=='unavailable'
          await grant(row['entity'],'turn_off');assert (await listing())['actions']==[] # new policy epoch cannot revive old witness
          await forward(direct_lights[1]);row=(await listing())['actions'][0];await selection([row['id']])
          await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER]);await hass.async_block_till_done();assert not admin.is_admin
          await ask('zone_witnessed_undo',ok=False,anchor=anchor)
          await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN]);await hass.async_block_till_done()
          assert (await undo(row['id']))['status']=='unavailable' and (await listing())['actions']==[]
          # More than the bounded candidate scan; old same-entity witnesses are
          # stale by exact Context. The newest valid leaf remains visible and
          # older unexamined evidence is explicitly partial, not fabricated.
          if '--direct-undo-cap' in sys.argv:
            entity=direct_lights[1]
            for _ in range(33):await force(entity,'off');await forward(entity)
            result=await listing();assert result['partial'] is True and [row['entity'] for row in result['actions']]==[entity],result
          await ask('scene_live_undo',ok=False,anchor=anchor,receipt=chosen,confirmed=True)
          await ask('zone_undo_range_preview',ok=False,anchor=anchor,ids=['x','y'])
        print(f'PASS genuine Core {__version__}: direct-only native Undo six original witnesses, newest stale retains older fifth; independent original grant, exact one-use selection, no scene flags/Recorder/batch; foreign/revoke/regrant/role denied',flush=True)
      finally:await hass.async_stop()
      return
    if aftercheck:
      # Feasibility only: actual stock scene activation via the existing normal
      # PilotSuite grant/preview/confirm route. Do not register an after-check,
      # persist events, change production gates or use any real device.
      from homeassistant.const import EVENT_STATE_CHANGED
      from homeassistant.core import callback,State
      from homeassistant.components.homeassistant.scene import DATA_PLATFORM
      from custom_components.pilotsuite_single_action.scene_scope import native_scene
      from test_native_workspace_install_core import assert_disposable_modules
      assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.executor','.scene_scope')
      anchor='binary_sensor.anchor';scene='scene.aftercheck_fixture'
      control=labels.async_create('PilotSuite Control').label_id;scene_label=labels.async_create('PilotSuite Zone Scene').label_id
      reg.async_update_entity(scene,area_id=area.id,labels={tag,control,scene_label})
      await hass.services.async_call('light','turn_on',{'entity_id':alt_light},blocking=True)
      await hass.async_block_till_done()
      found=native_scene(hass,anchor,scene,admin);assert found and set(found[2])=={light,alt_light},found
      binding=found[0];events=[]
      @callback
      def observe(event):
        if event.data.get('entity_id') in (light,alt_light):
          old,new=event.data.get('old_state'),event.data.get('new_state')
          if old and new and old.state!=new.state:events.append((old,new,event.context.id))
      unsubscribe=hass.bus.async_listen(EVENT_STATE_CHANGED,observe)
      baseline_listeners=hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)
      watched_scope=('scene_reloaded','entity_registry_updated','area_registry_updated','label_registry_updated','device_registry_updated','user_updated','user_removed')
      def scope_counts():return {event:hass.bus.async_listeners().get(event,0) for event in watched_scope}
      baseline_scope=scope_counts()
      if '--scene-aftercheck-browser' in sys.argv:
        # Stock login and actual normal current scene grant; only the browser
        # can explicitly preview/confirm. No test provider or simulated outcome.
        preview_comparison='--scene-preview-comparison-browser' in sys.argv
        if preview_comparison:assert natural_aftercheck and not scene_aftercheck_owner and '--scene-aftercheck-app-browser' not in sys.argv
        if preview_comparison:
          for name in ('native.py','zone.js','scene_scope.py','zone_scene_snapshot.py'):
            assert (Path(temp)/'custom_components'/comp/name).read_bytes()==(src/name).read_bytes()
        from secrets import token_urlsafe
        from homeassistant.components.http.config import async_get_and_load_store
        from custom_components.pilotsuite_single_action import native_scene_aftercheck
        assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.executor','.scene_scope','.native_scene_aftercheck')
        assert native_scene_aftercheck.SCENE_AFTERCHECK_READY is staged_aftercheck
        if natural_aftercheck:assert source_aftercheck_ready is True
        args={'anchor':anchor,'entity':scene,'revision':binding.revision}
        async def auth(socket,token=None):
          assert (await socket.receive_json())['type']=='auth_required'
          await socket.send_json({'type':'auth','access_token':token or tokens[0]})
          assert (await socket.receive_json())['type']=='auth_ok'
        async def read_other(observation_id):
          async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as socket:
            await auth(socket)
            await socket.send_json({'id':1,'type':comp+'/scene_difference',**args,
                                    'include_scene_aftercheck':True,'aftercheck_id':observation_id})
            reply=await socket.receive_json(timeout=8)
            assert reply.get('success') and reply['result']['aftercheck']=={'status':'unknown'},reply
          return True
        async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as grant_sock:
          await auth(grant_sock)
          await grant_sock.send_json({'id':1,'type':comp+'/change','operation':'grant',
              'user_id':admin.id,'zone_id':anchor,'registry_id':binding.registry_id,
              'binding_revision':binding.revision,'member_id':scene,'action':'turn_on'})
          granted=await grant_sock.receive_json(timeout=8);assert granted.get('success'),granted
          if natural_aftercheck:
            await grant_sock.send_json({'id':2,'type':comp+'/workspace','anchor':anchor})
            listed=await grant_sock.receive_json(timeout=8);assert listed['success'],listed
            exact=[row for row in listed['result']['scenes'] if row['entity']==scene]
            assert len(exact)==1 and exact[0]['revision']==binding.revision and exact[0]['aftercheck_watch_supported'] is True
            assert 'aftercheck_preview_supported' not in exact[0]
            await grant_sock.send_json({'id':3,'type':comp+'/scene_aftercheck_watch',**args,'aftercheck_id':'0'*32})
            denied=await grant_sock.receive_json(timeout=8);assert not denied['success']
        if natural_aftercheck:
          async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as reader:
            await auth(reader,tokens[1])
            await reader.send_json({'id':1,'type':comp+'/workspace','anchor':anchor})
            reply=await reader.receive_json(timeout=8)
            assert not reply.get('success') or not any(row.get('aftercheck_watch_supported') for row in reply['result'].get('scenes',[]))
            await reader.send_json({'id':2,'type':comp+'/scene_aftercheck_watch',**args,'aftercheck_id':'0'*32})
            denied=await reader.receive_json(timeout=8);assert not denied['success']
        http_store=await async_get_and_load_store(hass)
        if http_store.pending is not None:await http_store.async_promote_pending()
        provider=next(item for item in hass.auth.auth_providers if item.type=='homeassistant')
        username='fixture-native-admin';password=token_urlsafe(24)
        await provider.async_add_auth(username,password)
        credential=await provider.async_get_or_create_credentials({'username':username})
        await hass.auth.async_link_user(admin,credential)
        if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
        if '--scene-aftercheck-app-browser' in sys.argv:
          from homeassistant.components import frontend
          frontend.async_register_built_in_panel(hass,'app',frontend_url_path='fixture_pilot_app',sidebar_title='Fixture PilotSuite App',
              sidebar_icon='mdi:brain',require_admin=True,config={'addon':'fixture_pilot_app'},update=True)
        native_services=[]
        service_unsub=hass.bus.async_listen('call_service',lambda event:native_services.append((event.data.get('domain'),event.data.get('service'))))
        comparison_registry_events=[];comparison_registry_unsub=[]
        if preview_comparison:
          for event_name in ('entity_registry_updated','area_registry_updated','label_registry_updated','device_registry_updated'):
            comparison_registry_unsub.append(hass.bus.async_listen(event_name,lambda event:comparison_registry_events.append(event.event_type)))
        targets={light:'on',alt_light:'off'}
        start_states={key:hass.states.get(key) for key in targets}
        try:
          print('PILOTSUITE_PROTOCOL:'+json.dumps({'port':port,'username':username,'password':password,
                 'version':__version__,'staged':staged_aftercheck,'source_ready':source_aftercheck_ready,'natural_ready':natural_aftercheck,
                 'test_override':not natural_aftercheck,'source_sha':aftercheck_source_sha,'natural_checks':natural_aftercheck,
                 'scope':args,'targets':targets,'owner':admin.is_owner,
                 **({'preview_comparison':True,'preview_sources':{
                   name:sha256((src/name).read_bytes()).hexdigest() for name in ('native.py','zone.js','scene_scope.py','zone_scene_snapshot.py')}} if preview_comparison else {})}),flush=True)
          while line:=await hass.async_add_executor_job(sys.stdin.readline):
            command=json.loads(line);op=command.get('op');foreign=False;owner_token_removed=False
            if op=='reset':
              if not admin.is_admin:await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN])
              reg.async_update_entity(alt_light,area_id=area.id,labels={tag})
              await hass.services.async_call('light','turn_off',{'entity_id':light},blocking=True)
              await hass.services.async_call('light','turn_on',{'entity_id':alt_light},blocking=True)
              await hass.async_block_till_done()
              assert hass.states.get(light).state=='off' and hass.states.get(alt_light).state=='on'
              # Record exact start State objects before a deliberate browser confirmation.
              start_states={key:hass.states.get(key) for key in targets}
              events.clear();native_services.clear();comparison_registry_events.clear()
            elif op=='foreign':
              ident=command.get('id');assert isinstance(ident,str) and re.fullmatch(r'[a-f0-9]{32}',ident)
              foreign=await read_other(ident)
            elif op=='registry_revoke':reg.async_update_entity(alt_light,labels=set())
            elif op=='revoke':
              assert not admin.is_owner
              await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER])
            elif op=='restore':
              assert not admin.is_owner
              await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN])
            elif op=='unrelated_user':
              await hass.auth.async_update_user(viewer,name='Unrelated stock reader')
              assert not viewer.is_admin
            elif op=='remove_owner_token':
              from homeassistant.auth.models import TOKEN_TYPE_NORMAL
              from math import isfinite
              from time import time
              ident=command.get('id');assert scene_aftercheck_owner and admin.is_owner and isinstance(ident,str) and re.fullmatch(r'[a-f0-9]{32}',ident)
              exact=hass.auth.async_get_refresh_token(ident)
              assert exact is not None and exact.user is admin and exact.token_type==TOKEN_TYPE_NORMAL
              assert type(exact.expire_at) in (float,int) and isfinite(exact.expire_at) and exact.expire_at>time()
              hass.auth.async_remove_refresh_token(exact)
              owner_token_removed=hass.auth.async_get_refresh_token(ident) is None
            elif op!='audit':raise ValueError('unsupported scene browser fixture operation')
            await hass.async_block_till_done()
            context=command.get('context')
            reached=set()
            if isinstance(context,str):
              for old,new,event_ctx in events:
                if (old is start_states.get(new.entity_id) and old.state!=targets[new.entity_id]
                    and new.state==targets[new.entity_id] and new.context.id==event_ctx==context
                    and new.last_changed>old.last_changed):reached.add(new.entity_id)
            print('PILOTSUITE_ACK:'+json.dumps({'op':op,'foreign_denied':foreign,'admin':admin.is_admin,'owner_token_removed':owner_token_removed,'viewer_admin':viewer.is_admin,
                'scene_calls':native_services.count(('scene','turn_on')),'event_count':len(events),
                'exact_reached':len(reached),'targets_current':all(hass.states.get(key).state==value for key,value in targets.items()),
                'state_listener_delta':hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)-baseline_listeners,
                'scope_baseline':scope_counts()==baseline_scope,
                **({'postsetup_services':len(native_services),'postsetup_registry':len(comparison_registry_events),
                    'initial_states_unchanged':all(hass.states.get(key) is sample for key,sample in start_states.items())} if preview_comparison else {})}),flush=True)
        finally:
          for remove in comparison_registry_unsub:remove()
          service_unsub();unsubscribe()
          await hass.async_stop()
          if natural_aftercheck:assert native_scene_aftercheck.SCENE_AFTERCHECK_READY is source_aftercheck_ready is True
          else:native_scene_aftercheck.SCENE_AFTERCHECK_READY=source_aftercheck_ready
        return
      try:
        async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as sock:
          assert (await sock.receive_json())['type']=='auth_required';await sock.send_json({'type':'auth','access_token':tokens[0]});assert (await sock.receive_json())['type']=='auth_ok'
          sequence=count(1);args={'anchor':anchor,'entity':scene,'revision':binding.revision}
          watch_ids=set();notices=[]
          async def ask(op,*,ok=True,**extra):
            ident=next(sequence);await sock.send_json({'id':ident,'type':comp+'/'+op,**extra})
            while True:
              answer=await sock.receive_json(timeout=8)
              if answer.get('type')=='event':
                assert answer['id'] in watch_ids and answer['event']=={'invalidated':True},answer
                assert answer['id'] not in notices;notices.append(answer['id']);continue
              assert answer['id']==ident and answer['success'] is ok,(op,answer)
              if op=='scene_aftercheck_watch' and ok:watch_ids.add(ident)
              return answer.get('result')
          if natural_aftercheck:
            assert native_scene_aftercheck.SCENE_AFTERCHECK_READY is source_aftercheck_ready is True
          exact=await ask('scene_difference',**args,include_overlap_review=True)
          digest=exact['overlap_revision'];assert len(digest)==64
          targets={row['entity']:row['target']['state'] for row in exact['rows']}
          assert targets=={light:'on',alt_light:'off'} and {row['status'] for row in exact['rows']}=={'changed'},exact
          await ask('scene_preview',ok=False,**args)
          await ask('change',operation='grant',user_id=admin.id,zone_id=anchor,registry_id=binding.registry_id,
                    binding_revision=binding.revision,member_id=scene,action='turn_on')
          last_aftercheck_id=None
          async def activate():
            nonlocal last_aftercheck_id
            # Keep exact loaded target-state digest and authorization fresh
            # before and after each explicit actual native submission.
            before=await ask('scene_difference',**args,include_overlap_review=True)
            assert before['overlap_revision']==digest
            positions={key:hass.states.get(key) for key in targets};start=len(events)
            preview=await ask('scene_preview',**args,observe_aftercheck=True);assert preview['targets']==2 and preview['aftercheck_available'] is staged_aftercheck,preview
            last_aftercheck_id=preview.get('aftercheck_id')
            if staged_aftercheck:
              assert isinstance(last_aftercheck_id,str) and re.fullmatch(r'[a-f0-9]{32}',last_aftercheck_id) and last_aftercheck_id!=preview['proof']
            else:assert 'aftercheck_id' not in preview
            receipt=await ask('confirm',proof=preview['proof']);assert receipt['status']=='submitted' and receipt['context'],receipt
            await hass.async_block_till_done()
            for _ in range(120 if staged_aftercheck else 40):
              if all(hass.states.get(key).state==value for key,value in targets.items()):break
              await asyncio.sleep(.025)
            await hass.async_block_till_done()
            after=await ask('scene_difference',**args,include_overlap_review=True)
            assert after['overlap_revision']==digest and {row['status'] for row in after['rows']}=={'unchanged'},after
            reached={}
            for old,new,event_ctx in events[start:]:
              # Deliberately require exact event/state original context, not a
              # guessed parent/child relation or a timestamp-only match.
              if (old is positions[new.entity_id] and old.state!=targets[new.entity_id] and new.state==targets[new.entity_id]
                  and new.context.id==receipt['context']==event_ctx and new.last_changed>old.last_changed):
                assert new.entity_id not in reached;reached[new.entity_id]=new
            return receipt,reached
          first,reached=await activate();assert set(reached)==set(targets),(first,[(o.entity_id,n.context.id,c) for o,n,c in events])
          assert all(hass.states.get(id) is state for id,state in reached.items())
          async def review():
            reference={'aftercheck_id':last_aftercheck_id} if last_aftercheck_id else {}
            return (await ask('scene_difference',**args,include_scene_aftercheck=True,**reference))['aftercheck']
          async def complete_review():
            if staged_aftercheck:
              await asyncio.sleep(2.05)
              assert hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)==baseline_listeners
              assert await review()=={'status':'unknown'},'no disclosure before watch'
              await ask('scene_aftercheck_watch',**args,aftercheck_id=last_aftercheck_id)
            result=await review()
            if not staged_aftercheck:assert result=={'status':'unknown'},result
            else:assert result.get('aftercheck_id')==last_aftercheck_id,result
            return result
          def statuses(result):return {row['entity']:row['status'] for row in result['rows']}
          inspected=await complete_review()
          first_aftercheck_id=last_aftercheck_id
          if staged_aftercheck:
            assert inspected['status']=='observed' and statuses(inspected)=={light:'reached_currently_target',alt_light:'reached_currently_target'},inspected
            assert (await ask('scene_difference',**args,include_scene_aftercheck=True))['aftercheck']=={'status':'unknown'}
            assert (await ask('scene_difference',**args,include_scene_aftercheck=True,aftercheck_id='0'*32))['aftercheck']=={'status':'unknown'}
            await ask('scene_difference',ok=False,**args,aftercheck_id=first_aftercheck_id)
            await ask('scene_difference',ok=False,**args,include_scene_aftercheck=True,aftercheck_id=first['context'])
            async with web.ws_connect(url+'/api/websocket') as other:
              await other.receive_json();await other.send_json({'type':'auth','access_token':tokens[0]});assert (await other.receive_json())['type']=='auth_ok'
              await other.send_json({'id':1,'type':comp+'/scene_difference',**args,'include_scene_aftercheck':True,'aftercheck_id':first_aftercheck_id})
              foreign=await other.receive_json();assert foreign['success'] and foreign['result']['aftercheck']=={'status':'unknown'},foreign
          # A later distinct native light action cannot be attributed to the
          # submitted scene, even though its current target digest is identical.
          if staged_aftercheck:
            # One result per observed invocation: use a distinct complete
            # actual scene run for the then-changed case, never re-read first.
            assert await review()=={'status':'unknown'}
            await hass.services.async_call('light','turn_off',{'entity_id':light},blocking=True)
            await hass.services.async_call('light','turn_on',{'entity_id':alt_light},blocking=True)
            await hass.async_block_till_done()
            first_changed,reached=await activate();assert set(reached)==set(targets)
          else:first_changed=first
          later=Context(user_id=admin.id);assert later.id!=first_changed['context']
          await hass.services.async_call('light','turn_off',{'entity_id':light},blocking=True,context=later)
          await hass.async_block_till_done()
          changed=hass.states.get(light);assert changed.state=='off' and changed.context.id==later.id and changed.last_changed>reached[light].last_changed
          assert events[-1][0] is reached[light] and events[-1][1] is changed and events[-1][2]==later.id
          if staged_aftercheck:
            inspected=await complete_review();assert inspected['status']=='observed' and statuses(inspected)=={light:'reached_then_changed',alt_light:'reached_currently_target'},inspected
          second,partial=await activate();assert set(partial)=={light},(second,partial)
          inspected=await complete_review()
          if staged_aftercheck:
            assert last_aftercheck_id!=first_aftercheck_id
            assert inspected['status']=='unknown' and statuses(inspected)=={light:'reached_currently_target',alt_light:'unknown'},inspected
            assert (await ask('scene_difference',**args,include_scene_aftercheck=True,aftercheck_id=first_aftercheck_id))['aftercheck']=={'status':'unknown'}
            await ask('scene_difference',ok=False,**{**args,'revision':'bad'},include_scene_aftercheck=True,aftercheck_id=first_aftercheck_id)
            assert await review()=={'status':'unknown'}
          third,noop=await activate();assert not noop and len({first['context'],second['context'],third['context']})==3
          inspected=await complete_review()
          if staged_aftercheck:assert inspected['status']=='unknown' and statuses(inspected)=={light:'unknown',alt_light:'unknown'},inspected
          if staged_aftercheck:
            from custom_components.pilotsuite_single_action.parameters import native_component
            player=native_component(hass,'light').get_entity(alt_light)
            async def reset_fixture():
              await hass.services.async_call('light','turn_off',{'entity_id':light},blocking=True)
              await hass.services.async_call('light','turn_on',{'entity_id':alt_light},blocking=True)
              await hass.async_block_till_done()
            await reset_fixture();player.aftercheck_wrong_context=True
            wrong,matched=await activate();assert set(matched)=={light}
            inspected=await complete_review();assert inspected['status']=='unknown' and statuses(inspected)=={light:'reached_currently_target',alt_light:'unknown'},inspected
            await reset_fixture();player.aftercheck_delay=True
            late,matched=await activate();assert set(matched)==set(targets) # actual context eventually arrives, beyond finite capture
            inspected=await complete_review();assert inspected['status']=='unknown' and statuses(inspected)=={light:'reached_currently_target',alt_light:'unknown'},inspected
            # Role withdrawal on the same socket cancels an active listener,
            # not only a finished retained receipt, and cannot revive after restore.
            await reset_fixture()
            preview=await ask('scene_preview',**args,observe_aftercheck=True);assert preview['aftercheck_available']
            last_aftercheck_id=preview['aftercheck_id']
            assert (await ask('confirm',proof=preview['proof']))['status']=='submitted'
            assert hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)==baseline_listeners+1
            await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER]);await hass.async_block_till_done()
            assert not admin.is_admin
            assert hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)==baseline_listeners and scope_counts()==baseline_scope
            await ask('scene_difference',ok=False,**args,include_scene_aftercheck=True,aftercheck_id=last_aftercheck_id)
            await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN]);await hass.async_block_till_done()
            assert admin.is_admin
            assert await review()=={'status':'unknown'}
            # Closing the exact socket during finite observation releases its
            # state listener immediately; same actor's other socket cannot read it.
            await reset_fixture()
            async with web.ws_connect(url+'/api/websocket') as other:
              await other.receive_json();await other.send_json({'type':'auth','access_token':tokens[0]});assert (await other.receive_json())['type']=='auth_ok'
              await other.send_json({'id':1,'type':comp+'/scene_preview',**args,'observe_aftercheck':True})
              preview=(await other.receive_json())['result'];assert preview['aftercheck_available']
              await other.send_json({'id':2,'type':comp+'/confirm','proof':preview['proof']})
              reply=await other.receive_json();assert reply['success'] and reply['result']['status']=='submitted'
              assert hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)==baseline_listeners+1
            for _ in range(40):
              if hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)==baseline_listeners:break
              await asyncio.sleep(.025)
            assert hass.bus.async_listeners().get(EVENT_STATE_CHANGED,0)==baseline_listeners and scope_counts()==baseline_scope
            assert await review()=={'status':'unknown'}
            # Re-arm fresh full no-op so the stale loaded target digest test
            # below still invalidates an actual existing private cohort.
            _,_=await activate();await complete_review()
          # Saved values change without registry membership/revision change.
          loaded=hass.data[DATA_PLATFORM].entities[scene];saved=loaded.scene_config.states[light]
          loaded.scene_config.states[light]=State(light,'off',{})
          assert native_scene(hass,anchor,scene,admin)[0]==binding
          await ask('scene_difference',ok=False,**args,overlap_revision=digest)
          if staged_aftercheck:assert await review()=={'status':'unknown'}
          loaded.scene_config.states[light]=saved
          reg.async_update_entity(alt_light,labels=set())
          assert native_scene(hass,anchor,scene,admin) is None
          await ask('scene_difference',ok=False,**args,include_overlap_review=True)
          await ask('scene_preview',ok=False,**args)
        print(f'PASS genuine Core {__version__}: existing native scene exact two changed leaves same submitted event/state context; later distinct context; partial one no-op and full no-op unproven; saved target digest and ACL/membership withdrawal stay closed; staged aftercheck={staged_aftercheck}',flush=True)
      finally:
        unsubscribe();await hass.async_stop()
        if natural_aftercheck:assert native_scene_aftercheck.SCENE_AFTERCHECK_READY is source_aftercheck_ready is True
        else:native_scene_aftercheck.SCENE_AFTERCHECK_READY=source_aftercheck_ready
      return
    if departure:
      try:await run_departure_coverage(hass,temp,comp,light,admin,tokens[0],url,labels,tag,area,reg)
      finally:await hass.async_stop()
      return
    if mixed_dry:
      # Preserve the ordinary overlap actor exactly. Only the mixed helper
      # needs a new nonowner admin; its independent session is torn down first.
      actor=admin if not overlap else await hass.auth.async_create_user('Scoped dry test admin',group_ids=[GROUP_ID_ADMIN])
      if overlap:
        assert not actor.is_owner
        refresh=await hass.auth.async_create_refresh_token(actor,client_id=url+'/')
        token=hass.auth.async_create_access_token(refresh)
      else:token=tokens[0]
      try:
        try:await run_mixed_scene_dry(hass,temp,comp,light,actor,token,url,labels,tag,area,reg)
        finally:
          if overlap:
            await hass.auth.async_remove_user(actor);await hass.async_block_till_done()
      except BaseException:
        await hass.async_stop()
        raise
      if not overlap:
        await hass.async_stop()
        return
    if overlap:
      from custom_components.pilotsuite_single_action.scene_scope import native_scene
      from custom_components.pilotsuite_single_action.parameters import native_component
      from homeassistant.components.homeassistant.scene import DATA_PLATFORM
      anchor='binary_sensor.anchor';scene='scene.saved_overlap_fixture'
      control=labels.async_create('PilotSuite Control').label_id;scene_label=labels.async_create('PilotSuite Zone Scene').label_id
      reg.async_update_entity(scene,area_id=area.id,labels={tag,control,scene_label})
      for key in ('same','ambiguous','group','toggle','disabled','homonym'):
        reg.async_update_entity('automation.'+key+'_fixture',area_id=area.id,labels={tag})
      await hass.services.async_call('automation','turn_off',{'entity_id':'automation.disabled_fixture'},blocking=True)
      await hass.async_block_till_done()
      found=native_scene(hass,anchor,scene,admin);assert found,scene
      try:
        async with ClientSession() as web,web.ws_connect(url+'/api/websocket') as sock:
          await sock.receive_json();await sock.send_json({'type':'auth','access_token':tokens[0]});assert (await sock.receive_json())['type']=='auth_ok'
          sequence=count(1);args={'anchor':anchor,'entity':scene,'revision':found[0].revision}
          async def ask(**extra):
            await sock.send_json({'id':next(sequence),'type':comp+'/scene_difference',**args,**extra});return await sock.receive_json()
          plain=await ask();assert plain.get('success') and 'overlap_revision' not in plain['result']
          initial=await ask(include_overlap_review=True);assert initial.get('success'),initial
          token=initial['result']['overlap_revision'];review=await ask(overlap_revision=token)
          assert review.get('success') and review['result']['overlap_review']=={'revision':token,'coverage':'literal_zone_rules_only',
            'rows':[{'rule':'automation.chain_fixture','rule_name':'Chain Fixture','entity':light,'direction':'on'}],'truncated':False},review
          loaded=native_component(hass,'automation').get_entity('automation.chain_fixture');raw=loaded.raw_config
          loaded.raw_config={**raw,'actions':[{'action':'light.turn_off','target':{'entity_id':light}}]}
          revised=await ask(overlap_revision=token);assert revised.get('success') and revised['result']['overlap_review']['rows']==[],revised
          loaded.raw_config=raw
          reg.async_update_entity('automation.chain_fixture',labels=set())
          revised=await ask(overlap_revision=token);assert revised.get('success') and revised['result']['overlap_review']['rows']==[],revised
          reg.async_update_entity('automation.chain_fixture',labels={tag})
          obj=hass.data[DATA_PLATFORM].entities[scene];saved=obj.scene_config.states[light]
          from homeassistant.core import State
          obj.scene_config.states[light]=State(light,'on',{'color_mode':'onoff'})
          assert not (await ask(overlap_revision=token)).get('success')
          obj.scene_config.states[light]=saved
          assert hass.states.get(light).state=='off'
          # COPIED draft, independent exact native original with two leaves;
          # scope the extra fixture only for these assertions. No activation,
          # and do not alter any of the original NEW/saved checks below.
          from homeassistant.const import EVENT_CALL_SERVICE
          copy_scene='scene.copy_overlap_fixture';copy_old={key:reg.async_get(key) for key in (copy_scene,alt_light)}
          copy_calls=[];remove_copy=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:copy_calls.append(event.data))
          try:
            reg.async_update_entity(copy_scene,area_id=area.id,labels={tag,control,scene_label})
            reg.async_update_entity(alt_light,area_id=area.id,labels={tag})
            await hass.async_block_till_done()
            copied=native_scene(hass,anchor,copy_scene,admin);assert copied and set(copied[2])=={light,alt_light},copied
            copy_args={'anchor':anchor,'entity':copy_scene,'revision':copied[0].revision}
            async def ask_copy(socket=sock,**extra):
              await socket.send_json({'id':next(sequence),'type':comp+'/scene_difference',**copy_args,**extra});return await socket.receive_json()
            original=await ask_copy(include_overlap_review=True);assert original.get('success'),original
            copy_token=original['result']['overlap_revision'];selected=[{'entity':light,'state':'on'}]
            copy_fields={'overlap_revision':copy_token,'draft_overlap':selected}
            changed=await ask_copy(**copy_fields);assert changed.get('success'),changed
            assert changed['result']['rows']==original['result']['rows'] and changed['result']['draft_overlap']=={
              'desired':selected,'status':'observed','scope_revision':copy_token,'coverage':'literal_zone_rules_only',
              'rows':[{'rule':'automation.same_fixture','rule_name':'Same fixture','entity':light,'direction':'off'}],'truncated':False},changed
            # Deselect the first leaf. Its existing configured opposite rule
            # is not advice about this COPY's selected target set.
            only_other=await ask_copy(overlap_revision=copy_token,draft_overlap=[{'entity':alt_light,'state':'on'}])
            assert only_other.get('success') and only_other['result']['draft_overlap']['rows']==[],only_other
            for invalid in ({'draft_overlap':selected},{**copy_fields,'draft_overlap':selected*2},
                            {**copy_fields,'draft_overlap':[{'entity':'light.nonexistent_fixture','state':'off'}]},
                            {**copy_fields,'draft_overlap':[{'entity':light,'state':'off','brightness':12}]},
                            {**copy_fields,'mixed_dry_only':False},{**copy_fields,'include_scene_aftercheck':True},
                            {**copy_fields,'include_overlap_review':True}):
              assert not (await ask_copy(**invalid)).get('success'),invalid
            copied_obj=hass.data[DATA_PLATFORM].entities[copy_scene];copy_saved=copied_obj.scene_config.states[alt_light]
            try:
              copied_obj.scene_config.states[alt_light]=State(alt_light,'on',{'color_mode':'onoff'})
              assert not (await ask_copy(**copy_fields)).get('success'),'unselected original leaf revision must still match'
            finally:copied_obj.scene_config.states[alt_light]=copy_saved
            reg.async_update_entity(alt_light,labels=set())
            assert not (await ask_copy(**copy_fields)).get('success'),'withdrawn unselected original leaf denies copy'
            reg.async_update_entity(alt_light,labels={tag})
            async with web.ws_connect(url+'/api/websocket') as denied_copy:
              await denied_copy.receive_json();await denied_copy.send_json({'type':'auth','access_token':tokens[1]});assert (await denied_copy.receive_json())['type']=='auth_ok'
              assert not (await ask_copy(denied_copy,**copy_fields)).get('success')
            other_refresh=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
            try:
              async with web.ws_connect(url+'/api/websocket') as other_copy:
                await other_copy.receive_json();await other_copy.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(other_refresh)});assert (await other_copy.receive_json())['type']=='auth_ok'
                assert not (await ask_copy(other_copy,**copy_fields)).get('success')
            finally:hass.auth.async_remove_refresh_token(other_refresh)
            assert hass.states.get(light).state==hass.states.get(alt_light).state=='off' and not copy_calls,copy_calls
            print('PASS genuine COPY static opposition on exact edited subset, original digest/session/withdrawal and no calls',flush=True)
          finally:
            remove_copy()
            for key,entry in copy_old.items():reg.async_update_entity(key,area_id=entry.area_id,labels=entry.labels)
            await hass.async_block_till_done()
          # Unsaved NEW light draft: same capture read and literal rule projector,
          # no scene IDs, no actuator/receipt and exact desired echo.
          from homeassistant.const import EVENT_CALL_SERVICE
          draft_calls=[];remove_draft=hass.bus.async_listen(EVENT_CALL_SERVICE,lambda event:draft_calls.append(event.data))
          async def draft_request(fields,socket=sock):
            await socket.send_json({'id':next(sequence),'type':comp+'/scene_capture_preview','anchor':anchor,**fields})
            return await socket.receive_json()
          try:
            capture=(await draft_request({}))['result'];assert capture['draft_overlap_capability']['schema']=='pilotsuite/draft-overlap/1' and 'draft_overlap' not in capture
            scope=capture['draft_overlap_capability']['scope_revision'];assert re.fullmatch('[a-f0-9]{64}',scope)
            desired=[{'entity':light,'state':'off'}]
            fields={'draft_overlap':desired,'draft_overlap_scope':scope}
            new_draft=(await draft_request(fields))['result']
            assert new_draft['rows']==capture['rows'] and new_draft['draft_overlap']=={'desired':desired,'status':'observed','scope_revision':scope,'coverage':'literal_zone_rules_only',
                'rows':[{'rule':'automation.chain_fixture','rule_name':'Chain Fixture','entity':light,'direction':'on'}],'truncated':False},new_draft
            assert not (await draft_request({'draft_overlap':desired})).get('success')
            assert not (await draft_request({**fields,'draft_overlap':desired*2})).get('success')
            assert not (await draft_request({**fields,'draft_overlap':[{'entity':light,'state':'off','brightness':128}]})).get('success')
            foreign=[{'entity':'light.nonexistent_fixture','state':'off'}]
            assert (await draft_request({**fields,'draft_overlap':foreign}))['result']['draft_overlap']=={'desired':foreign,'status':'unknown','scope_revision':scope}
            original_labels=set(reg.async_get(light).labels)
            reg.async_update_entity(light,labels=set())
            withdrawn=(await draft_request(fields))['result']['draft_overlap'];assert withdrawn['desired']==desired and withdrawn['status']=='unknown' and withdrawn['scope_revision']!=scope
            reg.async_update_entity(light,labels=original_labels)
            assert not draft_calls and hass.states.get(light).state=='off'
          finally:remove_draft()
          async with web.ws_connect(url+'/api/websocket') as denied:
            await denied.receive_json();await denied.send_json({'type':'auth','access_token':tokens[1]});assert (await denied.receive_json())['type']=='auth_ok'
            await denied.send_json({'id':1,'type':comp+'/scene_difference',**args,'overlap_revision':token});assert not (await denied.receive_json()).get('success')
            await denied.send_json({'id':2,'type':comp+'/scene_capture_preview','anchor':anchor,**fields});assert not (await denied.receive_json()).get('success')
          # Exact entity-id reuse with fresh HA Registry UUID must invalidate
          # the old capture scope even when current State and assignment match.
          old_entry=reg.async_get(light);old_state=hass.states.get(light)
          reg.async_remove(light);hass.states.async_remove(light)
          await hass.async_block_till_done()
          replacement=reg.async_get_or_create('light',old_entry.platform,'replacement_new_draft_fixture',suggested_object_id=light.split('.',1)[1])
          assert replacement.entity_id==light and replacement.id!=old_entry.id,(replacement.entity_id,light)
          reg.async_update_entity(light,area_id=old_entry.area_id,labels=old_entry.labels)
          hass.states.async_set(light,old_state.state,old_state.attributes)
          await hass.async_block_till_done()
          replacement_scope=(await draft_request({}))['result']['draft_overlap_capability']['scope_revision']
          assert replacement_scope!=scope
          stale=(await draft_request(fields))['result']['draft_overlap']
          assert stale=={'desired':desired,'status':'unknown','scope_revision':replacement_scope},stale
          fresh=(await draft_request({**fields,'draft_overlap_scope':replacement_scope}))['result']['draft_overlap']
          assert fresh['status']=='observed' and fresh['scope_revision']==replacement_scope and fresh['rows']==new_draft['draft_overlap']['rows'],fresh
          assert hass.states.get(light).state=='off'
        print('PASS genuine saved-scene literal direct opposition, exact scope/revision, no switch',flush=True)
      finally:await hass.async_stop()
      return
    if stops:
      entry=reg.async_get_or_create('binary_sensor','proof_test','guard_fixture',suggested_object_id='guard_fixture')
      reg.async_update_entity(entry.entity_id,area_id=area.id,labels={tag})
      try:
        from custom_components.pilotsuite_single_action.brain_provenance import BrainBinding,project_literal_global_condition,retained_literal_condition_review
        from custom_components.pilotsuite_single_action.parameters import native_component
        loaded=native_component(hass,'automation').get_entity('automation.chain_fixture')
        binding=BrainBinding('binary_sensor.anchor','automation.chain_fixture','chain_fixture',frozenset({motion,guard_entity}))
        readable=lambda e:e in binding.inputs and admin.permissions.check_entity(e,'read')
        retained=[]
        for value in ('off','on'):
          hass.states.async_set(guard_entity,value)
          hass.states.async_set(motion,'off');await hass.async_block_till_done()
          hass.states.async_set(motion,'on');await hass.async_block_till_done()
          rows=await async_list_traces(hass,'automation','automation.chain_fixture')
          raw=await async_get_trace(hass,'automation.chain_fixture',rows[-1]['run_id'])
          run=rows[-1]['run_id'];retained.append(raw)
          result=project_literal_global_condition(raw,binding,run,loaded.raw_config,readable)
          assert result and result['outcome']==('blocked' if value=='off' else 'passed'),result
          assert result['condition']==guard_entity
          assert project_literal_global_condition(raw,binding,run,dict(loaded.raw_config,alias='changed'),readable) is None
          assert project_literal_global_condition(raw,binding,run,loaded.raw_config,lambda e:e==motion) is None
        await hass.services.async_call('automation','trigger',{'entity_id':binding.rule,'skip_condition':False},blocking=True)
        await hass.async_block_till_done()
        rows=await async_list_traces(hass,'automation','automation.chain_fixture')
        manual=await async_get_trace(hass,'automation.chain_fixture',rows[-1]['run_id'])
        assert project_literal_global_condition(manual,binding,rows[-1]['run_id'],loaded.raw_config,readable) is None
        nested=native_component(hass,'automation').get_entity('automation.nested_fixture')
        nested_rows=await async_list_traces(hass,'automation','automation.nested_fixture')
        nested_raw=await async_get_trace(hass,'automation.nested_fixture',nested_rows[-1]['run_id'])
        assert nested_raw['script_execution']=='finished'
        nested_binding=BrainBinding(binding.anchor,'automation.nested_fixture','nested_fixture',binding.inputs)
        assert project_literal_global_condition(nested_raw,nested_binding,nested_rows[-1]['run_id'],nested.raw_config,readable) is None
        result=retained_literal_condition_review([manual,*reversed(retained)],binding,loaded.raw_config,readable)
        assert result=={'status':'observed','coverage':'retained_qualified_only','condition':guard_entity,'qualified':2,
          'blocked':1,'passed':1,'oldest':retained[0]['timestamp']['start'].isoformat()},result
        # Newest five unknown records must never search older retained positives.
        assert retained_literal_condition_review([manual]*5+retained,binding,loaded.raw_config,readable)=={'status':'unknown','coverage':'retained_qualified_only'}
        async with ClientSession() as web, web.ws_connect(url+'/api/websocket') as sock:
          assert (await sock.receive_json())['type']=='auth_required'
          await sock.send_json({'type':'auth','access_token':tokens[0]});assert (await sock.receive_json())['type']=='auth_ok'
          sequence=count(1)
          async def ask(operation,**args):
            await sock.send_json({'id':next(sequence),'type':comp+'/'+operation,**args});return await sock.receive_json()
          topology=await ask('brain_topology',anchor=binding.anchor,include_stop_review=True)
          assert topology.get('success'),topology
          scope=next(row['stop_review'] for row in topology['result']['rules'] if row['entity']==binding.rule)
          assert scope['condition']==guard_entity
          assert all('stop_review' not in row for row in topology['result']['rules'] if row['entity']!=binding.rule)
          args={'anchor':binding.anchor,'rule':binding.rule,'revision':scope['revision']}
          reply=await ask('rule_stop_review',**args)
          assert reply.get('success') and reply['result']=={**args,**result},reply
          raw_config=loaded.raw_config
          loaded.raw_config=dict(raw_config,alias='revision changed')
          assert not (await ask('rule_stop_review',**args)).get('success')
          loaded.raw_config=raw_config
          reg.async_update_entity(guard_entity,labels=set())
          assert not (await ask('rule_stop_review',**args)).get('success')
          reg.async_update_entity(guard_entity,labels={tag})
          for token in (tokens[1],):
            async with web.ws_connect(url+'/api/websocket') as denied:
              await denied.receive_json();await denied.send_json({'type':'auth','access_token':token});assert (await denied.receive_json())['type']=='auth_ok'
              await denied.send_json({'id':1,'type':comp+'/rule_stop_review',**args});assert not (await denied.receive_json()).get('success')
          other_refresh=await hass.auth.async_create_refresh_token(admin,client_id=url+'/')
          async with web.ws_connect(url+'/api/websocket') as other:
            await other.receive_json();await other.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(other_refresh)});assert (await other.receive_json())['type']=='auth_ok'
            await other.send_json({'id':1,'type':comp+'/rule_stop_review',**args});assert not (await other.receive_json()).get('success')
        print('PASS genuine native selected-rule WS receipt, current revision/scope/actor/session bound',flush=True)
        print('PASS genuine read-only literal global stop projection: blocked, passed, revision and ACL denial, manual/nested unknown, bounded denominator',flush=True)
      finally:await hass.async_stop()
      return
    if overview:
      from custom_components.pilotsuite_single_action import native
      anchor='binary_sensor.anchor'
      alt_anchor='binary_sensor.overview_anchor'
      alt_tag=labels.async_create('Overview Fixture Zone').label_id
      alt_area=area_registry.async_get(hass).async_create('Overview area',labels={alt_tag})
      for name in ('overview_anchor','overview_motion'):
        entry=reg.async_get_or_create('binary_sensor','proof_test',name,suggested_object_id=name)
        reg.async_update_entity(entry.entity_id,area_id=alt_area.id,labels={top,alt_tag} if name=='overview_anchor' else {alt_tag})
      for entity in ('automation.overview_fixture','timer.overview_fixture','light.alternate_fixture'):
        reg.async_update_entity(entity,area_id=alt_area.id,labels={alt_tag})
      hass.states.async_set(alt_anchor,'off',{'device_class':'occupancy'})
      await hass.async_block_till_done()
      async def overview_query(token,anchors=(anchor,alt_anchor)):
        async with ClientSession() as session, session.ws_connect(url+'/api/websocket') as ws:
          assert (await ws.receive_json())['type']=='auth_required'
          await ws.send_json({'type':'auth','access_token':token})
          assert (await ws.receive_json())['type']=='auth_ok'
          await ws.send_json({'id':1,'type':comp+'/brain_overview_active_paths','anchors':list(anchors)})
          return await ws.receive_json()
      try:
        assert native.OVERVIEW_ACTIVE_PATHS_READY is False
        assert not (await overview_query(tokens[0]))['success']
        native.OVERVIEW_ACTIVE_PATHS_READY=True # disposable proof only
        if overview_browser:
          from secrets import token_urlsafe
          from homeassistant.components.http.config import async_get_and_load_store
          from test_native_workspace_install_core import assert_disposable_modules
          assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.brain_provenance')
          http_store=await async_get_and_load_store(hass)
          if http_store.pending is not None:await http_store.async_promote_pending()
          provider=next(item for item in hass.auth.auth_providers if item.type=='homeassistant')
          username='fixture-native-admin';password=token_urlsafe(24)
          await provider.async_add_auth(username,password)
          credential=await provider.async_get_or_create_credentials({'username':username})
          await hass.auth.async_link_user(admin,credential)
          if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
          if '--overview-live-app-browser' in sys.argv:
            from homeassistant.components import frontend
            frontend.async_register_built_in_panel(hass,'app',frontend_url_path='fixture_pilot_app',
                sidebar_title='Fixture PilotSuite App',sidebar_icon='mdi:brain',require_admin=True,
                config={'addon':'fixture_pilot_app'},update=True)
          alt_motion='binary_sensor.overview_motion';alt_rule='automation.overview_fixture'
          alt_timer='timer.overview_fixture';alt_light='light.alternate_fixture'
          fixture_zones={anchor:(motion,'automation.chain_fixture',timer,light),
                         alt_anchor:(alt_motion,alt_rule,alt_timer,alt_light)}
          for sensor,_,_,_ in fixture_zones.values():
            hass.states.async_set(sensor,'off',{'device_class':'motion'})
          await hass.async_block_till_done()
          async def call_fixture(domain,action,entity):
            await hass.services.async_call(domain,action,{'entity_id':entity},blocking=True,context=Context())
            await hass.async_block_till_done()
          async def run_zone(key):
            sensor,rule,zone_timer,zone_light=fixture_zones[key]
            assert hass.states.get(rule).state=='on'
            await call_fixture('light','turn_off',zone_light)
            await call_fixture('timer','cancel',zone_timer)
            hass.states.async_set(sensor,'off',{'device_class':'motion'})
            await hass.async_block_till_done()
            hass.states.async_set(sensor,'on',{'device_class':'motion'},context=Context())
            await hass.async_block_till_done()
          def report_states():
            return {entity:{'state':hass.states.get(entity).state,'context':hass.states.get(entity).context.id}
                    for row in fixture_zones.values() for entity in row}
          print('PILOTSUITE_PROTOCOL:'+json.dumps({'port':port,'username':username,'password':password,
                 'version':__version__,'anchors':[anchor,alt_anchor],'gate_default_denied':True}),flush=True)
          while line:=await hass.async_add_executor_job(sys.stdin.readline):
            op=line.strip()
            if op=='run_a':await run_zone(anchor)
            elif op=='run_b':await run_zone(alt_anchor)
            elif op=='disable_b':await call_fixture('automation','turn_off',alt_rule)
            elif op=='enable_b':await call_fixture('automation','turn_on',alt_rule)
            elif op=='manual_b_off':await call_fixture('light','turn_off',alt_light)
            elif op=='manual_b_on':await call_fixture('light','turn_on',alt_light)
            elif op=='reassign_b':reg.async_update_entity(alt_light,area_id=area.id,labels={tag})
            elif op=='restore_b':reg.async_update_entity(alt_light,area_id=alt_area.id,labels={alt_tag})
            elif op=='revoke':await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_USER])
            elif op=='restore_admin':await hass.auth.async_update_user(admin,group_ids=[GROUP_ID_ADMIN])
            elif op!='audit':raise ValueError('unsupported live overview fixture operation')
            await hass.async_block_till_done()
            selected={}
            if admin.is_admin:
              for key in fixture_zones:
                result=await query(tokens[0],key)
                assert result['success'],result
                selected[key]=result['result']
            print('PILOTSUITE_ACK:'+json.dumps({'op':op,'admin':admin.is_admin,'states':report_states(),'selected':selected}),flush=True)
          return
        for sensor in (motion,'binary_sensor.overview_motion'):
          # The production resolver requires the current binary sensor to
          # actually identify motion/occupancy/presence. Preserve the same
          # device class as the already-proven selected-zone fixture.
          hass.states.async_set(sensor,'off',{'device_class':'motion'})
          await hass.async_block_till_done()
          hass.states.async_set(sensor,'on',{'device_class':'motion'},context=Context())
          await hass.async_block_till_done()
        positive=await overview_query(tokens[0])
        assert positive['success'],positive
        rows={row['anchor']:row for row in positive['result']['zones']}
        assert set(rows)=={anchor,alt_anchor} and all(len(row['paths'])==1 for row in rows.values()),positive
        assert rows[anchor]['paths'][0]['output']==light,positive
        assert rows[alt_anchor]['paths'][0]['output']=='light.alternate_fixture',positive
        # Independently prove the same current evidence via each selected
        # zone. The aggregate must not project a weaker proof.
        for selected in (anchor,alt_anchor):
          single=await query(tokens[0],selected)
          assert single['success'] and len(single['result']['active_paths'])==1,single
          path=single['result']['active_paths'][0]
          assert rows[selected]['paths']==[{'timer':path['timer'],'output':path['light'],
              'finishes_at':path['finishes_at'],'timer_updated':path['timer_updated'],
              'output_updated':path['light_updated'],'timer_context':path['timer_context'],
              'output_context':path['light_context']}],(single,positive)
        assert not (await overview_query(tokens[1]))['success']
        assert not (await overview_query(tokens[0],(anchor,)))['success']
        if reenable_proof:
          from test_native_workspace_install_core import assert_disposable_modules
          assert_disposable_modules(Path(temp)/'custom_components'/comp,'','.native','.brain_provenance')
          alt_rule='automation.overview_fixture';alt_timer='timer.overview_fixture';alt_light='light.alternate_fixture'
          old_context=hass.states.get(alt_timer).context.id
          assert old_context and hass.states.get(alt_light).context.id==old_context
          async def call(domain,action,entity):
            await hass.services.async_call(domain,action,{'entity_id':entity},blocking=True,context=Context())
            await hass.async_block_till_done()
          async def verify_empty():
            assert hass.states.get(alt_timer).state=='active' and hass.states.get(alt_light).state=='on'
            assert hass.states.get(alt_timer).context.id==hass.states.get(alt_light).context.id==old_context
            selected=await query(tokens[0],alt_anchor)
            assert selected['success'] and selected['result']['active_paths']==[] and selected['result']['runs'],selected
            current=await overview_query(tokens[0]);assert current['success'],current
            rows={row['anchor']:row for row in current['result']['zones']}
            assert len(rows[anchor]['paths'])==1 and rows[alt_anchor]['paths']==[],current
          await call('automation','turn_off',alt_rule)
          assert hass.states.get(alt_rule).state=='off';await verify_empty()
          await call('automation','turn_on',alt_rule)
          assert hass.states.get(alt_rule).state=='on';await verify_empty()
          current_enabled_since=hass.states.get(alt_rule).last_changed
          print('PASS genuine off then re-enable without fresh event: old timer/light contexts unchanged, selected and overview no current path, historical retained',flush=True)
          await call('light','turn_off',alt_light)
          await call('timer','cancel',alt_timer)
          hass.states.async_set('binary_sensor.overview_motion','off',{'device_class':'motion'})
          await hass.async_block_till_done()
          hass.states.async_set('binary_sensor.overview_motion','on',{'device_class':'motion'},context=Context())
          await hass.async_block_till_done()
          assert hass.states.get(alt_rule).last_changed==current_enabled_since
          assert hass.states.get('binary_sensor.overview_motion').last_changed>current_enabled_since
          selected=await query(tokens[0],alt_anchor)
          assert selected['success'] and len(selected['result']['active_paths'])==1,selected
          new_path=selected['result']['active_paths'][0]
          assert new_path['timer_context']!=old_context and new_path['timer_context']==new_path['light_context']
          current=await overview_query(tokens[0]);assert current['success'],current
          rows={row['anchor']:row for row in current['result']['zones']}
          assert len(rows[anchor]['paths'])==1 and rows[alt_anchor]['paths']==[
            {'timer':new_path['timer'],'output':new_path['light'],'finishes_at':new_path['finishes_at'],
             'timer_updated':new_path['timer_updated'],'output_updated':new_path['light_updated'],
             'timer_context':new_path['timer_context'],'output_context':new_path['light_context']}],current
          print(f'PASS genuine Core {__version__} fresh trigger strictly after enable, exact new timer/output context and separate historical receipts; unchanged other zone',flush=True)
        # A binary state without its verified class is not a motion
        # witness, even though its timer and output still share a context.
        hass.states.async_set('binary_sensor.overview_motion','on',{})
        unknown=await overview_query(tokens[0])
        assert unknown['success'],unknown
        unknown_rows={row['anchor']:row for row in unknown['result']['zones']}
        assert len(unknown_rows[anchor]['paths'])==1 and unknown_rows[alt_anchor]['paths']==[],unknown
        hass.states.async_set('binary_sensor.overview_motion','on',{'device_class':'motion'})
        restored=await overview_query(tokens[0])
        assert restored['success'] and all(len(row['paths'])==1 for row in restored['result']['zones']),restored
        reg.async_update_entity('light.alternate_fixture',labels=set())
        revoked=await overview_query(tokens[0])
        assert revoked['success'],revoked
        rows={row['anchor']:row for row in revoked['result']['zones']}
        assert len(rows[anchor]['paths'])==1 and rows[alt_anchor]['paths']==[],revoked
        print('PASS two distinct real inert Core current paths, gate, scope, roster, label revocation',flush=True)
      finally:
        native.OVERVIEW_ACTIVE_PATHS_READY=False
        await hass.async_stop()
      return

    if '--styx-example' in sys.argv:
      from custom_components.pilotsuite_single_action.dialog import scoped_presence_example, answer
      zone='binary_sensor.anchor'
      sample=scoped_presence_example(hass,reg,admin,zone)
      assert sample=={'area':area.name,'draft':f'„{area.name}“: Ist das Präsenzsignal aktiv?'},sample
      assert answer(hass,admin,sample['draft'],None)['code']=='presence'
      assert scoped_presence_example(hass,reg,admin,motion) is None
      values=(('fixture_temperature','temperature','°C','21.5','Temperatur','21,5 °C'),
              ('fixture_humidity','humidity','%','45','Luftfeuchte','45 %'),
              ('fixture_lux','illuminance','lx','30','Lux','30 lx'))
      for key,kind,unit,value,_,_ in values:
        entry=reg.async_get_or_create('sensor','proof_test',key,suggested_object_id=key)
        reg.async_update_entity(entry.entity_id,area_id=area.id,labels={tag})
        hass.states.async_set(entry.entity_id,value,{'device_class':kind,'unit_of_measurement':unit})
      await hass.async_block_till_done()
      async def dialog_query(question):
        async with ClientSession() as session,session.ws_connect(url+'/api/websocket') as ws:
          assert (await ws.receive_json())['type']=='auth_required'
          await ws.send_json({'type':'auth','access_token':tokens[0]})
          assert (await ws.receive_json())['type']=='auth_ok'
          await ws.send_json({'id':1,'type':comp+'/dialog','question':question})
          response=await ws.receive_json()
          assert response['success'],response
          return response['result']
      for _,_,_,_,word,shown in values:
        result=await dialog_query(word+' '+area.name)
        assert result['code']=='measurement' and shown in result['answer'] and not result['choices'],result
      assert (await dialog_query('Helligkeit '+area.name))['code']=='type'
      duplicate=reg.async_get_or_create('sensor','proof_test','fixture_temperature_2',suggested_object_id='fixture_temperature_2')
      reg.async_update_entity(duplicate.entity_id,area_id=area.id,labels={tag})
      hass.states.async_set(duplicate.entity_id,'22',{'device_class':'temperature','unit_of_measurement':'°C'})
      assert (await dialog_query('Temperatur '+area.name))['code']=='measurement_unavailable'
      reg.async_update_entity(duplicate.entity_id,labels=set())
      other_tag=labels.async_create('Fixture shared zone').label_id
      other_area=area_registry.async_get(hass).async_create('Fixture other area',labels={other_tag})
      other_anchor=reg.async_get_or_create('binary_sensor','proof_test','other_fixture_anchor',suggested_object_id='other_fixture_anchor')
      reg.async_update_entity(other_anchor.entity_id,area_id=other_area.id,labels={top,other_tag})
      hass.states.async_set(other_anchor.entity_id,'off',{'device_class':'occupancy'})
      reg.async_update_entity('sensor.fixture_temperature',labels={tag,other_tag})
      assert (await dialog_query('Temperatur '+area.name))['code']=='measurement_unavailable'
      generic=labels.async_create('Fixture shared metadata').label_id
      reg.async_update_entity(zone,labels={top,tag,generic})
      reg.async_update_entity(other_anchor.entity_id,labels={top,other_tag,generic})
      reg.async_update_entity('sensor.fixture_temperature',labels={tag,generic})
      hass.states.async_set(zone,'unknown',{'device_class':'occupancy'})
      result=await dialog_query('Wie hoch ist die Temperatur im '+area.name+'?')
      assert result['code']=='measurement' and '21,5 °C' in result['answer'],result
      reg.async_update_entity(duplicate.entity_id,labels={top,generic})
      assert (await dialog_query('Temperatur '+area.name))['code']=='measurement_unavailable'
      reg.async_update_entity(duplicate.entity_id,labels=set())
      hass.states.async_set('sensor.fixture_temperature','unavailable',{'device_class':'temperature','unit_of_measurement':'°C'})
      assert (await dialog_query('Temperatur '+area.name))['code']=='measurement_unavailable'
      reg.async_update_entity(zone,labels={top})
      assert scoped_presence_example(hass,reg,admin,zone) is None
      print('PASS native Styx draft and explicit three current measurements via authenticated HA, ambiguous/shared/unavailable neutral',flush=True)
      await hass.async_stop()
      return

    def snap():
      return {k:{'state':hass.states.get(k).state,'context':hass.states.get(k).context.as_dict(),
                 'finishes_at':hass.states.get(k).attributes.get('finishes_at')} for k in (motion,timer,light)}
    async def service(domain, action, entity, extra=None):
      ctx=Context()
      await hass.services.async_call(domain,action,{'entity_id':entity,**(extra or {})},blocking=True,context=ctx)
      await hass.async_block_till_done()
      return {'sent':ctx.as_dict(),'states':snap()}
    try:
      if timeline_proof:
        from homeassistant.components.recorder import get_instance
        recorder=get_instance(hass)
        assert await asyncio.wait_for(asyncio.shield(recorder.async_db_ready),30)
        # Record an explicit predecessor after setup, not a startup snapshot
        # whose subscription order may vary with Core initialization.
        for action in ('turn_on','turn_off'):
          await hass.services.async_call('light',action,{'entity_id':light},blocking=True,context=Context())
          await hass.async_block_till_done()
        await recorder.async_block_till_done()
      if guarded:hass.states.async_set(guard_entity,'on')
      if '--native-browser' in sys.argv:
        from secrets import token_urlsafe
        from homeassistant.components.http.config import async_get_and_load_store
        http_store=await async_get_and_load_store(hass)
        if http_store.pending is not None:
          await http_store.async_promote_pending()
        provider=next(item for item in hass.auth.auth_providers if item.type=='homeassistant')
        username='fixture-native-admin'
        password=token_urlsafe(24)
        await provider.async_add_auth(username,password)
        credential=await provider.async_get_or_create_credentials({'username':username})
        await hass.auth.async_link_user(admin,credential)
        if (onboarding:=hass.data.get('onboarding')) is not None:
          onboarding.onboarded=True
        hass.states.async_set(motion,'off',{'device_class':'motion'})
        await hass.async_block_till_done()
        print('PILOTSUITE_PROTOCOL:'+json.dumps({'port':port,'username':username,'password':password}),flush=True)
        while line:=await hass.async_add_executor_job(sys.stdin.readline):
          op=line.strip()
          if op in ('run','blocked'):
            if guarded:hass.states.async_set(guard_entity,'unknown' if op=='blocked' else 'on')
            await service(domain,'turn_off',light)
            await service('timer','cancel',timer)
            if multi:await service('light','turn_off',alt_light)
            hass.states.async_set(motion,'off',{'device_class':'motion'})
            await hass.async_block_till_done()
            hass.states.async_set(motion,'on',{'device_class':'motion'})
          elif op=='alt' and choose:
            hass.states.async_set(guard_entity,'off')
            hass.states.async_set(motion,'off',{'device_class':'motion'})
            await hass.async_block_till_done()
            hass.states.async_set(motion,'on',{'device_class':'motion'})
          elif op=='alt_cancel' and choose:
            await service('timer','cancel',alt_timer)
          elif op=='other_off' and multi:
            await service('light','turn_off',alt_light)
          elif op=='other_on' and multi:
            await service('light','turn_on',alt_light)
          elif op=='off':
            await service(domain,'turn_off',light)
          elif op=='on':
            await service(domain,'turn_on',light)
          elif op=='restart':
            await service('timer','start',timer,{'duration':'00:23:00'})
          elif op=='cancel':
            await service('timer','cancel',timer)
          elif op=='unrelated':
            for index in range(12):
              hass.states.async_set('switch.unrelated_fixture','on' if index%2 else 'off')
              hass.states.async_set('timer.unrelated_fixture','active',
                {'finishes_at':(utcnow()+timedelta(minutes=index+1)).isoformat()})
          else:
            raise ValueError('Unsupported browser fixture command')
          await hass.async_block_till_done()
          if timeline_route:
            await recorder.async_block_till_done()
            print('PILOTSUITE_ACK:'+json.dumps({'op':op,'proven':hass.states.get(light).state=='on'}),flush=True)
          else:
            result=(await query(tokens[0]))['result']
            print('PILOTSUITE_ACK:'+json.dumps({'op':op,'proven':bool(result['active_paths'])}),flush=True)
        return
      initial=await query(tokens[0])
      assert initial.get('success') and initial['result']['active_paths']==[], initial
      if guarded:
        hass.states.async_set(guard_entity,'unknown')
        hass.states.async_set(motion,'off',{'device_class':'motion'})
        await hass.async_block_till_done()
        hass.states.async_set(motion,'on',{'device_class':'motion'})
        await hass.async_block_till_done()
        assert hass.states.get(light).state=='off' and hass.states.get(timer).state=='idle'
        assert (await query(tokens[0]))['result']['active_paths']==[]
        hass.states.async_set(guard_entity,'on')
      hass.states.async_set(motion,'off',{'device_class':'motion'})
      await hass.async_block_till_done()
      trigger=Context()
      hass.states.async_set(motion,'on',{'device_class':'motion'},context=trigger)
      if delayed:
        for _ in range(50):
          if hass.states.get(light).state=='on':
            break
          await asyncio.sleep(.04)
        result=(await query(tokens[0]))['result']
        assert result['runs']==[] and len(result['active_paths'])==1, result
        assert result['active_paths'][0]['waiting'] is True, result
        assert result['active_paths'][0]['timer_identity']==expected_timer_identity(timer),result
        # The same exact path survives the handoff from the running rule to its timer.
        await hass.async_block_till_done()
        finished=(await query(tokens[0]))['result']['active_paths']
        expected=dict(result['active_paths'][0])
        del expected['waiting']
        assert finished==[expected], finished
        print('PASS active waiting run and uninterrupted handoff to confirmed timer',flush=True)
      else:
        await hass.async_block_till_done()
      if multi:
        rows=(await query(tokens[0]))['result']['active_paths']
        assert {(r['timer'],r['light']) for r in rows}=={(timer,light),(timer,alt_light)}, rows
        assert all(r['timer_identity']==expected_timer_identity(r['timer']) for r in rows),rows
        if sequential:
          assert {r['light']:r['step_number'] for r in rows}=={light:2,alt_light:3}, rows
          prefix='action/0/then/' if guarded else 'action/'
          assert {r['light']:r['output_step'] for r in rows}=={light:prefix+'1',alt_light:prefix+'2'}, rows
          assert {(r['timer_step_number'],r['timer_step']) for r in rows}=={(1,prefix+'0')}, rows
        assert not (await query(tokens[1])).get('success')
        await service('light','turn_off',alt_light)
        await service('light','turn_on',alt_light)
        rows=(await query(tokens[0]))['result']['active_paths']
        assert [(r['timer'],r['light']) for r in rows]==[(timer,light)], rows
        await service('timer','cancel',timer)
        assert not (await query(tokens[0]))['result']['active_paths']
        print('PASS two explicit lights share one proven timer; manual changes invalidate only the touched light',flush=True)
        return
      trace_key='automation.chain_fixture'
      runs=await async_list_traces(hass,'automation',trace_key)
      trace=await async_get_trace(hass,trace_key,runs[-1]['run_id'])
      baseline=snap()
      automation=hass.data[DATA_INSTANCES]['automation'].get_entity(trace_key)
      binding=proof_module['BrainBinding']('binary_sensor.anchor',trace_key,'chain_fixture',frozenset({motion}))
      if timeline_proof:
        from dataclasses import replace
        from homeassistant.components.recorder import get_instance
        from homeassistant.helpers.recorder import session_scope
        from custom_components.pilotsuite_single_action.native_timeline_run import (
            TimelineLightEvent, TimelineReceipts, exact_run_step, project_completed_light_steps)
        from custom_components.pilotsuite_single_action.native_timeline_recorder import exact_timeline_events
        recorder=get_instance(hass)
        await recorder.async_block_till_done()
        observed=hass.states.get(light)
        event=TimelineLightEvent('recorded_fixture',binding.anchor,light,observed.last_updated,
                                 observed.context.id,'off','on',False)
        wrong=replace(event,context=Context().id)
        def verify():
          with session_scope(hass=hass,read_only=True) as db:
            found=exact_timeline_events(db,(event,wrong))
            if event not in found:
              from homeassistant.components.recorder.db_schema import States, StatesMeta
              from homeassistant.components.recorder.models import ulid_to_bytes_or_none
              states=(db.query(States).join(StatesMeta,States.metadata_id==StatesMeta.metadata_id)
                      .filter(StatesMeta.entity_id==light).order_by(States.last_updated_ts.desc()).limit(5).all())
              stamp=event.at.timestamp()
              print('Fixture Recorder mismatch:',
                    [(row.state, round(row.last_updated_ts-stamp,6), row.old_state_id is not None,
                      row.context_id_bin==ulid_to_bytes_or_none(event.context),row.context_user_id_bin is not None,
                      None if row.last_changed_ts is None else round(row.last_changed_ts-stamp,6))
                    for row in states],flush=True)
            return found
        assert await recorder.async_add_executor_job(verify)==frozenset({event})
        steps=project_completed_light_steps(trace,binding,runs[-1]['run_id'],can_read=lambda ent:ent==light,
            project_trace=proof_module['project_trace'],resolved_targets=proof_module['resolved_step_targets'])
        scoped=dict(zone=binding.anchor,readable_entities={light},readable_rules={binding.rule})
        step=exact_run_step(event,steps,**scoped)
        assert step and step.entity==light and step.path=='action/1'
        assert exact_run_step(wrong,steps,**scoped) is None
        from custom_components.pilotsuite_single_action.native_timeline_service import TimelineScope
        from custom_components.pilotsuite_single_action.native_timeline_sources import (
            read_completed_timeline_steps, verify_timeline_recorder)
        scope=TimelineScope(binding.anchor,admin.id,frozenset({light}),frozenset({binding.rule}))
        native_steps=await read_completed_timeline_steps(hass,scope,{binding.rule:binding})
        from custom_components.pilotsuite_single_action.automation_yaml import revision
        assert exact_run_step(event,native_steps,**scoped)==replace(step,rule_revision=revision(automation.raw_config))
        assert await verify_timeline_recorder(hass,(event,wrong))==frozenset({event})
        no_lights=replace(scope,readable_lights=frozenset())
        assert not await read_completed_timeline_steps(hass,no_lights,{binding.rule:binding})
        no_rules=replace(scope,readable_rules=frozenset())
        assert not await read_completed_timeline_steps(hass,no_rules,{binding.rule:binding})
        connection=object()
        receipts=TimelineReceipts()
        receipt=receipts.issue(connection,admin.id,event,steps,**scoped)
        async def original(_event,_step):
          return event,step
        assert await receipts.open(receipt,connection,admin.id,original)=={'status':'verified','action':'turn_on'}
        if timeline_route:
          async def connect(token, ws):
            assert (await ws.receive_json())['type']=='auth_required'
            await ws.send_json({'type':'auth','access_token':token})
            assert (await ws.receive_json())['type']=='auth_ok'

          # Core requires strictly increasing IDs on every authenticated
          # socket. Allocate centrally, including interleaved visitor requests,
          # so inserting another assertion cannot accidentally reuse an ID.
          sequence_ids=count(1)
          async def request(ws, command, **extra):
            sequence=next(sequence_ids)
            await ws.send_json(dict(id=sequence,type=comp+'/'+command,**extra))
            answer=await ws.receive_json()
            assert answer.get('id')==sequence and answer.get('type')=='result',answer
            assert answer.get('error',{}).get('code')!='id_reuse',answer
            return answer

          def proofs(answer):
            assert answer['success'], answer
            return [row['run_receipt'] for row in answer['result']['timeline'] if 'run_receipt' in row]

          async with ClientSession() as session, session.ws_connect(url+'/api/websocket') as ws:
            await connect(tokens[0],ws)
            workspace=await request(ws,'workspace',anchor=binding.anchor)
            assert workspace['result']['timeline_run_preview'] is True, workspace
            async with session.get(url+'/pilotsuite-single-action/zone-timeline-run-proof-v1.js') as js:
              assert js.status==200 and 'export function createZoneTimelineRunProof' in await js.text()
            assert proofs(await request(ws,'zone_activity',anchor=binding.anchor))==[]
            assert workspace['result']['habitus_observation_hours']==[2,6],workspace
            extended=await request(ws,'zone_activity',anchor=binding.anchor,observation_hours=6)
            assert extended['success'],extended
            aggregate=extended['result']
            assert set(aggregate)=={'zone','revision','observation_hours','habitus_observed'},aggregate
            assert aggregate['zone']==binding.anchor and aggregate['observation_hours']==6
            summary=aggregate['habitus_observed']
            assert summary and summary['coverage_confirmed'] is False and summary['origin']=='unknown',summary
            assert not (await request(ws,'zone_activity',anchor=binding.anchor,observation_hours=6,run_proofs=True))['success']
            assert not (await request(ws,'zone_activity',anchor=binding.anchor,observation_hours=24))['success']
            result=await request(ws,'zone_activity',anchor=binding.anchor,run_proofs=True)
            receipts_on_panel=proofs(result)
            assert len(receipts_on_panel)==1, result
            receipt=receipts_on_panel[0]
            assert (await request(ws,'timeline_run_receipt',receipt=receipt))['result']=={
                'status':'verified','action':'turn_on'}
            async with session.ws_connect(url+'/api/websocket') as second_owner:
              await connect(tokens[0],second_owner)
              assert (await request(second_owner,'timeline_run_receipt',receipt=receipt))['result']=={'status':'unavailable'}
            with patch('homeassistant.util.dt.utcnow',return_value=utcnow()+timedelta(minutes=16)):
              assert (await request(ws,'timeline_run_receipt',receipt=receipt))['result']=={'status':'unavailable'}
            async with session.ws_connect(url+'/api/websocket') as visitor:
              await connect(tokens[1],visitor)
              assert proofs(await request(visitor,'zone_activity',anchor=binding.anchor,run_proofs=True))==[]
              assert not (await request(visitor,'timeline_run_receipt',receipt=receipt))['success']
            raw_config=automation.raw_config
            automation.raw_config={**raw_config,'alias':'Fixture changed after trace'}
            try:
              assert (await request(ws,'timeline_run_receipt',receipt=receipt))['result']=={'status':'unavailable'}
              assert proofs(await request(ws,'zone_activity',anchor=binding.anchor,run_proofs=True))==[]
            finally:
              automation.raw_config=raw_config
            reg.async_update_entity(binding.rule,labels=set())
            await hass.async_block_till_done()
            assert (await request(ws,'timeline_run_receipt',receipt=receipt))['result']=={'status':'unavailable'}
          print('PASS normal native timeline explicit request and exact receipt via real Home Assistant',flush=True)
        print('PASS real isolated Recorder + completed native trace + sanitized timeline receipt',flush=True)
        return
      def proof(allowed=(timer,light)):
          rule_state=hass.states.get(binding.rule)
          assert rule_state and rule_state.entity_id==binding.rule and rule_state.state=='on'
          return proof_module['project_active_path'](trace,binding,runs[-1]['run_id'],
              current_config=automation.raw_config, get_state=hass.states.get,
              can_use=allowed.__contains__,now=utcnow(),rule_enabled_since=rule_state.last_changed)
      positive=proof()
      assert positive and positive[domain]==light and positive['timer']==timer, positive
      assert frozenset(positive)==frozenset({'input','rule','timer',domain,'finishes_at','timer_updated',domain+'_updated','timer_context',domain+'_context','step_number','output_step','timer_step_number','timer_step'})
      expected_step='action/0/choose/1/sequence/1' if choose else 'action/0/then/1' if guarded else 'action/1'
      assert (positive['step_number'],positive['output_step'])==(2,expected_step),positive
      assert (positive['timer_step_number'],positive['timer_step'])==(1,expected_step[:-1]+'0'),positive
      assert positive[domain+'_context']==hass.states.get(light).context.id
      assert positive['timer_context']==hass.states.get(timer).context.id
      assert positive[domain+'_updated']==hass.states.get(light).last_updated.isoformat()
      assert positive['timer_updated']==hass.states.get(timer).last_updated.isoformat()
      assert positive[domain+'_updated']==hass.states.get(light).as_dict()['last_updated']
      assert positive['timer_updated']==hass.states.get(timer).as_dict()['last_updated']
      assert proof((timer,)) is None and proof((light,)) is None
      native_positive={**positive,'timer_identity':expected_timer_identity(timer)}
      live=await query(tokens[0])
      assert live.get('result',{}).get('active_paths')==[native_positive], live
      # Move the observation clock, not the live fixture device or timer.
      # The recorded run ages out of the recent list but the 22-minute
      # timer still owns the active path when observed 16 minutes later.
      with patch('homeassistant.util.dt.utcnow',return_value=utcnow()+timedelta(minutes=16)):
        later=(await query(tokens[0]))['result']
      assert later['runs']==[] and later['active_paths']==[native_positive], later
      if choose:
        hass.states.async_set(guard_entity,'off')
        hass.states.async_set(motion,'off',{'device_class':'motion'})
        await hass.async_block_till_done()
        hass.states.async_set(motion,'on',{'device_class':'motion'})
        await hass.async_block_till_done()
        paths=(await query(tokens[0]))['result']['active_paths']
        assert {(row['timer'],row['light']) for row in paths}=={(timer,light),(alt_timer,alt_light)},paths
        assert all(row['timer_identity']==expected_timer_identity(row['timer']) for row in paths),paths
        await service('timer','cancel',alt_timer)
        assert (await query(tokens[0]))['result']['active_paths']==[native_positive]
        hass.states.async_set(guard_entity,'on')
      assert not (await query(tokens[1])).get('success')
      assert not (await query(tokens[0],motion)).get('success')
      reg.async_update_entity(timer,labels=set())
      assert (await query(tokens[0]))['result']['active_paths']==[]
      reg.async_update_entity(timer,labels={tag})
      # Registry relabeling may re-report the entity, invalidating
      # the old same-context proof. A normal new run must recover.
      await service(domain,'turn_off',light)
      await service('timer','cancel',timer)
      hass.states.async_set(motion,'off',{'device_class':'motion'})
      await hass.async_block_till_done()
      trigger=Context()
      hass.states.async_set(motion,'on',{'device_class':'motion'},context=trigger)
      await hass.async_block_till_done()
      runs=await async_list_traces(hass,'automation',trace_key)
      trace=await async_get_trace(hass,trace_key,runs[-1]['run_id'])
      baseline=snap()
      assert len((await query(tokens[0]))['result']['active_paths'])==1
      trace['context']=trace['context'].as_dict()
      root=trace['context']['id']
      assert trace['context']['parent_id']==trigger.id
      assert baseline[timer]['state']=='active' and baseline[light]['state']=='on'
      assert baseline[timer]['context']['id']==baseline[light]['context']['id']==root
      off=await service(domain,'turn_off',light)
      assert proof() is None
      assert (await query(tokens[0]))['result']['active_paths']==[]
      on=await service(domain,'turn_on',light)
      assert proof() is None
      assert (await query(tokens[0]))['result']['active_paths']==[]
      restart=await service('timer','start',timer,{'duration':'00:02:17'})
      assert proof() is None
      cancel=await service('timer','cancel',timer)
      assert proof() is None
      assert off['states'][light]['state']=='off' and off['states'][light]['context']==off['sent']
      assert on['states'][light]['state']=='on' and on['states'][light]['context']==on['sent']
      assert restart['states'][timer]['state']=='active' and restart['states'][timer]['context']==restart['sent']
      assert cancel['states'][timer]['state']=='idle' and cancel['states'][timer]['context']==cancel['sent']
      print('Actual native proof and four invalidations passed on Home Assistant',__version__)
    finally: await hass.async_stop()

asyncio.run(main())
