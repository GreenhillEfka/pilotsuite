"""Genuine disposable stock Core: exact loaded blueprint path, no services/files read by product."""
import asyncio,json,shutil,socket,sys,tempfile
from pathlib import Path
from unittest.mock import patch
from aiohttp import ClientSession
from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_READ_ONLY
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.network import network
from homeassistant.const import __version__
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.helpers.entity_component import DATA_INSTANCES
from homeassistant.helpers.entity_registry import RegistryEntryHider

ROOT=Path(__file__).resolve().parents[1]
DOMAIN='pilotsuite_single_action'
PATH='fixture/automation_origin.yaml'
SECRET='fixture-input-must-not-leak'

async def no_adapters():return []

async def main():
    assert __version__ in ('2026.12.2','2026.12.3')
    network.async_load_adapters=no_adapters
    with tempfile.TemporaryDirectory(prefix='ps-stock-blueprint-origin-') as directory:
        target=Path(directory)/'custom_components'/DOMAIN
        shutil.copytree(ROOT/'custom_components'/DOMAIN,target,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        sys.path.insert(0,directory)
        import custom_components
        custom_components.__path__=[str(target.parent)]
        # Only the disposable stock Core loader reads this inert fixture file.
        fixture=Path(directory)/'blueprints'/'automation'/PATH
        fixture.parent.mkdir(parents=True)
        fixture.write_text('''blueprint:
  name: Disposable origin fixture
  domain: automation
  input:
    marker:
      name: Fixture input
triggers:
  - trigger: event
    event_type: ps_blueprint_fixture_never_fired
actions:
  - event: ps_blueprint_fixture_never_executed
    event_data:
      marker: !input marker
''')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        hass=HomeAssistant(directory);loader.async_setup(hass)
        origin=f'http://127.0.0.1:{port}'
        def rule(key,enabled=True):
            return {'id':key,'alias':key,'initial_state':enabled,'use_blueprint':{'path':PATH,'input':{'marker':SECRET}}}
        ordinary={'id':'fixture_ordinary','alias':'fixture_ordinary','triggers':[{'trigger':'event','event_type':'ps_blueprint_fixture_never_fired'}],
                  'actions':[{'event':'ps_blueprint_fixture_never_executed'}]}
        config={'homeassistant':{'name':'Blueprint fixture','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
            'http':{'server_host':'127.0.0.1','server_port':port},'websocket_api':{},'frontend':{},
            DOMAIN:{'native_zones':True,'native_sidebar':False},
            'automation':[rule('fixture_first'),rule('fixture_second',False),rule('fixture_foreign'),rule('fixture_hidden'),ordinary]}
        try:
            assert await async_from_config_dict(config,hass) is hass
            await hass.async_start();await hass.async_block_till_done()
            from custom_components.pilotsuite_single_action import native,brain_topology
            assert all(Path(module.__file__).resolve().is_relative_to(target) for module in (native,brain_topology))
            await hass.auth.async_create_user('Fixture Owner',group_ids=[GROUP_ID_ADMIN])
            admin=await hass.auth.async_create_user('Fixture Admin',group_ids=[GROUP_ID_ADMIN])
            reader=await hass.auth.async_create_user('Fixture Reader',group_ids=[GROUP_ID_READ_ONLY])
            assert not admin.is_owner and admin.is_admin
            registry=er.async_get(hass);labels=lr.async_get(hass)
            common=labels.async_create('Habitus Zone').label_id
            zones={}
            for name in ('fixture_local','fixture_foreign_zone'):
                tag=labels.async_create(name).label_id;area=ar.async_get(hass).async_create(name,labels={tag})
                row=registry.async_get_or_create('binary_sensor','fixture',name,suggested_object_id=name)
                registry.async_update_entity(row.entity_id,area_id=area.id,labels={tag,common})
                hass.states.async_set(row.entity_id,'on',{'device_class':'occupancy'})
                zones[name]=(row.entity_id,tag,area.id)
            anchor,tag,area=zones['fixture_local'];other,other_tag,other_area=zones['fixture_foreign_zone']
            expected={}
            component=hass.data[DATA_INSTANCES]['automation']
            for key in ('fixture_first','fixture_second','fixture_foreign','fixture_hidden','fixture_ordinary'):
                entity='automation.'+key;row=registry.async_get(entity);runtime=component.get_entity(entity)
                assert type(runtime) is AutomationEntity and runtime.hass is hass and runtime.entity_id==entity and runtime.registry_entry is row
                assert row.unique_id==runtime.unique_id==key and hass.states.get(entity).attributes['id']==key
                assert runtime.referenced_blueprint==(None if key=='fixture_ordinary' else PATH)
                loc=other_area if key=='fixture_foreign' else area;label=other_tag if key=='fixture_foreign' else tag
                registry.async_update_entity(entity,area_id=loc,labels={label},hidden_by=RegistryEntryHider.USER if key=='fixture_hidden' else None)
                expected[key]=entity
            await hass.async_block_till_done()
            events=[];stop=hass.bus.async_listen('call_service',lambda event:events.append(event.data));runs=[];stop_runs=hass.bus.async_listen('ps_blueprint_fixture_never_executed',lambda event:runs.append(event.data))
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
                        assert SECRET not in json.dumps(result) and 'raw_blueprint_inputs' not in json.dumps(result)
                        return {row['entity']:row for row in result['result']['rules']}
                    async with await open_socket(admin) as sock:
                        got=await ask(sock)
                        assert set(got)=={expected[key] for key in ('fixture_first','fixture_second','fixture_ordinary')},got
                        assert got[expected['fixture_first']]['blueprint_reference']==PATH and got[expected['fixture_second']]['blueprint_reference']==PATH
                        assert got[expected['fixture_second']]['state']=='off'
                        assert 'blueprint_reference' not in got[expected['fixture_ordinary']]
                        assert set(await ask(sock,other))=={expected['fixture_foreign']}
                        original=type(admin.permissions).check_entity
                        with patch.object(type(admin.permissions),'check_entity',lambda self,entity,access:False if entity==expected['fixture_second'] else original(self,entity,access)):
                            denied=await ask(sock);assert expected['fixture_second'] not in denied
                        registry.async_update_entity(expected['fixture_second'],labels={other_tag},area_id=other_area)
                        await hass.async_block_till_done();assert expected['fixture_second'] not in await ask(sock)
                    async with await open_socket(reader) as sock:await ask(sock,success=False)
                    assert not events and not runs,(events,runs)
            finally:stop();stop_runs()
            print('PASS genuine',__version__,'stock exact loaded Blueprint path for admitted on/off same-origin rules; ordinary unknown, foreign/hidden/ACL/reassignment/reader denied; raw inputs absent, no service/automation')
        finally:await hass.async_stop()

asyncio.run(main())
