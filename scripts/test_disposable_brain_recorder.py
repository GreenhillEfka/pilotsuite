"""Authenticated Brain route against a real disposable Home Assistant Recorder."""
import asyncio
import json
import os
from pathlib import Path
from types import SimpleNamespace

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from pilotsuite.app import SERVICE_KEY
from pilotsuite.brain_galaxy_api import register_brain_galaxy
from pilotsuite.ha.client import HomeAssistantClient


async def main():
    child = await asyncio.create_subprocess_exec(
        os.environ['HA_PROTOCOL_PYTHON'], str(Path(__file__).with_name('disposable_ha_fixture.py')),
        '--brain-recorder', stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE)
    client = None
    try:
        async with asyncio.timeout(180):
            while line := await child.stdout.readline():
                if line.startswith(b'PILOTSUITE_PROTOCOL:'):
                    info = json.loads(line[len(b'PILOTSUITE_PROTOCOL:'):])
                    break
            else:
                raise RuntimeError('No Recorder fixture receipt')
        client = HomeAssistantClient(f"ws://127.0.0.1:{info['port']}/api/websocket",
                                     info.pop('token'), read_only=True)
        eid = info['temperature']
        zone, member = 'a'*64, 'b'*64
        app = web.Application()
        app[SERVICE_KEY] = SimpleNamespace(client=client)

        async def inventory(_request):
            # Keep the canonical endpoint and HA transport real; scope is a
            # closed test fixture and not permission to inspect arbitrary HA IDs.
            snapshot = await client.snapshot()
            state, = [row for row in snapshot['states'] if row['entity_id'] == eid]
            attrs = state['attributes']
            return 'current', {'zones':[{'key':zone,'devices':[{'entities':[
                {'key':member,'entity_id':eid,'device_class':attrs['device_class'],
                 'reading':{'unit':attrs['unit_of_measurement']}}]}]}]}

        register_brain_galaxy(app, Path('pilotsuite/pilotsuite/web'), inventory, shared_assets=True, service_key=SERVICE_KEY)
        async with TestClient(TestServer(app)) as browser:
            root = '/api/v1/brain/sensor-history'
            args = {'zone':zone,'member':member}
            headers = {'X-PilotSuite-Brain':'1','Sec-Fetch-Site':'same-origin'}
            async with browser.get(root,params=args) as denied:
                assert denied.status == 403
            async with browser.get(root,params={**args,'member':'c'*64},headers=headers) as wrong:
                assert await wrong.json() == {'status':'unavailable'}
            async with browser.get(root,params=args,headers=headers) as result:
                data = await result.json()
                assert result.status == 200 and result.headers['Cache-Control'] == 'no-store'
                assert data['status'] == 'current', 'No scoped Core Recorder points'
                assert data['unit'] == '°C'
                points = data['points']
                assert [v for _,v in points] == [17.25,None,18.75], 'Recorder must preserve the unavailable gap'
                assert points[0][0] < points[1][0] < points[2][0]
                assert 'private_fixture_marker' not in repr(data) and eid not in repr(data)
        print('ok - actual Core Recorder values and gap through the one-sensor Brain HTTP endpoint')
    finally:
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
