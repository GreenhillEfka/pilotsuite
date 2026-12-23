"""Opt-in genuine Core native data service against an owned loopback stub.

This never uses an existing listener or a real Ollama/Hermes model. Bind the
fixed loopback port before Core startup; a bind/listen failure aborts before
any request. No production readiness gate is changed. No transport is patched.
"""
import asyncio
from importlib.metadata import version
import json
from pathlib import Path
import shutil
import socket
import tempfile

from aiohttp import web
from homeassistant.auth.const import GROUP_ID_ADMIN,GROUP_ID_USER,GROUP_ID_READ_ONLY
from homeassistant.components.ai_task import AITaskEntityFeature
from homeassistant.components.ai_task.const import DATA_COMPONENT,DATA_PREFERENCES
from homeassistant.components.frontend import async_panel_exists
from homeassistant.components.network import network
from homeassistant.config_entries import SOURCE_USER,ConfigEntryState
from homeassistant.core import Context
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from test_native_workspace_install_core import DOMAIN,PANEL,ROOT,boot,no_adapters

HOST='127.0.0.1';PORT=11434;MODEL='fixture:local'
PROMPT='Synthetic explicit task only'
SHAPE={'type':'object','properties':{'ready':{'type':'boolean'},'label':{'type':'string'}},
       'required':['ready','label'],'additionalProperties':False}
BODY={'model':MODEL,'prompt':PROMPT,'stream':False,'raw':True,'options':{'num_predict':2048},'think':False,'format':SHAPE}

class LoopbackStub:
    def __init__(self):
        self.calls=[];self.mode='normal';self.hold=asyncio.Event();self.release=asyncio.Event()
        self.runner=None;self.sock=None

    async def open(self):
        # Atomic exclusive listener. SO_REUSEADDR permits only a previous
        # completed fixture's TIME_WAIT; never enable SO_REUSEPORT.
        sock=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            sock.bind((HOST,PORT));sock.listen(8);sock.setblocking(False)
        except OSError:
            sock.close();raise RuntimeError('Disposable loopback port unavailable; no request attempted') from None
        self.sock=sock
        app=web.Application(client_max_size=16*1024)
        app.router.add_route('*','/{tail:.*}',self.handle)
        self.runner=web.AppRunner(app,access_log=None)
        try:
            await self.runner.setup()
            await web.SockSite(self.runner,sock).start()
        except BaseException:
            await self.close();raise

    async def close(self):
        self.release.set()
        if self.runner is not None:await self.runner.cleanup();self.runner=None
        if self.sock is not None:self.sock.close();self.sock=None

    async def handle(self,request):
        peer=request.transport.get_extra_info('peername')
        record={'method':request.method,'path':request.path_qs,'loopback':peer[0]==HOST,
                'has_auth':'Authorization' in request.headers,'has_cookie':'Cookie' in request.headers,
                'accept':request.headers.get('Accept'),'encoding':request.headers.get('Accept-Encoding')}
        self.calls.append(record)
        if request.method!='POST' or request.path_qs!='/api/generate':
            return web.Response(status=404)
        record['body']=await request.json()
        if self.mode=='redirect':
            return web.Response(status=307,headers={'Location':f'http://{HOST}:{PORT}/unexpected'})
        if self.mode=='late':
            self.hold.set();await self.release.wait()
        model='fixture:wrong' if self.mode=='wrong-model' else MODEL
        return web.json_response({'model':model,'done':True,'done_reason':'stop',
            'response':json.dumps({'ready':True,'label':'Synthetic result'})})

    def assert_exact(self,count):
        assert len(self.calls)==count,self.calls
        assert all(row=={'method':'POST','path':'/api/generate','loopback':True,
            'has_auth':False,'has_cookie':False,'accept':'application/json','encoding':'identity','body':BODY} for row in self.calls),self.calls


async def denied(call):
    try:await call
    except HomeAssistantError:return
    raise AssertionError('unsupported or unauthorized native task succeeded')


