"""Start the candidate companion in real disposable Core; never dispatch to equipment."""
import asyncio
import json
import os
from pathlib import Path
from aiohttp import ClientSession


async def main():
    fixture=Path(__file__).with_name('disposable_ha_fixture.py')
    child=await asyncio.create_subprocess_exec(os.environ['HA_PROTOCOL_PYTHON'],str(fixture),'--native-zones',
        stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE)
    try:
        async with asyncio.timeout(180):
            while line:=await child.stdout.readline():
                if line.startswith(b'PILOTSUITE_PROTOCOL:'):
                    info=json.loads(line.partition(b':')[2]);break
            else:
                raise RuntimeError('No native companion startup receipt')
        async with ClientSession() as session:
            async with session.ws_connect(f"ws://127.0.0.1:{info['port']}/api/websocket") as socket:
                assert (await socket.receive_json())['type']=='auth_required'
                await socket.send_json({'type':'auth','access_token':info.pop('token')})
                assert (await socket.receive_json())['type']=='auth_ok'
                seq=0
                async def read(kind, **fields):
                    nonlocal seq
                    seq+=1
                    await socket.send_json({'id':seq,'type':kind,**fields})
                    async with asyncio.timeout(10):
                        while True:
                            result=await socket.receive_json()
                            if result.get('id')==seq:
                                assert result.get('success') is True, (kind,result.get('error'))
                                return result['result']
                panels=await read('get_panels')
                assert panels['pilotsuite-zone']['config']['pilotsuite_control_protocol']>=2
                workspace='pilotsuite_single_action/workspace'
                home=await read(workspace)
                expected={row['anchor']:row['light'] for row in info['native']}
                assert len(expected)==13 and {row['anchor'] for row in home['zones']}==set(expected)
                for anchor,light in expected.items():
                    zone=await read(workspace,anchor=anchor)
                    assert [row['entity'] for row in zone['members']]==[light]
                    inspect=await read('pilotsuite_single_action/inspect',anchor=anchor,entity=light)
                    assert inspect['value']=='off' and not inspect.get('actions')
        print('ok - paired Core companion, normal HA session and 13 exact native zone memberships; nothing dispatched',flush=True)
    finally:
        if child.returncode is None:
            child.stdin.write(b'{"operation":"stop"}\n')
            await child.stdin.drain()
            child.stdin.close()
            try:
                await asyncio.wait_for(child.wait(),30)
            except TimeoutError:
                child.terminate()
                await child.wait()


if __name__=='__main__':
    asyncio.run(main())
