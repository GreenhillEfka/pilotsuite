"""Local audio safeguards; storage and evidence only, no media executor."""
import asyncio
import hmac
import os
import re
import secrets
import stat
import time

from aiohttp import ClientError
from aiohttp import web

from .core.organization import fingerprint, identity, resolve
from .core.selections import InvalidSelection, SelectionConflict
from .core.zone_structure import KEY as STRUCTURE
from .ha.world import WorldModel
from .ha.client import HomeAssistantError
from .core.incident_evidence import Kind
from .soundcloud_lab import LIMIT, PIN, REPORT_STATES, SoundCloudLab, load_soundcloud

KEY = 'zone_audio_v1'
PREVIOUS_KEY = 'zone_audio_previous_v1'
DEFAULTS = {'manual_hold_seconds': 300, 'announcement_protection': True}
LAB_ZONE = 'lab_north'
LAB_PLAYER = {'entity_id': 'media_player.lab_speaker', 'platform': 'synthetic', 'unique_id': 'fixture-3'}
LAB_LIMIT = 'Archivierter synthetischer Laborlauf. Hörbarer Ton und eine Ursache sind nicht belegt.'
_PREVIEW_KEY = secrets.token_bytes(32)


def player_binding(cfg, catalog):
    link = (cfg.get(STRUCTURE) or {}).get('ha_links', {}).get('sound_player')
    if not link:
        return None
    player = resolve(link['identity'], catalog)
    if player['status'] == 'bound' and player.get('in_registry') and not player.get('disabled'):
        return identity(player)
    return None


def _lab_enabled(settings, zid, player):
    return settings.local_test_build and settings.ha_lab_audio_sha256 == PIN and zid == LAB_ZONE and player == LAB_PLAYER


def _view(settings, zid, revision, cfg, player):
    current = cfg.get(KEY) or {}
    previous = cfg.get(PREVIOUS_KEY)
    return {'schema': 'pilotsuite-zone-audio-v1', 'zone_id': zid, 'revision': revision,
            'player': player['entity_id'] if player else None,
            'basis': fingerprint(player) if player else None,
            'spec': current.get('spec'), 'defaults': DEFAULTS,
            'lab_diagnosis': _lab_enabled(settings, zid, player),
            'binding_confirmed': bool(player and current.get('player') == player),
            'can_restore': PREVIOUS_KEY in cfg,
            'previous': previous['spec'] if previous else None}


async def view(service, zid):
    async with service._projection_lock:
        inv = await service.selection_inventory(zid, bootstrap=False)
        cfg = await service.context.get(zid)
        return _view(service.settings, zid, inv['revision'], cfg,
                     player_binding(cfg, await service.world.organization_catalog()))


async def _fresh_player(service, cfg):
    async with asyncio.timeout(8):
        snapshot = await service.client.snapshot()
    fresh = WorldModel()
    await fresh.replace(snapshot)
    player = player_binding(cfg, await fresh.organization_catalog())
    if player and sum(row.get('entity_id') == player['entity_id'] for row in snapshot['entities']) == 1:
        return player
    return None


def _sign_preview(zid, payload, deadline):
    message = fingerprint([zid, payload, deadline])
    return f'{deadline}.' + hmac.digest(_PREVIEW_KEY, message.encode('ascii'), 'sha256').hex()


async def configure(service, zid, payload, *, preview=False):
    if not isinstance(payload, dict) or type(payload.get('revision')) is not int or not isinstance(payload.get('basis'), str):
        raise InvalidSelection('Zonenrevision und geprüfte Audio-Zuordnung erforderlich')
    payload = dict(payload)
    confirmation = payload.pop('confirmation', None) if not preview else None
    restore = set(payload) == {'revision', 'basis', 'restore'} and payload['restore'] is True
    spec = payload.get('spec')
    if not restore and (set(payload) != {'revision', 'basis', 'spec'} or not isinstance(spec, dict)
                        or set(spec) != set(DEFAULTS) or type(spec['manual_hold_seconds']) is not int
                        or not 30 <= spec['manual_hold_seconds'] <= 86400
                        or type(spec['announcement_protection']) is not bool):
        raise InvalidSelection('Handwunsch-Pause: 30 bis 86400 Sekunden; Ansageschutz: ja oder nein')
    async with service._projection_lock:
        inv = await service.selection_inventory(zid, bootstrap=False)
        cfg = await service.context.get(zid)
        if payload['revision'] != inv['revision']:
            raise SelectionConflict('Zone seit der Audio-Vorschau geändert; neu lesen')
        if restore and PREVIOUS_KEY not in cfg:
            raise SelectionConflict('Kein vorheriger Audio-Stand verfügbar')
        if not preview:
            if not isinstance(confirmation, str) or not re.fullmatch(r'[0-9]{1,16}\.[0-9a-f]{64}', confirmation):
                raise SelectionConflict('Zuerst den genauen Audio-Entwurf in der Vorschau prüfen')
            deadline = int(confirmation.split('.', 1)[0])
            if deadline < time.monotonic() or not hmac.compare_digest(confirmation, _sign_preview(zid, payload, deadline)):
                raise SelectionConflict('Audio-Vorschau abgelaufen oder geändert; neu prüfen')
        player = await _fresh_player(service, cfg)
        previous = cfg.get(PREVIOUS_KEY)
        if (not player or fingerprint(player) != payload['basis'] or restore and previous and previous['player'] != player):
            raise SelectionConflict('Player-Zuordnung seit der Vorschau geändert oder nicht eindeutig; nichts gespeichert')
        record = previous if restore else {'player': player, 'spec': spec}
        if preview:
            return {'confirmation': _sign_preview(zid, payload, int(time.monotonic()) + 300),
                    'zone_id': zid, 'revision': inv['revision'], 'before': (cfg.get(KEY) or {}).get('spec'),
                    'after': record['spec'] if record else None}
        revision, saved = await service.context.save_zone_audio(zid, inv['revision'], record, restore)
        return _view(service.settings, zid, revision, saved, player)


