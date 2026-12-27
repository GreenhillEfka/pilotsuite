"""PilotSuite-owned selection preferences; never writes Home Assistant data."""

from __future__ import annotations

import asyncio
import json
import re
import sqlite3
import uuid
from collections.abc import Callable
from contextlib import closing
from pathlib import Path
from typing import Any


SELECTION_SCHEMA_VERSION = 9


class InvalidSelection(ValueError):
    pass


class SelectionConflict(RuntimeError):
    pass


class SelectionStore:
    """Atomic patch writes with revision checks and an in-transaction journal.

    Missing rows mean unreviewed. Rows survive entity disappearance; no inferred
    rename or delete may transfer an explicit decision to a different entity.
    """

    def __init__(self, data_dir: Path, journal_limit: int = 5000):
        self.path = data_dir / "selections.sqlite3"
        self.journal_limit = max(1, journal_limit)

    def prune_journal(self, db: sqlite3.Connection) -> None:
        db.execute('DELETE FROM selection_journal WHERE id NOT IN (SELECT id FROM selection_journal ORDER BY id DESC LIMIT ?)', (self.journal_limit,))

    async def initialize(self) -> None:
        await asyncio.to_thread(self._initialize)

    def _initialize(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path)) as db, db:
            version = db.execute("PRAGMA user_version").fetchone()[0]
            if version > SELECTION_SCHEMA_VERSION:
                raise RuntimeError("Selection database schema is newer than this release")
            if version == SELECTION_SCHEMA_VERSION:
                return
            if version:
                backup = self.path.with_name(f"selections.v{version}.{uuid.uuid4().hex}.bak")
                with closing(sqlite3.connect(backup)) as target:
                    db.backup(target)
            elif db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchone():
                raise RuntimeError("Unrecognized selection database; refusing to overwrite")
            db.execute('BEGIN IMMEDIATE')
            if version == 0:
                db.execute('CREATE TABLE zones (zone_id TEXT PRIMARY KEY, revision INTEGER NOT NULL)')
                db.execute("CREATE TABLE selections (zone_id TEXT NOT NULL, entity_id TEXT NOT NULL, decision TEXT NOT NULL CHECK(decision IN ('relevant','ignored','unreviewed')), PRIMARY KEY(zone_id, entity_id))")
                db.execute('CREATE TABLE selection_journal (id INTEGER PRIMARY KEY, zone_id TEXT NOT NULL, revision INTEGER NOT NULL, changes TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)')
            if version <= 1:
                db.execute('CREATE TABLE selection_modes (zone_id TEXT PRIMARY KEY, active INTEGER NOT NULL CHECK(active IN (0,1)))')
            if version <= 2:
                db.execute('CREATE TABLE habitus_zones (zone_id TEXT PRIMARY KEY, definition TEXT NOT NULL)')
                db.execute('CREATE TABLE zone_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
            if version <= 3:
                db.execute('CREATE TABLE zone_context (zone_id TEXT PRIMARY KEY, config TEXT NOT NULL)')
                db.execute('CREATE TABLE activity_evidence (zone_id TEXT NOT NULL, entity_id TEXT NOT NULL, occurred REAL NOT NULL, origin TEXT NOT NULL, PRIMARY KEY(zone_id, entity_id, occurred))')
                db.execute('CREATE TABLE pattern_feedback (zone_id TEXT NOT NULL, pattern_id TEXT NOT NULL, decision TEXT NOT NULL, updated REAL NOT NULL, PRIMARY KEY(zone_id, pattern_id))')
                # Consent is never inferred; old automatic modes no longer bypass decisions.
                db.execute('UPDATE selection_modes SET active=1')
            db.execute('CREATE TABLE IF NOT EXISTS activity_context (zone_id TEXT NOT NULL, occurred REAL NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(zone_id, occurred))')
            db.execute('CREATE TABLE IF NOT EXISTS coverage_checks (zone_id TEXT NOT NULL, slot INTEGER NOT NULL, state TEXT NOT NULL, PRIMARY KEY(zone_id, slot, state))')
            db.execute('CREATE TABLE IF NOT EXISTS history_imports (id TEXT PRIMARY KEY, zone_id TEXT NOT NULL, created REAL NOT NULL, payload TEXT NOT NULL)')
            db.execute('CREATE TABLE IF NOT EXISTS history_provenance (zone_id TEXT NOT NULL, entity_id TEXT NOT NULL, occurred REAL NOT NULL, import_id TEXT NOT NULL, PRIMARY KEY(zone_id, entity_id, occurred))')
            db.execute('CREATE TABLE IF NOT EXISTS routine_drafts (id TEXT PRIMARY KEY, zone_id TEXT NOT NULL, pattern_id TEXT NOT NULL, source_revision INTEGER NOT NULL, revision INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, fields TEXT NOT NULL, UNIQUE(zone_id, pattern_id))')
            db.execute('CREATE TABLE IF NOT EXISTS routine_review_notes (draft_id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision > 0), records TEXT NOT NULL)')
            db.execute('CREATE TABLE IF NOT EXISTS observation_drafts (zone_id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision > 0), draft TEXT NOT NULL)')
            db.execute(f'PRAGMA user_version={SELECTION_SCHEMA_VERSION}')

    @staticmethod
    def _zone(zone_id: str) -> None:
        if not isinstance(zone_id, str) or not zone_id.strip() or len(zone_id) > 128:
            raise InvalidSelection("zone_id must be a non-empty string of at most 128 characters")

    async def get(self, zone_id: str) -> dict[str, Any]:
        self._zone(zone_id)
        return await asyncio.to_thread(self._get, zone_id)

    @staticmethod
    def _read(db: sqlite3.Connection, zone_id: str) -> dict[str, Any]:
        row = db.execute("SELECT revision FROM zones WHERE zone_id=?", (zone_id,)).fetchone()
        records = db.execute("SELECT entity_id, decision FROM selections WHERE zone_id=? ORDER BY entity_id", (zone_id,)).fetchall()
        mode = db.execute("SELECT active FROM selection_modes WHERE zone_id=?", (zone_id,)).fetchone()
        return {"zone_id": zone_id, "revision": row[0] if row else 0,
                "decisions": dict(records), "active": True}

    def _get(self, zone_id: str) -> dict[str, Any]:
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute("BEGIN")
            return self._read(db, zone_id)

    async def provenance_snapshot(self, zone_id: str, revision: int, *, owner: object,
                                  current: Callable[[SelectionStore, str, int], object | None]) -> dict[str, Any] | None:
        """Explicit local input for preview_selection_bindings. Never expose journal rows to clients.

        The caller owns a fresh object() per admitted scope. Its synchronous
        current(store, zone_id, revision) must retire that token on any loss.
        """
        result = await self._provenance(((zone_id, revision),), 1, owner,
                                        lambda store, _: current(store, zone_id, revision))
        return result[zone_id] if result else None

    async def motion_provenance_snapshot(
            self, zones: tuple[tuple[str, int], ...], *, owner: object,
            current: Callable[[SelectionStore, tuple[tuple[str, int], ...]], object | None]
    ) -> dict[str, dict[str, Any]] | None:
        """One explicit read for the exact immutable scope. Require two complete local histories.

        The owner must still check relevant identities and two distinct eligible
        anchors after preview_selection_bindings, before admitting any History read.
        """
        return await self._provenance(zones, 2, owner, current)

    async def _provenance(self, zones, minimum, owner, current):
        if type(owner) is not object or type(zones) is not tuple or not minimum <= len(zones) <= 128:
            return None
        path = self.path
        limit = min(5000, self.journal_limit)

        def admitted():
            try:
                return current(self, zones) is owner and self.path == path
            except Exception:
                return False

        try:
            requested = {}
            for pair in zones:
                if type(pair) is not tuple or len(pair) != 2:
                    return None
                zid, rev = pair
                if type(zid) is not str or zid in requested or type(rev) is not int or rev < 0:
                    return None
                self._zone(zid)
                requested[zid] = rev
            requested = {z: r for z, r in requested.items() if 1 <= r <= limit}
            if len(requested) < minimum or not admitted():
                return None
            result = await asyncio.to_thread(self._provenance_snapshot, path, requested, limit, minimum)
        except (OSError, ValueError, sqlite3.Error):
            return None
        return result if admitted() and result and len(result) >= minimum else None

    def _provenance_snapshot(self, path: Path, requested: dict[str, int], limit: int, minimum: int):
        with closing(sqlite3.connect(path.absolute().as_uri() + '?mode=ro', uri=True)) as db, db:
            db.execute('BEGIN')
            version = db.execute('PRAGMA user_version').fetchone()[0]
            if version != 9 or version != SELECTION_SCHEMA_VERSION:
                return None
            return self._provenance_snapshot_db(db, requested, limit, minimum, version)

    def _provenance_snapshot_db(self, db, requested, limit, minimum, version):
        selections = {}
        for zid, rev in requested.items():
            saved = self._read(db, zid)
            if type(saved['revision']) is int and saved['revision'] == rev and saved['zone_id'] == zid:
                selections[zid] = saved
        if len(selections) < minimum:
            return None
        # Bound the actual combined rows, including duplicates, before LIMIT.
        slots = ','.join('?' for _ in selections)
        groups = {z: [] for z in selections}
        for row in db.execute(
                f'SELECT zone_id, revision, changes FROM selection_journal WHERE zone_id IN ({slots}) '
                f'AND (SELECT count(*) FROM selection_journal WHERE zone_id IN ({slots}))<=? ORDER BY id LIMIT ?',
                (*selections, *selections, limit, limit)):
            groups[row[0]].append(row)
        result = {}
        for zone_id, selection in selections.items():
            revision = selection['revision']
            rows = groups[zone_id]
            if len(rows) != revision or any(
                    z != zone_id or type(r) is not int or r != i or not isinstance(raw, str) or not raw.strip()
                    for i, (z, r, raw) in enumerate(rows, 1)):
                continue
            result[zone_id] = dict(schema_version=version, zone_id=zone_id, revision=revision,
                                   selection=selection, journal=rows)
        return result

    @staticmethod
    def _motion_label_id(value):
        # The actual HA tag is supplied by the owning App; do not normalize a
        # display name or turn this local lookup into Registry authorization.
        try:
            return (type(value) is str and 1 <= len(value.encode('utf-16-le')) // 2 <= 256
                    and value not in ('habitus_zone', '$new_zone_label')
                    and re.search(r'[\s\x00-\x1f\x7f]', value) is None)
        except UnicodeError:
            return False

    async def motion_provenance_by_labels(self, labels: tuple[str, ...], *, owner: object,
                                          current: Callable[[SelectionStore, tuple[str, ...]], object | None]):
        """Internal label/revision bindings and complete local histories, never a grant.

        Return ((zone_id, revision, label_id), ...), snapshots, or None.
        Journal rows stay inside the App; the actual current HA owner must
        independently admit identities and relevant choice before History.
        """
        if (type(labels) is not tuple or not 2 <= len(labels) <= 128
                or not all(self._motion_label_id(label) for label in labels)
                or len(set(labels)) != len(labels)):
            return None
        return await self._motion_label_read(labels, owner, current, self._motion_prepare_db)

    async def motion_provenance_revalidate(
            self, scope: tuple[tuple[str, int, str, tuple[str, ...]], ...], *, owner: object,
            current: Callable[[SelectionStore, tuple[tuple[str, int, str, tuple[str, ...]], ...]], object | None]
    ) -> bool:
        """One local read after the explicit History operation; no journal reread."""
        if type(scope) is not tuple or not 2 <= len(scope) <= 128:
            return False
        zones, labels, entities = set(), set(), set()
        for row in scope:
            if type(row) is not tuple or len(row) != 4:
                return False
            zid, revision, label, relevant = row
            if (type(zid) is not str or not zid.strip() or len(zid) > 128 or zid in zones
                    or type(revision) is not int or not 1 <= revision <= 5000
                    or not self._motion_label_id(label) or label in labels
                    or type(relevant) is not tuple or not 1 <= len(relevant) <= 48):
                return False
            for eid in relevant:
                if (type(eid) is not str or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,192}', eid)
                        or eid in entities):
                    return False
                entities.add(eid)
                if len(entities) > 48:
                    return False
            zones.add(zid)
            labels.add(label)
        return await self._motion_label_read(scope, owner, current, self._motion_revalidate_db) is True

    async def _motion_label_read(self, scope, owner, current, reader):
        if type(owner) is not object:
            return None
        path = self.path
        limit = min(5000, self.journal_limit)

        def admitted():
            try:
                return current(self, scope) is owner and self.path == path
            except Exception:
                return False

        def read():
            with closing(sqlite3.connect(path.absolute().as_uri() + '?mode=ro', uri=True)) as db, db:
                db.execute('BEGIN')
                version = db.execute('PRAGMA user_version').fetchone()[0]
                if version != 9 or version != SELECTION_SCHEMA_VERSION:
                    return None
                return reader(db, scope, limit, version)

        if not admitted():
            return None
        try:
            result = await asyncio.to_thread(read)
        except (OSError, ValueError, UnicodeError, RecursionError, sqlite3.Error):
            return None
        return result if admitted() else None

    def _motion_label_bindings(self, db, labels, limit, *, include_profile=False):
        """Resolve only existing saved structure; count even inactive/orphan competitors."""
        from .zone_structure import KEY, SCHEMA, MAX_MEMBERS
        from .zones import ZoneStore

        def unique(pairs):
            obj = {}
            for key, value in pairs:
                if key in obj:
                    raise ValueError('duplicate local JSON key')
                obj[key] = value
            return obj

        wanted, seen_zones, seen_labels, result = set(labels), set(), set(), {}
        # The same transaction sees all possible saved label claimants, even
        # disabled or orphaned context rows. Never pick the first match.
        # Consume at most one bounded raw definition and config at a time.
        for count, (zid, definition, config, revision, has_definition, has_config) in enumerate(db.execute(
                'WITH ids AS (SELECT zone_id FROM habitus_zones UNION SELECT zone_id FROM zone_context) '
                'SELECT ids.zone_id, CASE WHEN length(CAST(h.definition AS BLOB))<=2097152 THEN h.definition END, '
                'CASE WHEN length(CAST(c.config AS BLOB))<=2097152 THEN c.config END, z.revision, '
                'h.zone_id IS NOT NULL, c.zone_id IS NOT NULL FROM ids '
                'LEFT JOIN habitus_zones h ON h.zone_id=ids.zone_id '
                'LEFT JOIN zone_context c ON c.zone_id=ids.zone_id '
                'LEFT JOIN zones z ON z.zone_id=ids.zone_id ORDER BY ids.zone_id LIMIT 129'), 1):
            if count > 128 or type(zid) is not str or zid in seen_zones:
                return None
            self._zone(zid)
            seen_zones.add(zid)
            if not has_config:
                continue
            if type(config) is not str:
                return None
            saved = json.loads(config, object_pairs_hook=unique)
            if type(saved) is not dict:
                return None
            structure = saved.get(KEY)
            if structure is None:
                continue
            if type(structure) is not dict:
                return None
            label = structure.get('label_id')
            if label is None:
                continue
            if not self._motion_label_id(label):
                return None
            if label not in wanted:
                continue
            if label in seen_labels:
                return None
            seen_labels.add(label)
            # Record ambiguity before checking enabled/revision/schema.
            members = structure.get('members')
            if (not has_definition or structure.get('schema') != SCHEMA or 'label_name' in structure
                    or type(members) is not dict or len(members) > MAX_MEMBERS
                    or type(revision) is not int or not 1 <= revision <= limit):
                continue
            if type(definition) is not str:
                return None
            zone = json.loads(definition, object_pairs_hook=unique)
            if ZoneStore.validate(zone) != zone or zone['enabled'] is not True:
                continue
            result[label] = ((zid, revision, members, zone, structure) if include_profile
                             else (zid, revision, members))
        return result


    @staticmethod
    def _direct_relevance_hypotheses(anchor, candidates, nonce):
        from ..zone_adoption import _motion_candidate_set
        if (type(anchor) is not tuple or len(anchor) != 2 or type(anchor[0]) is not str
                or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}', anchor[0])
                or type(nonce) is not str or not re.fullmatch(r'[a-f0-9]{32}', nonce)
                or type(candidates) is not tuple or not 1 <= len(candidates) <= 48):
            return None
        proposed = _motion_candidate_set((anchor, *candidates), nonce, set(), set())
        if not proposed:
            return None
        proposed.pop(anchor[0])
        return proposed

    async def direct_relevance_inspect(self, label_id, candidates, nonce, *, anchor, owner, current):
        """One selected local read; caller owns the current actor, not these hypotheses."""
        if (not self._motion_label_id(label_id)
                or self._direct_relevance_hypotheses(anchor, candidates, nonce) is None):
            return None
        scope = (label_id, anchor, candidates, nonce)
        retired = False
        path = self.path

        def admitted(store, actual):
            nonlocal retired
            if retired:
                return None
            try:
                if store is self and actual is scope and self.path == path and current(self) is owner:
                    return owner
            except Exception:
                pass
            retired = True
            return None

        def inspect_db(db, exact, limit, version):
            if exact is not scope:
                return None
            basis = self._direct_relevance_basis(db, label_id, anchor, candidates, nonce, limit, version)
            if basis is None:
                return None
            zid, revision, _, _, selection, validation, retained, matched = basis
            choices = {}
            for eid in matched:
                decision = selection['decisions'].get(eid, 'unreviewed')
                status = ('bound' if retained.get(eid) == decision else
                          'confirmation_required' if decision == 'relevant' and eid in validation['plain_relevant'] else
                          'unconfirmed' if decision == 'relevant' else 'ready')
                choices[eid] = dict(decision=decision, status=status)
            return dict(zone_id=zid, revision=revision, label_id=label_id, choices=choices)

        return await self._motion_label_read(scope, owner, admitted, inspect_db)

    def _direct_relevance_basis(self, db, label_id, anchor, candidates, nonce, limit, version):
        """Exact shared read/transaction basis. Never return private history to ingress."""
        from ..zone_adoption import (_motion_candidate_digest, _motion_candidate_identity,
                                     _selection_binding_scope, _replay_selection_bindings)
        if version != 9 or version != SELECTION_SCHEMA_VERSION or not 1 <= len(candidates) <= 48:
            return None
        try:
            proposed = self._direct_relevance_hypotheses(anchor, candidates, nonce)
            matches = self._motion_label_bindings(db, (label_id,), limit, include_profile=True)
            if not proposed or not matches or set(matches) != {label_id}:
                return None
            zid, revision, members, previous, profile = matches[label_id]
            # Count the actual full saved roster once, including non-candidates.
            identities, counts = {}, {}
            for eid, member in members.items():
                identity = member.get('identity') if isinstance(member, dict) else None
                if isinstance(identity, dict) and eid.startswith('binary_sensor.'):
                    platform, uid = identity.get('platform'), identity.get('unique_id')
                    if type(platform) is str and type(uid) is str:
                        key = (platform, uid)
                        counts[key] = counts.get(key, 0) + 1
                    candidate = _motion_candidate_identity((identity.get('entity_id'), platform, uid))
                    if (candidate is not None and set(member) == {'identity', 'roles'}
                            and set(identity) == {'entity_id', 'platform', 'unique_id'}
                            and isinstance(member['roles'], list) and 'Habitus Zone' not in member['roles']
                            and candidate[0] == eid):
                        identities[eid] = candidate
            matched = {}
            for eid, digest in proposed.items():
                candidate = identities.get(eid)
                if candidate is not None and counts[candidate[1:]] == 1 and _motion_candidate_digest(candidate, nonce) == digest:
                    matched[eid] = members[eid]['identity']
            if not matched:
                return None
            snapshots = self._provenance_snapshot_db(db, {zid: revision}, limit, 1, version)
            if not snapshots or set(snapshots) != {zid}:
                return None
            snapshot = snapshots[zid]
            selection, journal = snapshot['selection'], snapshot['journal']
            if not _selection_binding_scope(selection, journal, schema_version=version, zone_id=zid,
                                             revision=revision, label_id=label_id):
                return None
            validation = {}
            bound = _replay_selection_bindings(
                selection, journal, zone_id=zid, label_id=label_id,
                matches_identity=lambda eid, saved: eid in matched and saved == matched[eid],
                validation=validation)
            if (validation.get('valid') is not True or validation.get('definition') != previous
                    or validation.get('profile') != profile
                    or any(selection['decisions'].get(eid, 'unreviewed') != value
                           for eid, value in validation['choices'].items())
                    or any(value not in ('unreviewed', 'ignored', 'relevant')
                           or value != 'unreviewed' and validation['choices'].get(eid) != value
                           for eid, value in selection['decisions'].items())):
                return None
            # The root is a separate current owner comparison hypothesis,
            # never a member choice or learning input. Exactly one prior
            # saved Habitus Zone identity must match, even among hidden or
            # unselected saved siblings. Missing legacy anchors stay neutral.
            anchor_id, anchor_digest = anchor
            roots = [eid for eid, row in members.items() if 'Habitus Zone' in row['roles']]
            if roots != [anchor_id] or selection['decisions'].get(anchor_id) == 'relevant':
                return None
            root = members[anchor_id]['identity']
            root_identity = _motion_candidate_identity((root.get('entity_id'), root.get('platform'), root.get('unique_id')))
            if (root_identity is None or root_identity[0] != anchor_id or counts[root_identity[1:]] != 1
                    or _motion_candidate_digest(root_identity, nonce) != anchor_digest):
                return None
            return zid, revision, previous, profile, selection, validation, bound['retained'], matched
        except (ValueError, TypeError, KeyError, UnicodeError, RecursionError):
            return None

    def _motion_prepare_db(self, db, labels, limit, version):
        matches = self._motion_label_bindings(db, labels, limit)
        if not matches or len(matches) < 2:
            return None
        requested = {zid: revision for zid, revision, _ in matches.values()}
        snapshots = self._provenance_snapshot_db(db, requested, limit, 2, version)
        if not snapshots or len(snapshots) < 2:
            return None
        bindings = tuple((matches[label][0], matches[label][1], label)
                         for label in labels if label in matches and matches[label][0] in snapshots)
        return bindings, snapshots

    def _motion_revalidate_db(self, db, scope, limit, version):
        matches = self._motion_label_bindings(db, tuple(row[2] for row in scope), limit)
        if not matches or len(matches) != len(scope):
            return False
        expected, conditions, params = set(), [], []
        for zid, revision, label, relevant in scope:
            actual_zid, actual_revision, members = matches[label]
            if (actual_zid, actual_revision) != (zid, revision):
                return False
            for eid in relevant:
                member = members.get(eid)
                if type(member) is not dict or type(member.get('identity')) is not dict:
                    return False
                identity, roles = member['identity'], member.get('roles')
                if (identity.get('entity_id') != eid or type(identity.get('platform')) is not str
                        or not identity['platform'].strip() or type(identity.get('unique_id')) is not str
                        or not identity['unique_id'].strip() or type(roles) is not list
                        or any(type(role) is not str for role in roles) or 'Habitus Zone' in roles):
                    return False
                expected.add((zid, eid, 'relevant'))
            slots = ','.join('?' for _ in relevant)
            conditions.append(f'(zone_id=? AND entity_id IN ({slots}))')
            params.extend((zid, *relevant))
        records = db.execute('SELECT zone_id, entity_id, decision FROM selections WHERE ' +
                             ' OR '.join(conditions), params).fetchall()
        return len(records) == len(expected) and set(records) == expected


    async def patch(self, zone_id: str, revision: int, changes: Any, active: bool | None = None) -> dict[str, Any]:
        self._zone(zone_id)
        if type(revision) is not int or revision < 0:
            raise InvalidSelection("revision must be a nonnegative integer")
        if active is False:
            raise InvalidSelection("Only confirmed entities may be evaluated")
        if active is not None and type(active) is not bool:
            raise InvalidSelection("active must be a boolean")
        if not isinstance(changes, dict) or len(changes) > 500 or (not changes and active is None):
            raise InvalidSelection("changes must contain 1 to 500 decisions, or an explicit activation change")
        for entity_id, decision in changes.items():
            if not isinstance(entity_id, str) or len(entity_id) > 255 or not re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+", entity_id):
                raise InvalidSelection("invalid entity_id")
            if not isinstance(decision, str) or decision not in {"relevant", "ignored", "unreviewed"}:
                raise InvalidSelection("decision must be relevant, ignored or unreviewed")
        return await asyncio.to_thread(self._patch, zone_id, revision, dict(changes), active)

    def _patch(self, zone_id: str, revision: int, changes: dict[str, str], active: bool | None) -> dict[str, Any]:
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            previous = self._read(db, zone_id)
            if previous["revision"] != revision:
                raise SelectionConflict("Selection changed in another session; reload before saving")
            delta = {key: value for key, value in changes.items()
                     if previous["decisions"].get(key, "unreviewed") != value}
            mode_changed = active is not None and active != previous["active"]
            if not delta and not mode_changed:
                return previous
            db.execute("INSERT INTO zones VALUES (?, ?) ON CONFLICT(zone_id) DO UPDATE SET revision=excluded.revision", (zone_id, revision + 1))
            for entity_id, decision in delta.items():
                db.execute("INSERT INTO selections VALUES (?, ?, ?) ON CONFLICT(zone_id, entity_id) DO UPDATE SET decision=excluded.decision", (zone_id, entity_id, decision))
            journal = {key: {"before": previous["decisions"].get(key, "unreviewed"), "after": value} for key, value in delta.items()}
            if mode_changed:
                db.execute("INSERT INTO selection_modes VALUES (?, ?) ON CONFLICT(zone_id) DO UPDATE SET active=excluded.active", (zone_id, int(active)))
                journal["$active"] = {"before": previous["active"], "after": active}
            db.execute("INSERT INTO selection_journal(zone_id, revision, changes) VALUES (?, ?, ?)", (zone_id, revision + 1, json.dumps(journal, sort_keys=True)))
            self.prune_journal(db)
            return self._read(db, zone_id)
