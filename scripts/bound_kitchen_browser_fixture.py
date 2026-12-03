"""Loopback-only browser demo with disposable, previously pinned kitchen frames."""
import asyncio
from contextlib import asynccontextmanager
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from aiohttp import web
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'pilotsuite' / 'tests'))
from bound_kitchen_fixture import BoundKitchenSource


@asynccontextmanager
async def serve(app):
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    try:
        await web.TCPSite(runner, '127.0.0.1', 0).start()
        yield runner.addresses[0][1]
    finally:
        await runner.cleanup()


async def main():
    with TemporaryDirectory(prefix='bound-kitchen-ui-') as tmp:
        root = Path(tmp)
        model_calls = []

        async def model(request):
            model_calls.append([request.method, request.path])
            if (request.method, request.path) == ('GET', '/api/tags'):
                return web.json_response({'models': [{'name': 'qwen3:0.6b'}]})
            raise web.HTTPServiceUnavailable()

        provider = web.Application()
        provider.router.add_route('*', '/{path:.*}', model)
        async with serve(provider) as model_port:
            source = BoundKitchenSource()
            settings = replace(Settings(root, root / 'absent.json'), supervisor_token='',
                ha_ws_url='ws://127.0.0.1:1', golden_zone_area_ids=(), ingress_allowed_peers=('127.0.0.1',),
                refresh_interval_seconds=3600, chat_enabled=True, ollama_cloud_key='', ollama_cloud_models=(),
                ollama_port=model_port)
            app = create_app(settings, brain_evidence_source=source)
            entrance = web.Application()
            entrance.add_subapp('/prefix', app)
            # Startup and fixture seeding finish before the browser receives the URL.
            async with serve(entrance) as app_port:
                service = app[SERVICE_KEY]
                await source.seed(service)
                print(json.dumps({'url': f'http://127.0.0.1:{app_port}/prefix/',
                                  'zone': source.zone}), flush=True)
                reader = asyncio.StreamReader()
                pipe, _ = await asyncio.get_running_loop().connect_read_pipe(
                    lambda: asyncio.StreamReaderProtocol(reader), sys.stdin.buffer)
                try:
                    async with asyncio.timeout(120):
                        while line := await reader.readline():
                            if line.strip() != b'snapshot':
                                raise ValueError('Unknown fixture command')
                            print(json.dumps({'reads': [[view, c.run_id if c else None] for view, c in source.reads],
                                'model_calls': model_calls, 'actuator_calls': service.client.call_bounded_service.await_count,
                                'live_rule_calls': service.client.automation_config.await_count,
                                'database': sha256(service.context.path.read_bytes()).hexdigest()}), flush=True)
                finally:
                    pipe.close()


if __name__ == '__main__':
    asyncio.run(main())
