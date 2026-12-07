"""Disposable canonical App with real settings and a synthetic loopback model server."""
import asyncio
import json
import signal
import sys
from pathlib import Path
from unittest.mock import patch

from aiohttp import web
from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings


async def start(app):
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, '127.0.0.1', 0)
    await site.start()
    return runner, runner.addresses[0][1]


async def main(data):
    data.mkdir(mode=0o700, parents=True, exist_ok=True)
    upstream = web.Application()

    async def tags(_):
        return web.json_response({'models': [{'name':'qwen3:0.6b'}, {'name':'qwen2.5:1.5b'}]})

    async def chat(request):
        body = await request.json()
        model = body['model']
        with (data/'requests.jsonl').open('a', encoding='utf-8') as ledger:
            ledger.write(json.dumps({'model': model, 'path':request.path}) + '\n')
        if (data/'fail-primary').exists() and model == 'qwen3:0.6b':
            return web.json_response({'error':'fixture down'}, status=503)
        return web.json_response({'model':model, 'done':True,
                                  'message':{'role':'assistant', 'content':'Antwort von ' + model}})

    upstream.router.add_get('/api/tags', tags)
    upstream.router.add_post('/api/chat', chat)
    fake, port = await start(upstream)
    stop = asyncio.Event()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stop.set)
    with patch('pilotsuite.core.styx_settings.LOCAL_URL', f'http://127.0.0.1:{port}'), \
            patch('pilotsuite.chat_api.bundled_running', return_value=True):
        settings = Settings(data, data/'supervisor-options.json', canonical_build=True,
                            ingress_allowed_peers=('127.0.0.1',))
        app, app_port = await start(create_app(settings))
        try:
            print(f'http://127.0.0.1:{app_port}/chat', flush=True)
            await stop.wait()
        finally:
            await app.cleanup()
            await fake.cleanup()


if __name__ == '__main__':
    asyncio.run(main(Path(sys.argv[1])))
