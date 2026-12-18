"""Review-only timeline in PilotSuite's existing context store; never dispatches HA actions."""
import asyncio
import json
import re
import sqlite3
from contextlib import closing
from collections import Counter
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING

from .brain_decision_graph import project_decision_graph
from .chat_archive import bounded
from .selections import InvalidSelection

KEY = 'house_brain_replay_v1'
FIELDS = {'zone_id', 'area_id', 'zone_revision', 'rule_revision', 'signal', 'timestamp', 'mode'}
KINDS = {'sensor': 'Sensorimpuls', 'trace': 'Belegter Ablaufzweig', 'device': 'Separate Gerätemeldung'}
MODES = {'simulation': 'Simulation (synthetisch)', 'recording': 'Aufzeichnung (kein Live-Zustand)'}


def timestamp(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', value):
        raise ValueError('Zeitstempel muss UTC mit Sekunden sein.')
    return datetime.fromisoformat(value).astimezone(UTC)


def parse_replay(value):
    if (not isinstance(value, dict) or set(value) != FIELDS
            or any(not bounded(value[k], 128) for k in FIELDS - {'zone_revision'})
            or type(value['zone_revision']) is not int or value['zone_revision'] < 0
            or value['mode'] not in MODES
            or not re.fullmatch(r'(?:binary_sensor|sensor)\.[a-z0-9_]+', value['signal'])
            or not re.fullmatch(r'[a-zA-Z0-9_-]+', value['rule_revision'])):
        raise ValueError('Ungültiger Wiedergabekontext; Live ist hier nicht verfügbar.')
    timestamp(value['timestamp'])
    return value


def validate_replay_rows(scope, rows):
    start = timestamp(scope['timestamp'])
    if not isinstance(rows, list) or not 1 <= len(rows) <= len(KINDS):
        raise ValueError('Ungültige Evidenzliste.')
    used = set()
    for row in rows:
        if (not isinstance(row, dict) or set(row) != {'kind', 'timestamp', 'source', 'text'}
                or not bounded(row['kind'], 10) or row['kind'] not in KINDS or row['kind'] in used
                or not bounded(row['text'], 280) or not bounded(row['source'], 100)
                or not re.fullmatch(r'[a-zA-Z0-9_.:-]+', row['source'])
                or not start <= timestamp(row['timestamp']) <= start + timedelta(minutes=5)):
            raise ValueError('Ungültige Evidenzzeile.')
        used.add(row['kind'])
    if rows[0]['kind'] != 'sensor' or rows[0]['timestamp'] != scope['timestamp']:
        raise ValueError('Erster Beleg muss der gewählte Sensorimpuls sein.')
    return rows


class BrainReplayMixin:
    if TYPE_CHECKING:
        path: Path

        @staticmethod
        def read(db, zone_id) -> dict: ...

    async def brain_catalog(self, reviewed_areas=None):
        """Project readback from a private source, never confer transport authority."""
        accepted = {key: status for key, status in (reviewed_areas or {}).items()
                    if status in ('confirmed', 'missing', 'unavailable')}
        return await asyncio.to_thread(self._brain_catalog, accepted)

    def _brain_catalog(self, reviewed_areas):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('BEGIN')
            rows = [(zid, json.loads(raw), rev) for zid, raw, rev in db.execute('''
                SELECT h.zone_id, h.definition, COALESCE(z.revision, 0) FROM habitus_zones h
                LEFT JOIN zones z ON z.zone_id = h.zone_id ORDER BY h.zone_id''')]
            area_counts = Counter(area for _, zone, _ in rows if zone['enabled'] for area in zone['area_ids'])
            zones = []
            for zid, zone, rev in rows:
                events = self.read(db, zid).get(KEY, []) if zone['enabled'] else []
                signals = [parse_replay(item['scope']) for item in events
                           if item['scope']['zone_revision'] == rev
                           and item['scope']['zone_id'] == zid and item['scope']['area_id'] in zone['area_ids']
                           and (item['scope']['mode'] == 'simulation' or area_counts[item['scope']['area_id']] == 1)]
                zones.append(dict(zone_id=zid, name=zone['name'], enabled=zone['enabled'], revision=rev,
                    areas=[dict(area_id=area, binding='ambiguous' if area_counts[area] > 1 else
                                reviewed_areas.get((zid, area, rev), 'unverified'))
                           for area in zone['area_ids']],
                    signals=sorted(signals, key=lambda x: (x['timestamp'], x['signal'], x['mode']))))
            return zones

    async def replace_brain_replay(self, scope, rows):
        """Internal reviewed import; a trace entry is an explicit event-to-run link, not a time join."""
        owned = json.dumps(dict(scope=parse_replay(scope), rows=validate_replay_rows(scope, rows)))
        await asyncio.to_thread(self._replace_brain_replay, owned)

    async def replace_brain_native_capture(self, scope, rows):
        """Only the internal, authority-checked native capture sink may call this."""
        scope, rows = parse_replay(scope), validate_replay_rows(scope, rows)
        if (scope['mode'] != 'recording' or [row['kind'] for row in rows] not in
                (['sensor', 'trace'], ['sensor', 'trace', 'device']) or rows[1]['source'] != 'ha-native:trace'
                or (len(rows)==3 and rows[2]['source'] != 'ha-native:device')):
            raise ValueError('Native capture requires separate signal and trace records')
        return await asyncio.to_thread(self._replace_brain_replay,
                                       json.dumps(dict(scope=scope, rows=rows, native_capture=True)))

    async def brain_native_trace(self, scope, original):
        def read():
            with closing(sqlite3.connect(self.path)) as db:
                db.execute('BEGIN')
                if self._brain_scope(db, scope) != 'supported':
                    return None
                for item in self.read(db, scope['zone_id']).get(KEY, []):
                    if item.get('native_capture') is True and item['scope'] == scope and item['rows'] == original:
                        return next(row for row in original if row['kind'] == 'trace')
            return None
        return await asyncio.to_thread(read)

    @staticmethod
    def _brain_scope(db, scope):
        record = db.execute('''SELECT h.definition, COALESCE(z.revision, 0) FROM habitus_zones h
            LEFT JOIN zones z ON z.zone_id = h.zone_id WHERE h.zone_id = ?''', (scope['zone_id'],)).fetchone()
        if record is None:
            return 'unknown_scope'
        zone = json.loads(record[0])
        if not zone['enabled'] or scope['area_id'] not in zone['area_ids']:
            return 'unknown_scope'
        if scope['zone_revision'] != record[1]:
            return 'stale_zone'
        if scope.get('mode') != 'simulation':
            owners = sum(scope['area_id'] in other['area_ids'] for (raw,) in db.execute(
                'SELECT definition FROM habitus_zones WHERE zone_id != ?', (scope['zone_id'],))
                if (other := json.loads(raw))['enabled'])
            if owners:
                return 'ambiguous_scope'
        return 'supported'

    async def brain_scope_status(self, scope):
        def status():
            with closing(sqlite3.connect(self.path)) as db:
                db.execute('BEGIN')
                return self._brain_scope(db, scope)
        return await asyncio.to_thread(status)

    def _replace_brain_replay(self, owned):
        event = json.loads(owned)
        scope = event['scope']
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if self._brain_scope(db, scope) != 'supported':
                raise InvalidSelection('Wiedergabe liegt nicht in einer aktiven Zonenrevision.')
            config = self.read(db, scope['zone_id'])
            keys = ('area_id', 'zone_revision', 'signal', 'timestamp', 'mode')
            events = [item for item in config.get(KEY, []) if item['scope']['zone_revision'] == scope['zone_revision']]
            same_scope = lambda item: all(item['scope'][k] == scope[k] for k in keys)
            if event.get('native_capture') and any(same_scope(item) for item in events):
                return  # Do not replace manual review or overwrite a same-second event.
            events = [item for item in events if not same_scope(item)]
            if len(events) >= 64:
                native = [i for i, item in enumerate(events) if item.get('native_capture') is True]
                if not event.get('native_capture') or not native:
                    raise InvalidSelection('Zu viele Wiedergabeereignisse in dieser Zone.')
                del events[min(native, key=lambda i: events[i]['scope']['timestamp'])]
            config[KEY] = [*events, event]
            db.execute('INSERT INTO zone_context VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET config=excluded.config',
                       (scope['zone_id'], json.dumps(config)))
            return True

    async def brain_replay_lookup(self, scope):
        return await asyncio.to_thread(self._brain_replay_lookup, scope)

    def _brain_replay_lookup(self, scope):
        with closing(sqlite3.connect(self.path)) as db:
            db.execute('BEGIN')
            status = self._brain_scope(db, scope)
            if status != 'supported':
                return status, []
            events = self.read(db, scope['zone_id']).get(KEY, [])
            for event in events:
                saved = event['scope']
                if all(saved.get(k) == scope[k] for k in FIELDS - {'rule_revision'}):
                    if saved.get('rule_revision') != scope['rule_revision']:
                        return 'stale_rule', []
                    return 'supported', validate_replay_rows(scope, event['rows'])
        return 'no_evidence', []


def replay_reply(scope, status, rows, model=None, focus=None, *, trace_status=None):
    rows = [dict(row, evidence_level=KINDS[row['kind']]) for row in rows]
    kinds = {row['kind'] for row in rows}
    if status != 'supported':
        lines = [{
            'unknown_scope': 'Zone oder Teilraum nicht freigegeben.',
            'ambiguous_scope': 'Teilraum ist mehreren aktiven Habituszonen zugeordnet; keine Aufzeichnung ausgegeben.',
            'stale_zone': 'Zonenrevision ist veraltet. Bitte neu auswählen.',
            'stale_rule': 'Regelrevision ist veraltet. Bitte neu auswählen.',
            'no_evidence': 'Keine Quelle für genau diesen Wiedergabekontext.',
        }[status]]
    else:
        ordered = sorted(rows, key=lambda row: row['kind'] != focus)
        lines = [f"{row['evidence_level']} · {row['timestamp']} · [{row['source']}] {row['text']}" for row in ordered]
        if 'trace' not in kinds:
            outcome = {
                'denied': 'Für diesen Impuls ist kein eindeutiger Trace-Leseweg freigegeben.',
                'identity_mismatch': 'Die Regelidentität entspricht nicht der geprüften Bindung.',
                'stale_rule': 'Die geprüfte Regelrevision stimmt nicht mehr mit der Quelle überein.',
                'incomplete_trace': 'Der Trace belegt den geprüften Zweig nicht vollständig.',
                'trace_missing': 'Der erwartete Trace ist nicht abrufbar.',
                'source_denied': 'Die lokale Regel-/Trace-Quelle verweigert den Zugriff.',
                'unavailable': 'Der Trace oder die Regelquelle ist nicht verfügbar.',
            }.get(trace_status or '')
            if outcome is None:
                outcome = ('Diese Simulation enthält keine Regelspur.' if scope['mode'] == 'simulation'
                           else 'Für diesen Zeitpunkt liegt hier kein geprüfter Trace vor.')
            lines.extend((outcome, 'Ob die Regel lief, bleibt offen.'))
        lines.append('Physische Gerätewirkung nicht belegt.')
    return {'mode': 'local', 'model': model, 'answer': '\n'.join([MODES[scope['mode']], *lines]),
            'brain': {**scope, 'status': status, 'synapse': 'trace_confirmed' if 'trace' in kinds else 'static',
                      'trace_status': trace_status, 'evidence': rows,
                      'decision_graph': project_decision_graph(scope, rows if status == 'supported' else [])}}
