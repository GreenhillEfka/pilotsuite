"""Loopback substitute for HA Ingress; never supplies native authentication."""

import asyncio
import json
import sys
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory

from aiohttp import ClientSession, web

PREFIX = '/api/hassio_ingress/evidence-browser-fixture'


async def start_site(runner, host):
    site = web.TCPSite(runner, host, 0)
    await site.start()
    return next(addr[1] for addr in runner.addresses if addr[0] == host)


async def serve(canonical, directory):
    from pilotsuite.app import create_app
    from pilotsuite.core.settings import Settings

    data = Path(directory)
    settings = replace(Settings.load(), ingress_allowed_peers=('127.0.0.1',))
    if settings.canonical_build != canonical or settings.supervisor_token or settings.data_dir != data:
        raise RuntimeError('Fixture settings are not isolated')
    app = web.AppRunner(create_app(settings))
    proxy = None
    try:
        await app.setup()
        trusted = await start_site(app, '127.0.0.1')
        untrusted = await start_site(app, '::1')
        async with ClientSession(auto_decompress=False, trust_env=False) as session:
            async def forward(request):
                path = request.raw_path
                if not path.startswith(PREFIX + '/'):
                    raise web.HTTPNotFound()
                if request.method != 'GET':
                    raise web.HTTPMethodNotAllowed(request.method, ['GET'])
                # Forward real responses, including security headers; no HTML/URL rewriting.
                async with session.get(
                    f'http://127.0.0.1:{trusted}' + path[len(PREFIX):],
                    headers={'X-Ingress-Path': PREFIX}, allow_redirects=False,
                ) as response:
                    headers = {k: v for k, v in response.headers.items()
                               if k.lower() not in ('connection', 'transfer-encoding')}
                    return web.Response(status=response.status, headers=headers,
                                        body=await response.read())

            gateway = web.Application()
            gateway.router.add_route('*', '/{tail:.*}', forward)
            proxy = web.AppRunner(gateway)
            await proxy.setup()
            port = await start_site(proxy, '127.0.0.1')
            print(json.dumps({'workspace': f'http://127.0.0.1:{port}{PREFIX}/',
                              'direct': f'http://[::1]:{untrusted}/'}), flush=True)
            # Parent closes stdin on success and assertion failures alike.
            await asyncio.to_thread(sys.stdin.buffer.read)
            await proxy.cleanup()
            proxy = None
    finally:
        if proxy is not None:
            await proxy.cleanup()
        await app.cleanup()


if __name__ == '__main__':
    import os

    canonical = sys.argv[1] == 'canonical'
    with TemporaryDirectory(prefix='pilotsuite-evidence-browser-') as directory:
        os.environ.update(PILOTSUITE_CANONICAL_BUILD='1' if canonical else '0',
                          PILOTSUITE_DATA_DIR=directory,
                          PILOTSUITE_OPTIONS=str(Path(directory, 'options.json')),
                          PILOTSUITE_HA_WS_URL='ws://127.0.0.1:1/core/websocket')
        asyncio.run(serve(canonical, directory))