async def run():
    core=version('homeassistant');assert core in ('2026.12.2','2026.12.3'),core
    network.async_load_adapters=no_adapters
    stub=LoopbackStub();await stub.open()
    try:
        with tempfile.TemporaryDirectory(prefix='ps-native-ai-loopback-') as directory:
            shutil.copytree(ROOT/'custom_components'/DOMAIN,Path(directory)/'custom_components'/DOMAIN,
                ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
            hass=await boot(directory)
            try:
                from custom_components.pilotsuite_single_action import ai_data_inference_entry as enrollment
                from custom_components.pilotsuite_single_action import ai_decision_inference_entry as decision
                assert enrollment.PLATFORM_READY is False and decision.PLATFORM_READY is False
                flow=hass.config_entries.flow
                initial=await flow.async_init(DOMAIN,context={'source':SOURCE_USER})
                assert initial['type'] is FlowResultType.MENU and 'ai_data_inference' not in initial['menu_options']
                flow.async_abort(initial['flow_id']);stub.assert_exact(0)
                enrollment.PLATFORM_READY=True  # disposable process only
                first=await flow.async_init(DOMAIN,context={'source':SOURCE_USER})
                form=await flow.async_configure(first['flow_id'],{'next_step_id':'ai_data_inference'})
                assert form['type'] is FlowResultType.FORM
                fields={'host':HOST,'model':MODEL,'global_confirm':True,'local_inference_confirm':True}
                for invalid in (fields|{'global_confirm':False},fields|{'local_inference_confirm':False}):
                    result=await flow.async_configure(form['flow_id'],invalid)
                    assert result['type'] is FlowResultType.FORM and not hass.config_entries.async_entries(DOMAIN)
                    stub.assert_exact(0)
                result=await flow.async_configure(form['flow_id'],fields)
                assert result['type'] is FlowResultType.CREATE_ENTRY
                await hass.async_block_till_done();stub.assert_exact(0)
                entry,=hass.config_entries.async_entries(DOMAIN);ident=entry.entry_id
                assert entry.state is ConfigEntryState.LOADED and not async_panel_exists(hass,PANEL)
                registry=er.async_get(hass);row,=er.async_entries_for_config_entry(registry,ident);entity=row.entity_id
                native=hass.data[DATA_COMPONENT].get_entity(entity)
                assert native.available and native.supported_features==AITaskEntityFeature.GENERATE_DATA
                preferences=hass.data[DATA_PREFERENCES].as_dict();assert not preferences['gen_data_entity_id']
                owner=await hass.auth.async_create_user('Fixture owner',group_ids=[GROUP_ID_ADMIN])
                user=await hass.auth.async_create_user('Fixture ordinary user',group_ids=[GROUP_ID_USER])
                assert owner.is_owner and not user.is_owner and not user.is_admin
                from custom_components.pilotsuite_single_action.ai_local_task_runtime import public_local_tasks
                assert public_local_tasks(hass,owner)[0]=={'capability':'generate_data','status':'available','entity':entity};stub.assert_exact(0)
                reader=await hass.auth.async_create_user('Fixture read-only user',group_ids=[GROUP_ID_READ_ONLY])
                system=await hass.auth.async_create_system_user('Fixture system',group_ids=[GROUP_ID_USER])
                hass.states.async_set('sensor.fixture_private_room','not sent by native task')
                args={'entity_id':entity,'task_name':'Not forwarded','instructions':PROMPT,
                      'structure':{'ready':{'required':True,'selector':{'boolean':{}}},
                                   'label':{'required':True,'selector':{'text':{}}}}}
                async def service(actor,values=args):
                    return await hass.services.async_call('ai_task','generate_data',values,blocking=True,
                        return_response=True,context=Context(user_id=actor.id if actor else None))
                await denied(service(reader));await denied(service(system));await denied(service(None));stub.assert_exact(0)
                from types import SimpleNamespace
                await denied(service(SimpleNamespace(id='0'*32)));stub.assert_exact(0)
                # Genuine default-path gap in pinned Core: the entity hook
                # independently refuses both the read-only and allowed actor
                # on this unsupported implicit/default selection.
                hass.data[DATA_PREFERENCES].async_set_preferences(gen_data_entity_id=entity)
                omitted={k:v for k,v in args.items() if k!='entity_id'}
                try:
                    assert public_local_tasks(hass,owner)[0]=={'capability':'generate_data','status':'unavailable'}
                    await denied(service(reader,omitted));await denied(service(user,omitted));await denied(service(user));stub.assert_exact(0)
                finally:hass.data[DATA_PREFERENCES].async_set_preferences(gen_data_entity_id=None)
                # Cross-session mismatches cannot mint a caller even with a
                # genuine log and real active user from another session.
                from homeassistant.helpers.chat_session import async_get_chat_session
                from homeassistant.components.conversation import async_get_chat_log
                from custom_components.pilotsuite_single_action.native_ai_data_authority import capture_data_authority
                with async_get_chat_session(hass,context=Context(user_id=user.id)) as own:
                    with async_get_chat_log(hass,own) as own_log:
                        assert await capture_data_authority(native,own_log) is not None
                        with async_get_chat_session(hass,context=Context(user_id=reader.id)):
                            assert await capture_data_authority(native,own_log) is None
                for rejected in (reader,system):
                    with async_get_chat_session(hass,context=Context(user_id=rejected.id)) as their:
                        with async_get_chat_log(hass,their) as their_log:
                            assert await capture_data_authority(native,their_log) is None
                stub.assert_exact(0)
                await denied(service(user,{k:v for k,v in args.items() if k!='entity_id'}));stub.assert_exact(0)
                result=await service(user)
                assert result['data']=={'ready':True,'label':'Synthetic result'};stub.assert_exact(1)
                stub.mode='wrong-model';await denied(service(user));stub.assert_exact(2)
                stub.mode='redirect';await denied(service(user));stub.assert_exact(3)
                stub.mode='late';pending=asyncio.create_task(service(user))
                try:
                    await asyncio.wait_for(stub.hold.wait(),5);stub.assert_exact(4)
                    await hass.auth.async_update_user(user,group_ids=[GROUP_ID_READ_ONLY])
                finally:stub.release.set()
                await denied(pending);stub.assert_exact(4)
                await denied(service(user));stub.assert_exact(4)
                await hass.auth.async_update_user(user,group_ids=[GROUP_ID_USER])
                stub.hold.clear();stub.release.clear()
                pending=asyncio.create_task(service(user))
                try:
                    await asyncio.wait_for(stub.hold.wait(),5);stub.assert_exact(5)
                    await hass.auth.async_update_user(user,is_active=False)
                finally:stub.release.set()
                await denied(pending);stub.assert_exact(5)
                await denied(service(user));stub.assert_exact(5)
                await hass.auth.async_update_user(user,is_active=True)
                stub.hold.clear();stub.release.clear()
                pending=asyncio.create_task(service(user))
                try:
                    await asyncio.wait_for(stub.hold.wait(),5);stub.assert_exact(6)
                    hass.data[DATA_PREFERENCES].async_set_preferences(gen_data_entity_id=entity)
                finally:stub.release.set()
                await denied(pending);stub.assert_exact(6)
                hass.data[DATA_PREFERENCES].async_set_preferences(gen_data_entity_id=None)
                stub.hold.clear();stub.release.clear()
                pending=asyncio.create_task(service(user))
                try:
                    await asyncio.wait_for(stub.hold.wait(),5);stub.assert_exact(7)
                    assert await hass.config_entries.async_unload(ident)
                finally:stub.release.set()
                await denied(pending);stub.assert_exact(7)
                assert enrollment.DATA_KEY not in hass.data
                assert await hass.config_entries.async_setup(ident)
                await hass.async_block_till_done()
                assert er.async_entries_for_config_entry(registry,ident)[0].entity_id==entity
                assert hass.data[DATA_PREFERENCES].as_dict()==preferences and not async_panel_exists(hass,PANEL)
                stub.assert_exact(7)
                assert await hass.config_entries.async_unload(ident)
                enrollment.PLATFORM_READY=False
                assert decision.PLATFORM_READY is False
            finally:await hass.async_stop()
        print(f'PASS genuine Core {core}: real direct HTTP loopback stub, exact selected data entity/model/schema, zero enrollment/unauthorized/default reads, one request each, wrong model/redirect/revoked user/default/late unload denied, no provider or preference change')
    finally:await stub.close()


if __name__=='__main__':asyncio.run(asyncio.wait_for(run(),90))
