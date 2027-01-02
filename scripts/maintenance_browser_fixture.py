"""Disposable actual app for maintenance tests. Control only over stdin; no HA."""
from __future__ import annotations
import asyncio
from datetime import UTC, datetime
import json
import logging
from pathlib import Path
import re
import sys
import tempfile
from unittest.mock import AsyncMock
from aiohttp import web
from pilotsuite import VERSION
from pilotsuite.app import create_app, SERVICE_KEY
from pilotsuite.core.settings import Settings
from pilotsuite.core.maintenance import APP_SLUG

async def main():
    logging.basicConfig(level=logging.CRITICAL, stream=sys.stderr)
    with tempfile.TemporaryDirectory(prefix='pilotsuite-maintenance-') as temp:
        root = Path(temp)
        broken = '--broken' in sys.argv
        if broken:
            (root/'selections.sqlite3').write_bytes(b'not a SQLite database')
        app = create_app(Settings(root, root/'options.json', golden_zone_area_ids=('a',),
            supervisor_token='', refresh_interval_seconds=3600, ingress_allowed_peers=('127.0.0.1',),
            canonical_build='--canonical' in sys.argv))
        # Test-only server latch: retain the response from the real application
        # handler, including request_context's actual stale-write error mapping.
        # No Playwright-side HTTP replay or fabricated response is involved.
        hold_armed = False
        hold_entered = asyncio.Event()
        hold_release = asyncio.Event()
        hold_receipt = None

        @web.middleware
        async def hold_restore_reply(request, handler):
            nonlocal hold_armed, hold_receipt
            matches = request.method == 'POST' and re.fullmatch(
                r'/api/v1/maintenance/savepoints/[0-9a-f]{32}/restore', request.path)
            if not (hold_armed and matches):
                return await handler(request)
            hold_armed = False
            response = await handler(request)
            hold_receipt = {'held': True, 'status': response.status,
                            'method': request.method, 'path': request.path}
            hold_entered.set()
            await hold_release.wait()
            return response

        app.middlewares.insert(0, hold_restore_reply)
        runner = web.AppRunner(app)
        await runner.setup()
        service = app[SERVICE_KEY]
        reads=[]
        async def helpers(kind):
            reads.append(kind)
            return [{'id':'original_timer','duration':'0:03:00','restore':False}] if kind=='timer' else []
        service.client.helper_collection=helpers
        service.client.snapshot=AsyncMock(side_effect=AssertionError('No snapshot I/O'))
        service.client.automation_config=AsyncMock(side_effect=AssertionError('No automation I/O'))
        try:
            if not broken:
                await service.world.replace({'areas':[{'area_id':'a','name':'Testbereich'}],
                    'entities':[{'entity_id':'timer.renamed','platform':'timer','unique_id':'original_timer','area_id':'a'},
                                {'entity_id':'update.renamed','platform':'hassio','unique_id':APP_SLUG+'_version_latest'}],
                    'states':[{'entity_id':'timer.renamed','state':'idle','attributes':{'friendly_name':'Vorhandener Nachlauf'}},
                              {'entity_id':'update.renamed','state':'on','attributes':{'installed_version':VERSION,
                               'latest_version':'0.1.0-alpha.999','in_progress':False}}]})
                service._connected=service._stream_connected=True
                service._last_refresh_at=datetime.now(UTC).isoformat()
                await service._derive()
            seeded_points = []
            if '--seed-preview-points' in sys.argv:
                # Prepare existing points before listening: no Create request in a preview-only replay.
                for label in ('Prüfpunkt A', 'Prüfpunkt B'):
                    await service.plans.create_savepoint(label)
                seeded_points = await service.plans.savepoints()
            site=web.TCPSite(runner,'127.0.0.1',0)
            await site.start()
            port=site._server.sockets[0].getsockname()[1]
            info = {'url':f'http://127.0.0.1:{port}/' + ('' if '--workspace' in sys.argv else '#ps-all'),'version':VERSION}
            if '--seed-preview-points' in sys.argv:
                info['savepoints'] = seeded_points
            print(json.dumps(info),flush=True)
            while line := await asyncio.to_thread(sys.stdin.readline):
                command=json.loads(line)
                if command.get('action') == 'arm_restore_reply':
                    if hold_armed or hold_entered.is_set() and not hold_release.is_set():
                        raise AssertionError('Previous restore latch still active')
                    hold_armed = True
                    hold_receipt = None
                    hold_entered.clear()
                    hold_release.clear()
                    print(json.dumps({'armed': True}), flush=True)
                    continue
                if command.get('action') == 'wait_restore_reply':
                    # No longer than the existing browser write-receipt budget.
                    try:
                        await asyncio.wait_for(hold_entered.wait(), timeout=6)
                    except TimeoutError:
                        print(json.dumps({'held': False}), flush=True)
                    else:
                        print(json.dumps(hold_receipt), flush=True)
                    continue
                if command.get('action') == 'release_restore_reply':
                    hold_armed = False
                    hold_release.set()
                    print(json.dumps({'released': True}), flush=True)
                    continue
                if command.get('action')=='change_zone':
                    zone=(await service.zones.list())[0]
                    definition={k:zone[k] for k in ('name','area_ids','extra_entity_ids','enabled','profile')}
                    definition['name']='Geändert';definition['enabled']=True
                    await service.zones.save(definition,zone['zone_id'],zone['revision'])
                result={'helper_reads':reads,'snapshot_reads':service.client.snapshot.await_count,
                        'automation_reads':service.client.automation_config.await_count,
                        'points':len(list((root/'savepoints').glob('*.json'))),
                        'zones':[] if broken else await service.zones.list(),
                        'broken_unchanged':not broken or (root/'selections.sqlite3').read_bytes()==b'not a SQLite database'}
                print(json.dumps(result),flush=True)
        finally:
            hold_release.set()
            await runner.cleanup()

if __name__=='__main__':asyncio.run(main())
