"""Local filesystem maintenance for RL-110. No service or HTTP import."""
from contextlib import closing
from hashlib import sha256
from hmac import compare_digest
import argparse
import errno
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import sys
from tempfile import TemporaryDirectory

from .core.evidence_bundle import _shape, _time
from .core.evidence_store import _encode, _event_key
from .core.knowledge_query import KnowledgeCatalog, _MAX_TEXT_BYTES, _utc_now
from .core.knowledge_review import KnowledgeReview
from .core.settings import LocalKnowledgeSettings

_DB = 'knowledge.sqlite3'
_FORMAT = 'pilotsuite.confirmed-knowledge.v1'
_MAX_BYTES = 4 * 1024 * 1024
_MAX_REVISIONS = 4096
_SHA256 = re.compile(r'[a-f0-9]{64}')
_APPROVED = ("FROM knowledge_decisions d LEFT JOIN knowledge_proposals p ON p.id=d.proposal_id "
             "WHERE d.status='approved'")
# Full authoritative rows, excluding unapproved proposals/decisions by construction.
_PUBLISHED = (
    'SELECT * FROM knowledge_heads ORDER BY claim',
    'SELECT * FROM knowledge_versions ORDER BY identity',
    'SELECT * FROM evidence_revisions ORDER BY identity',
    'SELECT p.* ' + _APPROVED + ' ORDER BY p.id',
    'SELECT d.* ' + _APPROVED + ' ORDER BY d.proposal_id',
)


class MaintenanceError(ValueError):
    pass


def _require(condition, message='invalid confirmed knowledge snapshot'):
    if not condition:
        raise MaintenanceError(message)


def _private_dir(path):
    info = path.lstat()
    _require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.geteuid() and not info.st_mode & 0o077,
             'expected owner-only directory')
    return path.resolve(strict=True)


def _regular(info, *, private):
    _require(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and info.st_nlink == 1
             and (not private or not info.st_mode & 0o077), 'expected private regular file')


def _seal(doc):
    raw = _encode(doc).encode('ascii')
    _require(len(raw) <= _MAX_BYTES, 'confirmed knowledge backup is too large')
    return raw


def _stand(value):
    _require(type(value) is str and value == _event_key(_time(value)))
    return value


def _load_snapshot(store, db, doc):
    """Replay only validated history, using the store's existing publication contract."""
    _require(_shape(doc, 'format installation snapshot_at claims') and doc['format'] == _FORMAT)
    _require(_encode(doc['installation']) == store.installation, 'backup authority does not match')
    cutoff = _stand(doc['snapshot_at'])
    _require(cutoff <= _utc_now() and type(doc['claims']) is list)
    db_claims = set()
    total = approvals = 0
    latest = None
    for chain in doc['claims']:
        _require(_shape(chain, 'claim revisions') and type(chain['revisions']) is list and chain['revisions'])
        claim = chain['claim']
        store._claim(claim)
        _require(claim not in db_claims)
        db_claims.add(claim)
        previous = None
        previous_at = None
        for number, version in enumerate(chain['revisions'], 1):
            total += 1
            _require(total <= _MAX_REVISIONS, 'too many confirmed revisions')
            _require(_shape(version, 'reference original_bytes_hex confirmed_at review'))
            ref, original = version['reference'], version['original_bytes_hex']
            _require(type(original) is str and 2 <= len(original) <= _MAX_TEXT_BYTES * 2)
            raw = bytes.fromhex(original)
            _require(original == raw.hex())
            store._source(ref, raw)
            known = _event_key(_time(ref['known_at']))
            at = _stand(version['confirmed_at'])
            _require(known <= at <= cutoff)
            latest = max(latest, at) if latest is not None else at
            review = version['review']
            parents = ()
            if previous is None:
                _require(review is None and at == known)
            else:
                _require(_shape(review, 'id created_at decision'))
                ident, created, decision = review['id'], _stand(review['created_at']), review['decision']
                _require(type(ident) is str and re.fullmatch(r'[a-f0-9]{32}', ident))
                _require(previous_at is not None and previous_at < at and known <= created <= at)
                expected = dict(proposal_id=ident, status='approved', reason='review_approved',
                                head_before=number - 1, result_revision=number, decided_at=at)
                _require(_encode(decision) == _encode(expected))
                db.execute('INSERT INTO knowledge_proposals VALUES (?, ?, ?, ?, ?, ?, ?)',
                           (ident, claim, number - 1, _encode(previous), _encode(ref), raw, created))
                db.execute('INSERT INTO knowledge_decisions VALUES (?, ?, ?, ?, ?, ?)',
                           tuple(expected.values()))
                parents = (previous,)
                approvals += 1
            store._publish(db, claim, ref, raw, at, parents=parents)
            previous, previous_at = ref, at
        db.execute('INSERT INTO knowledge_heads VALUES (?, ?, ?, ?)',
                   (claim, len(chain['revisions']), _encode(previous), previous_at))
    return dict(claims=len(db_claims), revisions=total, approvals=approvals, latest_confirmed_at=latest)


