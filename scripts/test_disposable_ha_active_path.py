"""Real HA Core and inert fixture only; no Supervisor or device effects."""
import asyncio, json, shutil, socket, sys, tempfile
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

class AltInertLight(InertLight):
    _attr_name='Alternate fixture'
    _attr_unique_id='alternate_fixture_only'


async def main():
  with tempfile.TemporaryDirectory() as temp:
    comp='pilotsuite_single_action'
    src=Path(__file__).resolve().parents[1]/'custom_components'/comp
    shutil.copytree(src,Path(temp)/'custom_components'/comp,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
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
    overview='--overview-current-paths' in sys.argv
    if overview:
      assert domain=='light'
      config['timer']['overview_fixture']={'duration':'00:12:00'}
      config['automation'].append({'id':'overview_fixture','alias':'Overview Fixture',
          'triggers':[{'trigger':'state','entity_id':'binary_sensor.overview_motion','to':'on'}],
          'actions':[{'action':'timer.start','target':{'entity_id':'timer.overview_fixture'}},
                     {'action':'light.turn_on','target':{'entity_id':'light.alternate_fixture'}}]})
    timeline_route='--timeline-route' in sys.argv
    timeline_proof=timeline_route or '--timeline-proof' in sys.argv
    if timeline_route:
      # Select the optional route only inside this throwaway Core fixture.
      fixture_native=Path(temp)/'custom_components'/comp/'native.py'
      original=fixture_native.read_text()
      assert original.count('timeline_run_preview=False):')==1
      fixture_native.write_text(original.replace('timeline_run_preview=False):','timeline_run_preview=True):'))
      # CI also places the checkout on PYTHONPATH. Prefer the prepared copy
      # so HA cannot import the unrelated (default-off) checkout module.
      sys.path.insert(0,temp)
      import custom_components
      custom_components.__path__=[str(Path(temp)/'custom_components')]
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
    await async_from_config_dict(config,hass)
    if domain=='switch':await hass.data[SWITCH_COMPONENT].async_add_entities([InertSwitch()])
    else:await hass.data[DATA_COMPONENT].async_add_entities([InertLight(),AltInertLight()] if choose or multi or overview else [InertLight()])
    await hass.async_start()
    admin=await hass.auth.async_create_user('Scoped test admin',group_ids=[GROUP_ID_ADMIN])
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
    for entity in ('automation.chain_fixture',motion,timer,light)+((alt_timer,alt_light) if choose else (alt_light,) if multi else ()):
      reg.async_update_entity(entity,area_id=area.id,labels={tag})
    await hass.async_block_till_done()

    async def query(token, anchor='binary_sensor.anchor'):
      async with ClientSession() as session, session.ws_connect(url+'/api/websocket') as ws:
        assert (await ws.receive_json())['type']=='auth_required'
        await ws.send_json({'type':'auth','access_token':token})
        assert (await ws.receive_json())['type']=='auth_ok'
        await ws.send_json({'id':1,'type':comp+'/brain_runs','anchor':anchor})
        return await ws.receive_json()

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
      reg.async_update_entity('sensor.fixture_temperature',labels={tag})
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
        if sequential:
          assert {r['light']:r['step_number'] for r in rows}=={light:2,alt_light:3}, rows
          prefix='action/0/then/' if guarded else 'action/'
          assert {r['light']:r['output_step'] for r in rows}=={light:prefix+'1',alt_light:prefix+'2'}, rows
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
        assert exact_run_step(event,native_steps,**scoped)==step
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
            async with session.ws_connect(url+'/api/websocket') as visitor:
              await connect(tokens[1],visitor)
              assert proofs(await request(visitor,'zone_activity',anchor=binding.anchor,run_proofs=True))==[]
              assert not (await request(visitor,'timeline_run_receipt',receipt=receipt))['success']
            reg.async_update_entity(binding.rule,labels=set())
            await hass.async_block_till_done()
            assert (await request(ws,'timeline_run_receipt',receipt=receipt))['result']=={'status':'unavailable'}
          print('PASS opt-in timeline request and exact receipt via real Home Assistant',flush=True)
        print('PASS real isolated Recorder + completed native trace + sanitized timeline receipt',flush=True)
        return
      def proof(allowed=(timer,light)):
          return proof_module['project_active_path'](trace,binding,runs[-1]['run_id'],
              current_config=automation.raw_config, get_state=hass.states.get,
              can_use=allowed.__contains__,now=utcnow())
      positive=proof()
      assert positive and positive[domain]==light and positive['timer']==timer, positive
      assert frozenset(positive)==frozenset({'input','rule','timer',domain,'finishes_at','timer_updated',domain+'_updated','timer_context',domain+'_context'})
      assert positive[domain+'_context']==hass.states.get(light).context.id
      assert positive['timer_context']==hass.states.get(timer).context.id
      assert positive[domain+'_updated']==hass.states.get(light).last_updated.isoformat()
      assert positive['timer_updated']==hass.states.get(timer).last_updated.isoformat()
      assert positive[domain+'_updated']==hass.states.get(light).as_dict()['last_updated']
      assert positive['timer_updated']==hass.states.get(timer).as_dict()['last_updated']
      assert proof((timer,)) is None and proof((light,)) is None
      live=await query(tokens[0])
      assert live.get('result',{}).get('active_paths')==[positive], live
      # Move the observation clock, not the live fixture device or timer.
      # The recorded run ages out of the recent list but the 22-minute
      # timer still owns the active path when observed 16 minutes later.
      with patch('homeassistant.util.dt.utcnow',return_value=utcnow()+timedelta(minutes=16)):
        later=(await query(tokens[0]))['result']
      assert later['runs']==[] and later['active_paths']==[positive], later
      if choose:
        hass.states.async_set(guard_entity,'off')
        hass.states.async_set(motion,'off',{'device_class':'motion'})
        await hass.async_block_till_done()
        hass.states.async_set(motion,'on',{'device_class':'motion'})
        await hass.async_block_till_done()
        paths=(await query(tokens[0]))['result']['active_paths']
        assert {(row['timer'],row['light']) for row in paths}=={(timer,light),(alt_timer,alt_light)},paths
        await service('timer','cancel',alt_timer)
        assert (await query(tokens[0]))['result']['active_paths']==[positive]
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
