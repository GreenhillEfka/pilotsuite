"""Local draft of one explicitly selected passive comparison; never an action plan."""
import json
import re
import sqlite3
from contextlib import closing

from .selections import InvalidSelection, SelectionConflict, SelectionStore


def parse_request(value, *, withdrawing):
    keys = {'draft_revision'} if withdrawing else {'draft_revision', 'zone_revision', 'case_pin'}
    if not isinstance(value, dict) or set(value) != keys:
        raise InvalidSelection('Ungültige Auswahl für den Beobachtungsentwurf.')
    for field in keys - {'case_pin'}:
        if type(value[field]) is not int or not 0 <= value[field] < 2**53 - 1:
            raise InvalidSelection('Ungültige Revision.')
    if not withdrawing and (not isinstance(value['case_pin'], str) or not re.fullmatch('[0-9a-f]{64}', value['case_pin'])):
        raise InvalidSelection('Ungültiger Fallbezug.')
    return value


def _view(zone, zone_revision, revision, draft):
    return {'schema': 'pilotsuite-observation-draft-v1', 'zone_id': zone,
            'zone_revision': zone_revision, 'revision': revision, 'draft': draft,
            'execution': {'allowed': False, 'actions': []}}


def read_or_change(path, zone, payload=None, comparison=None):
    """Persist a bounded result only; no raw rows, free text, or authority grants."""
    with closing(sqlite3.connect(path, timeout=10)) as db, db:
        db.execute('BEGIN' if payload is None else 'BEGIN IMMEDIATE')
        current = SelectionStore._read(db, zone)['revision']
        row = db.execute('SELECT revision, draft FROM observation_drafts WHERE zone_id=?', (zone,)).fetchone()
        revision, draft = (row[0], json.loads(row[1])) if row else (0, None)
        if payload is None:
            return _view(zone, current, revision, draft)
        if payload['draft_revision'] != revision:
            raise SelectionConflict('Entwurf geändert. Zonenstand neu lesen.')
        if comparison is not None:
            if payload['zone_revision'] != current or draft is not None:
                raise SelectionConflict('Zonenstand geändert oder anderer Entwurf gespeichert. Zonenstand neu lesen.')
            draft = {k: comparison[k] for k in ('selected_at', 'status', 'expected', 'reported', 'draft_pin')}
            draft.update(zone_revision=current, source='synthetic_passive_comparison')
        elif draft is None:
            raise SelectionConflict('Kein gespeicherter Entwurf zum Zurücknehmen.')
        else:
            draft = None
        revision += 1
        db.execute('INSERT INTO observation_drafts VALUES (?, ?, ?) ON CONFLICT(zone_id) '
                   'DO UPDATE SET revision=excluded.revision, draft=excluded.draft',
                   (zone, revision, json.dumps(draft, sort_keys=True)))
        return _view(zone, current, revision, draft)