def _snapshot(store):
    _regular(store.path.lstat(), private=False)
    with store._transaction('ro') as db:
        db.execute('PRAGMA trusted_schema=OFF')
        store._check_installation(db, store._tables(db))  # pins this SQLite snapshot
        cutoff = _utc_now()
        _require(db.execute('SELECT count(*) FROM knowledge_versions').fetchone()[0] <= _MAX_REVISIONS,
                 'too many confirmed revisions')
        _require(db.execute('PRAGMA quick_check').fetchone()[0] == 'ok', 'invalid source database')
        catalog = KnowledgeCatalog(db)
        claims = []
        doc = dict(format=_FORMAT, installation=json.loads(store.installation), snapshot_at=cutoff, claims=claims)
        approved = {}
        for row in db.execute('SELECT p.claim, p.envelope, p.created_at, d.* ' + _APPROVED):
            decision = dict(row)
            key = decision.pop('claim'), decision.pop('envelope')
            _require(None not in key and key not in approved)
            approved[key] = dict(id=decision['proposal_id'], created_at=decision.pop('created_at'), decision=decision)
            _require(len(approved) <= _MAX_REVISIONS, 'too many confirmed revisions')
        group = None
        size = 0
        for row in db.execute('SELECT claim, envelope, confirmed_at FROM knowledge_versions ORDER BY claim, confirmed_at'):
            claim, envelope, at = row
            ref = json.loads(envelope)
            item = catalog.evidence.read_revision(ref, request_scope=store.scope.evidence_scope(),
                                                  authorize=store._permitted)
            if item is None:
                raise MaintenanceError('invalid or missing source original')
            _, original = item
            store._source(ref, original)
            if group is None or group['claim'] != claim:
                group = dict(claim=claim, revisions=[])
                claims.append(group)
            version = dict(reference=ref, original_bytes_hex=original.hex(), confirmed_at=at,
                           review=approved.get((claim, envelope)))
            size += len(_encode(version))
            _require(size <= _MAX_BYTES, 'confirmed knowledge backup is too large')
            group['revisions'].append(version)
        raw = _seal(doc)
        # Rebuild into memory first and compare every published row against the
        # one donor snapshot. Never normalize a corrupt head/index or omit a link.
        with closing(sqlite3.connect(':memory:')) as check:
            store._initialize(check)
            counts = _load_snapshot(store, check, doc)
            for sql in _PUBLISHED:
                _require(all(tuple(source) == target for source, target in
                             zip(db.execute(sql), check.execute(sql), strict=True)),
                         'invalid published history')
        return raw, dict(snapshot_at=cutoff, sha256=sha256(raw).hexdigest(), **counts)


