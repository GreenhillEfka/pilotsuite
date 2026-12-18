"""Canonical Ingress only; never mounted on the independent Atlas listener."""
import asyncio
import re
from datetime import UTC, datetime
from math import isfinite
from aiohttp import web
from . import VERSION
from .core.brain_decision_graph import project_decision_graph
from .core.brain_replay import parse_replay, validate_replay_rows
from .core.habitus_inventory import LIVE_INVENTORY_RESPONSE_BUDGET

NO_STORE = {'Cache-Control': 'no-store'}
HISTORY_UNITS={'temperature':{'°C','°F'},'humidity':{'%'},'illuminance':{'lx','lux'}}


def numeric_history(rows, entity, unit, start, end):
    """Keep exact Recorder points and explicit gaps, not attributes or contexts."""
    if not isinstance(rows,list) or len(rows)>4000:return None
    result={}
    for row in rows:
        if not isinstance(row,dict) or row.get('entity_id',entity)!=entity:continue
        # Native Recorder WebSocket sends compressed states even when the
        # minimal_response flag is false. Do not mix fields from two schemas.
        if 's' in row and 'state' not in row:
            when=row.get('lu',row.get('lc'))
            raw,attrs=row['s'],row.get('a')
            if type(when) not in (int,float) or not start<=when<=end:continue
        else:
            raw,attrs=row.get('state'),row.get('attributes')
            stamp=row.get('last_updated') or row.get('last_changed')
            try:
                parsed=datetime.fromisoformat(stamp)
                if parsed.tzinfo is None:continue
                when=parsed.timestamp()
            except (ValueError,TypeError,OverflowError,OSError):
                continue
            if not start<=when<=end:continue
        reported_unit=attrs.get('unit_of_measurement') if isinstance(attrs,dict) else None
        value=None
        if type(raw) in (str,int,float) and reported_unit==unit:
            try:
                reading=float(raw)
                if isfinite(reading) and abs(reading)<1e9:value=reading
            except (TypeError,ValueError,OverflowError):
                pass
        result[when]=value if when not in result or result[when]==value else None
    return [[timestamp,value] for timestamp,value in sorted(result.items())]


