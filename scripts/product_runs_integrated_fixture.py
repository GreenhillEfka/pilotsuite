"""Disposable localhost prefix proxy for the real canonical product-run app.

The fixture seeds the ordinary stores and pinned file; it never registers a
product route or substitutes a resolver. Stdin is the only fault-control plane.
"""

import asyncio
from dataclasses import replace
from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

from aiohttp import ClientSession, ClientTimeout, web
from yarl import URL

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.reviewed_product_runs import CATALOG_FILE, CATALOG_SCHEMA
from pilotsuite.core.settings import Settings
from pilotsuite.service import PilotSuiteService

PREFIX = '/api/hassio_ingress/disposable-product-runs'
IDENTITY = {'entity_id': 'automation.integrated_test', 'platform': 'automation', 'unique_id': 'fixture-rule'}
OBSERVED_AT = '2026-11-29T08:13:00Z'
HOP = {'connection', 'content-length', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade'}


def digest(raw):
    return sha256(raw).hexdigest()


def disk_state(root, source):
    return {str(path.relative_to(root)): digest(path.read_bytes())
            for path in sorted(root.rglob('*')) if path.is_file() and path != source}


def emit(value):
    print(json.dumps(value), flush=True)


async def start(runner, host):
    site = web.TCPSite(runner, host, 0)
    await site.start()
    return next(addr[1] for addr in runner.addresses if addr[0] == host)


async def serve(root):
    data = root / 'data'
    data.mkdir()
    source = data / CATALOG_FILE
    settings = Settings(data, data / 'no-options.json', canonical_build=True,
                        ingress_allowed_peers=('127.0.0.1',), supervisor_token='',
                        ha_ws_url='ws://127.0.0.1:1/core/websocket', refresh_interval_seconds=3600)
    # Seed with a separate service instance before configuring the pinned source.
    seeder = PilotSuiteService(settings)
    await seeder.selections.initialize()
    await seeder.zones.bootstrap(())
    definition = {'name': 'Disposable product-run zone', 'area_ids': ['fixture_room'],
                  'extra_entity_ids': [], 'enabled': False, 'profile': 'observe'}
    zone = await seeder.zones.save(definition, setup={'schema': 1, 'label_id': 'fixture_room',
        'members': {IDENTITY['entity_id']: {'identity': IDENTITY, 'roles': []}}})
    await seeder.world.replace({'areas': [{'area_id': 'fixture_room', 'labels': ['fixture_room']}],
        'entities': [{**IDENTITY, 'area_id': 'fixture_room', 'labels': ['fixture_room']}]})
    saved = await seeder.organization_save(zone['zone_id'], {'revision': zone['revision'], 'timing': 'observe',
        'assignments': {'presence_automations': [IDENTITY['entity_id']]}, 'confirm': True})
    revision = saved['revision']
    zone_id = zone['zone_id']
    raw = json.dumps({'schema': CATALOG_SCHEMA, 'runs': [
        {'run_id': run_id, 'source': 'reviewed-fixture', 'revision': run_revision, 'zone_id': zone_id,
         'zone_revision': revision, 'observed_at': OBSERVED_AT,
         'automation': IDENTITY, 'answer': f'Isolierte Prüfquittung {ref}; keine Gerätewirkung belegt.',
         'evidence': [{'ref': ref, 'observed_at': OBSERVED_AT, 'text': f'Prüfbeleg {ref}'}],
         'attestation': {'kind':'exact_trace_review','review_id':f'review-{run_id}',
                         'instance_id':'disposable-fixture','trace_run_id':run_id,
                         'automation_revision':'fixture-config','trace_ref':ref}}
        for run_id, run_revision, ref in (
            ('run-e2e-a', '001', 'integrated-ref-a'),
            ('run-e2e-b', '1', 'integrated-ref-b'),
        )]}, sort_keys=True).encode()
    source.write_bytes(raw)
    source_digest = digest(raw)
    settings = replace(settings, product_run_catalog_sha256=source_digest,
                       product_run_instance_id='disposable-fixture')

    ingress, forwarded, source_opens, blocked_network = [], [], [], []
    allowed_connects = set()

    def audit(event, args):
        if event == 'open' and args[0] == CATALOG_FILE:
            # The pinned production reader opens the basename via dir_fd. The
            # fixture uses absolute paths for its own seed and fault operations.
            source_opens.append(1)
        if event == 'socket.getaddrinfo' and args[0] not in ('127.0.0.1', '::1'):
            blocked_network.append(event)
            raise PermissionError('Network lookup outside fixture')
        if event == 'socket.connect':
            address = args[1]
            if not isinstance(address, tuple) or address[:2] not in allowed_connects:
                blocked_network.append(event)
                raise PermissionError('Connection outside fixture')

    sys.addaudithook(audit)
    async def fixture_authority() -> tuple[str, list[dict]]:
        return 'disposable-fixture', await service.world.organization_catalog()

    app = create_app(settings, product_run_fixture_authority=fixture_authority)
    service = app[SERVICE_KEY]
    catalog = f'/api/v1/zones/{zone_id}/product-runs'
    detail = catalog + '/resolve'

    async def record(request, response):
        ingress.append([request.method, request.path_qs, response.status, request.remote])

    app.on_response_prepare.append(record)
    runner = web.AppRunner(app, access_log=None, shutdown_timeout=2)
    await runner.setup()
    proxy = None
    release = asyncio.Event()
    fault = None
    held = False
    peer_denied = False
    try:
        # Inert in-memory registry projection, not a fixture HTTP route or an HA connection.
        await service.world.replace({'areas': [{'area_id': 'fixture_room', 'labels': ['fixture_room']}],
            'entities': [{**IDENTITY, 'area_id': 'fixture_room', 'labels': ['fixture_room']}]})
        service._connected = service._stream_connected = True
        service._last_refresh_at = datetime.now(UTC).isoformat()
        trusted = await start(runner, '127.0.0.1')
        denied = await start(runner, '::1')
        allowed_connects.update({('127.0.0.1', trusted), ('::1', denied)})
        async with ClientSession(auto_decompress=False, trust_env=False,
                                 timeout=ClientTimeout(total=10)) as session:
            async def forward(request):
                nonlocal fault, held
                if not request.raw_path.startswith(PREFIX + '/'):
                    raise web.HTTPNotFound()
                path = request.raw_path[len(PREFIX):]
                if request.method != 'GET' and not (request.method == 'POST' and path == detail):
                    raise web.HTTPMethodNotAllowed(request.method, ['GET'])
                headers = {k: v for k, v in request.headers.items() if k.lower() not in HOP}
                headers['X-Ingress-Path'] = PREFIX
                if peer_denied:
                    headers['X-Forwarded-For'] = '127.0.0.1'  # not trusted by the real guard
                port = f'[::1]:{denied}' if peer_denied else f'127.0.0.1:{trusted}'
                body = await request.read()
                async with session.request(request.method, URL(f'http://{port}{path}', encoded=True),
                        data=body if body else None, headers=headers, allow_redirects=False) as response:
                    result = await response.read()
                    outgoing = {k: v for k, v in response.headers.items() if k.lower() not in HOP}
                    row = {'method': request.method, 'path': path, 'status': response.status,
                           'fetch_site': request.headers.get('Sec-Fetch-Site'), 'read': request.headers.get('X-PilotSuite-Read'),
                           'body': json.loads(body) if path == detail and request.method == 'POST' else None}
                    forwarded.append(row)
                    # Negative transport controls only, after reading a genuine upstream 200.
                    if path == detail and response.status == 200 and fault is not None:
                        mode, fault = fault, None
                        if mode == 'tamper':
                            row['original'] = json.loads(result)
                            changed = json.loads(result)
                            changed['evidence_view']['provenance']['revision'] = '99'
                            result = json.dumps(changed).encode()
                        else:
                            held = True
                            try:
                                await asyncio.wait_for(release.wait(), timeout=6)
                            finally:
                                held = False
                    if response.status != 403 and response.content_type == 'application/json':
                        row['delivered'] = json.loads(result)
                    return web.Response(status=response.status, headers=outgoing, body=result)

            gateway = web.Application(client_max_size=128 * 1024)
            gateway.router.add_route('*', '/{tail:.*}', forward)
            proxy = web.AppRunner(gateway, access_log=None, shutdown_timeout=2)
            await proxy.setup()
            port = await start(proxy, '127.0.0.1')
            baseline = disk_state(data, source)
            expected_source = source_digest
            emit({'base': f'http://127.0.0.1:{port}{PREFIX}/', 'ports': [port, trusted, denied],
                  'root': str(root), 'source': str(source), 'zone': zone_id, 'revision': revision})
            try:
                while line := await asyncio.to_thread(sys.stdin.readline):
                    command = json.loads(line)
                    if disk_state(data, source) != baseline or (
                            digest(source.read_bytes()) if source.exists() else None) != expected_source:
                        raise RuntimeError('Unexpected write to disposable app data or source')
                    if command == 'advance-zone':
                        definition = {**definition, 'name': f'Disposable product-run zone after {revision}'}
                        updated = await service.zones.save(definition, zone_id, revision)
                        revision = updated['revision']
                        baseline = disk_state(data, source)
                    elif command == 'lose-source':
                        source.unlink()
                        expected_source = None
                    elif command == 'restore-source':
                        source.write_bytes(raw)
                        expected_source = source_digest
                    elif command in ('tamper', 'hold'):
                        if fault is not None or held:
                            raise RuntimeError('Fault already armed')
                        fault = command
                        release.clear()
                    elif command == 'release':
                        release.set()
                    elif command in ('allow-peer', 'deny-peer'):
                        peer_denied = command == 'deny-peer'
                    elif command != 'snapshot':
                        raise ValueError(f'Unknown command: {command}')
                    emit({'ingress': ingress, 'forwarded': forwarded, 'source_opens': len(source_opens),
                          'blocked_network': blocked_network, 'held': held, 'revision': revision})
            finally:
                release.set()
                await proxy.cleanup()
                proxy = None
    finally:
        if proxy is not None:
            await proxy.cleanup()
        await runner.cleanup()


if __name__ == '__main__':
    with TemporaryDirectory(prefix='pilotsuite-product-runs-') as tmp:
        asyncio.run(serve(Path(tmp).resolve()))