def _read_backup(path, expected: str):
    _require(_SHA256.fullmatch(expected), 'expected explicit backup digest')
    # Do not follow a final symlink or block opening a substituted FIFO.
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise MaintenanceError('expected private regular file') from exc
        raise
    with os.fdopen(fd, 'rb') as src:
        _regular(os.fstat(src.fileno()), private=True)
        raw = src.read(_MAX_BYTES + 1)
    _require(len(raw) <= _MAX_BYTES, 'confirmed knowledge backup is too large')
    _require(compare_digest(sha256(raw).hexdigest(), expected), 'backup digest does not match')
    doc = json.loads(raw)
    _require(_seal(doc) == raw)
    return doc


def _publish_file(staged, target):
    # A private staged file on the same filesystem, committed without replacement.
    # Sync the directory before linking as well: fail early on unsupported stores.
    with staged.open('rb') as src:
        os.fsync(src.fileno())
    parent = os.open(target.parent, os.O_DIRECTORY | os.O_RDONLY)
    try:
        os.fsync(parent)
        os.link(staged, target, follow_symlinks=False)
        os.fsync(parent)
    finally:
        os.close(parent)


def _backup(store, target):
    raw, receipt = _snapshot(store)
    with TemporaryDirectory(prefix='.knowledge-backup-', dir=target.parent) as working:
        staged = Path(working) / 'snapshot'
        with os.fdopen(os.open(staged, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as out:
            out.write(raw)
        _require(staged.read_bytes() == raw, 'backup staging readback failed')
        _publish_file(staged, target)
    return receipt


def _restore(store, artifact, expected):
    _require(not any(store.path.parent.iterdir()), 'restore requires an empty data directory')
    doc = _read_backup(artifact, expected)
    with TemporaryDirectory(prefix='.knowledge-restore-', dir=store.path.parent) as working:
        stage = KnowledgeReview(Path(working) / _DB, store.scope, store.policy)
        stage.path.touch(mode=0o600, exist_ok=False)
        stage.open(read_only=False)
        with stage._transaction('rw') as db:
            counts = _load_snapshot(stage, db, doc)
        with stage._transaction('ro') as db:
            _require([tuple(row) for row in db.execute('PRAGMA integrity_check')] == [('ok',)],
                     'invalid staged knowledge database')
        _require(set(stage.path.parent.iterdir()) == {stage.path}, 'restore staging has unexpected sidecars')
        _require(set(store.path.parent.iterdir()) == {stage.path.parent}, 'restore requires an empty data directory')
        _publish_file(stage.path, store.path)
    return dict(snapshot_at=doc['snapshot_at'], sha256=expected, **counts)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='op', required=True)
    sub.add_parser('backup').add_argument('artifact', type=Path)
    restore = sub.add_parser('restore')
    restore.add_argument('artifact', type=Path)
    restore.add_argument('--sha256', required=True)
    args = parser.parse_args()
    try:
        config = LocalKnowledgeSettings.load()
        _require(config is not None and (args.op != 'restore' or config.mode == 'rw')
                 and os.getenv('PILOTSUITE_HOST') in ('127.0.0.1', '::1') and not os.getenv('SUPERVISOR_TOKEN'),
                 'local knowledge maintenance authority required')
        data = os.getenv('PILOTSUITE_DATA_DIR')
        if config is None or not data:
            raise MaintenanceError('explicit local data directory required')
        data_dir = _private_dir(Path(data))
        artifact_dir = _private_dir(args.artifact.parent)
        _require(not artifact_dir.is_relative_to(data_dir) and not data_dir.is_relative_to(artifact_dir),
                 'artifact directory must be separate from data directory')
        artifact = artifact_dir / args.artifact.name
        store = KnowledgeReview(data_dir / _DB, config.scope, config.policy)
        result = _backup(store, artifact) if args.op == 'backup' else _restore(store, artifact, args.sha256)
    except MaintenanceError as exc:
        print(f'knowledge backup: {exc}', file=sys.stderr)
        return 1
    except FileExistsError:
        print('knowledge backup: output already exists', file=sys.stderr)
        return 1
    except (ValueError, RuntimeError, sqlite3.Error, OSError):
        print('knowledge backup: invalid store, authority, artifact or filesystem state', file=sys.stderr)
        return 1
    print(_encode(result))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
