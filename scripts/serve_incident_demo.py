"""Run only the real app's Styx incident read paths against ephemeral synthetic data."""
import argparse
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

from aiohttp import web
from operator_coffee_evidence import COFFEE_PATH, ENTRY as COFFEE_ENTRY, RECEIPT_READ as COFFEE_RECEIPT, register_coffee

from pilotsuite.app import create_app
from pilotsuite.core.settings import Settings
from pilotsuite.incident_api import (
    SOUNDCLOUD_INSPECTOR_PATH, SyntheticAccess, register_soundcloud_inspector, synthetic_access,
)
from pilotsuite.soundcloud_lab import bundled_fixture, load_soundcloud
from pilotsuite.soundcloud_favorite import FavoriteEvidence

PREFIX = '/incident-lab'
READS = frozenset({
    '/chat', '/chat/incidents', '/api/v1/chat/brain', '/api/v1/chat/models',
    '/assets/chat.js', '/assets/brain-scene.js', '/assets/styles.css', '/assets/chat.css',
})
RECEIPT = re.compile(r'/chat/incident-sources/[0-9a-f]{64}/[0-9a-f]{32}')
VIEW = re.compile(r'/api/v1/chat/incidents/[0-9a-f]{32}')
LAB_PREFIX = re.compile(r'(?:/[A-Za-z0-9_-]+)+')
WORKSPACE_READS = frozenset({
    '/', '/api/v1/status', '/assets/workspace.css', '/assets/workspace-model.js',
    '/assets/workspace.js', '/assets/styles.css', '/assets/selections.js', '/assets/app.js',
})


# Synthetic identifiers and names only; the native receipt exports no favorites.
FAVORITE_CASES = {
    'central': {},
    'room': {'room_choice': 'FV:room'},
    'saved-room': {'saved_room': 'FV:room'},
    'saved-central': {'central_choice': ''},
    'stale': {'room_choice': 'FV:removed', 'saved_room': 'FV:room'},
    'branch-unknown': {'branch': 'unknown'},
    'active': {'branch': 'active'},
    'guarded': {'branch': 'guarded'},
    'catalog-unknown': {'catalog': None},
    'source-unknown': {'room_choice': None},
}


