"""Actual App service against disposable Core. Only Supervisor ingress metadata simulated.

Private stdin carries the disposable Core info. The real App client reads the
stock registries/Recorder; no snapshot/history response is mocked. Only the
fixed ingress peer/actor boundary is substituted in this loopback fixture.
"""
import asyncio
from dataclasses import replace
import json
from pathlib import Path
import sys
import tempfile
from unittest.mock import patch
from aiohttp import ClientSession, web

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite import hermes_catalog_api as authority
from product_evidence_shell_fixture import start_site

PREFIX='/api/hassio_ingress/direct-stock-fixture'

def observation_history_worker(service):
    # Admit only the already running, exact production background worker.
    # This task is never created, stopped or replaced by the fixture.
    code=type(service)._zone_history_loop.__code__
    workers=[task for task in service._tasks if isinstance(task,asyncio.Task)
             and not task.done() and getattr(task.get_coro(),'cr_code',None) is code]
    assert len(workers)==1
    return workers[0]


def observation_background_read(task,worker,allowed,args,kwargs):
    # The production loop calls zone_data directly in its own task, and
    # zone_data calls history with this exact 24-hour relevant-source scope.
    # An unexpected task, target, window or argument is still charged to the
    # strict forbidden service-history counter. No call is suppressed.
    if task is not worker or kwargs or len(args)!=3:
        return False
    ids,start,end=args
    return (type(ids) is list and 1<=len(ids)<=40 and
            all(type(value) is str and value in allowed for value in ids) and len(ids)==len(set(ids)) and
            type(start) in (float,int) and type(end) in (float,int) and 0<=start<end<=2**53-1
            and abs(end-start-86400)<0.001)


