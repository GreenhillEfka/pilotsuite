"""Genuine disposable stock Core: configured direct feedback, no execution."""
import ast,asyncio,json,shutil,socket,sys,tempfile
from pathlib import Path
from unittest.mock import patch
from aiohttp import ClientSession
from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.light import DATA_COMPONENT as LIGHT_COMPONENT,LightEntity,ColorMode
from homeassistant.components.switch import DATA_COMPONENT as SWITCH_COMPONENT,SwitchEntity
from homeassistant.components.network import network
from homeassistant.components.trace.util import async_list_traces
from homeassistant.const import __version__
from homeassistant.core import HomeAssistant,Context
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.entity_component import DATA_INSTANCES
from homeassistant.helpers.entity_registry import RegistryEntryHider

ROOT=Path(__file__).resolve().parents[1]
# Reuse the exact existing inert entity definitions without importing the
# older executable fixture (its module runs a complete Core at import time).
fixture_source=ROOT/'scripts/test_disposable_ha_active_path.py'
classes=[node for node in ast.parse(fixture_source.read_text()).body if isinstance(node,ast.ClassDef) and
         node.name in ('InertLight','InertSwitch','AltInertLight')]
assert [node.name for node in classes]==['InertLight','InertSwitch','AltInertLight']
exec(compile(ast.Module(body=classes,type_ignores=[]),str(fixture_source),'exec'),globals())
DOMAIN='pilotsuite_single_action'
X='switch.chain_fixture';Y='light.chain_fixture';FOREIGN='light.alternate_fixture'
A='automation.feedback_a';B='automation.feedback_b';SELF='automation.feedback_self'

async def no_adapters():return []

def trigger(entity,to,**extras):
    return {'trigger':'state','entity_id':entity,'from':'off' if to=='on' else 'on','to':to,**extras}

def action(entity,to,**extras):
    return {'action':entity.split('.')[0]+'.turn_'+to,'target':{'entity_id':entity},**extras}

def rule(key,source,target,enabled=True):
    return {'id':key,'alias':key,'initial_state':enabled,'triggers':[source],'actions':[target]}