def demo_app(root, role, *, soundcloud=False, source_offline=False, prefix=PREFIX,
             inventory=None, room_evidence=None, soundcloud_inspector=False, coffee_inspector=False,
             optical_evidence=None, request_ledger=None, favorite_case=None):
    if not LAB_PREFIX.fullmatch(prefix):
        raise ValueError('Expected a local absolute mount path without trailing slash')
    if inventory is not None and (not soundcloud or role != 'operator'):
        raise ValueError('Inventory preview is only available in the isolated SoundCloud operator lab')
    if room_evidence is not None and inventory is None:
        raise ValueError('Room evidence requires the isolated operator inventory profile')
    if soundcloud_inspector and inventory is None:
        raise ValueError('SoundCloud inspector requires the isolated operator inventory profile')
    if coffee_inspector and inventory is None:
        raise ValueError('Coffee inspector requires the isolated operator inventory profile')
    if optical_evidence is not None and (inventory is None or room_evidence is None):
        raise ValueError('Optical evidence requires the isolated operator room profile')
    favorite = None
    if favorite_case is not None:
        if not soundcloud or role != 'operator' or favorite_case not in FAVORITE_CASES:
            raise ValueError('Favorite cases require the isolated SoundCloud operator lab')
        favorite = replace(FavoriteEvidence('', '', 'FV:central', 'FV:persisted', {
            'FV:central': 'Fokus & Ruhe', 'FV:persisted': 'Abendmix', 'FV:room': 'Lesemusik',
        }, 'favorite'), **FAVORITE_CASES[favorite_case])
    settings = Settings(root, root / 'no-options.json', supervisor_token='', ha_ws_url='ws://127.0.0.1:1',
                        chat_enabled=True, golden_zone_area_ids=(), ingress_allowed_peers=('127.0.0.1',),
                        ollama_port=1, ollama_cloud_key='', ollama_cloud_models=(), refresh_interval_seconds=3600)
    if soundcloud:
        data = bundled_fixture()
        source = root / 'soundcloud-fixture-source.json'
        lab = load_soundcloud(data, source)
        if not source_offline:
            source.write_bytes(data)
        access = SyntheticAccess(lab.snapshot, lab.grant(role), lab, favorite=favorite)
    else:
        access = synthetic_access(role)
    landing = '/chat/soundcloud' if soundcloud and role == 'operator' else '/chat'
    reads = READS | ({'/chat/soundcloud'} if soundcloud else set())
    pilot = create_app(settings, synthetic_incidents=access)
    if inventory is not None:
        from operator_inventory import PREVIEW_PATH, register_inventory

        projection, zones = inventory
        room_reads = frozenset()
        optical_reads = frozenset()
        optical_route = None
        if optical_evidence is not None:
            from operator_optical_evidence import OPTICAL_READS, OPTICAL_ROUTE, register_optical

            register_optical(pilot, *optical_evidence)
            optical_route, optical_reads = OPTICAL_ROUTE, OPTICAL_READS
        if room_evidence is not None:
            from operator_room_evidence import ROOM_READS, register_rooms

            register_rooms(pilot, *room_evidence, optical_route=optical_route)
            room_reads = ROOM_READS
        register_inventory(pilot, projection, coffee_entry=COFFEE_ENTRY if coffee_inspector else None)
        if coffee_inspector:
            register_coffee(pilot, role)
        if soundcloud_inspector:
            register_soundcloud_inspector(pilot, access)
        inventory_reads = (frozenset(f'/api/v1/zones/{zid}/structure' for zid in zones)
                           | frozenset(f'/api/v1/selections/{zid}' for zid in zones))

        def allowed(request, path):
            if path == '/api/v1/zones':
                return request.query_string == 'structure=1'
            if path in optical_reads:
                return request.raw_path == prefix + path and not request.can_read_body
            if path in room_reads:
                return not request.query_string
            if soundcloud_inspector and path == SOUNDCLOUD_INSPECTOR_PATH:
                return True  # the route itself admits exactly one explicit bound window
            if coffee_inspector and (path == COFFEE_PATH or COFFEE_RECEIPT.fullmatch(path)):
                return True  # each coffee view and receipt checks its own fixed window
            if path in WORKSPACE_READS | inventory_reads | {PREVIEW_PATH}:
                # No live verify query on a structure read. Workspace assets use version queries.
                return not request.query or (path.startswith('/assets/') and set(request.query) == {'v'})
            return path in {'/chat/soundcloud', '/chat/incidents'} or bool(
                RECEIPT.fullmatch(path) or VIEW.fullmatch(path))

    @web.middleware
    async def read_only(request, handler):
        path = request.path.removeprefix(prefix)
        if request.method not in ('GET', 'HEAD'):
            raise web.HTTPMethodNotAllowed(request.method, ('GET', 'HEAD'))
        if not request.path.startswith(prefix + '/'):
            raise web.HTTPNotFound()
        if inventory is not None:
            if not access.windows(request) or not allowed(request, path):
                raise web.HTTPNotFound()
        else:
            if path == '/' and not request.query:
                raise web.HTTPFound(location=prefix + landing)
            if path not in reads and not RECEIPT.fullmatch(path) and not VIEW.fullmatch(path):
                raise web.HTTPNotFound()
        return await handler(request)

    entrance = web.Application(middlewares=[read_only])
    if request_ledger is not None:
        async def record(request, response):
            request_ledger.append([request.method, request.path_qs, response.status])

        entrance.on_response_prepare.append(record)
    entrance.add_subapp(prefix, pilot)
    return entrance


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--role', choices=('operator', 'observer'), required=True)
    parser.add_argument('--soundcloud', action='store_true', help='select the isolated SoundCloud scenario')
    parser.add_argument('--favorite-case', choices=tuple(FAVORITE_CASES), help='include one synthetic Sonos favorite case')
    parser.add_argument('--source-offline', action='store_true', help='leave the synthetic source unavailable')
    parser.add_argument('--operator-preview', action='store_true', help='start at Meine Zonen with its read-only inventory preview')
    parser.add_argument('--room-evidence', action='store_true', help='include three fixed, GET-only kitchen and bathroom cases')
    parser.add_argument('--soundcloud-inspector', action='store_true', help='include the fixed read-only SoundCloud inspector')
    parser.add_argument('--coffee-inspector', action='store_true', help='include the fixed synthetic read-only coffee incident')
    parser.add_argument('--optical-evidence', action='store_true', help='include the fixed, GET-only optical room evidence')
    parser.add_argument('--prefix', default=PREFIX, help='mount path of the simulated local Ingress')
    parser.add_argument('--request-ledger', action='store_true', help='print the local test ledger at shutdown')
    args = parser.parse_args()
    if args.source_offline and not args.soundcloud:
        parser.error('--source-offline requires --soundcloud')
    if args.favorite_case and (not args.soundcloud or args.role != 'operator'):
        parser.error('--favorite-case requires --soundcloud and --role operator')
    if args.operator_preview and (not args.soundcloud or args.role != 'operator'):
        parser.error('--operator-preview requires --soundcloud and --role operator')
    if args.room_evidence and not args.operator_preview:
        parser.error('--room-evidence requires --operator-preview')
    if args.soundcloud_inspector and not args.operator_preview:
        parser.error('--soundcloud-inspector requires --operator-preview')
    if args.coffee_inspector and not args.operator_preview:
        parser.error('--coffee-inspector requires --operator-preview')
    if args.optical_evidence and not args.room_evidence:
        parser.error('--optical-evidence requires --room-evidence')
    if not LAB_PREFIX.fullmatch(args.prefix):
        parser.error('--prefix must be an absolute path of simple segments without trailing slash')
    import asyncio

    requests = [] if args.request_ledger else None
    connects = []
    if args.operator_preview:
        def deny_connect(event, _arguments):
            if event == 'socket.connect':
                connects.append(event)
                raise PermissionError('Operator lab does not open outbound sockets')

        sys.addaudithook(deny_connect)

    async def run(root):
        if args.operator_preview:
            from operator_inventory import prepare_inventory
            inventory = await prepare_inventory(root)
        else:
            inventory = None
        catalogues = [root / 'selections.sqlite3'] if inventory is not None else []
        rooms = None
        if args.room_evidence:
            from operator_room_evidence import prepare_rooms

            rooms = await prepare_rooms(root / 'rooms')
            catalogues.append(root / 'rooms' / 'selections.sqlite3')
        optical = None
        if args.optical_evidence:
            from operator_optical_evidence import prepare_optical

            optical = await prepare_optical(root / 'optical')
            catalogues.append(root / 'optical' / 'selections.sqlite3')
        app = demo_app(root, args.role, soundcloud=args.soundcloud, source_offline=args.source_offline,
                       prefix=args.prefix, inventory=inventory, room_evidence=rooms,
                       soundcloud_inspector=args.soundcloud_inspector, coffee_inspector=args.coffee_inspector,
                       optical_evidence=optical, request_ledger=requests, favorite_case=args.favorite_case)
        runner = web.AppRunner(app)
        await runner.setup()
        before = [sha256(path.read_bytes()).hexdigest() for path in catalogues]
        try:
            await web.TCPSite(runner, '127.0.0.1', 0).start()
            landing = ('/' if inventory is not None else '/chat/soundcloud'
                       if args.soundcloud and args.role == 'operator' else '/chat')
            print(f'http://127.0.0.1:{runner.addresses[0][1]}{args.prefix}{landing}', flush=True)
            await asyncio.Event().wait()
        finally:
            await runner.cleanup()
            if [sha256(path.read_bytes()).hexdigest() for path in catalogues] != before:
                raise RuntimeError('A synthetic catalog changed during the operator walkthrough')

    with TemporaryDirectory(prefix='pilotsuite-incident-') as temp:
        try:
            asyncio.run(run(Path(temp)))
        except KeyboardInterrupt:
            pass
    if connects:
        raise RuntimeError(f'{len(connects)} outbound connect attempts in the isolated operator lab')
    if requests is not None:
        print(json.dumps({'requests': requests, 'outbound_connect_attempts': len(connects),
                          'catalog_unchanged': args.operator_preview}), flush=True)


if __name__ == '__main__':
    main()
