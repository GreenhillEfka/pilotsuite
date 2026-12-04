"""Real stock app with a disposable HA snapshot and a synthetic reviewed receipt."""
import asyncio
from copy import deepcopy
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import sys
from unittest.mock import AsyncMock

from aiohttp import web
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from stock_entry_browser_fixture import SNAPSHOT
from product_evidence_shell_fixture import start_site


async def serve(data):
    helper = 'input_number.lab_lux_limit'
    identity = '0123456789abcdef0123456789abcdef'
    receipt = {'schema': 'pilotsuite-light-dependencies-v1', 'zone_label': 'office_zone',
               'zone_anchor': 'binary_sensor.office_anchor', 'helper': helper, 'registry_id': identity,
               'automation': 'automation.office_light', 'revision': 'ab' * 8, 'trace_sha256': 'cd' * 32,
               'uses': ['below_trigger', 'start_gate'], 'guards': ['automation_enabled', 'pause_off']}
    raw = json.dumps(receipt).encode()
    source = data / 'light-dependency-evidence.json'
    source.write_bytes(raw)
    stock_read = deepcopy(SNAPSHOT)
    entry = {'entity_id': helper, 'id': identity, 'platform': 'input_number', 'unique_id': 'lab-lux', 'labels': []}
    reading = {'entity_id': helper, 'state': '70', 'attributes': {'unit_of_measurement': 'lx'}}
    stock_read['entities'].append(entry)
    stock_read['states'].append(reading)
    state = {'mode': 'verified', 'reads': 0, 'mutations': []}

    async def snapshot(**_):
        state['reads'] += 1
        result = deepcopy(stock_read)
        if state['mode'] == 'missing':
            result['entities'].pop()
        if state['mode'] == 'ambiguous':
            result['entities'].append({**entry, 'entity_id': 'input_number.lab_collision'})
        if state['mode'] == 'replacement':
            result['entities'][-1]['id'] = 'ef' * 16
        if state['mode'] == 'unavailable':
            result['states'][-1]['state'] = 'unavailable'
        if state['mode'] == 'zero':
            result['states'][-1]['state'] = '0'
        if state['mode'] == 'wrong-unit':
            result['states'][-1]['attributes']['unit_of_measurement'] = '%'
        return result

    # Drive the actual startup admission; an older stock build ignores the pin.
    import os
    os.environ.update(PILOTSUITE_CANONICAL_BUILD='1', PILOTSUITE_DATA_DIR=str(data),
                      PILOTSUITE_OPTIONS=str(data / 'options.json'),
                      PILOTSUITE_HA_WS_URL='ws://127.0.0.1:1/core/websocket',
                      PILOTSUITE_LIGHT_DEPENDENCY_SHA256=sha256(raw).hexdigest())
    settings = replace(Settings.load(), ingress_allowed_peers=('127.0.0.1',))
    app = create_app(settings)
    service = app[SERVICE_KEY]
    service.client.snapshot = snapshot
    service.client.zone_labels = AsyncMock(return_value=deepcopy(SNAPSHOT['labels']))

    @web.middleware
    async def ledger(request, handler):
        if request.method != 'GET':
            state['mutations'].append(request.method)
            raise web.HTTPMethodNotAllowed(request.method, ['GET'])
        return await handler(request)

    app.middlewares.insert(0, ledger)
    runner = web.AppRunner(app)
    await runner.setup()
    try:
        for task in service._tasks:
            task.cancel()
        await asyncio.gather(*service._tasks, return_exceptions=True)
        service._tasks = []
        await service.world.replace(deepcopy(stock_read))
        port = await start_site(runner, '127.0.0.1')
        def reply(row):
            print(json.dumps(row), flush=True)
        def store():
            return {f.name: sha256(f.read_bytes()).hexdigest() for f in data.glob('*.sqlite*')}
        reply({'url': f'http://127.0.0.1:{port}/', 'store': store()})
        while line := await asyncio.to_thread(sys.stdin.readline):
            command = line.strip()
            if command == 'ledger':
                reply({**state, 'store': store()})
                continue
            assert command in ('verified', 'missing', 'ambiguous', 'replacement', 'unavailable', 'unpinned',
                               'zero', 'wrong-unit')
            state['mode'] = command
            source.write_bytes(raw + b' ' if command == 'unpinned' else raw)
            reply({'applied': command})
    finally:
        await runner.cleanup()


if __name__ == '__main__':
    asyncio.run(serve(Path(sys.argv[1])))
