"""Private approval-free feedback on one exact advisory evidence revision."""
from contextlib import closing
from dataclasses import dataclass
from hashlib import sha256
import json
import re
import sqlite3

INITIAL = {'decision': 'unset', 'revision': 0}
DECISIONS = ('accepted', 'rejected', 'later', 'unset')
LIMIT = 4096


def _get(db, key, *, strict_direct=False):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='follow_on_feedback'").fetchone():
        return dict(INITIAL)
    row = db.execute('SELECT decision, revision FROM follow_on_feedback WHERE candidate=?', (key,)).fetchone()
    # Revision zero is only the implicit absent initial state. The dormant
    # direct path must not reinterpret a malformed retained row as absence.
    if strict_direct and row is not None and (
            type(row[1]) is not int or not 1 <= row[1] < 2**53
            or type(row[0]) is not str or row[0] not in DECISIONS):
        from .selections import SelectionConflict
        raise SelectionConflict('Current direct advisory not confirmed')
    return dict(decision=row[0], revision=row[1]) if row else dict(INITIAL)


def read_feedback(path, key):
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=3)) as db:
        return _get(db, key)


def _feedback_cas(db, key, decision, revision, *, strict_direct=False):
    """Existing CAS inside the caller's write reservation; no commit here."""
    if not db.in_transaction:
        raise RuntimeError('Feedback transaction required')
    db.execute('CREATE TABLE IF NOT EXISTS follow_on_feedback '
               '(candidate TEXT PRIMARY KEY, decision TEXT NOT NULL, revision INTEGER NOT NULL)')
    current = _get(db, key, strict_direct=strict_direct)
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


def save_feedback(path, key, decision, revision):
    """Atomic compare-and-set. Undo retains a tombstone to reject stale tabs."""
    with closing(sqlite3.connect(path, timeout=3)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        return _feedback_cas(db, key, decision, revision)


# Dormant internal contract. No route, transport, collector or data capture
# calls it. The eventual owner must prove the actual current selected
# at-read receipt independently before constructing this local scope.
@dataclass(frozen=True, slots=True)
class _DirectMotionAdvisoryScope:
    zone_id: str
    zone_revision: int
    label_id: str
    anchor: tuple
    candidates: tuple
    nonce: str
    window_start_us: int
    window_end_us: int
    source_counts: tuple
    episodes: int
    gaps: bool

    def _stamp(self):
        return (self.zone_id, self.zone_revision, self.label_id, self.anchor,
                self.candidates, self.nonce, self.window_start_us,
                self.window_end_us, self.source_counts, self.episodes, self.gaps)


def _direct_motion_advisory_feedback(db, store, scope, *, actor, owner, current,
                                     decision=None, revision=None):
    """Private decision for an already qualified at-read motion advisory.

    The caller owns the exact existing store connection and BEGIN/BEGIN
    IMMEDIATE transaction, and the actual actor/selected receipt custody.
    A token is not an HA grant or evidence validator. No physical I/O,
    supplied feedback key, new evidence, new schema or commit here.
    A lost current witness after a write raises; caller must roll back.
    """
    from .selections import InvalidSelection, SelectionConflict, SelectionStore

    invalid = lambda: InvalidSelection('Invalid direct advisory scope')
    unavailable = lambda: SelectionConflict('Current direct advisory not confirmed')
    if not db.in_transaction:
        raise RuntimeError('Feedback transaction required')
    if (type(store) is not SelectionStore or type(scope) is not _DirectMotionAdvisoryScope
            or type(actor) is not str or not re.fullmatch(r'[0-9a-f]{32}', actor)
            or type(owner) is not object or not callable(current)):
        raise invalid()
    if (type(scope.zone_id) is not str or not scope.zone_id.strip() or len(scope.zone_id) > 128
            or re.search(r'[\x00-\x1f\x7f\uD800-\uDFFF]', scope.zone_id)
            or type(scope.zone_revision) is not int or not 1 <= scope.zone_revision <= 5000
            or not store._motion_label_id(scope.label_id)
            or type(scope.window_start_us) is not int or type(scope.window_end_us) is not int
            or not 0 <= scope.window_start_us < scope.window_end_us <= 2**53 - 1
            or scope.window_end_us - scope.window_start_us != 21600000000
            or scope.window_start_us % 1000 or scope.window_end_us % 1000
            or type(scope.source_counts) is not tuple or not 1 <= len(scope.source_counts) <= 48
            or type(scope.episodes) is not int or not 2 <= scope.episodes <= 72
            or type(scope.gaps) is not bool):
        raise invalid()
    proposed = store._direct_relevance_hypotheses(scope.anchor, scope.candidates, scope.nonce)
    if proposed is None:
        raise invalid()
    counts = {}
    for pair in scope.source_counts:
        if (type(pair) is not tuple or len(pair) != 2 or type(pair[0]) is not str
                or pair[0] in counts or type(pair[1]) is not int or not 0 <= pair[1] <= 1500):
            raise invalid()
        counts[pair[0]] = pair[1]
    if set(counts) != set(proposed) or not scope.episodes <= sum(counts.values()) <= 5000:
        raise invalid()
    if (decision is None and revision is not None or decision is not None and
            (type(decision) is not str or decision not in DECISIONS
             or type(revision) is not int or not 0 <= revision < 2**53 - 1)):
        raise invalid()

    stamp, path = scope._stamp(), store.path
    retired = False

    def require_current():
        nonlocal retired
        if not retired:
            try:
                if (db.in_transaction and scope._stamp() == stamp and store.path == path
                        and current(store, scope, actor) is owner
                        and db.in_transaction and scope._stamp() == stamp and store.path == path):
                    return
            except Exception:
                pass
        retired = True
        raise unavailable()

    require_current()
    version = db.execute('PRAGMA user_version').fetchone()[0]
    basis = store._direct_relevance_basis(db, scope.label_id, scope.anchor, scope.candidates,
                                          scope.nonce, min(5000, store.journal_limit), version)
    require_current()
    if basis is None:
        raise unavailable()
    zid, local_revision, _, profile, selection, _, retained, matched = basis
    if ((zid, local_revision) != (scope.zone_id, scope.zone_revision)
            or set(matched) != set(counts)
            or any(retained.get(eid) != 'relevant' or selection['decisions'].get(eid) != 'relevant'
                   for eid in counts)):
        raise unavailable()
    # The candidate is the exact current advisory, not a family preference
    # or generic client-supplied key. Derive solely within this transaction
    # using the actual saved identities after the exact comparison. Neither
    # the actor, UID, window nor counts are separately retained in feedback.
    root = profile['members'][scope.anchor[0]]['identity']
    identity = lambda row: (row['entity_id'], row['platform'], row['unique_id'])
    payload = ('direct-stock-motion-at-read-advisory-v1', actor, zid, local_revision,
               scope.label_id, identity(root), scope.nonce,
               tuple((identity(matched[eid]), counts[eid]) for eid in sorted(counts)),
               scope.window_start_us, scope.window_end_us, scope.episodes, scope.gaps)
    key = sha256(json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    require_current()
    saved = _get(db, key, strict_direct=True)
    if decision is None:
        require_current()
        return saved  # Inspect is read-only, including first use.
    if saved['revision'] != revision:
        require_current()
        return None
    if saved['decision'] == decision:
        require_current()
        return saved
    require_current()
    result = _feedback_cas(db, key, decision, revision, strict_direct=True)
    require_current()
    return result
