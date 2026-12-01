"""Canonical app through a GET-only loopback Ingress substitute, not native HA auth."""

import asyncio
import json
from hashlib import sha256
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from aiohttp import ClientSession, web

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
from product_evidence_shell_fixture import start_site
from test_product_atlas import PublicationFixture

PREFIX = '/api/hassio_ingress/atlas-integrated-fixture'
CATALOG = '/belege/atlas/catalog'


def emit(payload):
    print(json.dumps(payload), flush=True)


async def serve(root):
    publication = PublicationFixture(root)
    withdrawn = publication.manifest.with_suffix('.withdrawn')
    settings = Settings(root, root / 'options.json', canonical_build=True,
                        ingress_allowed_peers=('127.0.0.1',),
                        ha_ws_url='ws://127.0.0.1:1/core/websocket',
                        product_atlas_manifest_sha256=publication.pin)
    app = web.AppRunner(create_app(settings))
    ingress = None
    reads = []
    try:
        await app.setup()
        backend = await start_site(app, '127.0.0.1')
        async with ClientSession(auto_decompress=False, trust_env=False) as session:
            async def forward(request):
                if not request.raw_path.startswith(PREFIX + '/'):
                    raise web.HTTPNotFound()
                if request.method != 'GET':
                    raise web.HTTPMethodNotAllowed(request.method, ['GET'])
                path = request.raw_path[len(PREFIX):]
                headers = {'X-Ingress-Path': PREFIX}
                fetch_site = request.headers.get('Sec-Fetch-Site')
                if fetch_site is not None:
                    headers['Sec-Fetch-Site'] = fetch_site
                async with session.get(f'http://127.0.0.1:{backend}' + path,
                                       headers=headers, allow_redirects=False) as response:
                    body = await response.read()
                    if path.split('?', 1)[0] == CATALOG or path.startswith('/api/v1/product-atlas'):
                        reads.append([request.method, path, response.status, fetch_site])
                    return web.Response(status=response.status, body=body,
                                        headers={k: v for k, v in response.headers.items()
                                                 if k.lower() not in ('connection', 'transfer-encoding')})

            gateway = web.Application()
            gateway.router.add_route('*', '/{tail:.*}', forward)
            ingress = web.AppRunner(gateway)
            await ingress.setup()
            port = await start_site(ingress, '127.0.0.1')
            emit({'workspace': f'http://127.0.0.1:{port}{PREFIX}/', 'backend_port': backend,
                  'reference': publication.ref, 'original_hex': publication.original.hex(),
                  'manifest_pin': publication.pin,
                  'withheld_texts': [publication.hidden_raw.decode(), publication.pending_raw.decode()],
                  'withheld_ref': publication.hidden['source_id']})
            # Fault injection and observations are private stdin/stdout commands, never app routes.
            while line := await asyncio.to_thread(sys.stdin.readline):
                command = line.strip()
                if command == 'withdraw':
                    publication.manifest.rename(withdrawn)
                elif command == 'restore':
                    withdrawn.rename(publication.manifest)
                elif command != 'ledger':
                    raise ValueError(f'Unsupported fixture command: {command!r}')
                manifest = publication.manifest
                emit({'command': command, 'reads': reads,
                      'manifest_sha256': sha256(manifest.read_bytes()).hexdigest() if manifest.exists() else None})
    finally:
        if ingress is not None:
            await ingress.cleanup()
        await app.cleanup()


if __name__ == '__main__':
    with TemporaryDirectory(prefix='pilotsuite-atlas-integrated-') as folder:
        asyncio.run(serve(Path(folder)))
