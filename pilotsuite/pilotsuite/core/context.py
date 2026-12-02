"""Roles, opt-in bounded activity evidence and independent feedback in one DB."""
from __future__ import annotations
import asyncio
import hashlib
import json
import math
import sqlite3
import time
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime, UTC
from .learning_views import (temporal_settings, time_bucket, coverage_report,
                             context_report, sanitize_context_record,
                             sanitize_history_import, ENTITY_ID, IMPORT_ID,
                             _valid_timestamp)
from .attribution import ALLOWED_ORIGINS
from .selections import InvalidSelection, SelectionConflict
from .history import retrospective

ROLE_KINDS = {'temperature': {'temperature'}, 'humidity': {'humidity'},
              'illuminance': {'illuminance'}, 'daylight_binary': {'daylight_binary'}, 'light': {'light'},
              'presence': {'motion', 'occupancy', 'presence', 'input_boolean'}, 'climate': {'climate'}, 'media': {'media_player'}, 'atmosphere': {'input_select'}, 'reference_temperature': {'temperature'}}
RETENTION = 14 * 86400
MAX_EVIDENCE = 5000
ACTIVITY_RULE_ID = 'activity-v1'
MIN_EVENTS = 5
MIN_DAYS = 3

DEFAULT_DETECTOR = {'min_events': MIN_EVENTS, 'min_days': MIN_DAYS}
COVERAGE_STATES = {'ready', 'disconnected', 'no_source', 'partial_source', 'paused'}
FEEDBACK_DECISIONS = {'accepted', 'rejected', 'later'}


def validate_detector(value):
    if (not isinstance(value, dict) or not set(DEFAULT_DETECTOR) <= set(value)
            or set(value) - (set(DEFAULT_DETECTOR) | {'timezone', 'day_mode'})):
        raise InvalidSelection('Detector requires min_events and min_days; unknown fields rejected')
    temporal_settings(value)
    if type(value['min_events']) is not int or not 5 <= value['min_events'] <= 100:
        raise InvalidSelection('min_events must be an integer between 5 and 100')
    if type(value['min_days']) is not int or not 3 <= value['min_days'] <= 14:
        raise InvalidSelection('min_days must be an integer between 3 and 14')
    result = dict(value)
    if result.get('timezone') == 'UTC': result.pop('timezone')
    if result.get('day_mode') == 'all': result.pop('day_mode')
    return result


from .organization_store import OrganizationContextMixin


from .shadow_store import ShadowContextMixin


from .zone_presence_store import ZonePresenceContextMixin
from .chat_archive import ChatArchiveMixin
from .brain_replay import BrainReplayMixin


