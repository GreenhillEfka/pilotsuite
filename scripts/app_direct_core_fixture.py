"""Disposable stock Core/Recorder/frontend; deliberately no PilotSuite integration.

Credentials cross a private child pipe only. No external adapters or household.
"""
import asyncio
from datetime import UTC, datetime, timedelta
import json
import logging
from pathlib import Path
from secrets import token_urlsafe
import socket
import sys
import tempfile

from homeassistant import loader
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components import frontend
from homeassistant.components.network import network
from homeassistant.components.recorder import get_instance
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry, entity_registry, label_registry

PREFIX='PILOTSUITE_PROTOCOL:'
SLUG='0d79c5e8_pilotsuite'

def reply(data):
    print(PREFIX+json.dumps(data),flush=True)

async def main():
    logging.basicConfig(level=logging.WARNING,stream=sys.stderr)
    with tempfile.TemporaryDirectory(prefix='ps-direct-stock-core-') as temp:
        async def no_external_adapters():return []
        network.async_load_adapters=no_external_adapters
        hass=HomeAssistant(temp);loader.async_setup(hass)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        origin=f'http://127.0.0.1:{port}'
        config={'homeassistant':{'name':'Disposable stock direct App','latitude':0,'longitude':0,'elevation':0,'time_zone':'UTC','unit_system':'metric'},
                'http':{'server_host':'127.0.0.1','server_port':port},'api':{},'websocket_api':{},'config':{},
                'frontend':{},'recorder':{'commit_interval':0},'history':{}}
        try:
            assert await async_from_config_dict(config,hass) is hass
            frontend.async_register_built_in_panel(hass,'app',frontend_url_path=SLUG,sidebar_title='Fixture PilotSuite App',
                sidebar_icon='mdi:brain',require_admin=True,config={'addon':SLUG},update=True)
            owner=await hass.auth.async_create_user('isolated-direct-owner',group_ids=[GROUP_ID_ADMIN])
            assert owner.is_owner and owner.is_admin and not owner.system_generated
            provider=next(p for p in hass.auth.auth_providers if p.type=='homeassistant')
            username='isolated-direct-webkit';password=token_urlsafe(24)
            await provider.async_add_auth(username,password)
            credential=await provider.async_get_or_create_credentials({'username':username})
            await hass.auth.async_link_user(owner,credential)
            if (onboarding:=hass.data.get('onboarding')) is not None:onboarding.onboarded=True
            service=await hass.auth.async_create_system_user('isolated-read-service',group_ids=[GROUP_ID_ADMIN])
            assert service.system_generated and service.id!=owner.id
            refresh=await hass.auth.async_create_refresh_token(service)
            token=hass.auth.async_create_access_token(refresh)
            await hass.async_start();await hass.async_block_till_done()
            from homeassistant.components.http.config import async_get_and_load_store
            http_store=await async_get_and_load_store(hass)
            if http_store.pending is not None:await http_store.async_promote_pending()
            assert 'pilotsuite_single_action' not in hass.config.components and 'pilotsuite_single_action' not in hass.data
            assert not Path(temp,'custom_components').exists() and not frontend.async_panel_exists(hass,'pilotsuite-zone')
            assert not hass.config_entries.async_entries('pilotsuite_single_action')
            labels=label_registry.async_get(hass)
            ancestor=labels.async_create('Habitus Zone').label_id;tag=labels.async_create('Direct Fixture Zone').label_id
            assert ancestor=='habitus_zone' and tag=='direct_fixture_zone'
            area=area_registry.async_get(hass).async_create('Direct Fixture Zone',labels={tag})
            registry=entity_registry.async_get(hass)
            def row(domain,suffix,name,extra=()):
                result=registry.async_get_or_create(domain,'protocol_test',f'direct_fixture_{suffix}',suggested_object_id=f'direct_fixture_{suffix}')
                registry.async_update_entity(result.entity_id,area_id=area.id,labels={tag,*extra},name=name)
                return result.entity_id
            anchor=row('binary_sensor','presence','Direct Fixture Zone',(ancestor,))
            light=row('light','light','Direct Fixture Light')
            temperature=row('sensor','temperature','Direct Fixture Temperature')
            hass.states.async_set(anchor,'on',{'device_class':'occupancy','friendly_name':'Direct Fixture Zone'})
            hass.states.async_set(light,'off',{'supported_features':0,'friendly_name':'Direct Fixture Light','supported_color_modes':['onoff']})
            start=(datetime.now(UTC)-timedelta(seconds=5)).isoformat()
            for value in ('17.25','unavailable','18.75'):
                hass.states.async_set(temperature,value,{'device_class':'temperature','unit_of_measurement':'°C','friendly_name':'Direct Fixture Temperature'})
                await hass.async_block_till_done()
                await get_instance(hass).async_block_till_done()
            end=datetime.now(UTC).isoformat()
            assert hass.states.get(temperature).state=='18.75'
            light_row=registry.async_get(light)
            light_registry_basis=(light_row.id,light_row.name,light_row.area_id,light_row.device_id,light_row.labels)
            audit={'services':0,'registry':0}
            def service_seen(_):audit['services']+=1
            def registry_seen(_):audit['registry']+=1
            hass.bus.async_listen('call_service',service_seen)
            for event in ('entity_registry_updated','device_registry_updated','area_registry_updated','label_registry_updated'):
                hass.bus.async_listen(event,registry_seen)
            reply({'port':port,'owner':owner.id,'token':token,'browser':{'username':username,'password':password},
                   'anchor':anchor,'light':light,'temperature':temperature,'area':area.id,'start':start,'end':end,'native_absent':True})
            while line:=await asyncio.to_thread(sys.stdin.readline):
                if json.loads(line)!={'operation':'audit'}:raise ValueError('Unsupported fixture operation')
                await hass.async_block_till_done()
                current_light=registry.async_get(light)
                assert current_light is not None
                registry_same=(current_light.id,current_light.name,current_light.area_id,current_light.device_id,current_light.labels)==light_registry_basis
                reply({'audit':dict(audit),'registry_unchanged':registry_same,'native_absent':'pilotsuite_single_action' not in hass.config.components and not frontend.async_panel_exists(hass,'pilotsuite-zone'),
                       'light_unchanged':hass.states.get(light).state=='off','temperature_unchanged':hass.states.get(temperature).state=='18.75'})
        finally:
            await hass.async_stop()

if __name__=='__main__':asyncio.run(main())
