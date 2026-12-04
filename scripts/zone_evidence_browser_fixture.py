"""Disposable GET-only PS-022 fixture; no HA or model transport is installed."""
import asyncio
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock

from aiohttp import web
from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from pilotsuite.core.zone_evidence import Observation, Change, Readback, Optical
from bound_kitchen_browser_fixture import BoundKitchenSource, serve


class Source(BoundKitchenSource):
    phase = 'prepared'
    optics_reads = 0

    async def seed(self, service):
        await super().seed(service)
        # Use the verified PS-021 10:16 frame as the latest catalogued selection for this replay.
        why, _ = self.views
        self.revision = why.scope.zone_revision
        self.seed_views = self.views
        self.at_minute('16')
        self.pantry = await service.zones.save(dict(name='Speisekammer', area_ids=['speisekammer'],
            profile='observe', enabled=True, extra_entity_ids=[]))

    def at_minute(self, minute):
        why, history = self.seed_views
        self.views = (replace(why, revision=f'capped-{minute}',
            candidates=tuple(c for c in why.candidates if c.at <= f'2026-11-20T10:{minute}:00Z')), history)

    async def read(self, view, candidate):
        if self.phase == 'outage':
            return None
        return await super().read(view, candidate)

    async def zone_readback(self, zid, revision):
        self.optics_reads += 1
        latest = max(c.at for c in self.views[0].candidates)
        now = max('2026-11-20T10:16:10Z', latest.replace(':00Z', ':10Z'))
        at = '2026-11-20T10:16:02Z'
        if zid == self.pantry['zone_id']:
            sample = Observation(zid, revision, 'fixture.pantry_meter', at, 0)
            target = ('confirmed', 315) if self.phase == 'lux-target' else ('prepared', 0)
            return now, Optical('illuminance', *target, sample), None, None
        if zid != self.zone or revision != self.revision:
            return now, None, None, None
        change = Change(zid, revision, 'fixture-hold', 'fixture.presence', 'off', 'on', '2026-11-20T10:16:01Z')
        sample = Observation(zid, revision, 'fixture.kitchen_meter', at, 202)
        target = ('confirmed', 60) if self.phase in ('positive', 'outage') else (
            ('confirmed', 0) if self.phase == 'zero' else ('prepared', 0))
        receipt = Readback(Observation(zid, revision, change.source, at, 'on'), change.key) if self.phase == 'positive' else None
        return now, Optical('illumination', *target, None if self.phase == 'outage' else sample,
                            calibration='draft', own_light=True), change, receipt


async def main(prefix):
    with TemporaryDirectory(prefix='ps022-') as tmp:
        root = Path(tmp)
        source = Source()
        settings = replace(Settings(root, root / 'missing.json'), supervisor_token='', golden_zone_area_ids=(),
                           canonical_build=True, ingress_allowed_peers=('127.0.0.1',), chat_enabled=True,
                           ollama_cloud_key='', ollama_cloud_models=())
        app = create_app(settings, brain_evidence_source=source, lab_scoped_styx=True)
        service = app[SERVICE_KEY]
        # Seed explicitly before opening the fixture; no background checkpoints or sockets during the read journey.
        async def idle():
            pass
        service.start = idle
        outbound = AsyncMock(side_effect=AssertionError('Outbound fixture access'))
        service.client.connect = outbound
        service.client.snapshot = outbound
        gets, writes = [], []

        @web.middleware
        async def ledger(request, handler):
            if request.method != 'GET':
                writes.append(request.path)
                raise web.HTTPMethodNotAllowed(request.method, ['GET'])
            gets.append(request.path)
            return await handler(request)

        app.middlewares.insert(0, ledger)
        entrance = app
        if prefix:
            entrance = web.Application()
            entrance.add_subapp(prefix, app)
        async with serve(entrance) as port:
            await service.selections.initialize()
            await source.seed(service)
            revision = (await service.selections.get(source.zone))['revision']
            print(json.dumps(dict(url=f'http://127.0.0.1:{port}{prefix}/', kitchen=source.zone,
                                  pantry=source.pantry['zone_id'], revision=revision)), flush=True)
            while line := await asyncio.to_thread(sys.stdin.readline):
                command = line.strip()
                if command == 'snapshot':
                    result = dict(database=sha256(service.context.path.read_bytes()).hexdigest(),
                        reads=source.optics_reads, gets=len(gets), writes=len(writes),
                        outbound=outbound.await_count + service.client.call_bounded_service.await_count +
                        service.client.automation_config.await_count)
                elif command in ('zero', 'positive', 'outage', 'lux-target'):
                    source.phase = command
                    result = dict(phase=command)
                elif command in ('latest-08', 'latest-12', 'latest-16', 'latest-21'):
                    source.at_minute(command[-2:])
                    result = dict(frame=command)
                elif command == 'advance-revision':
                    saved = next(row for row in await service.zones.list() if row['zone_id'] == source.zone)
                    zid, previous = saved.pop('zone_id'), saved.pop('revision')
                    updated = await service.zones.save({**saved, 'name': 'Küche · neue Revision'}, zid, previous)
                    result = dict(revision=updated['revision'])
                else:
                    raise ValueError(command)
                print(json.dumps(result), flush=True)


if __name__ == '__main__':
    def deny_connect(event, _args):
        if event == 'socket.connect':
            raise AssertionError('The fixture may not connect out')

    sys.addaudithook(deny_connect)
    asyncio.run(main(sys.argv[1]))
