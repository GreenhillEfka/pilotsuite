"""Stock product app with an empty local store and a synthetic read-only HA registry."""

import asyncio
import json
from copy import deepcopy
from contextlib import ExitStack
from dataclasses import replace
from pathlib import Path
import sys

from unittest.mock import AsyncMock, patch

from aiohttp import ClientSession, web

from pilotsuite.app import SERVICE_KEY, create_app
from pilotsuite.core.settings import Settings
from product_evidence_shell_fixture import start_site

PREFIX = '/api/hassio_ingress/stock-entry-fixture'
SNAPSHOT = {
    'areas': [{'area_id': 'office', 'name': 'Laborbüro', 'labels': ['office_zone']},
              {'area_id': 'store', 'name': 'Laborlager', 'labels': ['store_zone']},
              {'area_id': 'conflict', 'name': 'Laborkonflikt', 'labels': ['store_zone_shared']},
              {'area_id': 'conflict_other', 'name': 'Zweiter Konflikt', 'labels': ['store_zone_shared']},
              {'area_id': 'office_annex', 'name': 'Labornebenraum', 'labels': ['office_zone']}],
    'labels': [{'label_id': 'habitus_zone', 'name': 'Habitus Zone'},
               {'label_id': 'office_zone', 'name': 'Bürozuordnung'},
               {'label_id': 'store_zone', 'name': 'Lagerzuordnung'},
               {'label_id': 'store_zone_shared', 'name': 'Geteilt'}],
    'devices': [],
    'entities': [
        {'entity_id': 'binary_sensor.office_anchor', 'name': 'Laborbüro', 'area_id': 'office',
         'platform': 'template', 'unique_id': 'office-anchor', 'labels': ['habitus_zone', 'office_zone']},
        {'entity_id': 'automation.office_light', 'name': 'Laborlicht', 'platform': 'automation',
         'unique_id': 'office-light', 'labels': ['office_zone']},
        {'entity_id': 'light.tagged', 'name': 'Direkt markierte Leuchte', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'tagged', 'labels': ['office_zone']},
        {'entity_id': 'light.location_only', 'name': 'Nur im Bereich', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'location-only', 'labels': []},
        {'entity_id': 'binary_sensor.store_anchor', 'name': 'Laborlager', 'area_id': 'store',
         'platform': 'template', 'unique_id': 'store-anchor', 'labels': ['habitus_zone', 'store_zone']},
        {'entity_id': 'binary_sensor.conflict_anchor', 'name': 'Laborkonflikt', 'area_id': 'conflict',
         'platform': 'template', 'unique_id': 'conflict-anchor', 'labels': ['habitus_zone', 'store_zone_shared']},
        {'entity_id': 'binary_sensor.other_anchor', 'name': 'Zweiter Konflikt', 'area_id': 'conflict_other',
         'platform': 'template', 'unique_id': 'other-anchor', 'labels': ['habitus_zone', 'store_zone_shared']},
        {'entity_id': 'light.annex', 'name': 'Leuchte im Nebenraum', 'area_id': 'office_annex',
         'platform': 'demo', 'unique_id': 'annex-only', 'labels': []},
        {'entity_id': 'light.ambiguous', 'name': 'Mehrdeutige Leuchte', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'duplicate-detail', 'labels': ['office_zone']},
        {'entity_id': 'light.ambiguous_other', 'area_id': 'office', 'platform': 'demo',
         'unique_id': 'duplicate-detail', 'labels': ['office_zone']},
        {'entity_id': 'light.disabled', 'name': 'Deaktivierte Leuchte', 'area_id': 'office',
         'platform': 'demo', 'unique_id': 'disabled-detail', 'labels': ['office_zone'], 'disabled_by': 'user'},
    ],
    'states': [{'entity_id': 'binary_sensor.office_anchor', 'state': 'off',
                'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'automation.office_light', 'state': 'on', 'attributes': {}},
               {'entity_id': 'light.tagged', 'state': 'off', 'attributes': {}},
               {'entity_id': 'light.location_only', 'state': 'off', 'attributes': {}},
               {'entity_id': 'binary_sensor.store_anchor', 'state': 'off', 'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'binary_sensor.conflict_anchor', 'state': 'off', 'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'binary_sensor.other_anchor', 'state': 'off', 'attributes': {'device_class': 'occupancy'}},
               {'entity_id': 'light.annex', 'state': 'on', 'attributes': {}}],
}
# Two anchors claim the conflict label; the office label legitimately covers a second area.
for entity, name, value, attrs in (
    ('sensor.temperature', 'Labortemperatur', '21.5', {'device_class':'temperature','unit_of_measurement':'°C'}),
    ('sensor.humidity', 'Laborfeuchte', 'unavailable', {'device_class':'humidity','unit_of_measurement':'%'}),
    ('sensor.power', 'Laborleistung', '0', {'device_class':'power','unit_of_measurement':'W'}),
    ('sensor.lux', 'Laborhelligkeit', '0', {'device_class':'illuminance','unit_of_measurement':'lx'}),
    ('sensor.energy', 'Laborenergie', '112', {'device_class':'energy','unit_of_measurement':'kWh'}),
    ('input_number.read_only_limit', 'Laborgrenzwert', '0', {'unit_of_measurement':'lx'}),
    ('climate.office', 'Laborheizung', 'heat', {'temperature':20,'current_temperature':19,'temperature_unit':'°C'}),
    ('media_player.office', 'Laborplayer', 'paused', {}),
):
    SNAPSHOT['entities'].append({'entity_id':entity, 'name':name, 'platform':'demo', 'unique_id':entity, 'labels':['office_zone']})
    SNAPSHOT['states'].append({'entity_id':entity, 'state':value, 'attributes':attrs})


def camera_media_arrival(counts, path):
    # Exact same isolated paths as the browser fixture; no request payload,
    # credentials, remote URL or media bytes are retained. The gateway's
    # existing forward/404 behavior is unchanged by the audit.
    if path == '/api/hls/'+'b'*64+'/master_playlist.m3u8':
        counts['fifth'] = min(2, counts['fifth'] + 1)
    elif path == '/api/hls/'+'a'*64+'/master_playlist.m3u8':
        counts['other'] = min(2, counts['other'] + 1)
    elif path == '/api/camera_proxy/camera.fixture_camera':
        counts['snapshot'] = min(2, counts['snapshot'] + 1)
    elif 'camera_proxy' in path or '/api/hls/' in path:
        counts['foreign'] = min(2, counts['foreign'] + 1)


CAMERA_FIFTH_PATH = '/api/hls/'+'b'*64+'/master_playlist.m3u8'


def camera_media_path(path):
    return 'camera_proxy' in path or '/api/hls/' in path


class CameraGatewayHold:
    """Disposable semantic-camera wire fence. Never a real HA media proxy."""

    playlist_path = CAMERA_FIFTH_PATH

    def __init__(self, counts, emit):
        self.counts = counts
        self.emit = emit
        self.host = None
        self.phase = 'before'
        self.stats = dict(arm=0, fence=0, release=0, before=0, authorized=0, after=0,
                          held=0, released_hold=0, forbidden=0, forward_attempts=0,
                          write_faults=0, early_terminal=0, faults=0)
        self.held_at_fence = False
        self.open_at_fence = False
        self.transport_outcome = 'none'
        self.transport = None
        self.writer = None
        self.release_event = asyncio.Event()
        self.done = asyncio.Event()

    def bump(self, key):
        self.stats[key] = min(2, self.stats[key] + 1)

    def event(self, event):
        self.emit(json.dumps({'camera_hold_event': event}, separators=(',', ':')))

    def zero_writer(self, writer):
        try:
            if type(writer.output_size) is int and writer.output_size == 0:
                return True
        except Exception:
            pass
        self.bump('write_faults')
        return False

    def abort(self, transport, writer):
        # aiohttp's CancelledError handler does not finish_response. The
        # exact captured HTTP transport is closed without generating even
        # an error response or handing bytes to an upstream handler.
        self.zero_writer(writer)
        try:
            if transport is None:
                self.bump('faults')
                return 'unconfirmed'
            old = transport.is_closing()
            if type(old) is not bool:
                self.bump('faults')
                return 'unconfirmed'
            if not old:
                transport.abort()
            if transport.is_closing() is True:
                return 'already-closing' if old else 'aborted'
        except Exception:
            pass
        finally:
            self.zero_writer(writer)
        self.bump('faults')
        return 'unconfirmed'

    def reject(self, request):
        self.bump('forbidden')
        try:
            self.abort(request.transport, request.writer)
        except Exception:
            self.bump('faults')
        raise asyncio.CancelledError

    def arrival(self, path):
        camera_media_arrival(self.counts, path)
        if path == self.playlist_path:
            self.bump('before' if self.phase == 'before' else 'authorized' if self.phase == 'armed' else 'after')

    async def expect(self, request, default):
        # aiohttp runs the route Expect handler BEFORE middleware. The
        # default may emit 100 Continue (and reset output_size) or return
        # an error without reaching the camera ledger. Deny these media
        # requests at that earlier boundary, once, without any response.
        if camera_media_path(request.path):
            self.arrival(request.path)
            self.reject(request)
        return await default(request)

    async def media(self, request, handler):
        path = request.path
        if not camera_media_path(path):
            return await handler(request)
        self.arrival(path)
        if self.phase != 'armed' or self.stats['held'] != 0 or self.stats['faults'] or self.stats['forbidden']:
            self.reject(request)
        try:
            transport, writer = request.transport, request.writer
            local = transport.get_extra_info('peername') if transport is not None else None
            exact = (path == self.playlist_path and request.raw_path == self.playlist_path
                     and request.method == 'GET' and request.headers.get('Host') == self.host
                     and request.headers.get('Content-Length') in (None, '0')
                     and 'Transfer-Encoding' not in request.headers and 'Expect' not in request.headers
                     and request.can_read_body is False and isinstance(local, tuple) and len(local) == 2
                     and local[0] == '127.0.0.1' and type(local[1]) is int and 0 < local[1] < 65536
                     and transport.is_closing() is False and self.zero_writer(writer))
        except Exception:
            exact = False
        if not exact:
            self.reject(request)
        self.transport, self.writer = transport, writer
        self.bump('held')
        try:
            self.event('held')
            await self.release_event.wait()
            if self.phase == 'released':
                self.bump('released_hold')
            else:
                self.bump('early_terminal')
        except asyncio.CancelledError:
            self.bump('early_terminal')
        except Exception:
            self.bump('faults')
        finally:
            self.transport_outcome = self.abort(transport, writer)
            self.done.set()
        raise asyncio.CancelledError

    def forward_guard(self, request):
        # Independent fail-closed gate at the one upstream forwarding
        # function. No camera path may ever reach the real fixture app.
        if camera_media_path(request.path):
            self.bump('forward_attempts')
            self.reject(request)

    async def control(self, line):
        if line == 'arm5\n' and self.phase == 'before' and isinstance(self.host, str) and self.host.startswith('127.0.0.1:') and not any(self.counts.values()) and not self.stats['faults']:
            self.bump('arm')
            self.phase = 'armed'
            self.event('armed')
        elif line == 'fence5\n' and self.phase == 'armed' and not self.stats['faults']:
            self.bump('fence')
            self.phase = 'fenced'
            self.held_at_fence = self.stats['held'] == 1 and not self.done.is_set() and not self.release_event.is_set()
            try:
                self.open_at_fence = self.held_at_fence and self.transport.is_closing() is False and self.zero_writer(self.writer)
            except Exception:
                self.bump('faults')
            self.event('fenced')
        elif line == 'release5\n' and self.phase == 'fenced' and not self.stats['faults']:
            self.bump('release')
            self.phase = 'released'
            self.release_event.set()
            if self.stats['held']:
                await self.done.wait()
            self.event('released')
        else:
            self.bump('faults')
            self.event('fault')

    async def eof(self):
        # On an earlier RED, let the exact owned transport close naturally
        # through cleanup, but never manufacture a successful release ACK.
        if self.phase != 'released':
            self.phase = 'cleanup'
            self.release_event.set()
        if self.stats['held']:
            await self.done.wait()

    def audit(self):
        return {**self.stats, 'phase': self.phase, 'held_at_fence': self.held_at_fence,
                'open_at_fence': self.open_at_fence, 'transport': self.transport_outcome}


# Only the six deliberate successful grants in the original semantic case.
# Exact paths are fixture values, never production stream tokens or wildcard
# admission. Distinct paths disambiguate delayed old native-media traffic.
CAMERA_EPOCH_PATHS = tuple('/api/hls/' + str(n) * 64 + '/master_playlist.m3u8' for n in range(1, 7))
CAMERA_EPOCH_ORDINAL = {path: n for n, path in enumerate(CAMERA_EPOCH_PATHS, 1)}
CAMERA_EPOCH_COMMANDS = {f'{command}{n}\n'.encode('ascii'): (command, n)
                         for n in range(1, 7) for command in ('arm', 'fence', 'release')}


class CameraEpochHold(CameraGatewayHold):
    """One use of the existing exact transport and zero-writer fence."""

    def __init__(self, owner, ordinal):
        super().__init__({}, owner.emit)
        self.owner = owner
        self.ordinal = ordinal
        self.playlist_path = CAMERA_EPOCH_PATHS[ordinal - 1]
        self.host = owner.host

    def event(self, event):
        self.owner.epoch_event(self, event)

    def arrival(self, path):
        # The outer guard binds the exact current epoch before this call.
        if path != self.playlist_path:
            self.bump('faults')
        self.bump('authorized' if self.phase == 'armed' else 'after')

    def reject(self, request):
        self.owner.poison('invalid', forbidden=True)
        return super().reject(request)

    def receipt(self):
        value = self.audit()
        # Stable finite schema; no URL, token, body or transport identity.
        return {'epoch': self.ordinal, 'phase': value.pop('phase'),
                **{k: value[k] for k in ('arm', 'fence', 'release', 'before', 'authorized', 'after',
                                        'held', 'released_hold', 'forbidden', 'forward_attempts',
                                        'write_faults', 'early_terminal', 'faults',
                                        'held_at_fence', 'open_at_fence', 'transport')}}


class CameraGatewayEpochs:
    """One current physical epoch; immutable completed evidence, sticky denial."""

    def __init__(self, emit):
        self.emit = emit
        self.host = None
        self.active = None
        self.epochs = []
        self.completed = []
        self.closed = False
        self.stats = dict(faults=0, before=0, late=0, foreign=0, invalid=0,
                          forbidden=0, forward_attempts=0, write_faults=0)
        # Reuse the exact abort/zero-writer logic even for wrong-path traffic,
        # without touching the old/current authorized transport or old receipt.
        self.deny = CameraGatewayHold({}, emit)

    def bump(self, key):
        self.stats[key] = min(2, self.stats[key] + 1)

    def event(self, ordinal, event):
        try:
            self.emit(json.dumps({'camera_epoch_event': {'epoch': ordinal, 'event': event}},
                                 separators=(',', ':')))
        except Exception:
            # Loss of the private receipt pipe is never a media HTTP error
            # response or a positive control acknowledgement.
            self.bump('faults')

    def poison(self, category=None, *, forbidden=False):
        if category is not None:
            self.bump(category)
        if forbidden:
            self.bump('forbidden')
        notify = self.stats['faults'] < 2
        self.bump('faults')
        if notify:
            self.event(self.active.ordinal if self.active is not None else 0, 'fault')

    @staticmethod
    def media_path(request):
        # Retain the old decoded-path guard and also inspect the raw path
        # (not query contents). A decoded match is never raw authorization.
        return camera_media_path(request.path) or camera_media_path(request.raw_path.partition('?')[0])

    def wrong_path(self, request):
        ordinal = CAMERA_EPOCH_ORDINAL.get(request.path)
        if ordinal is None:
            return 'foreign'
        if self.active is None:
            return 'late' if self.closed or ordinal <= len(self.epochs) else 'before'
        if ordinal != self.active.ordinal:
            return 'late' if ordinal < self.active.ordinal else 'before'
        if self.closed or self.active.phase != 'armed':
            return 'late'
        return None

    def reject(self, request, category):
        self.poison(category, forbidden=True)
        return self.deny.reject(request)

    async def expect(self, request, default):
        # The exact pinned aiohttp pre-middleware Expect hook must not emit
        # 100 Continue or a 417 for any media path, including malformed ones.
        if self.media_path(request):
            self.reject(request, self.wrong_path(request) or 'invalid')
        return await default(request)

    async def media(self, request, handler):
        if not self.media_path(request):
            return await handler(request)
        category = self.wrong_path(request)
        if category is not None:
            self.reject(request, category)
        epoch = self.active
        # One exact current request; a duplicate or any observed fault is
        # terminal for qualification, never a new baseline. The inherited
        # hold additionally proves the exact loopback peer and writer.
        try:
            exact = (not any(self.stats.values()) and not self.deny.stats['write_faults']
                     and epoch.stats['held'] == 0
                     and request.raw_path == epoch.playlist_path
                     and request.method == 'GET'
                     and request.headers.getall('Host', []) == [self.host]
                     and request.headers.getall('Content-Length', []) in ([], ['0'])
                     and not request.headers.getall('Transfer-Encoding', [])
                     and not request.headers.getall('Expect', [])
                     and request.can_read_body is False)
        except Exception:
            exact = False
        if not exact:
            self.reject(request, 'invalid')
        return await epoch.media(request, handler)

    def forward_guard(self, request):
        if self.media_path(request):
            self.bump('forward_attempts')
            self.reject(request, self.wrong_path(request) or 'invalid')

    @staticmethod
    def clean_epoch(epoch):
        return not any(epoch.stats[key] for key in ('before', 'after', 'forbidden', 'forward_attempts',
                                                     'write_faults', 'early_terminal', 'faults'))

    def epoch_event(self, epoch, event):
        if self.active is not epoch or self.closed or any(self.stats.values()) or not self.clean_epoch(epoch):
            self.poison()
            return
        stats = epoch.stats
        if event == 'armed':
            exact = epoch.phase == 'armed' and stats['arm'] == 1 and stats['authorized'] == stats['held'] == 0
        elif event == 'held':
            exact = epoch.phase == 'armed' and stats['arm'] == stats['authorized'] == stats['held'] == 1
        elif event == 'fenced':
            exact = (epoch.phase == 'fenced' and stats['fence'] == 1 and stats['held'] == 1
                     and epoch.held_at_fence is True and epoch.open_at_fence is True
                     and not epoch.done.is_set() and not epoch.release_event.is_set())
        elif event == 'released':
            exact = (epoch.phase == 'released' and stats['arm'] == stats['authorized'] == stats['held'] ==
                     stats['fence'] == stats['release'] == stats['released_hold'] == 1
                     and epoch.held_at_fence is True and epoch.open_at_fence is True and epoch.done.is_set()
                     and epoch.release_event.is_set() and epoch.transport_outcome in ('already-closing', 'aborted')
                     and len(self.completed) == epoch.ordinal - 1)
            if exact:
                try:
                    exact = epoch.transport.is_closing() is True and epoch.zero_writer(epoch.writer)
                except Exception:
                    exact = False
        else:
            exact = False
        if not exact:
            self.poison()
            return
        if event == 'released':
            self.completed.append(epoch.receipt())
            self.active = None
        self.event(epoch.ordinal, event)

    @staticmethod
    def loopback_host(host):
        if not isinstance(host, str) or not host.startswith('127.0.0.1:'):
            return False
        port = host[len('127.0.0.1:'):]
        return (port.isascii() and port.isdecimal() and len(port) <= 5 and
                str(int(port)) == port and 0 < int(port) < 65536)

    async def control(self, line):
        # Six finite ASCII LF commands; no numeric parsing, strip or reset.
        command = CAMERA_EPOCH_COMMANDS.get(line) if type(line) is bytes else None
        if command is None or self.closed or any(self.stats.values()):
            self.poison()
            return
        kind, ordinal = command
        epoch = self.active
        if kind == 'arm':
            if (epoch is not None or ordinal != len(self.epochs) + 1 or len(self.completed) != len(self.epochs)
                    or not self.loopback_host(self.host)):
                self.poison()
                return
            epoch = CameraEpochHold(self, ordinal)
            self.epochs.append(epoch)
            self.active = epoch
            await epoch.control('arm5\n')
            return
        if (epoch is None or ordinal != epoch.ordinal or not self.clean_epoch(epoch)
                or epoch.stats['authorized'] != 1 or epoch.stats['held'] != 1
                or epoch.done.is_set() or epoch.release_event.is_set()):
            self.poison()
            return
        if kind == 'fence' and epoch.phase == 'armed':
            # Inherited control captures held/open and emits only through
            # epoch_event, which refuses a nonpositive fence ACK.
            await epoch.control('fence5\n')
        elif kind == 'release' and epoch.phase == 'fenced' and epoch.held_at_fence and epoch.open_at_fence:
            # Browser must already have retired the exact video; the
            # gateway attests only its own held transport and zero writer.
            await epoch.control('release5\n')
        else:
            self.poison()

    async def eof(self):
        self.closed = True
        if len(self.completed) != len(CAMERA_EPOCH_PATHS):
            self.bump('faults')
        if self.active is not None:
            # Incomplete/RED never manufactures a positive release ACK.
            await self.active.eof()

    def audit(self):
        records = [dict(record) for record in self.completed]
        if self.active is not None:
            records.append(self.active.receipt())
        # Completed records cannot be rewritten by later path traffic.
        writer_faults = min(2, self.stats['write_faults'] + self.deny.stats['write_faults'] +
                            sum(epoch.stats['write_faults'] for epoch in self.epochs))
        return {'epochs': records, **self.stats, 'write_faults': writer_faults}


def install_camera_gateway_routes(gateway, hold, forward):
    # Retain the exact aiohttp default Expect behavior for ordinary
    # nonmedia traffic. This reference router is never attached or run.
    default = web.UrlDispatcher().add_get('/{tail:.*}', forward, allow_head=False).handle_expect_header

    async def expect(request):
        return await hold.expect(request, default)

    async def deny_other_method(request):
        # The old GET-only router returned this exact 405 for non-GET.
        # A deny-only method route is necessary because SystemRoute
        # otherwise uses its default Expect handler before middleware.
        raise web.HTTPMethodNotAllowed(request.method, ['GET'])

    gateway.router.add_get('/{tail:.*}', forward, allow_head=False, expect_handler=expect)
    gateway.router.add_route('*', '/{tail:.*}', deny_other_method, expect_handler=expect)


async def serve(directory, phase):
    import os
    audit_camera = phase == 'empty' and os.environ.get('PILOTSUITE_TEST_CAMERA_SEMANTIC') in ('mini','full')
    camera_media = dict(fifth=0, other=0, snapshot=0, foreign=0)
    # The previously exact single/old-route local comparator stays separate.
    epoch_camera = audit_camera and not any(os.environ.get(key) == '1' for key in
                                              ('PS_CAMERA_PHYSICAL_SINGLE', 'PS_CAMERA_OLD_ROUTE_ISOLATION'))
    emit = lambda line: print(line, flush=True)
    hold = CameraGatewayEpochs(emit) if epoch_camera else CameraGatewayHold(camera_media, emit) if audit_camera else None

    data = Path(directory)
    os.environ.update(PILOTSUITE_CANONICAL_BUILD='1', PILOTSUITE_DATA_DIR=directory,
                      PILOTSUITE_OPTIONS=str(data / 'options.json'),
                      PILOTSUITE_HA_WS_URL='ws://127.0.0.1:1/core/websocket')
    settings = replace(Settings.load(), ingress_allowed_peers=('127.0.0.1',))
    assert settings.canonical_build and not settings.supervisor_token
    assert not settings.golden_zone_area_ids and not settings.product_run_catalog_sha256
    app = create_app(settings)
    service = app[SERVICE_KEY]
    snapshot = deepcopy(SNAPSHOT)
    version_fixture=os.environ.get('PILOTSUITE_TEST_VERSION_ATTESTATION')
    if version_fixture:
        snapshot['entities'].append({'entity_id':'update.fixture_renamed','platform':'hassio',
            'unique_id':'0d79c5e8_pilotsuite_version_latest','labels':[]})
        snapshot['states'].append({'entity_id':'update.fixture_renamed',
            'state':'unavailable' if version_fixture=='unknown' else 'on',
            'attributes':{'installed_version':'0.1.0-alpha.135','latest_version':'0.1.0-alpha.999','in_progress':False}})

    if phase == 'control-read-only':
        snapshot['entities'].append({'entity_id':'switch.lab_socket', 'name':'Laborsteckdose',
                                     'platform':'demo', 'unique_id':'socket-fixture', 'labels':['office_zone']})
        snapshot['states'].append({'entity_id':'switch.lab_socket', 'state':'unavailable', 'attributes':{}})
    if os.environ.get('PILOTSUITE_TEST_NATIVE_ZONE_ENTRY') == '1':
        next(row for row in snapshot['entities'] if row['entity_id']=='light.tagged')['device_id']='office_native_device'
        snapshot['devices'].append({'id':'office_native_device', 'name':'Laborgerät', 'area_id':'office', 'labels':['office_zone']})
        snapshot['entities'].append({'entity_id':'sensor.inherited_native', 'platform':'demo', 'unique_id':'inherited-native',
                                     'device_id':'office_native_device', 'labels':[]})
    if phase == 'galaxy':
        snapshot['entities'].append({'entity_id':'sensor.group_lux', 'name':'Labor-Sammelsensor',
                                     'platform':'group', 'unique_id':'group-lux', 'labels':['office_zone']})
        snapshot['states'].append({'entity_id':'sensor.group_lux', 'state':'0', 'attributes':{
            'device_class':'illuminance', 'unit_of_measurement':'lx',
            'entity_id':['sensor.lux', 'sensor.foreign_private', 'sensor.lux']}})
        for row in snapshot['entities']:
            row['id'] = 'core-' + row['entity_id']
        snapshot['devices'].append({'id':'bench', 'name':'Laborgerät', 'area_id':'store', 'labels':[]})
        for row in snapshot['entities']:
            if row['entity_id'] in {'sensor.lux', 'light.tagged', 'sensor.humidity', 'light.location_only', 'binary_sensor.office_anchor', 'sensor.group_lux'}:
                row['device_id'] = 'bench'
        for row in snapshot['states']:
            if row['entity_id'] == 'sensor.lux':
                row['last_reported'] = '2026-01-02T03:04:05+00:00'
            if row['entity_id'] == 'light.tagged':
                row['state'] = 'unknown'
    if phase == 'fraction':
        next(row for row in snapshot['states'] if row['entity_id'] == 'sensor.lux')['state'] = '0.0001'
    label = 'office_zone'
    if phase == 'mismatch':
        label = 'alternate_profile'
        snapshot['labels'].append({'label_id': label, 'name': 'Anderes Profil'})
        next(row for row in snapshot['entities'] if row['entity_id'] == 'binary_sensor.office_anchor')['labels'].append(label)
    service.client.snapshot = AsyncMock(side_effect=lambda **_: deepcopy(snapshot))
    if phase == 'galaxy':
        service.client.automation_config = AsyncMock(return_value={
            'triggers':[{'trigger':'numeric_state','entity_id':'sensor.lux','below':10}],
            'actions':[{'action':'light.turn_on','target':{'entity_id':['light.tagged','light.location_only']}}],
        })
    if phase == 'routine-review':
        service.client.automation_config = AsyncMock(return_value={
            'triggers':[{'trigger':'state','entity_id':'binary_sensor.office_anchor','to':'off'}],
            'actions':[{'action':'light.turn_off','target':{'entity_id':'light.tagged'}}],
        })
    if phase == 'status-list':
        snapshot['devices'].append({'id':'office_device', 'name':'Laborgerät', 'area_id':'office', 'labels':['office_zone']})
        snapshot['entities'].extend([
            {'entity_id':'sensor.device_part', 'name':'Geräteteil', 'device_id':'office_device', 'platform':'demo', 'unique_id':'part', 'labels':[]},
            {'entity_id':'sensor.missing', 'name':'Fehlende Meldung', 'platform':'demo', 'unique_id':'missing', 'labels':['office_zone']},
            {'entity_id':'sensor.unknown', 'name':'Unbekannter Messwert', 'platform':'demo', 'unique_id':'unknown', 'labels':['office_zone']},
            {'entity_id':'script.office_demo', 'name':'Laborskript', 'platform':'script', 'unique_id':'script', 'labels':['office_zone']},
            {'entity_id':'timer.existing', 'name':'Vorhandener Timer', 'platform':'timer', 'unique_id':'timer', 'labels':['office_zone']},
        ])
        snapshot['states'].extend([
            {'entity_id':'sensor.device_part', 'state':'0', 'attributes':{'device_class':'power','unit_of_measurement':'W'}},
            {'entity_id':'sensor.unknown', 'state':'unknown', 'attributes':{}},
            {'entity_id':'script.office_demo', 'state':'off', 'attributes':{}},
            {'entity_id':'timer.existing', 'state':'active', 'attributes':{'duration':'00:07:00'}},
        ])
        service.client.automation_config = AsyncMock(return_value={
            'triggers':[{'trigger':'numeric_state','entity_id':'sensor.lux','below':'input_number.missing'}],
            'actions':[{'action':'light.turn_on','target':{'entity_id':['light.tagged','{{ states.target }}']}}],
        })
        service.client.script_config = AsyncMock(return_value={'sequence':[{'action':'light.turn_off','target':{'entity_id':'light.tagged'}}]})
    app_runner, proxy = web.AppRunner(app), None
    owner_fixture = ExitStack()
    await app_runner.setup()
    if version_fixture:await service.refresh(reason='disposable-version-fixture',stream_resync=True)
    try:
        if os.environ.get('PILOTSUITE_TEST_SYNTHETIC_INVENTORY_OWNER') == '1':
            # Only the existing synthetic stock-inventory browser cases opt in.
            # The actual HA client stays tokenless; this is a fixture-owned
            # current actor for the existing GET projection, not a Supervisor.
            from pilotsuite import hermes_catalog_api as authority
            assert not service.client._token
            actor = 'a' * 32
            fixture_token = 'fixture-only-stock-owner'
            fixture_scope = replace(settings, supervisor_token=fixture_token)
            service.settings = fixture_scope
            def synthetic_ingress_actor(request, current):
                transport = request.transport
                peer = transport.get_extra_info('peername') if transport is not None else None
                if (current is fixture_scope and request.method == 'GET'
                        and request.path == '/api/v1/habitus-inventory'
                        and request.remote == '127.0.0.1' and isinstance(peer, tuple)
                        and peer[0] == '127.0.0.1'):
                    return actor
                return None
            async def synthetic_verify_admin(token, current, *, native_panel=False):
                return (not native_panel and token == fixture_token and current == actor
                        and authority.current_human_admin([{'id':actor,'is_active':True,
                            'system_generated':False,'is_owner':True,'group_ids':['system-admin']}], current))
            owner_fixture.enter_context(patch.object(authority, 'ingress_actor', side_effect=synthetic_ingress_actor))
            owner_fixture.enter_context(patch.object(authority, 'verify_admin', side_effect=synthetic_verify_admin))
        assert await service.zones.list() == []
        seeded_id = None
        if phase in ('seeded', 'fraction', 'mismatch'):
            anchor = 'binary_sensor.office_anchor'
            lux = 'sensor.lux'
            setup = {'schema':'pilotsuite-zone-structure-v1', 'label_id':label,
                     'members':{anchor:{'identity':{'entity_id':anchor,'platform':'template','unique_id':'office-anchor'},
                                        'roles':['Habitus Zone']}},
                     'ha_links':{'illuminance_source':{'entity_id':lux,
                                 'identity':{'entity_id':lux,'platform':'demo','unique_id':lux}}}}
            seeded = await service.zones.save({'name':'Manuelles Laborprofil', 'area_ids':['office'],
                'extra_entity_ids':['light.location_only'], 'enabled':False, 'profile':'observe'}, setup=setup)
            seeded_id = seeded['zone_id']
            await service.context.configure(seeded_id, seeded['revision'], {'temperature':['sensor.temperature']}, False)
        expected = await service.zones.list()
        expected_context = await service.context.get(seeded_id) if seeded_id else None
        backend = await start_site(app_runner, '127.0.0.1')
        async with ClientSession(auto_decompress=False, trust_env=False) as session:
            async def forward(request):
                if hold is not None:
                    hold.forward_guard(request)
                if not request.raw_path.startswith(PREFIX + '/'):
                    raise web.HTTPNotFound()
                if request.method != 'GET':
                    raise web.HTTPMethodNotAllowed(request.method, ['GET'])
                async with session.get(f'http://127.0.0.1:{backend}' + request.raw_path[len(PREFIX):],
                                       headers={'X-Ingress-Path': PREFIX}, allow_redirects=False) as response:
                    headers = {k: v for k, v in response.headers.items()
                               if k.lower() not in ('connection', 'transfer-encoding')}
                    return web.Response(status=response.status, headers=headers, body=await response.read())

            if audit_camera:
                @web.middleware
                async def camera_origin_audit(request, handler):
                    return await hold.media(request, handler)
                gateway = web.Application(middlewares=[camera_origin_audit])
            else:
                gateway = web.Application()
            if hold is not None:
                install_camera_gateway_routes(gateway, hold, forward)
            else:
                gateway.router.add_get('/{tail:.*}', forward, allow_head=False)
            proxy = web.AppRunner(gateway)
            await proxy.setup()
            port = await start_site(proxy, '127.0.0.1')
            if hold is not None:
                hold.host = f'127.0.0.1:{port}'
            print(json.dumps({'workspace': f'http://127.0.0.1:{port}{PREFIX}/',
                              'root': f'http://127.0.0.1:{backend}/'}), flush=True)
            if phase in ('attention','status-list','galaxy'):
                from pilotsuite.ha.client import HomeAssistantError
                before = {p.name:p.read_bytes() for p in data.glob('*.sqlite*')}
                while line := await asyncio.to_thread(sys.stdin.readline):
                    command = line.strip()
                    if command == 'offline':
                        service.client.snapshot.side_effect = HomeAssistantError('synthetic source loss')
                    elif command == 'online':
                        service.client.snapshot.side_effect = lambda **_: deepcopy(snapshot)
                    elif command == 'rule-counts' and phase == 'status-list':
                        print(json.dumps({'automation': service.client.automation_config.await_count,
                                          'script': service.client.script_config.await_count}), flush=True)
                        continue
                    elif phase == 'galaxy' and command in ('rename', 'replace'):
                        copy = deepcopy(snapshot)
                        for row in copy['entities']:
                            if row['entity_id'] == 'sensor.lux':
                                if command == 'rename':
                                    row['entity_id'] = 'sensor.lux_renamed'
                                    next(state for state in copy['states'] if state['entity_id'] == 'sensor.group_lux')['attributes']['entity_id'] = ['sensor.lux_renamed']
                                else:
                                    row['id'] = 'core-replacement'
                        if command == 'rename':
                            next(row for row in copy['states'] if row['entity_id'] == 'sensor.lux')['entity_id'] = 'sensor.lux_renamed'
                        service.client.snapshot.side_effect = lambda **_: deepcopy(copy)
                    else:
                        raise ValueError(command)
                    print(json.dumps({'applied': command}), flush=True)
                assert {p.name:p.read_bytes() for p in data.glob('*.sqlite*')} == before
            elif epoch_camera:
                # A bounded binary read preserves exact LF framing; CRLF,
                # oversized/unterminated or unknown commands never normalize
                # into an admitted command.
                while line := await asyncio.to_thread(sys.stdin.buffer.readline, 16):
                    await hold.control(line)
                await hold.eof()
            elif hold is not None:
                while line := await asyncio.to_thread(sys.stdin.readline):
                    await hold.control(line)
                await hold.eof()
            else:
                await asyncio.to_thread(sys.stdin.buffer.read)
            assert await service.zones.list() == expected, 'Native reads must not create or alter local profiles'
            if seeded_id:
                assert await service.context.get(seeded_id) == expected_context, 'Native reads must preserve custom roles'
    finally:
        try:
            if proxy is not None:
                await proxy.cleanup()
            await app_runner.cleanup()
        finally:
            owner_fixture.close()
            service.settings = settings
            assert not service.client._token
    if epoch_camera:
        print(json.dumps({'camera_epoch_audit': hold.audit()}, separators=(',', ':')), flush=True)
    elif audit_camera:
        print(json.dumps({'camera_media_audit': camera_media}), flush=True)
        print(json.dumps({'camera_hold_audit': hold.audit()}, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    asyncio.run(serve(sys.argv[1], sys.argv[2]))
