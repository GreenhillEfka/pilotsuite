"""Copied TEST integration only; real Core session, official discovery and actual mTLS.
The ordinary product source/flags remain unmodified. No household installation.
"""
import asyncio, json, os, re, socket, ssl
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from uuid import UUID,uuid4
import voluptuous as vol
from aiohasupervisor.models import Discovery
from homeassistant.components import websocket_api as ws
from homeassistant.components.hassio.handler import get_supervisor_client
from homeassistant.helpers import area_registry as ar,entity_registry as er,label_registry as lr
from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from custom_components.pilotsuite_single_action import stable_presentation_binding as bind,stable_private_maintenance as private,stable_private_enrollment as enrollment,native as native_module
from .cert_fixture import cert

DOMAIN='pilotsuite_single_action'; SLUG='local_ps_pair_fixture'; HOST='local-ps-pair-fixture'; RELEASE='0.1.0-alpha.141'; SOURCE='bf82d659de7623ef54629288f684cc0f54d20a85'
ANCHOR='binary_sensor.pair_probe_presence'
HEX32=re.compile('[a-f0-9]{32}\\Z');DIGEST=re.compile('[a-f0-9]{64}\\Z')

async def async_setup(hass, config):
    root=Path(__file__).parent.resolve()
    if root!=Path(hass.config.path('custom_components','ps_hosted_pair_probe')).resolve() or version('homeassistant')!='2026.12.3':return False
    marker=json.loads((root/'fixture.json').read_text('ascii'))
    if set(marker)!={'fixture_only','source_commit','run_id'} or marker['fixture_only'] is not True or marker['source_commit']!=SOURCE or not HEX32.fullmatch(marker['run_id']):return False
    if bind.DISCOVERY_READY is not False or Path(native_module.__file__).resolve()!=Path(hass.config.path('custom_components',DOMAIN,'native.py')).resolve():return False
    # This substitution is only in the copied, disposable Core process. Gate remains false.
    bind.SLUG=SLUG;bind.HOST=HOST
    source=hass.data[DOMAIN];store=enrollment.EnrollmentStore(hass)
    folder=Path(hass.config.path('ps-pair-private'));folder.mkdir(mode=0o700,exist_ok=False)
    first=await hass.async_add_executor_job(cert,folder,'approved');installation=uuid4().hex;session=None;binding=None;candidate=None;context=None;observed_uuid=None
    async def room(_):
        # One synthetic registry anchor, no device/service operation. No household data.
        labels=lr.async_get(hass);top=labels.async_create('Habitus Zone').label_id;tag=labels.async_create('Pair Probe Zone').label_id
        area=ar.async_get(hass).async_create('Pair Probe Zone',labels={tag})
        registry=er.async_get(hass);row=registry.async_get_or_create('binary_sensor','ps_hosted_pair_probe','pair_probe_presence',suggested_object_id='pair_probe_presence')
        if row.entity_id!=ANCHOR:raise ValueError('unexpected fixture registry')
        registry.async_update_entity(row.entity_id,area_id=area.id,labels={top,tag});hass.states.async_set(row.entity_id,'on',{'device_class':'occupancy'})
    hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED,room)
    async def current_binding():
        if observed_uuid is None:return None
        try:
            client=get_supervisor_client(hass)
            async with asyncio.timeout(5):record=await client.discovery.get(observed_uuid);app=await client.addons.addon_info(SLUG)
            if (type(record) is not Discovery or record.service!=DOMAIN or record.uuid!=observed_uuid or record.addon!=SLUG or app.slug!=SLUG or app.hostname!=HOST or str(app.state)!='started' or app.detached is not False or app.version!=RELEASE):return None
            return bind.binding_from_discovery(slug=record.addon,uuid=record.uuid.hex,config=record.config)
        except Exception:return None
    async def current_human(expected):
        conn,uid,refresh=expected
        latest=await source._principal(conn)
        return bool(latest and latest.id==uid and latest.is_admin is True and not latest.is_owner and conn.refresh_token_id==refresh
                    and hass.data.get(DOMAIN) is source and source._active() and source.native_workspace_active)
    def prove_leaf(b,expected):
        trust=bind._ca(b.ca,b.fingerprint)
        if trust is None:return False
        with socket.create_connection((HOST,8444),timeout=4) as raw:
            with trust.wrap_socket(raw,server_hostname=HOST) as tls:
                return sha256(tls.getpeercert(binary_form=True)).hexdigest()==expected
    @ws.websocket_command({'type':'ps_hosted_pair/fixture',vol.Required('op'):vol.In(('prepare','enroll','check','read','revoke')),vol.Optional('uuid'):str,vol.Optional('leaf_sha256'):str,vol.Optional('revision'):str})
    @ws.require_admin
    @ws.async_response
    async def route(_hass,conn,msg):
        nonlocal session,binding,candidate,context,observed_uuid
        try:
            actor=await source._principal(conn)
            if not actor or actor.is_admin is not True or actor.is_owner or not source._active() or not source.native_workspace_active:raise ValueError('not fixture human')
            same=(conn,actor.id,conn.refresh_token_id)
            if session is not None and session!=same:raise ValueError('different connection')
            op=msg['op'];result=None
            if op=='prepare':
                if session is not None or set(msg)!={'id','type','op','uuid','leaf_sha256'} or not DIGEST.fullmatch(msg['leaf_sha256']):raise ValueError('wrong preparation')
                observed_uuid=UUID(msg['uuid']);b=await current_binding()
                if b is None or not await hass.async_add_executor_job(prove_leaf,b,msg['leaf_sha256']):raise ValueError('actual binding absent')
                prepared=await hass.async_add_executor_job(lambda: enrollment.prepare_offer(b,installation=installation,server_sha=msg['leaf_sha256'],ca_pem=first.ca,certfile=first.certfile,keyfile=first.keyfile))
                if prepared is None:raise ValueError('offer unavailable')
                candidate,offer=prepared;context=await hass.async_add_executor_job(lambda:private.client_context(b,candidate,certfile=first.certfile,keyfile=first.keyfile))
                if context is None or await current_binding()!=b or not await current_human(same):raise ValueError('binding or actor changed')
                binding=b;session=same;result={'offer':offer,'revision':candidate.revision}
            else:
                if session!=same or binding is None or await current_binding()!=binding:raise ValueError('not bound')
                if op in ('enroll','revoke') and set(msg)=={'id','type','op','revision'} and msg['revision']==candidate.revision:
                    result=await store.apply(source,conn,binding=binding,operation=op,expected=None if op=='enroll' else candidate.revision,confirmed_revision=msg['revision'],candidate=candidate,current_binding=current_binding)
                elif op=='check' and set(msg)=={'id','type','op'}:
                    if not await hass.async_add_executor_job(prove_leaf,binding,candidate.server_sha256) or await current_binding()!=binding or not await current_human(same):raise ValueError('live TLS or actor changed')
                    enrolled=await store.current(binding)==candidate
                    if not await current_human(same):raise ValueError('actor changed after Store read')
                    result={'same_human_socket':True,'enrolled':enrolled,'live_tls':True}
                elif op=='read' and set(msg)=={'id','type','op'}:
                    current=await store.current(binding)
                    async def current_for_read():return binding if await current_binding()==binding and await store.current(binding)==current else None
                    result=await private.read_for_actor(source,conn,binding=binding,enrollment=current,context=context,current_binding=current_for_read,current_enrollment=lambda:current)
            if result is None or not await current_human(same):raise ValueError('no current authorized result')
            conn.send_result(msg['id'],result)
        except Exception:conn.send_error(msg['id'],'unavailable','Fixture proof unavailable')
    ws.async_register_command(hass,route)
    return True