class ContextStore(OrganizationContextMixin, ShadowContextMixin, ZonePresenceContextMixin, ChatArchiveMixin, BrainReplayMixin):
    def __init__(self, selections):
        self.selections = selections
        self.path = selections.path

    @staticmethod
    def read(db, zone_id):
        row = db.execute('SELECT config FROM zone_context WHERE zone_id=?', (zone_id,)).fetchone()
        value = json.loads(row[0]) if row else {'roles': {}, 'learning': False, 'consented_at': None}
        value.setdefault('detector', dict(DEFAULT_DETECTOR))
        value.setdefault('context_learning', False)
        value.setdefault('context_consented_at', None)
        return value

    async def maintain(self):
        await asyncio.to_thread(self._maintain)

    def _maintain(self):
        with closing(sqlite3.connect(self.path)) as db, db:
            self.prune(db, time.time())

    async def get(self, zone_id):
        return await asyncio.to_thread(self._get, zone_id)

    def _get(self, zone_id):
        with closing(sqlite3.connect(self.path)) as db:
            return self.read(db, zone_id)

    async def configure(self, zone_id, revision, roles, learning, *, reset=False, now=None, detector=None, context_learning=None):
        if type(revision) is not int or revision < 0 or type(learning) is not bool or type(reset) is not bool:
            raise InvalidSelection('invalid context flags or revision')
        if not isinstance(roles, dict) or not set(roles) <= set(ROLE_KINDS) or any(not isinstance(v, list) or len(v)>20 or any(not isinstance(e, str) or not e or len(e)>255 for e in v) for v in roles.values()):
            raise InvalidSelection('invalid role mapping')
        if context_learning is not None and type(context_learning) is not bool:
            raise InvalidSelection('context_learning must be boolean')
        if context_learning and not learning:
            raise InvalidSelection('Context learning requires activity learning consent')
        if detector is not None: validate_detector(detector)
        roles = {k: sorted(set(v)) for k,v in roles.items()}
        if set(roles.get('temperature', [])) & set(roles.get('reference_temperature', [])):
            raise InvalidSelection('Main and reference temperature must be different sensors')
        if learning and not roles.get('presence'):
            raise InvalidSelection('Select a relevant presence or motion source before consenting')
        return await asyncio.to_thread(self._configure, zone_id, revision, roles, learning, reset, time.time() if now is None else now, detector, context_learning)

    def _configure(self, zone_id, revision, roles, learning, reset, now, detector, context_learning):
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute('SELECT 1 FROM habitus_zones WHERE zone_id=?', (zone_id,)).fetchone():
                raise InvalidSelection('unknown zone')
            if self.selections._read(db, zone_id)['revision'] != revision:
                raise SelectionConflict('Zone changed; reload before saving roles or consent')
            old = self.read(db, zone_id)
            source_changed = old['roles'].get('presence') != roles.get('presence')
            if reset or source_changed:
                db.execute('DELETE FROM activity_evidence WHERE zone_id=?', (zone_id,))
                db.execute('DELETE FROM history_provenance WHERE zone_id=?', (zone_id,))
                db.execute('DELETE FROM history_imports WHERE zone_id=?', (zone_id,))
                db.execute('DELETE FROM pattern_feedback WHERE zone_id=?', (zone_id,))
            context_enabled = (old['context_learning'] if context_learning is None else context_learning) and learning and not reset
            context_changed = any(old['roles'].get(k) != roles.get(k) for k in ('light', 'illuminance'))
            if reset or source_changed:
                db.execute('DELETE FROM coverage_checks WHERE zone_id=?', (zone_id,))
            if reset or source_changed or context_changed:
                db.execute('DELETE FROM activity_context WHERE zone_id=?', (zone_id,))
            value = {**old, 'context_learning': context_enabled,
                     'context_consented_at': (now if context_enabled and (not old['context_learning'] or source_changed or context_changed) else old['context_consented_at']) if not reset else None,
                     'roles': roles, 'detector': validate_detector({**old['detector'], **detector}) if detector is not None else old['detector'], 'learning': learning and not reset,
                     'consented_at': now if learning and (source_changed or not old['learning']) and not reset else old['consented_at']}
            if reset: value['consented_at'] = None
            # Presence runtime state is operational evidence, never a user role.
            # A changed source basis or reset cannot inherit its deadline/generation.
            if reset or source_changed:
                value.pop('presence_lifecycle', None)
            db.execute('INSERT INTO zone_context VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET config=excluded.config', (zone_id, json.dumps(value)))
            db.execute('INSERT INTO zones VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET revision=excluded.revision', (zone_id, revision+1))
            # Do not retain deleted learning evidence or individual identities in the journal.
            db.execute('INSERT INTO selection_journal(zone_id, revision, changes) VALUES (?,?,?)', (zone_id, revision+1, json.dumps({'$context': {'roles': roles, 'learning': value['learning'], 'reset': reset, 'detector': value['detector'], 'context_learning': value['context_learning']}})))
            self.selections.prune_journal(db)
            return value

    async def stop_learning(self, zone_id, revision):
        """Stop collection without changing roles or running global retention."""
        return await asyncio.to_thread(self._stop_learning, zone_id, revision)

    def _stop_learning(self, zone_id, revision):
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute('SELECT 1 FROM habitus_zones WHERE zone_id=?', (zone_id,)).fetchone():
                raise SelectionConflict('Zone changed; reload before stopping learning')
            if self.selections._read(db, zone_id)['revision'] != revision:
                raise SelectionConflict('Zone changed; reload before stopping learning')
            config = self.read(db, zone_id)
            if not (config['learning'] or config['context_learning']):
                return False
            config.update(learning=False, context_learning=False)
            db.execute('UPDATE zone_context SET config=? WHERE zone_id=?', (json.dumps(config), zone_id))
            db.execute('INSERT INTO zones VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET revision=excluded.revision',
                       (zone_id, revision+1))
            change = {'$context': {'roles': config['roles'], 'learning': False, 'reset': False,
                                   'detector': config['detector'], 'context_learning': False}}
            db.execute('INSERT INTO selection_journal(zone_id, revision, changes) VALUES (?,?,?)',
                       (zone_id, revision+1, json.dumps(change)))
            # Normal journal retention still applies on its existing paths, not
            # here: a stop cannot drop the oldest entry from a different zone.
            return True

    async def presence_checkpoint(self, zone_id):
        return await asyncio.to_thread(self._presence_checkpoint, zone_id)

    def _presence_checkpoint(self, zone_id):
        from .presence_kernel import checkpoint_dict, validate_checkpoint
        with closing(sqlite3.connect(self.path)) as db:
            return checkpoint_dict(validate_checkpoint(self.read(db, zone_id).get('presence_lifecycle')))

    async def save_presence_checkpoint(self, zone_id, revision, checkpoint):
        return await asyncio.to_thread(self._save_presence_checkpoint, zone_id, revision, checkpoint)

    def _save_presence_checkpoint(self, zone_id, revision, checkpoint):
        """Persist only bounded kernel state, without advancing the user revision."""
        from .presence_kernel import checkpoint_dict, validate_checkpoint
        value = checkpoint_dict(validate_checkpoint(checkpoint))
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if not db.execute('SELECT 1 FROM habitus_zones WHERE zone_id=?', (zone_id,)).fetchone():
                raise InvalidSelection('unknown zone')
            if self.selections._read(db, zone_id)['revision'] != revision:
                raise SelectionConflict('Zone changed before presence state persistence')
            config = self.read(db, zone_id)
            config['presence_lifecycle'] = value
            db.execute('INSERT INTO zone_context VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET config=excluded.config',
                       (zone_id, json.dumps(config)))
        return value

    @staticmethod
    def prune(db, now):
        db.execute('DELETE FROM activity_evidence WHERE occurred < ?', (now-RETENTION,))
        db.execute('DELETE FROM activity_evidence WHERE rowid NOT IN (SELECT rowid FROM activity_evidence ORDER BY occurred DESC LIMIT ?)', (MAX_EVIDENCE,))
        db.execute('DELETE FROM history_provenance WHERE NOT EXISTS (SELECT 1 FROM activity_evidence e WHERE e.zone_id=history_provenance.zone_id AND e.entity_id=history_provenance.entity_id AND e.occurred=history_provenance.occurred)')
        db.execute('DELETE FROM history_imports WHERE created < ?', (now-RETENTION,))
        db.execute('DELETE FROM history_imports WHERE rowid NOT IN (SELECT rowid FROM history_imports ORDER BY created DESC LIMIT 200)')
        db.execute('DELETE FROM activity_context WHERE occurred < ? OR NOT EXISTS (SELECT 1 FROM activity_evidence e WHERE e.zone_id=activity_context.zone_id AND e.occurred=activity_context.occurred)', (now-RETENTION,))
        db.execute('DELETE FROM coverage_checks WHERE slot < ?', (now-RETENTION,))
        db.execute('DELETE FROM coverage_checks WHERE rowid NOT IN (SELECT rowid FROM coverage_checks ORDER BY slot DESC LIMIT 50000)')
        db.execute('DELETE FROM pattern_feedback WHERE rowid NOT IN (SELECT rowid FROM pattern_feedback ORDER BY updated DESC LIMIT 2000)')

    async def record(self, zone_id, entity_id, occurred, origin, *, now=None, context=None):
        return await asyncio.to_thread(self._record, zone_id, entity_id, occurred, origin, time.time() if now is None else now, context)

    def _record(self, zone_id, entity_id, occurred, origin, now, context):
        if (type(occurred) not in (int, float) or not math.isfinite(occurred)
                or type(now) not in (int, float) or not math.isfinite(now)):
            return False
        context_payload = None
        if context is not None:
            try:
                context_payload = json.dumps(context, allow_nan=False)
            except (TypeError, ValueError):
                # Keep a valid activation without attaching malformed context.
                context_payload = None
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE'); self.prune(db, now)
            cfg = self.read(db, zone_id)
            if not cfg['learning'] or entity_id not in cfg['roles'].get('presence', []) or occurred < (cfg['consented_at'] or now) or not now-120 <= occurred <= now+5:
                return False
            definition = db.execute('SELECT definition FROM habitus_zones WHERE zone_id=?', (zone_id,)).fetchone()
            if not definition or not json.loads(definition[0])['enabled'] or self.selections._read(db, zone_id)['decisions'].get(entity_id) != 'relevant':
                return False
            last = db.execute('SELECT MAX(occurred) FROM activity_evidence WHERE zone_id=?', (zone_id,)).fetchone()[0]
            if last is not None and occurred-last < 300: return False
            origin = origin if origin in ALLOWED_ORIGINS else 'unknown'
            db.execute('INSERT OR IGNORE INTO activity_evidence VALUES (?,?,?,?)', (zone_id, entity_id, occurred, origin))
            if cfg['context_learning'] and context_payload is not None and occurred >= (cfg['context_consented_at'] or now):
                db.execute('INSERT OR REPLACE INTO activity_context VALUES (?,?,?)', (zone_id, occurred, context_payload))
            self.prune(db, now)
            return True

    async def checkpoint(self, zone_id, state, *, now=None):
        if state not in ('ready', 'disconnected', 'no_source', 'partial_source', 'paused'):
            raise InvalidSelection('invalid collection checkpoint')
        await asyncio.to_thread(self._checkpoint, zone_id, state, time.time() if now is None else now)

    def _checkpoint(self, zone_id, state, now):
        with closing(sqlite3.connect(self.path)) as db, db:
            if not self.read(db, zone_id)['learning']: return
            db.execute('INSERT OR IGNORE INTO coverage_checks VALUES (?,?,?)', (zone_id, int(now//300)*300, state))
            self.prune(db, now)

    async def report(self, zone_id, *, now=None, read_only=False):
        return await asyncio.to_thread(self._report, zone_id, time.time() if now is None else now, read_only)

    def _report(self, zone_id, now, read_only=False):
        if read_only:
            # One SQLite snapshot; the browser read cannot perform retention upkeep.
            with closing(sqlite3.connect(self.path.resolve().as_uri() + '?mode=ro', uri=True)) as db:
                db.execute('BEGIN')
                return self._report_in_transaction(db, zone_id, now, prune=False)
        with closing(sqlite3.connect(self.path)) as db, db:
            return self._report_in_transaction(db, zone_id, now)

    def _report_in_transaction(self, db, zone_id, now, *, prune=True):
        """Build the canonical projection using the caller's transaction."""
        if prune:
            self.prune(db, now)

        def retained_rows(columns, table, clock, order='', *, limit, expire=True):
            # Use only internal literals. The subselect mirrors the global retention
            # cap without deleting data, before the zone-scoped report is assembled.
            query, args = f'SELECT {columns} FROM {table} WHERE zone_id=?', (zone_id,)
            if not prune:
                recent = f'SELECT rowid FROM {table}'
                if expire:
                    recent += f' WHERE NOT ({clock} < ?)'
                    args += (now - RETENTION,)
                query += f' AND rowid IN ({recent} ORDER BY {clock} DESC LIMIT ?)'
                args += (limit,)
            return db.execute(query + order, args)

        cfg = self.read(db, zone_id)
        excluded, normalized = Counter(), Counter()
        rows = []
        for entity, occurred, origin in retained_rows('entity_id, occurred, origin', 'activity_evidence', 'occurred',
                                                 ' ORDER BY occurred', limit=MAX_EVIDENCE):
            if (not isinstance(entity, str) or not ENTITY_ID.fullmatch(entity)
                    or not _valid_timestamp(occurred)
                    or not now-RETENTION <= occurred <= now+5):
                excluded['activity_evidence'] += 1
                continue
            if origin not in ALLOWED_ORIGINS:
                origin = 'unknown'
                normalized['activity_evidence'] += 1
            rows.append((entity, occurred, origin))
        row_keys = {(entity, occurred) for entity, occurred, _ in rows}

        history_imports, valid_imports = [], {}
        for import_id, created, payload in retained_rows('id, created, payload', 'history_imports', 'created',
                                                     ' ORDER BY created DESC', limit=200):
            try:
                decoded = json.loads(payload)
            except (TypeError, ValueError):
                decoded = None
            receipt = sanitize_history_import(
                decoded, row_id=import_id, created=created, now=now,
                retention=RETENTION, limit=MAX_EVIDENCE)
            if receipt is None:
                excluded['history_imports'] += 1
                continue
            history_imports.append(receipt)
            valid_imports[import_id] = receipt

        historical = set()
        retained_by_import = Counter()
        for entity, occurred, import_id in db.execute(
                'SELECT entity_id,occurred,import_id FROM history_provenance '
                'WHERE zone_id=? ORDER BY occurred,entity_id,import_id',
                (zone_id,)):
            receipt = valid_imports.get(import_id)
            if ((entity, occurred) not in row_keys or receipt is None
                    or not isinstance(import_id, str) or not IMPORT_ID.fullmatch(import_id)
                    or entity not in receipt['sources']
                    or not receipt['start'] < occurred < receipt['end']
                    or retained_by_import[import_id] >= receipt['accepted']):
                excluded['history_provenance'] += 1
                continue
            historical.add((entity, occurred))
            retained_by_import[import_id] += 1
        for index, receipt in enumerate(history_imports):
            retained = retained_by_import[receipt['id']]
            if retained != receipt['retained_from_import']:
                normalized['history_imports'] += 1
                history_imports[index] = {**receipt, 'retained_from_import': retained}
        historical_times = {t for _,t in historical}
        feedback = {}
        for pattern_id, decision, updated in retained_rows('pattern_id,decision,updated', 'pattern_feedback', 'updated',
                                                       limit=2000, expire=False):
            if (not isinstance(pattern_id, str) or len(pattern_id) != 24
                    or any(char not in '0123456789abcdef' for char in pattern_id)
                    or decision not in FEEDBACK_DECISIONS or not _valid_timestamp(updated)
                    or updated > now+5):
                excluded['pattern_feedback'] += 1
                continue
            feedback[pattern_id] = decision
        detector = cfg['detector']
        local_zone, day_mode = temporal_settings(detector)
        context_records = []
        evidence_times = {occurred for _, occurred, _ in rows}
        for occurred, payload in db.execute(
                'SELECT occurred,payload FROM activity_context WHERE zone_id=? ORDER BY occurred',
                (zone_id,)):
            if not _valid_timestamp(occurred) or occurred not in evidence_times:
                excluded['activity_context'] += 1
                continue
            try:
                decoded = json.loads(payload)
            except (TypeError, ValueError):
                decoded = {}
                normalized['activity_context'] += 1
            if not isinstance(decoded, dict):
                decoded = {}
                normalized['activity_context'] += 1
            context_records.append((occurred, sanitize_context_record(decoded)))
        coverage_rows = []
        for slot, state in retained_rows('slot,state', 'coverage_checks', 'slot', ' ORDER BY slot', limit=50000):
            if (type(slot) is not int or slot % 300 or not _valid_timestamp(slot)
                    or not now-RETENTION <= slot <= now or state not in COVERAGE_STATES):
                excluded['coverage_checks'] += 1
                continue
            coverage_rows.append((slot, state))
        buckets = defaultdict(list)
        for entity, occurred, origin in rows:
            if entity in cfg['roles'].get('presence', []):
                key, _ = time_bucket(occurred, detector)
                buckets[key].append((occurred, origin))
        min_events, min_days = detector['min_events'], detector['min_days']
        patterns, windows = [], []
        for (day_group, bucket), events in sorted(buckets.items()):
            days = sorted({time_bucket(t, detector)[1] for t,_ in events})
            windows.append({'day_group': day_group, 'timezone': local_zone.key, 'start_hour': bucket*2, 'end_hour': bucket*2+2,
                            'events': len(events), 'days': len(days),
                            'missing_events': max(0, min_events-len(events)),
                            'missing_days': max(0, min_days-len(days))})
            if len(events) < min_events or len(days) < min_days: continue
            identity = f'activity-v1:{zone_id}:{cfg["roles"].get("presence")}:{bucket}'
            if day_group != 'all': identity += ':' + day_group
            if detector != DEFAULT_DETECTOR:
                identity += ':' + json.dumps(detector, sort_keys=True)
            pid = hashlib.sha256(identity.encode()).hexdigest()[:24]
            origins = dict(Counter(origin for _,origin in events))
            patterns.append({'id': pid, 'title': f'Wiederkehrende Aktivierungen {bucket*2:02d}–{bucket*2+2:02d} Uhr {local_zone.key} ({day_group})',
                             'algorithm': ACTIVITY_RULE_ID, 'parameters': dict(detector),
                             'sources': cfg['roles'].get('presence', []),
                             'statistics': {'historical_activation_count': sum(t in historical_times for t,_ in events), 'activation_count': len(events), 'distinct_day_count': len(days),
                                            'days_local': days, 'timezone': local_zone.key, 'day_group': day_group,
                                            'days_utc': sorted({datetime.fromtimestamp(t, UTC).date().isoformat() for t,_ in events}), 'observed_zone_activations': len(rows),
                                            'origins': origins, 'window_local': {'start_hour': bucket*2, 'end_hour': bucket*2+2},
                                            'window_utc': {'start_hour': bucket*2, 'end_hour': bucket*2+2} if local_zone.key == 'UTC' else None},
                             'confidence': None, 'confidence_basis': 'not_estimated',
                             'rule_strength': {'rule_id': ACTIVITY_RULE_ID, 'threshold_met': True,
                                               'event_ratio': round(len(events)/min_events, 3),
                                               'day_ratio': round(len(days)/min_days, 3),
                                               'minimum_events': min_events, 'minimum_days': min_days},
                             'risk': 'read_only', 'preference': feedback.get(pid),
                             # Deprecated alpha aliases; remove only with an
                             # announced API-version transition.
                             'events': len(events), 'days': days, 'observed_total': len(rows),
                             'origins': origins, 'feedback': feedback.get(pid),
                             'proposal': 'Prüfen, ob dieses Zeitfenster eine relevante Routine beschreibt. Keine Automation wird erstellt.'})
        return {'config': cfg, 'event_count': len(rows), 'retention_days': 14, 'limit': MAX_EVIDENCE,
                'reobservation': {
                    **retrospective([(t,e) for e,t,_ in rows if e in cfg['roles'].get('presence', [])],
                                    detector, now-RETENTION, now),
                    'basis': 'retained_activations_fixed_retention_window_not_continuous_coverage'},
                'progress': {'required_events': min_events, 'required_days': min_days,
                             'window_hours': 2, 'windows': windows,
                             'first_evidence_at': datetime.fromtimestamp(rows[0][1], UTC).isoformat() if rows else None,
                             'last_evidence_at': datetime.fromtimestamp(rows[-1][1], UTC).isoformat() if rows else None,
                             'observed_days': len({time_bucket(row[1], detector)[1] for row in rows}),
                             'observed_days_utc': len({datetime.fromtimestamp(row[1], UTC).date() for row in rows})},
                'coverage': coverage_report(coverage_rows),
                'coverage_samples': [{'slot': slot, 'state': state} for slot,state in coverage_rows],
                'context_windows': context_report(context_records, detector),
                'context_evidence': [{'occurred': datetime.fromtimestamp(t, UTC).isoformat(),
                                      'context': data} for t, data in context_records],
                'history_imports': history_imports,
                'historical_event_count': len(historical),
                'time_basis': local_zone.key, 'day_mode': day_mode, 'patterns': patterns, 'evidence': [{'source': e, 'occurred': datetime.fromtimestamp(t, UTC).isoformat(), 'origin': o, 'recording_source': 'ha_history' if (e,t) in historical else 'live'} for e,t,o in rows],
                'retained_integrity': {
                    'status': 'degraded' if sum(excluded.values()) + sum(normalized.values()) else 'ok',
                    'excluded_rows': {key: excluded[key] for key in
                                      ('activity_evidence', 'history_provenance',
                                       'history_imports', 'pattern_feedback',
                                       'coverage_checks', 'activity_context')},
                    'normalized_rows': {key: normalized[key] for key in
                                        ('activity_evidence', 'history_imports',
                                         'activity_context')},
                    'basis': 'invalid_or_unreadable_retained_rows_are_not_evidence'},
                'limitations': 'Nur beobachtete Aktivierungen, keine Anwesenheitsdauer oder Wahrscheinlichkeit. Ausfälle und inaktive Lernzeiten sind unbeobachtet; Herkunft ist kein Beweis menschlicher Bedienung.'}

    async def feedback(self, zone_id, pattern_id, decision):
        if decision not in FEEDBACK_DECISIONS:
            raise InvalidSelection('invalid feedback')
        await asyncio.to_thread(self._feedback, zone_id, pattern_id, decision)

    def _feedback(self, zone_id, pattern_id, decision):
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            # Serialize reset/configuration/retention with validation and save.
            db.execute('BEGIN IMMEDIATE')
            now = time.time()
            report = self._report_in_transaction(db, zone_id, now)
            if pattern_id not in {p['id'] for p in report['patterns']}:
                raise InvalidSelection('Pattern expired or unknown; reload')
            db.execute('INSERT INTO pattern_feedback VALUES (?,?,?,?) ON CONFLICT(zone_id,pattern_id) DO UPDATE SET decision=excluded.decision, updated=excluded.updated', (zone_id, pattern_id, decision, now))
            self.prune(db, now)

    async def import_history(self, zone_id, revision, roles, events, start, end, *, now=None):
        return await asyncio.to_thread(self._import_history, zone_id, revision, roles,
                                       events, start, end, time.time() if now is None else now)

    def _import_history(self, zone_id, revision, roles, events, start, end, now):
        import uuid
        from bisect import bisect_left, insort
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            cfg = self.read(db, zone_id)
            selected = self.selections._read(db, zone_id)
            definition = db.execute('SELECT definition FROM habitus_zones WHERE zone_id=?', (zone_id,)).fetchone()
            if selected['revision'] != revision:
                raise SelectionConflict('Zone changed during history retrieval; reload and review again')
            if not definition or not json.loads(definition[0])['enabled'] or not cfg['learning']:
                raise InvalidSelection('Enable zone and activity learning before importing history')
            if roles.get('presence') != cfg['roles'].get('presence') or not roles.get('presence'):
                raise InvalidSelection('History requires the complete confirmed presence group')
            if any(selected['decisions'].get(e) != 'relevant' for e in roles['presence']):
                raise InvalidSelection('All history sources must still be relevant')
            if not now-RETENTION-60 <= start < end <= now or end-start > RETENTION:
                raise InvalidSelection('Historical learning is bounded to the last 14 days')
            self.prune(db, now)
            stamps = sorted(t for (t,) in db.execute('SELECT occurred FROM activity_evidence WHERE zone_id=?', (zone_id,)))
            import_id, accepted = uuid.uuid4().hex, 0
            for occurred, entity in sorted(events):
                if entity not in roles['presence'] or not max(start,now-RETENTION) < occurred < end: continue
                i = bisect_left(stamps, occurred)
                if (i and occurred-stamps[i-1] < 300) or (i<len(stamps) and stamps[i]-occurred < 300): continue
                db.execute('INSERT INTO activity_evidence VALUES (?,?,?,?)', (zone_id,entity,occurred,'unknown'))
                db.execute('INSERT INTO history_provenance VALUES (?,?,?,?)', (zone_id,entity,occurred,import_id))
                insort(stamps,occurred); accepted += 1
            receipt = {'id':import_id, 'authorized_at':now, 'start':start, 'end':end,
                       'sources':roles['presence'], 'accepted':accepted,
                       'basis':'current_sources_applied_retrospectively', 'context_imported':False}
            db.execute('INSERT INTO history_imports VALUES (?,?,?,?)', (import_id,zone_id,now,json.dumps(receipt)))
            db.execute('INSERT INTO zones VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET revision=excluded.revision', (zone_id, revision+1))
            self.prune(db, now)
            receipt['retained_from_import'] = db.execute('SELECT COUNT(*) FROM history_provenance WHERE import_id=?', (import_id,)).fetchone()[0]
            db.execute('UPDATE history_imports SET payload=? WHERE id=?', (json.dumps(receipt),import_id))
            return receipt
