"""Reviewed archive excerpts, separate from operational and Recorder evidence."""
import asyncio
import json
import re
import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path
from typing import TYPE_CHECKING

from .selections import InvalidSelection, SelectionConflict, SelectionStore

KEY = 'house_chat_archive_v1'
LABELS = {'history': 'Historischer Bericht', 'rule': 'Dokumentierte Regel',
          'observation': 'Beobachtung laut Archiv', 'gap': 'Nicht belegt'}


def iso_date(value):
    try:
        return isinstance(value, str) and date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def bounded(value, limit):
    return isinstance(value, str) and 0 < len(value) <= limit and value == value.strip() and value.isprintable()


def words(text):
    return re.findall(r'[^\W_]+', text.casefold())


def validate_rows(rows):
    if not isinstance(rows, list) or len(rows) > 12:
        raise InvalidSelection('Expected up to 12 reviewed archive entries')
    snapshots = set()
    for row in rows:
        if (not isinstance(row, dict) or set(row) != {'topic', 'keywords', 'area_id', 'kind', 'text', 'date', 'source'}
                or not bounded(row['area_id'], 128) or not bounded(row['topic'], 80)
                or not bounded(row['kind'], 20) or row['kind'] not in LABELS
                or not bounded(row['text'], 500) or not iso_date(row['date'])):
            raise InvalidSelection('Invalid archive entry')
        keywords = row['keywords']
        if (not isinstance(keywords, list) or not 1 <= len(keywords) <= 12
                or any(not bounded(word, 48) or words(word) != [word] for word in keywords)
                or len(keywords) != len(set(keywords))):
            raise InvalidSelection('Expected distinct normalized single-word keywords')
        source = row['source']
        if (not isinstance(source, dict) or set(source) != {'note', 'line', 'ordinals', 'snapshot'}
                or not isinstance(source['note'], str) or not re.fullmatch(r'[a-z][a-z0-9_-]{0,39}\.md', source['note'])
                or type(source['line']) is not int or not 1 <= source['line'] <= 10000
                or not isinstance(source['ordinals'], list) or not 1 <= len(source['ordinals']) <= 12
                or any(type(o) is not int or o <= 0 for o in source['ordinals'])
                or not iso_date(source['snapshot']) or row['date'] > source['snapshot']):
            raise InvalidSelection('Invalid archive citation or date')
        snapshots.add(source['snapshot'])
    if len(snapshots) > 1:
        raise InvalidSelection('An import must use one archive snapshot')


def parse_scope(scope):
    if (not isinstance(scope, dict) or set(scope) != {'zone_id', 'area_id', 'as_of'}
            or not bounded(scope['zone_id'], 128) or not bounded(scope['area_id'], 128)
            or not iso_date(scope['as_of'])):
        raise ValueError('Zone, Teilraum und Archivstand sind erforderlich.')
    return scope['zone_id'], scope['area_id'], scope['as_of']


