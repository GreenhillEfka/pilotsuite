"""One fixed native renderer descriptor; no action or HA data is exported."""
from . import stable_presentation as contract,stable_presentation_binding as binding

KEY='pilotsuite_single_action.presentation_layout_registered'


def selectable(hass):
    if (contract.PRESENTATION_CHANNEL_READY is not True or binding.DISCOVERY_READY is not True or hass.data.get(KEY) is not True):return None
    entries=[entry for entry in hass.config_entries.async_entries(binding.DOMAIN) if entry.unique_id==binding.UNIQUE_ID]
    return entries[0] if len(entries)==1 and binding.loaded_binding(hass,entries[0].entry_id) else None


def register_layout(hass,source):
    if contract.PRESENTATION_CHANNEL_READY is not True or binding.DISCOVERY_READY is not True or hass.data.get(KEY):return False
    from homeassistant.components import websocket_api as ws

    @ws.websocket_command({'type':binding.DOMAIN+'/presentation_zone_layout'})
    @ws.require_admin
    @ws.async_response
    async def read(_hass,connection,msg):
        entry=selectable(hass)
        if entry is None:
            connection.send_error(msg['id'],'unavailable','Presentation not confirmed');return
        result=await binding.read_for_actor(hass,source,connection,entry.entry_id)
        layout=contract.validate_layout(result.get('layout')) if result else None
        if (layout is None or selectable(hass) is not entry or not result or not contract.VERSION.fullmatch(result['version'])):
            connection.send_error(msg['id'],'unavailable','Presentation not confirmed');return
        # No handbook content, actor identity, HA state, rule or device data.
        connection.send_result(msg['id'],{'version':result['version'],'layout':layout})

    ws.async_register_command(hass,read)
    hass.data[KEY]=True
    return True