async def main():
    assert __version__ in ('2026.12.2','2026.12.3')
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-stock-configured-feedback-') as directory:
        target=Path(directory)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,target,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        sys.path.insert(0,directory)
        import custom_components
        custom_components.__path__=[str(target.parent)]
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(directory);loader.async_setup(hass)
        origin=f'http://127.0.0.1:{port}'
        config={'homeassistant':{'name':'Feedback fixture','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
            'http':{'server_host':'127.0.0.1','server_port':port},'websocket_api':{},'frontend':{},
            DOMAIN:{'native_zones':True,'native_sidebar':False},'light':{},'switch':{},
            'automation':[
                rule('feedback_a',trigger(X,'off'),action(X,'on')),
                rule('feedback_b',trigger(X,'on'),action(X,'off')),
                rule('feedback_self',trigger(Y,'on'),action(Y,'on')),
                rule('feedback_off',trigger(X,'on'),action(X,'on'),False),
                rule('feedback_disabled',trigger(Y,'on',enabled=False),action(Y,'on',enabled=False)),
                rule('feedback_attr',trigger(X,'on',attribute='fixture_attribute'),action(X,'on')),
                rule('feedback_dynamic',trigger(X,'on'),{'action':'switch.turn_on','target':{'entity_id':"{{ 'switch.chain_fixture' }}"}}),
                rule('feedback_foreign_rule',trigger(Y,'on'),action(Y,'on')),
                rule('feedback_foreign_leaf',trigger(FOREIGN,'on'),action(FOREIGN,'on')),
                rule('feedback_hidden',trigger(Y,'on'),action(Y,'on')),
            ]}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.data[LIGHT_COMPONENT].async_add_entities([InertLight(),AltInertLight()])
            await hass.data[SWITCH_COMPONENT].async_add_entities([InertSwitch()])
            # Before Core starts, all stock fixture leaves are off. Every
            # trigger has an explicit opposite from state, never startup None.
            assert all(hass.states.get(entity).state=='off' for entity in (X,Y,FOREIGN))
            services=[];unsub=hass.bus.async_listen('call_service',lambda event:services.append(event.data) if event.data.get('domain') in ('light','switch','automation') else None)
            await hass.async_start();await hass.async_block_till_done()
            from custom_components.pilotsuite_single_action import native,brain_topology
            assert all(Path(module.__file__).resolve().is_relative_to(target) for module in (native,brain_topology))
            await hass.auth.async_create_user('Fixture Owner',group_ids=[GROUP_ID_ADMIN])
            admin=await hass.auth.async_create_user('Fixture Admin',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture Reader',group_ids=[GROUP_ID_READ_ONLY])
            assert not admin.is_owner and admin.is_admin
            registry=er.async_get(hass);labels=lr.async_get(hass)
            common=labels.async_create('Habitus Zone').label_id;zones={}
            for name in ('fixture_local','fixture_foreign_zone'):
                tag=labels.async_create(name).label_id;area=ar.async_get(hass).async_create(name,labels={tag})
                row=registry.async_get_or_create('binary_sensor','fixture',name,suggested_object_id=name)
                registry.async_update_entity(row.entity_id,area_id=area.id,labels={tag,common})
                hass.states.async_set(row.entity_id,'on',{'device_class':'occupancy'})
                zones[name]=(row.entity_id,tag,area.id)
            anchor,tag,area=zones['fixture_local'];other,other_tag,other_area=zones['fixture_foreign_zone']
            for entity in (X,Y,FOREIGN):
                row=registry.async_get(entity);obj=hass.data[DATA_INSTANCES][row.domain].get_entity(entity)
                assert obj.hass is hass and obj.entity_id==entity and obj.registry_entry is row and obj.unique_id==row.unique_id
                registry.async_update_entity(entity,area_id=other_area if entity==FOREIGN else area,labels={other_tag if entity==FOREIGN else tag})
            component=hass.data[DATA_INSTANCES]['automation']
            for cfg in config['automation']:
                key=cfg['id'];entity='automation.'+key;row=registry.async_get(entity);obj=component.get_entity(entity)
                assert type(obj) is AutomationEntity and obj.hass is hass and obj.entity_id==entity and obj.registry_entry is row
                assert row.unique_id==obj.unique_id==key and hass.states.get(entity).attributes['id']==key
                registry.async_update_entity(entity,area_id=other_area if key=='feedback_foreign_rule' else area,
                    labels={other_tag if key=='feedback_foreign_rule' else tag},hidden_by=RegistryEntryHider.USER if key=='feedback_hidden' else None)
            await hass.async_block_till_done()
            try:
                async with ClientSession() as web:
                    async def open_socket(user):
                        refresh=await hass.auth.async_create_refresh_token(user,client_id=origin+'/')
                        sock=await web.ws_connect(origin+'/api/websocket');assert (await sock.receive_json())['type']=='auth_required'
                        await sock.send_json({'type':'auth','access_token':hass.auth.async_create_access_token(refresh)})
                        assert (await sock.receive_json())['type']=='auth_ok';return sock
                    counter=0
                    async def ask(sock,zone=anchor,success=True):
                        nonlocal counter
                        counter+=1;await sock.send_json({'id':counter,'type':DOMAIN+'/brain_topology','anchor':zone})
                        result=await sock.receive_json(timeout=20);assert result.get('success') is success,result
                        if not success:return None
                        data=result['result'];assert all('_feedback_facts' not in row for row in data['rules'])
                        proof=data['feedback_review'];assert proof['anchor']==zone and proof['schema']=='pilotsuite/configured-feedback/1'
                        assert proof['coverage']=='loaded_enabled_direct_subset' and not proof['truncated']
                        return data,proof
                    def edge(source,dest,entity,value):return {'from_rule':source,'to_rule':dest,'entity':entity,'to':value,'action_path':'action/0','trigger_index':0}
                    expected=[{'opposing_states':True,'edges':[edge(A,B,X,'on'),edge(B,A,X,'off')]},{'opposing_states':False,'edges':[edge(SELF,SELF,Y,'on')]}]
                    async with await open_socket(admin) as sock:
                        data,proof=await ask(sock);assert proof['cycles']==expected and proof['incomplete'],proof
                        assert 'automation.feedback_hidden' not in {row['entity'] for row in data['rules']}
                        assert 'automation.feedback_foreign_rule' not in {row['entity'] for row in data['rules']}
                        _,foreign_review=await ask(sock,other);assert foreign_review['cycles']==[] and foreign_review['incomplete']
                        original=type(admin.permissions).check_entity
                        with patch.object(type(admin.permissions),'check_entity',lambda self,entity,access:False if entity==X else original(self,entity,access)):
                            _,denied=await ask(sock);assert denied['cycles']==[expected[1]],denied
                        # Actual registry mutation (no device/automation service), no cross-scope revival.
                        registry.async_update_entity(X,area_id=other_area,labels={other_tag});await hass.async_block_till_done()
                        _,moved=await ask(sock);assert moved['cycles']==[expected[1]],moved
                    async with await open_socket(reader) as sock:await ask(sock,success=False)
                    assert not services,services
                    assert all(hass.states.get(entity).state=='off' for entity in (X,Y,FOREIGN))
                    for cfg in config['automation']:
                        assert not await async_list_traces(hass,'automation',cfg['id']),cfg['id']
            finally:unsub()
            print('PASS genuine',__version__,'loaded direct switch alternating and light same-state self paths, disabled/attribute/dynamic/foreign/hidden/ACL/reassignment/reader denied; no actual service, trace or state effect')
        finally:await hass.async_stop()

asyncio.run(main())