def _load_lab(path):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags), 'rb') as file:
        metadata = os.fstat(file.fileno())
        if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > LIMIT:
            raise ValueError('Invalid fixture')
        lab = load_soundcloud(file.read(LIMIT + 1), path)
        if not isinstance(lab, SoundCloudLab) or lab.snapshot.digest != PIN:
            raise ValueError('Wrong SoundCloud capture')
        return lab


async def diagnosis(service, zid, choice):
    if not service.settings.local_test_build or service.settings.ha_lab_audio_sha256 != PIN or zid != LAB_ZONE:
        raise web.HTTPNotFound()
    async with service._projection_lock:
        if not any(zone['zone_id'] == zid for zone in await service.zones.list()):
            raise web.HTTPNotFound()
        cfg = await service.context.get(zid)
        base = {'schema': 'pilotsuite-zone-audio-diagnosis-v1', 'zone_id': zid, 'source': 'synthetic_soundcloud',
                'limit': LAB_LIMIT}
        if not _lab_enabled(service.settings, zid, player_binding(cfg, await service.world.organization_catalog())):
            raise web.HTTPNotFound()
        try:
            player = await _fresh_player(service, cfg)
        except (HomeAssistantError, TimeoutError, ClientError):
            return 503, {**base, 'report_status': 'binding_unavailable', 'call': None, 'report': None,
                         'message': 'Player-Zuordnung nicht prüfbar; keine Player-Rückmeldung bestätigt.'}
        if not _lab_enabled(service.settings, zid, player):
            raise web.HTTPNotFound()
        try:
            lab = await asyncio.to_thread(_load_lab, service.settings.data_dir / 'ha-lab-audio.json')
        except (OSError, ValueError) as exc:
            stale = isinstance(exc, ValueError)
            return 503, {**base, 'report_status': 'stale' if stale else 'source_unavailable', 'call': None,
                         'report': None, 'message': 'Laborquelle veraltet oder geändert; keine Player-Rückmeldung bestätigt.'
                         if stale else 'Laborquelle nicht verfügbar; ob eine Player-Rückmeldung vorliegt, bleibt offen.'}
        base.update(captured_at=lab.captured_at, digest=lab.snapshot.digest)
        if choice is None:
            return 200, {**base, 'windows': [{'id': w.id, 'start': w.start} for w in lab.snapshot.windows]}
        window = next((w for w in lab.snapshot.windows if w.id == choice), None)
        if window is None:
            raise web.HTTPNotFound()
        assignment, branch, call, *reports = window.incident.events
        archive = dict(assignment.details)
        if (archive['Zone'], archive['Player'], archive['Player-Identität'], call.kind) != (
                zid, LAB_PLAYER['entity_id'], f"{LAB_PLAYER['platform']} · {LAB_PLAYER['unique_id']}", Kind.MEDIA_CALL):
            raise web.HTTPNotFound()
        details = dict(call.details)
        report = reports[0] if reports else None
        return 200, {**base, 'window': choice, 'historical_zone_revision': archive['Zonenrevision'],
                     'run_id': dict(branch.details)['Lauf-ID'], 'rule_revision': call.source.rule_revision,
                     'call': {'id': call.id, 'at': call.at, 'service': details['Dienst'],
                              'player': details['Player'], 'source_revision': call.source.revision},
                     'report': {'id': report.id, 'call_id': dict(report.details)['Zuordnungsreferenz zum Aufruf'],
                                'at': report.at, 'state': REPORT_STATES[report.kind][1],
                                'source_revision': report.source.revision} if report else None,
                     'report_status': 'reported' if report else 'missing'}
