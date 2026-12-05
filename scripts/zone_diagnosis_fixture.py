"""Disposable PS-022 world; feed native state-change handling, not HTTP replies."""
import asyncio
from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

from aiohttp import web
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from test_presence_shadow import MOTION, NOW, OWNER, SOURCE, seed_shadow, state
from pilotsuite.core.organization import bind_request

OTHER = 'binary_sensor.fixture_pulse'


def emit(data):
    print(json.dumps(data, allow_nan=False), flush=True)


async def serve(root, prefix, connects):
    now = NOW

    class FixtureDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.fromtimestamp(now, tz)

    app = create_app(Settings(root, root / 'absent.json', supervisor_token='',
        ha_ws_url='ws://127.0.0.1:1', ollama_port=1, ollama_cloud_key='',
        chat_enabled=False, golden_zone_area_ids=('room', 'pulse_room'),
        ingress_allowed_peers=('127.0.0.1',), refresh_interval_seconds=3600))
    service = app[SERVICE_KEY]
    entrance = web.Application() if prefix else app
    if prefix:
        entrance.add_subapp(prefix, app)
    requests = []

    async def record(request, response):
        requests.append([request.method, request.path_qs, response.status])

    entrance.on_response_prepare.append(record)
    runner = web.AppRunner(entrance, access_log=None)
    with patch('time.time', side_effect=lambda: now), patch('pilotsuite.service.datetime', FixtureDatetime):
        await runner.setup()
        try:
            for task in service._tasks:
                task.cancel()
            await asyncio.gather(*service._tasks, return_exceptions=True)
            service._tasks = []
            world = await seed_shadow(service, now)
            timer = 'timer.fixture_existing'
            world['entities'].append({'entity_id':timer,'platform':'timer','unique_id':timer,'area_id':'room'})
            world['states'].append(state(timer,'active',now,{'finishes_at':datetime.fromtimestamp(now+30,UTC).isoformat()}))
            world['areas'].append({'area_id':'pulse_room','name':'Labor Impulszone'})
            world['entities'].append({'entity_id':OTHER,'name':'Impuls Bewegungsmelder','platform':'demo',
                                      'unique_id':OTHER,'area_id':'pulse_room','disabled_by':None})
            world['states'].append(state(OTHER,'off',now,{'device_class':'motion'}))
            await service.world.replace(world)
            await service.selections.patch('pulse_room',0,{OTHER:'relevant'})
            for zid, inputs in [('room', [(SOURCE,'continuous'),(MOTION,'pulse')]),
                                ('pulse_room', [(OTHER,'pulse')])]:
                spec = {'grace_seconds':30,'clear_seconds':0,'support_limit_seconds':0,
                        'comparison_entity':None,'sources':[
                    {'entity_id':eid,'kind':kind,'required':True,'max_age':120,'group':eid,
                     'can_start':True,'active_states':['on']} for eid,kind in inputs]}
                view = await service.zone_presence_view(zid)
                await service.zone_presence_configure(zid, {'revision':view['revision'],'mode':'compare','spec':spec})
            revision = (await service.selections.get('room'))['revision']
            binding = bind_request({'revision':revision,'confirm':True,'timing':'timer',
                'assignments':{'presence_status':[OWNER],'presence_timer':[timer]}},
                await service.world.organization_catalog(), {})
            await service.context.save_organization('room',revision,binding)
            rows: dict[str, dict] = {row['entity_id']:row for row in world['states']}

            async def event(eid: str, value: str) -> str:
                nonlocal now
                now += 1
                old = rows[eid]
                new = rows[eid] = state(eid,value,now,old['attributes'])
                await service._on_state_change({'entity_id':eid,'old_state':old,'new_state':new})
                return new['last_changed']

            # A now holds from a separate continuous input; B has no observed pulse yet.
            await event(SOURCE,'on')
            motion_a = await event(MOTION,'on')
            await event(MOTION,'off')
            await web.TCPSite(runner, '127.0.0.1', 0).start()
            emit({'url':f'http://127.0.0.1:{runner.addresses[0][1]}{prefix}/','motion_a':motion_a})
            while line := await asyncio.to_thread(sys.stdin.readline):
                action = json.loads(line)['action']
                result = {}
                if action == 'pulse':
                    result['motion_b'] = await event(OTHER,'on')
                    await event(OTHER,'off')
                elif action == 'stale':
                    now += 16  # Do not run a new evaluation.
                elif action in ('move', 'move_back', 'replace'):
                    # Change registry inputs without a zone revision or evaluation tick.
                    source = next(row for row in world['entities'] if row['entity_id']==OTHER)
                    if action == 'replace':
                        source['unique_id'] += '_replacement'
                    else:
                        source['area_id'] = 'room' if action == 'move' else 'pulse_room'
                    world['states'] = list(rows.values())
                    await service.world.replace(world)
                elif action not in ('check','finish'):
                    raise ValueError(action)
                result['db_sha256'] = sha256((root / 'selections.sqlite3').read_bytes()).hexdigest()
                if action == 'finish':
                    result.update(requests=requests, outbound_connect_attempts=len(connects))
                emit(result)
                if action == 'finish':
                    break
        finally:
            await runner.cleanup()


if __name__ == '__main__':
    attempts = []

    def deny_connect(event, _args):
        if event == 'socket.connect':
            attempts.append(event)
            raise PermissionError('Application fixture may not connect out')

    sys.addaudithook(deny_connect)
    with TemporaryDirectory(prefix='ps022-diagnose-') as tmp:
        asyncio.run(serve(Path(tmp), sys.argv[1], attempts))