async def main():
    info=json.loads(await asyncio.to_thread(sys.stdin.readline))
    observation=info.get('zone_observation')
    observation_modes={'--zone-observation','--zone-observation-no-profile','--zone-observation-stale'}
    fields={'port','owner','token','area','temperature','anchor','light'}
    assert set(info)==fields|({'zone_observation'} if observation is not None else set())
    if observation is not None:
        assert set(observation)=={'mode','label_id','root','relevant','ignored','temperature'} and observation['mode'] in observation_modes
        assert observation['label_id']=='direct_fixture_zone'
        expected={'root':(info['anchor'],'occupancy'),'relevant':('binary_sensor.direct_fixture_observation_motion','motion'),
                  'ignored':('binary_sensor.direct_fixture_observation_ignored','motion'),'temperature':(info['temperature'],'temperature')}
        for role,(entity,kind) in expected.items():
            entry=observation[role]
            assert set(entry)=={'entity_id','registry_id','platform','unique_id','device_class'} and entry['entity_id']==entity
            assert entry['platform']=='protocol_test' and entry['unique_id']=='direct_fixture_'+entity.split('direct_fixture_',1)[1]
            assert authority.ACTOR.fullmatch(entry['registry_id']) and entry['device_class']==kind
        assert len({observation[role]['registry_id'] for role in expected})==4
    assert type(info['port']) is int and 0<info['port']<65536 and authority.ACTOR.fullmatch(info['owner'])
    origin=f"http://127.0.0.1:{info['port']}";core_url=origin.replace('http:','ws:')+'/api/websocket'
    token=info['token'];actor=info['owner']
    with tempfile.TemporaryDirectory(prefix='ps-direct-stock-app-') as tmp:
        root=Path(tmp)
        settings=Settings(root,root/'options.json',canonical_build=True,supervisor_token=token,
                          ha_ws_url=core_url,ingress_allowed_peers=('127.0.0.1',),refresh_interval_seconds=3600,
                          golden_zone_area_ids=(info['area'],))
        app=create_app(settings);runner=web.AppRunner(app);gateway_runner=None;supervisor_runner=None
        counts={'attest':0,'inventory':0,'history':0,'owner_checks':0}
        if observation is not None:counts.update(observation_inspect=0,service_history=0,background_history=0)
        history_probe=None
        def ingress_actor(request,current):
            # ONLY this disposable loopback boundary differs from production.
            # The runner supplies the exact actual stock browser owner, after
            # observing its stock authenticated host. No authority is inferred
            # from an arbitrary supplied actor.
            peer=request.transport.get_extra_info('peername') if request.transport else None
            if (current is not settings or request.remote!='127.0.0.1' or not isinstance(peer,tuple) or peer[0]!='127.0.0.1'
                or request.headers.getall('X-Remote-User-Id',[])!=[actor] or request.headers.getall('X-Remote-User-Groups',[])!=['system-admin']):
                return None
            return actor
        async def supervisor_info(request):
            if request.headers.get('Authorization')!='Bearer '+token:raise web.HTTPForbidden()
            counts['owner_checks']+=1
            return web.json_response({'result':'ok','data':{'supervisor':'2026.12.4','homeassistant':'2026.12.3'}})
        try:
            supervisor=web.Application();supervisor.router.add_get('/info',supervisor_info)
            supervisor_runner=web.AppRunner(supervisor);await supervisor_runner.setup();sup_port=await start_site(supervisor_runner,'127.0.0.1')
            # Production verify_admin remains the actual function: real stock
            # Core auth/current user-list, fixed fake Supervisor version reply.
            with patch.object(authority,'ingress_actor',side_effect=ingress_actor),patch.object(authority,'INFO',f'http://127.0.0.1:{sup_port}/info'),patch.object(authority,'CORE',core_url):
                await runner.setup();port=await start_site(runner,'127.0.0.1')
                service=app[SERVICE_KEY]
                # Seed only an isolated local profile/selection, not native
                # configuration, role writes or any HA service. Real app
                # startup populated its world through genuine stock WS.
                zone,=await service.zones.list();zid=zone['zone_id']
                definition={k:zone[k] for k in ('name','area_ids','extra_entity_ids','enabled','profile')}
                definition.update(name='Direct Fixture Zone',enabled=True)
                if observation is not None and observation['mode']!='--zone-observation-no-profile':
                    from pilotsuite.core.zone_structure import setup_profile
                    catalog=[]
                    for role in ('root','relevant','ignored','temperature'):
                        entry=observation[role]
                        catalog.append({'entity_id':entry['entity_id'],'platform':entry['platform'],'unique_id':entry['unique_id'],
                                        'device_class':entry['device_class'],'in_registry':True,'disabled':False,
                                        'labels':['direct_fixture_zone']+(['habitus_zone'] if role=='root' else [])})
                    chosen=[row['entity_id'] for row in catalog]
                    relevant=[observation['relevant']['entity_id'],info['temperature']]
                    profile=setup_profile({'label_id':'direct_fixture_zone','entity_ids':chosen,
                        'relevant_entity_ids':relevant,'roles':{info['anchor']:['Habitus Zone']}},
                        [{'label_id':'habitus_zone','name':'Habitus Zone'},{'label_id':'direct_fixture_zone','name':'Direct Fixture Zone'}],catalog)
                    await service.zones.save(definition,zid,zone['revision'],setup=profile,relevant=relevant)
                else:
                    await service.zones.save(definition,zid,zone['revision'])
                inv=await service.selection_inventory(zid)
                await service.selections.patch(zid,inv['revision'],{info['temperature']:'relevant'})
                inv=await service.selection_inventory(zid)
                await service.context.configure(zid,inv['revision'],{'temperature':[info['temperature']]},False)
                inv=await service.selection_inventory(zid)
                assert any(row['entity_id']==info['temperature'] and row['decision']=='relevant' for row in inv['items'])
                if observation is not None:
                    import sqlite3
                    from contextlib import closing
                    # Exact logical state before/after; do not compare SQLite
                    # page bytes or cause a refresh/derivation from this audit.
                    tables=('habitus_zones','zones','zone_context','selections','selection_modes','selection_journal',
                            'activity_evidence','activity_context','coverage_checks','history_imports','history_provenance',
                            'pattern_feedback','routine_drafts','routine_review_notes','observation_drafts')
                    def local_snapshot():
                        with closing(sqlite3.connect(service.selections.path.resolve().as_uri()+'?mode=ro',uri=True)) as db:
                            db.execute('BEGIN')
                            return tuple((table,tuple(db.execute(f'SELECT * FROM "{table}" ORDER BY rowid'))) for table in tables)
                    local_before=await asyncio.to_thread(local_snapshot)
                    cfg=await service.context.get(zid);assert cfg['learning'] is False and cfg['context_learning'] is False
                    worker=observation_history_worker(service)
                    background_sources={info['temperature']}
                    if observation['mode']!='--zone-observation-no-profile':
                        background_sources.add(observation['relevant']['entity_id'])
                    original_history=service.client.history
                    async def observe_service_history(*args,**kwargs):
                        key='background_history' if observation_background_read(asyncio.current_task(),worker,background_sources,args,kwargs) else 'service_history'
                        counts[key]+=1
                        return await original_history(*args,**kwargs)
                    history_probe=patch.object(service.client,'history',side_effect=observe_service_history);history_probe.start()
                async with ClientSession(auto_decompress=False,trust_env=False) as session:
                    async def forward(request):
                        path=request.raw_path
                        if not path.startswith(PREFIX+'/'):raise web.HTTPNotFound()
                        target=path[len(PREFIX):]
                        if request.method not in ('GET','POST'):raise web.HTTPMethodNotAllowed(request.method,['GET','POST'])
                        if request.headers.getall('X-Fixture-Verified-Owner',[])!=[actor]:raise web.HTTPForbidden()
                        if target=='/api/v1/app-host-session':counts['attest']+=1
                        elif target=='/api/v1/habitus-inventory':counts['inventory']+=1
                        elif target==f'/api/v1/zones/{zid}/history':counts['history']+=1
                        elif target=='/api/v1/motion-relevance-choice' and observation is not None:
                            if request.method!='POST':raise web.HTTPForbidden()
                            counts['observation_inspect']+=1
                        # Forward actual App responses, no JSON/data rewriting.
                        headers={'X-Remote-User-Id':actor,'X-Remote-User-Groups':'system-admin','X-Ingress-Path':PREFIX}
                        for key in ('X-PilotSuite-Expected-Actor','Sec-Fetch-Site','Content-Type','X-PilotSuite-Session-Handoff'):
                            values=request.headers.getall(key,[])
                            if len(values)>1:raise web.HTTPForbidden()
                            if values:headers[key]=values[0]
                        raw=await request.read()
                        if observation is not None and target=='/api/v1/motion-relevance-choice':
                            payload=json.loads(raw)
                            assert set(payload)=={'operation','label_id','nonce','anchor','candidates'} and payload['operation']=='inspect'
                        async with session.request(request.method,f'http://127.0.0.1:{port}'+target,headers=headers,
                            data=raw if raw else None,allow_redirects=False) as response:
                            returned={k:v for k,v in response.headers.items() if k.lower() not in ('connection','transfer-encoding')}
                            return web.Response(status=response.status,headers=returned,body=await response.read())
                    gateway=web.Application();gateway.router.add_route('*','/{tail:.*}',forward)
                    gateway_runner=web.AppRunner(gateway);await gateway_runner.setup();proxy_port=await start_site(gateway_runner,'127.0.0.1')
                    print(json.dumps({'workspace':f'http://127.0.0.1:{proxy_port}{PREFIX}/','zone_id':zid,'revision':inv['revision']}),flush=True)
                    while line:=await asyncio.to_thread(sys.stdin.readline):
                        if json.loads(line)!={'operation':'audit'}:raise ValueError('Unsupported fixture operation')
                        if observation is not None:
                            assert await asyncio.to_thread(local_snapshot)==local_before
                            cfg=await service.context.get(zid);assert cfg['learning'] is False and cfg['context_learning'] is False
                            assert counts['service_history']==counts['inventory']==counts['history']==0
                            print(json.dumps({'audit':dict(counts),'observation_local_unchanged':True}),flush=True)
                        else:
                            print(json.dumps({'audit':dict(counts)}),flush=True)
        finally:
            if history_probe is not None:history_probe.stop()
            if gateway_runner is not None:await gateway_runner.cleanup()
            await runner.cleanup()
            if supervisor_runner is not None:await supervisor_runner.cleanup()

if __name__=='__main__':asyncio.run(main())