def register_brain_galaxy(app, web_dir, read_inventory, *, shared_assets,
                          read_playback_binding=None, trace_reader=None):
    async def page(_request):
        page_html = (web_dir / 'brain-galaxy.html').read_text(encoding='utf-8')
        scene = (web_dir / 'brain-camera.html').read_text(encoding='utf-8')
        demo_scene = scene.replace('id="brain-', 'id="demo-brain-').replace('aria-describedby="brain-', 'aria-describedby="demo-brain-')
        reviewed_scene = scene.replace('id="brain-', 'id="reviewed-brain-').replace('aria-describedby="brain-', 'aria-describedby="reviewed-brain-')
        return web.Response(text=page_html.replace('<!-- brain-camera -->', scene)
                            .replace('<!-- demo-camera -->', demo_scene)
                            .replace('<!-- reviewed-camera -->', reviewed_scene).replace('__VERSION__', VERSION),
                            content_type='text/html', headers=NO_STORE)

    async def inventory(request):
        if request.query:
            return web.json_response({'source_status':'invalid_selection', 'zones':[]}, status=400, headers=NO_STORE)
        status, data = await read_inventory(request)
        if status != 'current':
            return web.json_response({'source_status':status, 'zones':[]},
                                     status=200 if status == 'label_missing' else 503, headers=NO_STORE)
        response = web.json_response(data, headers=NO_STORE)
        if (response.content_length or 0) > LIVE_INVENTORY_RESPONSE_BUDGET:
            return web.json_response({'source_status':'limit_exceeded', 'zones':[]}, status=503, headers=NO_STORE)
        return response

    # Revalidate membership against native inventory only after a pulse. A disconnected
    # or unverified stream is not a new reading and never emits a route.
    gate = asyncio.Semaphore(2)
    history_gate=asyncio.Semaphore(2)

    def history_binding(data,zone_key,member_key):
        zone=next((row for row in data.get('zones',()) if row.get('key')==zone_key),None)
        matches=[row for device in (zone or {}).get('devices',()) for row in device.get('entities',())
                 if row.get('key')==member_key]
        if len(matches)!=1:return None
        row=matches[0];reading=row.get('reading') or {}
        entity=row.get('entity_id');kind=row.get('device_class') or reading.get('device_class');unit=reading.get('unit')
        if (not isinstance(entity,str) or not entity.startswith('sensor.') or not isinstance(unit,str)
                or unit not in HISTORY_UNITS.get(kind,())):return None
        return entity,unit

    async def sensor_history(request):
        from .app import SERVICE_KEY
        from .ha.client import HomeAssistantError
        query=request.query
        if (request.headers.get('X-PilotSuite-Brain')!='1'
                or request.headers.get('Sec-Fetch-Site') not in (None,'same-origin')):
            raise web.HTTPForbidden(headers=NO_STORE)
        if len(query)!=2 or set(query)!={'zone','member'} or not all(re.fullmatch(r'[0-9a-f]{64}',v) for v in query.values()):
            raise web.HTTPBadRequest(headers=NO_STORE)
        if history_gate.locked():raise web.HTTPTooManyRequests(headers=NO_STORE)
        result=lambda status,**extra:web.json_response({'status':status,**extra},headers=NO_STORE)
        async with history_gate:
            try:
                async with asyncio.timeout(25):
                    status,data=await read_inventory(request)
                    binding=history_binding(data,query['zone'],query['member']) if status=='current' else None
                    if not binding:return result('unavailable')
                    entity,unit=binding
                    end=datetime.now(UTC).timestamp();start=end-86400
                    history=await request.app[SERVICE_KEY].client.history([entity],start,end)
                    status,data=await read_inventory(request)
                    if status!='current' or history_binding(data,query['zone'],query['member'])!=binding:
                        return result('unavailable')
                    points=numeric_history(history['records'].get(entity),entity,unit,start,end)
                    return result('current',points=points,unit=unit,start=start,end=end) if points else result('unavailable')
            except (HomeAssistantError,TimeoutError,KeyError,ValueError,TypeError):
                return result('unavailable')

    def admitted(data, zone_key):
        zone = next((z for z in data.get('zones', ()) if z['key'] == zone_key), None)
        return {entity['entity_id']: entity['key'] for device in (zone or {}).get('devices', ())
                for entity in device['entities']
                if (entity['entity_id'].startswith(('binary_sensor.', 'sensor.', 'event.'))
                    or entity.get('live_output') is True)}

    async def live_signals(request):
        from .app import SERVICE_KEY
        query = request.query
        if (len(query) != len(set(query)) or set(query) not in ({'zone'}, {'zone', 'seen'})
                or not all(re.fullmatch(r'[0-9a-f]{64}', value) for value in query.values())):
            raise web.HTTPBadRequest(headers=NO_STORE)
        if gate.locked():
            raise web.HTTPTooManyRequests(headers=NO_STORE)
        service = request.app[SERVICE_KEY]
        ready = lambda: service._presence_inputs_fresh(datetime.now(UTC).timestamp())
        result = lambda status, **extra: web.json_response({'status':status, **extra}, headers=NO_STORE)
        async with gate:
            if not ready():
                return result('unavailable')
            zone_key = request.query['zone']
            status, data = await read_inventory(request)
            members = admitted(data, zone_key) if status == 'current' else {}
            if not ready() or not members:
                return result('unavailable')
            stream = service.brain_live_signals
            generation = stream.generation

            async def latest_trace():
                if read_playback_binding is None or not stream.recent_traces:
                    return None
                if all(key == query.get('seen') or datetime.now(UTC).timestamp() - received > 20
                       for key, _, received in stream.recent_traces):
                    return None
                binding = await read_playback_binding(request, zone_key)
                if binding is None or not ready() or stream.generation != generation:
                    return None
                return stream.last_trace(binding, datetime.now(UTC).timestamp(), query.get('seen'))

            recorded = await latest_trace()
            if recorded:
                return result('trace_recorded', selection=recorded)
            ticket = stream.open(members)
            if ticket is None:
                return result('unavailable')
            try:
                pulse = await asyncio.wait_for(ticket, timeout=8)
            except TimeoutError:
                return result('waiting' if ready() else 'unavailable')
            finally:
                service.brain_live_signals.close(ticket)
            if pulse is None or not ready() or stream.generation != generation:
                return result('unavailable')
            if pulse == ('trace_ready',):
                recorded = await latest_trace()
                if recorded:
                    return result('trace_recorded', selection=recorded)
                return result('waiting' if ready() and stream.generation == generation else 'unavailable')
            entity, key, observed = pulse
            status, data = await read_inventory(request)
            if (not ready() or service.brain_live_signals.generation != generation
                    or not 0 <= datetime.now(UTC).timestamp() - observed <= 5
                    or status != 'current' or admitted(data, zone_key).get(entity) != key):
                return result('unavailable')
            category = 'pulse' if entity.startswith(('binary_sensor.', 'sensor.', 'event.')) else 'device_pulse'
            return result(category, key=key)

    async def decision_demo(request):
        if request.query:
            raise web.HTTPBadRequest(headers=NO_STORE)
        scope = parse_replay(dict(zone_id='labor', area_id='beispielzone', zone_revision=1,
                                  rule_revision='demo1', signal='binary_sensor.demo_bewegung',
                                  timestamp='2026-01-01T10:00:00Z', mode='simulation'))
        rows = validate_replay_rows(scope, [
            dict(kind='sensor', timestamp=scope['timestamp'], source='demo.sensor',
                 text='Bewegung gemeldet. Das allein sagt nichts über den Regelablauf.'),
            dict(kind='trace', timestamp='2026-01-01T10:00:01Z', source='demo.trace',
                 text='Die simulierte native Regel hat den Lichtzweig erreicht.'),
            dict(kind='device', timestamp='2026-01-01T10:00:02Z', source='demo.device',
                 text='Der simulierte Gerätezustand meldet Ein. Keine physische Wirkung nachgewiesen.'),
        ])
        return web.json_response(project_decision_graph(scope, rows, theme='presence'), headers=NO_STORE)

    async def reviewed_playback(request):
        from .app import SERVICE_KEY
        from .core.brain_reviewed_playback import available_playbacks, playback
        query = request.query
        if (len(query) != len(set(query)) or set(query) not in ({'zone'}, {'zone', 'selection'})
                or not all(re.fullmatch(r'[0-9a-f]{64}', value) for value in query.values())):
            raise web.HTTPBadRequest(headers=NO_STORE)
        def response(status, **extra):
            return web.json_response({'status':status, **extra}, headers=NO_STORE)
        if read_playback_binding is None:
            return response('unavailable')
        if gate.locked():
            raise web.HTTPTooManyRequests(headers=NO_STORE)
        try:
            async with gate, asyncio.timeout(25):
                binding = await read_playback_binding(request, query['zone'])
                if binding is None:
                    return response('binding_unverified')
                archive = request.app[SERVICE_KEY].context
                admitted = await available_playbacks(archive, binding)
                key = query.get('selection')
                if key is None:
                    return response('current', runs=[{'key':k, 'observed_at':v['timestamp']} for k,v in admitted.items()])
                scope = admitted.get(key)
                if scope is None:
                    return response('no_evidence')
                graph = await playback(archive, scope, trace_reader)
                if graph is None or binding != await read_playback_binding(request, query['zone']):
                    return response('binding_changed')
                return response('current', graph=graph)
        except (TimeoutError, ValueError, OSError):
            return response('unavailable')

    app.router.add_get('/brain', page, allow_head=False)
    app.router.add_get('/api/v1/brain/reviewed-playback', reviewed_playback, allow_head=False)
    app.router.add_get('/api/v1/brain/live-signals', live_signals, allow_head=False)
    app.router.add_get('/api/v1/brain/sensor-history', sensor_history, allow_head=False)
    app.router.add_get('/api/v1/brain/decision-demo', decision_demo, allow_head=False)
    app.router.add_get('/api/v1/brain/galaxy', inventory, allow_head=False)
    assets = ('brain-galaxy.js',) if shared_assets else ('brain-galaxy.js', 'chat.css', 'brain-scene.js')
    for name in assets:
        async def asset(_request, path=web_dir/name):
            return web.FileResponse(path, headers={'Cache-Control': 'no-cache'})
        app.router.add_get('/assets/'+name, asset)
