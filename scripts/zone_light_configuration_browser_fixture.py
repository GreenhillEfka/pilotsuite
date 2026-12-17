"""Loopback Alpha.99 product with 13 synthetic zones and native REST-free read fixtures."""
import asyncio
from copy import deepcopy
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import sys

from aiohttp import web
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.ha.client import HomeAssistantError
from product_evidence_shell_fixture import start_site


def digest(cfg):
    return sha256(json.dumps(cfg, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest()


async def serve(data):
    snapshot = {key: [] for key in ('entities','areas','devices','labels','states')}
    snapshot['labels'].append({'label_id':'habitus_zone','name':'Habitus Zone'})
    cfgs, reviewed, calls, mutations = {}, [], [], []

    def entity(eid, platform, n, state, attrs=None, **extra):
        snapshot['entities'].append({'entity_id':eid,'id':f'{n:032x}','platform':platform,
                                      'unique_id':eid,'labels':[],**extra})
        snapshot['states'].append({'entity_id':eid,'state':state,'attributes':attrs or {}})

    entity('sensor.lab_lux','demo',1,'22',{'device_class':'illuminance','unit_of_measurement':'lx'})
    ranged = {'unit_of_measurement':'lx','min':0,'max':100,'step':0.25}
    entity('input_number.lab_shared','input_number',2,'0.00',dict(ranged))
    entity('input_number.lab_pct','input_number',3,'45.0',{'unit_of_measurement':'%'})
    entity('input_number.lab_unavailable','input_number',4,'unavailable',{'unit_of_measurement':'lx'})
    entity('input_number.lab_duplicate','input_number',5,'12',{'unit_of_measurement':'lx'})
    entity('input_number.lab_duplicate_two','input_number',5,'11',{'unit_of_measurement':'lx'})
    entity('input_number.lab_wrong_unit','input_number',6,'11',{'unit_of_measurement':'%'})
    for i in range(1,14):
        tag, area, anchor, rule = f'lab_zone_{i}', f'area_{i}', f'binary_sensor.anchor_{i}', f'automation.rule_{i}'
        snapshot['labels'].append({'label_id':tag,'name':f'Zone {i}'})
        snapshot['areas'].append({'area_id':area,'name':f'Zone {i}','labels':[tag]})
        entity(anchor,'template',100+i,'off',{'device_class':'occupancy'},name=f'Zone {i}',area_id=area,
               labels=['habitus_zone'] if i==12 else ['habitus_zone',tag])
        if i not in (7,12):
            entity(rule,'automation',200+i,'off' if i==4 else 'on', labels=[] if i in (9,10) else [tag])
        values={1:'input_number.lab_shared',2:'input_number.lab_shared',3:40,5:'input_number.lab_unavailable',
                6:'input_number.lab_duplicate',8:'{{ unsupported_template }}',13:'input_number.lab_wrong_unit'}
        if i in values:
            cfgs[rule]={'triggers':[{'trigger':'numeric_state','entity_id':'sensor.lab_lux','below':values[i]}]}
        if i in (2,4):
            cfgs.setdefault(rule,{})['actions']=[{'action':'light.turn_on','data':{'brightness_pct':"{{ states('input_number.lab_pct') }}" if i==2 else 0}}]
        if i in (9,10):
            cfgs[rule]={'use_blueprint':{'path':'fixture/light.yaml','input':{'zone_ref':tag,'brightness_ref':'input_number.lab_shared'}}}
            reviewed.append({'anchor':anchor,'label':tag,'automation':rule,'revision':digest(cfgs[rule]) if i==9 else 'f'*64,
                             'branch':'/use_blueprint/input/brightness_ref','unit':'lx','helper_registry_id':f'{2:032x}'})
    doc = {'schema':'pilotsuite-light-dependencies-v2','branches':reviewed}
    raw = json.dumps(doc).encode()
    (data / 'light-dependency-evidence.json').write_bytes(raw)
    settings = Settings(data, data / 'options.json', canonical_build=True, ingress_allowed_peers=('127.0.0.1',),
                        ha_ws_url='ws://127.0.0.1:1/core/websocket',light_dependency_sha256=sha256(raw).hexdigest())
    app = create_app(settings)
    svc = app[SERVICE_KEY]
    async def read_snapshot(**_):
        return deepcopy(snapshot)
    async def read_config(eid):
        calls.append(eid)
        if eid not in cfgs:
            raise HomeAssistantError('synthetic unavailable')
        return deepcopy(cfgs[eid])
    svc.client.snapshot = read_snapshot
    svc.client.automation_config = read_config

    @web.middleware
    async def ledger(request, handler):
        if request.method != 'GET':
            mutations.append(request.method)
            raise web.HTTPMethodNotAllowed(request.method, ['GET'])
        return await handler(request)

    app.middlewares.insert(0,ledger)
    runner = web.AppRunner(app)
    await runner.setup()
    try:
        for task in svc._tasks:
            task.cancel()
        await asyncio.gather(*svc._tasks,return_exceptions=True)
        svc._tasks = []
        await svc.world.replace(deepcopy(snapshot))
        port = await start_site(runner,'127.0.0.1')
        def store():
            return {f.name:sha256(f.read_bytes()).hexdigest() for f in data.glob('*.sqlite*')}
        print(json.dumps({'url':f'http://127.0.0.1:{port}/','store':store()}),flush=True)
        while line := await asyncio.to_thread(sys.stdin.readline):
            command = line.strip()
            if command in ('remove-range', 'restore-range'):
                reading = next(r for r in snapshot['states'] if r['entity_id'] == 'input_number.lab_shared')
                reading['attributes'] = dict(ranged) if command == 'restore-range' else {'unit_of_measurement':'lx'}
                if command == 'restore-range':
                    cfgs['automation.rule_9'].pop('description', None)
                else:
                    cfgs['automation.rule_9']['description'] = 'New unreviewed rule revision'
                print(json.dumps({'applied': command}),flush=True)
                continue
            assert command == 'ledger'
            print(json.dumps({'calls':calls,'mutations':mutations,'store':store()}),flush=True)
    finally:
        await runner.cleanup()


if __name__ == '__main__':
    asyncio.run(serve(Path(sys.argv[1])))
