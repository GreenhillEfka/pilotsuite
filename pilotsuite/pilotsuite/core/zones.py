"""Logical Habitus zones share the selection database and its revision clock."""
from __future__ import annotations

import asyncio
import json
import re
import sqlite3
import uuid
from contextlib import closing
from threading import Event
from .selections import InvalidSelection, SelectionConflict, SelectionStore


class ZoneStore:
    def __init__(self, selections: SelectionStore):
        self.selections = selections

    async def bootstrap(self, area_ids):
        await asyncio.to_thread(self._bootstrap, area_ids)

    def _bootstrap(self, area_ids):
        with closing(sqlite3.connect(self.selections.path)) as db, db:
            # Existing zones need no write lock; keep the durable marker as truth.
            if db.execute("SELECT 1 FROM zone_meta WHERE key='bootstrapped'").fetchone():
                return
            db.execute('BEGIN IMMEDIATE')
            # Another first reader may have initialized while we acquired the lock.
            if db.execute("SELECT 1 FROM zone_meta WHERE key='bootstrapped'").fetchone():
                return
            for area_id in area_ids:
                definition = dict(name=area_id, area_ids=[area_id], extra_entity_ids=[], enabled=True, profile='cellar')
                # Preserve existing area-keyed decisions, revision and selection mode.
                db.execute('INSERT OR IGNORE INTO habitus_zones VALUES (?, ?)', (area_id, json.dumps(definition)))
            db.execute("INSERT INTO zone_meta VALUES ('bootstrapped', '1')")

    async def list(self):
        return await asyncio.to_thread(self._list)

    def _list(self):
        with closing(sqlite3.connect(self.selections.path)) as db:
            return [dict(zone_id=row[0], revision=row[2] or 0, **json.loads(row[1])) for row in db.execute(
                'SELECT h.zone_id, h.definition, z.revision FROM habitus_zones h LEFT JOIN zones z ON h.zone_id=z.zone_id ORDER BY h.zone_id')]

    @staticmethod
    def validate(definition):
        if not isinstance(definition, dict) or set(definition) != {'name', 'area_ids', 'extra_entity_ids', 'enabled', 'profile'}:
            raise InvalidSelection('definition requires name, area_ids, extra_entity_ids, enabled, profile')
        name = definition['name']
        if not isinstance(name, str) or not name.strip() or len(name) > 80:
            raise InvalidSelection('name must contain 1 to 80 characters')
        if type(definition['enabled']) is not bool or definition['profile'] not in ('observe', 'cellar'):
            raise InvalidSelection('invalid enabled flag or profile')
        for key, maximum in [('area_ids', 100), ('extra_entity_ids', 500)]:
            values = definition[key]
            if not isinstance(values, list) or len(values) > maximum or any(not isinstance(v, str) or not v or len(v) > 255 for v in values):
                raise InvalidSelection(f'invalid {key}')
        return {**definition, 'name': name.strip(), 'area_ids': sorted(set(definition['area_ids'])),
                'extra_entity_ids': sorted(set(definition['extra_entity_ids']))}

    async def save(self, definition, zone_id=None, revision=None, *, setup=None, relevant=None):
        definition = self.validate(definition)
        if zone_id is not None and (type(revision) is not int or revision < 0):
            raise InvalidSelection('revision must be a nonnegative integer')
        from .organization_store import durable
        return await durable(self._save, definition, zone_id, revision, setup, relevant)


    async def set_direct_relevance(self, zone_id, revision, label_id, entity_id, nonce, digest, decision, *,
                                   anchor, confirm=False, current):
        """One admitted local choice, never HA authority. The caller must own the write request.

        current is a thread-safe local cancellation/deadline witness, not a way
        to assert the current HA Registry or role from a worker thread.
        """
        store, path = self.selections, self.selections.path
        store._zone(zone_id)
        if (type(revision) is not int or not 1 <= revision <= 5000 or not store._motion_label_id(label_id)
                or type(entity_id) is not str or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,192}', entity_id)
                or type(nonce) is not str or not re.fullmatch(r'[a-f0-9]{32}', nonce)
                or type(digest) is not str or not re.fullmatch(r'[a-f0-9]{64}', digest)
                or store._direct_relevance_hypotheses(anchor, ((entity_id, digest),), nonce) is None
                or type(decision) is not str or decision not in ('relevant', 'ignored')
                or type(confirm) is not bool or confirm and decision != 'relevant' or not callable(current)):
            raise InvalidSelection('Direkte Relevanzentscheidung nicht bestätigt')
        cancelled = Event()

        def admitted():
            try:
                return not cancelled.is_set() and self.selections is store and store.path == path and current() is True
            except Exception:
                return False

        if not admitted():
            raise SelectionConflict('Aktueller Relevanzauftrag nicht mehr bestätigt')
        location = path.absolute().as_uri() + '?mode=rw'
        choice = (label_id, anchor, entity_id, nonce, digest, decision, confirm, location, admitted)
        # Match the existing durable writer: let an already dispatched worker
        # settle, but pass observed cancellation to its pre-commit gate.
        work = asyncio.create_task(asyncio.to_thread(self._save, None, zone_id, revision, None, None, choice))
        try:
            return await asyncio.shield(work)
        except asyncio.CancelledError:
            cancelled.set()
            try:
                await work
            except Exception:
                pass
            raise

    def _save(self, definition, zone_id, revision, setup=None, relevant=None, direct_choice=None):
        from .context import ContextStore
        from .zone_structure import KEY, saved_structure_conflicts
        if direct_choice is None:
            location, connect_options = self.selections.path, {}
        else:
            # Never open a mutable replacement store or even the captured
            # original after an already-observed local withdrawal.
            if not direct_choice[-1]():
                raise SelectionConflict('Aktueller Relevanzauftrag nicht mehr bestätigt')
            location, connect_options = direct_choice[-2], {'uri': True}
        with closing(sqlite3.connect(location, timeout=10, **connect_options)) as db, db:
            if direct_choice is not None and not direct_choice[-1]():
                raise SelectionConflict('Aktueller Relevanzauftrag nicht mehr bestätigt')
            db.execute('BEGIN IMMEDIATE')
            previous = None
            if zone_id is None:
                if db.execute('SELECT count(*) FROM habitus_zones').fetchone()[0] >= 100:
                    raise InvalidSelection('at most 100 zones are supported')
                zone_id = 'hz_' + uuid.uuid4().hex
                revision = 0
                # New zones always require explicit selection; no automatic newcomers.
                db.execute('INSERT INTO selection_modes VALUES (?, 1)', (zone_id,))
            else:
                row = db.execute('SELECT definition FROM habitus_zones WHERE zone_id=?', (zone_id,)).fetchone()
                if not row:
                    raise InvalidSelection('unknown Habitus zone')
                try:
                    previous = json.loads(row[0])
                except (ValueError, TypeError, UnicodeError, RecursionError):
                    if direct_choice is not None:
                        raise SelectionConflict('Gespeicherte Relevanzzuordnung nicht bestätigt') from None
                    raise
                if self.selections._read(db, zone_id)['revision'] != revision:
                    raise SelectionConflict('Zone or selection changed; reload before saving')
                if direct_choice is not None:
                    return self._direct_relevance_tx(db, zone_id, revision, previous, direct_choice)
                if previous == definition and setup is None:
                    return dict(zone_id=zone_id, revision=revision, **definition)
            journal = {'$definition': {'before': previous, 'after': definition}}
            if setup is not None:
                # Same SQLite transaction as the definition and relevance decisions.
                # No helper, runtime mode, legacy learning field or HA registry write.
                cfg = ContextStore.read(db, zone_id)
                before = cfg.get(KEY)
                others = ((other_id, json.loads(raw).get(KEY, {})) for other_id, raw in db.execute(
                    'SELECT zone_id,config FROM zone_context WHERE zone_id!=?', (zone_id,)))
                issue = next(saved_structure_conflicts(setup, before, others), None)
                if issue:
                    raise SelectionConflict(issue[2])
                decisions = self.selections._read(db, zone_id)['decisions']
                if relevant is None:
                    # Structural editing preserves all earlier analysis choices.
                    changes = {eid: 'ignored' for eid in setup['members'] if eid not in decisions}
                else:
                    changes = {eid: 'relevant' if eid in relevant else 'ignored' for eid in setup['members']}
                    changes.update({eid: 'ignored' for eid in (before or {}).get('members', {}) if eid not in setup['members']})
                delta = {eid: value for eid, value in changes.items() if decisions.get(eid, 'unreviewed') != value}
                if previous == definition and before == setup and not delta:
                    return dict(zone_id=zone_id, revision=revision, **definition)
                cfg[KEY] = setup
                db.execute('INSERT OR REPLACE INTO zone_context VALUES (?,?)', (zone_id, json.dumps(cfg)))
                for eid, value in delta.items():
                    db.execute('INSERT OR REPLACE INTO selections VALUES (?,?,?)', (zone_id, eid, value))
                journal['$structure'] = {'before': before, 'after': setup}
                journal['$relevance'] = delta
            db.execute('INSERT INTO habitus_zones VALUES (?, ?) ON CONFLICT(zone_id) DO UPDATE SET definition=excluded.definition', (zone_id, json.dumps(definition)))
            self._record_revision(db, zone_id, revision, journal)
            return dict(zone_id=zone_id, revision=revision + 1, **definition)


    def _record_revision(self, db, zone_id, revision, journal, prune=True):
        db.execute('INSERT INTO zones VALUES (?, ?) ON CONFLICT(zone_id) DO UPDATE SET revision=excluded.revision',
                   (zone_id, revision + 1))
        db.execute('INSERT INTO selection_journal(zone_id, revision, changes) VALUES (?, ?, ?)',
                   (zone_id, revision + 1, json.dumps(journal)))
        if prune:
            self.selections.prune_journal(db)

    def _direct_relevance_tx(self, db, zone_id, revision, previous, choice):
        """Inside the ordinary ZoneStore BEGIN IMMEDIATE; never a separate store."""
        label_id, anchor, entity_id, nonce, digest, decision, confirm, _, admitted = choice
        unavailable = lambda: SelectionConflict('Gespeicherte Relevanzzuordnung nicht bestätigt')
        if not admitted():
            raise unavailable()
        limit = min(5000, self.selections.journal_limit)
        version = db.execute('PRAGMA user_version').fetchone()[0]
        basis = self.selections._direct_relevance_basis(db, label_id, anchor, ((entity_id, digest),), nonce, limit, version)
        if basis is None:
            raise unavailable()
        zid, local_revision, definition, profile, selection, validation, retained, matched = basis
        if (zid, local_revision, definition) != (zone_id, revision, previous) or set(matched) != {entity_id}:
            raise unavailable()
        old = selection['decisions'].get(entity_id, 'unreviewed')
        if validation['choices'].get(entity_id, 'unreviewed') != old or not admitted():
            raise unavailable()

        status = 'saved'
        changes = {}
        if decision == old:
            if retained.get(entity_id) == decision:
                return dict(zone_id=zone_id, revision=revision, decision=decision, status='unchanged')
            if decision == 'ignored' and not confirm:
                return dict(zone_id=zone_id, revision=revision, decision=decision, status='unchanged')
            if entity_id not in validation['plain_relevant']:
                raise unavailable()
            if not confirm:
                return dict(zone_id=zone_id, revision=revision, decision=decision, status='confirmation_required')
            status = 'confirmed'
        else:
            if confirm:
                raise unavailable()
            changes[entity_id] = decision
        # Do not silently evict any surviving journal evidence to write a
        # new choice, nor create a revision outside the complete read bound.
        if (revision >= limit or db.execute('SELECT count(*) FROM selection_journal').fetchone()[0]
                >= self.selections.journal_limit):
            raise unavailable()
        event = {'$definition': {'before': previous, 'after': previous},
                 '$structure': {'before': profile, 'after': profile}, '$relevance': changes}
        if status == 'confirmed':
            event['$relevance_confirmation'] = {'entity_id': entity_id, 'decision': 'relevant'}
        if not admitted():
            raise unavailable()
        if changes:
            db.execute('INSERT OR REPLACE INTO selections VALUES (?,?,?)', (zone_id, entity_id, decision))
        self._record_revision(db, zone_id, revision, event, False)
        # Nothing beyond this exact choice changed. Last local gate before
        # commit dispatch; an observed loss rolls back the whole transaction.
        # A later cancellation is uncertain to the caller, never an undo.
        if not admitted():
            raise unavailable()
        db.commit()
        return dict(zone_id=zone_id, revision=revision + 1, decision=decision, status=status)

    async def bind_created_label(self, zone_id, revision, plan_id):
        from .organization_store import durable
        return await durable(self._bind_created_label, zone_id, revision, plan_id)

    def _bind_created_label(self, zone_id, revision, plan_id):
        from .context import ContextStore
        from .organization_store import PREFIX
        from .zone_structure import KEY
        with closing(sqlite3.connect(self.selections.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT value FROM zone_meta WHERE key=?', (PREFIX + plan_id,)).fetchone()
            plan = json.loads(row[0]) if row else {}
            if plan.get('zone_id') != zone_id or plan.get('kind') != 'structure_labels' or plan.get('state') != 'verified':
                raise SelectionConflict('Labelanlage noch nicht vollständig bestätigt')
            if plan.get('binding'):
                return plan
            if self.selections._read(db, zone_id)['revision'] != revision:
                raise SelectionConflict('Zone vor der Labelbindung geändert')
            op = plan['operations'][0]
            created = op.get('receipt', {}).get('label')
            cfg = ContextStore.read(db, zone_id)
            profile = cfg.get(KEY) or {}
            if (op.get('effect') != 'create_zone_label' or not created or profile.get('label_id') is not None or
                    created['name'] != profile.get('label_name')):
                raise SelectionConflict('Labelanlage passt nicht mehr zur geplanten Zone')
            for other_id, raw in db.execute('SELECT zone_id,config FROM zone_context'):
                if other_id != zone_id and json.loads(raw).get(KEY, {}).get('label_id') == created['label_id']:
                    raise SelectionConflict('Label inzwischen mit anderer Zone verbunden')
            profile['label_id'] = created['label_id']
            profile.pop('label_name', None)
            db.execute('INSERT OR REPLACE INTO zone_context VALUES (?,?)', (zone_id, json.dumps(cfg)))
            db.execute('INSERT OR REPLACE INTO zones VALUES (?,?)', (zone_id, revision + 1))
            db.execute('INSERT INTO selection_journal(zone_id,revision,changes) VALUES (?,?,?)',
                       (zone_id, revision + 1, json.dumps({'$zone_label_created': {'plan_id':plan_id, 'label_id':created['label_id']}})))
            self.selections.prune_journal(db)
            plan['binding'] = {'label_id':created['label_id'], 'revision':revision + 1}
            db.execute('UPDATE zone_meta SET value=? WHERE key=?', (json.dumps(plan), PREFIX + plan_id))
            return plan