class ChatArchiveMixin:
    if TYPE_CHECKING:
        path: Path
        selections: SelectionStore

        @staticmethod
        def read(db, zone_id) -> dict: ...

    async def replace_chat_archive(self, zone_id, revision, rows):
        """Offline import only; no HTTP write route."""
        if not bounded(zone_id, 128) or type(revision) is not int or revision < 0:
            raise InvalidSelection('Invalid zone or revision')
        validate_rows(rows)
        # Own the validated payload before handing it to a worker thread.
        await asyncio.to_thread(self._replace_chat_archive, zone_id, revision, json.dumps(rows))

    def _replace_chat_archive(self, zone_id, revision, payload):
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT definition FROM habitus_zones WHERE zone_id=?', (zone_id,)).fetchone()
            if row is None:
                raise InvalidSelection('Unknown archive zone')
            definition = json.loads(row[0])
            if not definition['enabled'] or not all(r['area_id'] in definition['area_ids'] for r in json.loads(payload)):
                raise InvalidSelection('Archive entry is outside the enabled zone')
            if self.selections._read(db, zone_id)['revision'] != revision:
                raise SelectionConflict('Zone changed; review the archive mapping again')
            config = self.read(db, zone_id)
            config[KEY] = {'zone_revision': revision, 'rows': json.loads(payload)}
            db.execute('INSERT INTO zone_context VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET config=excluded.config',
                       (zone_id, json.dumps(config)))

    @staticmethod
    def _archive_rows(definition, revision, config):
        if not definition['enabled']:
            return []
        archive = json.loads(config).get(KEY, {})
        if archive.get('zone_revision') != revision:
            return []
        rows = archive['rows']
        validate_rows(rows)
        return rows

    async def chat_archive_scopes(self):
        return await asyncio.to_thread(self._chat_archive_scopes)

    def _chat_archive_scopes(self):
        with closing(sqlite3.connect(self.path)) as db:
            scopes = []
            for zone, definition, revision, config in db.execute('''
                SELECT h.zone_id,h.definition,COALESCE(z.revision,0),c.config FROM zone_context c
                JOIN habitus_zones h ON h.zone_id=c.zone_id LEFT JOIN zones z ON z.zone_id=h.zone_id
                ORDER BY h.zone_id'''):
                definition = json.loads(definition)
                rows = self._archive_rows(definition, revision, config)
                for area, snapshot in sorted({(r['area_id'], r['source']['snapshot']) for r in rows}):
                    if area in definition['area_ids']:
                        scopes.append(dict(zone_id=zone, zone_name=definition['name'], area_id=area, as_of=snapshot))
            return scopes

    async def chat_archive_lookup(self, scope, question):
        status, rows, _ = await self.chat_archive_snapshot(scope, question)
        return status, rows

    async def chat_archive_snapshot(self, scope, question):
        """Return the scoped verdict, selected rows and their zone revision from one read."""
        return await asyncio.to_thread(self._chat_archive_snapshot, scope, question)

    def _chat_archive_snapshot(self, scope, question):
        zone, area, snapshot = scope
        with closing(sqlite3.connect(self.path)) as db:
            # Check membership before accessing the document and keep the same
            # SQLite read snapshot for identity, revision and archive payload.
            db.execute('BEGIN')
            entry = db.execute('''SELECT h.definition,COALESCE(z.revision,0)
                FROM habitus_zones h LEFT JOIN zones z ON z.zone_id=h.zone_id WHERE h.zone_id=?''', (zone,)).fetchone()
            if entry is None:
                return 'unknown_scope', [], None
            definition = json.loads(entry[0])
            if not definition['enabled'] or area not in definition['area_ids']:
                return 'unknown_scope', [], None
            config = db.execute('SELECT config FROM zone_context WHERE zone_id=?', (zone,)).fetchone()
        revision = entry[1]
        rows = self._archive_rows(definition, revision, config[0]) if config else []
        rows = [r for r in rows if r['area_id'] == area and r['source']['snapshot'] == snapshot]
        terms = set(words(question))
        topics = {r['topic'] for r in rows if terms.intersection(r['keywords'])}
        if not topics:
            # The reviewed corpus is bounded to 12 rows. Rank only inside the
            # authorized area and snapshot, not over unrelated house notes.
            # An auxiliary like "wird" alone cannot link a question to a note.
            generic = {'eine', 'einen', 'einer', 'gibt', 'keine', 'nicht', 'oder', 'wann',
                       'warum', 'welche', 'wird', 'wurde', 'synthetische', 'synthetischer'}
            terms = {word for word in terms if len(word) >= 4 and word not in generic}
            scores = {}
            for row in rows:
                score = len(terms.intersection(words(row['text'])))
                scores[row['topic']] = max(score, scores.get(row['topic'], 0))
            best = max(scores.values(), default=0)
            topics = {topic for topic, score in scores.items() if best and score == best}
        if len(topics) != 1:
            return 'no_evidence', [], revision
        return 'supported', [r for r in rows if r['topic'] in topics], revision


def render_archive(status, rows, snapshot, focus):
    limit = f'Archivstand {snapshot}. Keine Live-Aussage.'
    if status != 'supported':
        return ('Zone oder Teilraum unbekannt.' if status == 'unknown_scope' else
                'Kein eindeutiger Beleg für diese Frage im gewählten Teilraum und Archivstand.') + ' ' + limit
    order = [focus, *[kind for kind in LABELS if kind != focus]]
    sections = []
    for kind in order:
        for index, item in enumerate(rows, 1):
            if item['kind'] == kind:
                sections.append(f"{LABELS[kind]} ({item['date']}) [{index}]: {item['text']}")
    if not any(item['kind'] in {'observation', 'gap'} for item in rows):
        sections.append('Beobachtete Wirkung: im gewählten Archivbeleg nicht nachgewiesen.')
    return '\n'.join([limit, *sections])
