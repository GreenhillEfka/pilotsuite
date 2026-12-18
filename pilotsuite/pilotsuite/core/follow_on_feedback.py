"""Private approval-free feedback on one exact advisory evidence revision."""
from contextlib import closing
import sqlite3

INITIAL = {'decision': 'unset', 'revision': 0}
DECISIONS = ('accepted', 'rejected', 'later', 'unset')
LIMIT = 4096


def _get(db, key):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='follow_on_feedback'").fetchone():
        return dict(INITIAL)
    row = db.execute('SELECT decision, revision FROM follow_on_feedback WHERE candidate=?', (key,)).fetchone()
    return dict(decision=row[0], revision=row[1]) if row else dict(INITIAL)


def read_feedback(path, key):
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=3)) as db:
        return _get(db, key)


def save_feedback(path, key, decision, revision):
    """Atomic compare-and-set. Undo retains a tombstone to reject stale tabs."""
    with closing(sqlite3.connect(path, timeout=3)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS follow_on_feedback '
                   '(candidate TEXT PRIMARY KEY, decision TEXT NOT NULL, revision INTEGER NOT NULL)')
        current = _get(db, key)
        if current['revision'] != revision:
            return None
        if current['decision'] == decision:
            return current
        if not revision and db.execute('SELECT count(*) FROM follow_on_feedback').fetchone()[0] >= LIMIT:
            raise OSError('Feedback store capacity reached')
        db.execute('INSERT INTO follow_on_feedback VALUES (?,?,?) '
                   'ON CONFLICT(candidate) DO UPDATE SET decision=excluded.decision, revision=excluded.revision',
                   (key, decision, revision + 1))
        return dict(decision=decision, revision=revision + 1)
