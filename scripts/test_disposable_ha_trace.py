"""Real, loopback-only HA Core trace acceptance. Not a Supervisor/house receipt."""
import asyncio
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from pilotsuite.core.brain_mcp import rule_revision
from pilotsuite.core.brain_reviewed_playback import playback
from pilotsuite.core.context import ContextStore
from pilotsuite.core.native_capture import CaptureBinding, NativeCapture
from pilotsuite.core.native_capture_catalog import ScopedCaptureArchive
from pilotsuite.core.selections import SelectionStore
from pilotsuite.core.zones import ZoneStore
from pilotsuite.ha.client import HomeAssistantClient


async def main():
    child = await asyncio.create_subprocess_exec(
        os.environ['HA_PROTOCOL_PYTHON'], str(Path(__file__).with_name('disposable_ha_fixture.py')),
        '--trace-sentinel', stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)

    async def receive():
        async with asyncio.timeout(180):
            while line := await child.stdout.readline():
                if line.startswith(b'PILOTSUITE_PROTOCOL:'):
                    return json.loads(line[len(b'PILOTSUITE_PROTOCOL:'):])
            raise RuntimeError('No fixture receipt')

    async def step(value):
        child.stdin.write((json.dumps({'operation':'source','value':value})+'\n').encode())
        await child.stdin.drain()
        return await receive()

    client, listener = None, None
    stop = asyncio.Event()
    try:
        info = await receive()
        client = HomeAssistantClient(f"ws://127.0.0.1:{info['port']}/api/websocket",
                                     info.pop('token'), read_only=True)
        sensor, area = info['source'], info['area']
        automation = 'automation.pilot_trace_fixture'
        config = await client.automation_config(automation)
        assert config['id'] == 'pilot_trace_fixture'
        assert (await step('off'))['sentinel_count'] == 0
        with TemporaryDirectory(prefix='pilot-trace-receipt-') as root:
            selections = SelectionStore(Path(root))
            await selections.initialize()
            zone = await ZoneStore(selections).save(dict(name='Trace Room',area_ids=[area],
                    extra_entity_ids=[],enabled=True,profile='observe'))
            binding = CaptureBinding(zone['zone_id'],zone['revision'],area,sensor,'protocol_test',
                        'presence',automation,config['id'],rule_revision(config),'action/0')
            ready, archived = asyncio.Event(), asyncio.Event()
            store = ContextStore(selections)

            async def allowed(row):
                return row == binding

            sink = ScopedCaptureArchive(store,[binding],allowed,lambda scope: archived.set())
            capture = NativeCapture(client,sink,[binding],settle=1,admitted=allowed)

            async def observe(event):
                capture.offer(event)

            async def connected(up):
                if up:
                    ready.set()

            listener = asyncio.create_task(client.listen(observe,stop,connected))
            await asyncio.wait_for(ready.wait(),10)
            assert (await step('on'))['sentinel_count'] == 1
            await asyncio.wait_for(archived.wait(),12)
            scope, = (await store.brain_catalog())[0]['signals']
            result = await playback(store,scope,None)
            assert result['output_effect'] == 'unconfirmed'
            assert [row['kind'] for row in result['events']] == ['neuron','synapse']
            assert result['edges'] == [{'kind':'trace_attested_branch','from':'neuron','to':'synapse'}]
            assert 'discard-this-fixture-marker' not in repr(result)
            assert 'parent_id' not in repr(result)
            print('ok - actual Core sensor context, native automation trace and normalized read-only Brain receipt')
    finally:
        if listener is not None:
            stop.set()
            listener.cancel()
            await asyncio.gather(listener,return_exceptions=True)
        if client is not None:
            await client.close()
        if child.returncode is None:
            child.stdin.write(b'{"operation":"stop"}\n')
            await child.stdin.drain()
            child.stdin.close()
            try:
                await asyncio.wait_for(child.wait(),30)
            except TimeoutError:
                child.terminate()
                await child.wait()


if __name__ == '__main__':
    asyncio.run(main())
