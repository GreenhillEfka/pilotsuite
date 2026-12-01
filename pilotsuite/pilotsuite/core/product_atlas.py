"""Pinned, read-only PilotSuite publication; independent of the Atlas client.

The caller provisions atlas-product/publication.json and published.sqlite3 in
its own data directory. The pin is a trusted configuration value, not supplied
by a reader. These local functions are for an already authorized operator;
this module registers no Ingress routes and writes no publication data.

Manifest: {"schema":"pilotsuite-atlas-publication-v1", "scope":{
"project_id":"pilotsuite", "instance_id":..., "knowledge_area_id":...,
"binding_id":...}, "policy":..., "references":[<exact EvidenceBundle-v1>, ...]}.
Pin the SHA-256 of the entire UTF-8 file. The binding and policy must match the
KnowledgeReview installation. Even a pinned reference must be confirmed and
match its original bytes. Only an explicit empty manifest can attest zero.
"""

import asyncio
from contextlib import asynccontextmanager
from hashlib import sha256
from hmac import compare_digest
import json
import os
from pathlib import Path
import re
import socket
import sqlite3
import stat
import struct
import sys

from .evidence_bundle import _token, validate_reference
from .evidence_store import _encode, _identity
from .knowledge_query import Scope
from .knowledge_review import KnowledgeReview


_SCHEMA = 'pilotsuite-atlas-publication-v1'
_SOURCE = 'local_pilotsuite_publication'
_SCOPE_KEYS = {'project_id', 'instance_id', 'knowledge_area_id', 'binding_id'}
_MAX_REFERENCES = 256
_MAX_MANIFEST = 512 * 1024
_DIGEST = re.compile('[0-9a-f]{64}')
_SO_PEERCRED = getattr(socket, 'SO_PEERCRED', None)
_LOCAL_PEERCRED = getattr(socket, 'LOCAL_PEERCRED', None)


def _unique_object(pairs):
    obj = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError('duplicate key')
        obj[key] = value
    return obj


def _strict_json(raw):
    def reject_constant(_):
        raise ValueError('invalid JSON constant')

    return json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object,
                      parse_constant=reject_constant)


def _private(info, kind, mode):
    if not kind(info.st_mode) or stat.S_IMODE(info.st_mode) != mode or info.st_uid != os.geteuid():
        raise ValueError('invalid publication file or directory')


def _read_file(path, size):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags), 'rb') as stream:
        info = os.fstat(stream.fileno())
        _private(info, stat.S_ISREG, 0o600)
        return stream.read(size), info


def _stamp(info):
    return (info.st_dev, info.st_ino, info.st_uid, info.st_mode, info.st_size,
            info.st_mtime_ns, info.st_ctime_ns)


def _manifest(raw):
    data = _strict_json(raw)
    if (type(data) is not dict or data.keys() != {'schema', 'scope', 'policy', 'references'}
            or data['schema'] != _SCHEMA or not _token(data['policy'])
            or type(data['scope']) is not dict or data['scope'].keys() != _SCOPE_KEYS
            or type(data['references']) is not list or len(data['references']) > _MAX_REFERENCES):
        raise ValueError('invalid publication manifest')
    scope = Scope(**data['scope'])
    scope.key()
    if scope.project_id != 'pilotsuite':
        raise ValueError('invalid publication project')
    references = data['references']
    seen = set()
    for ref in references:
        validate_reference(ref, request_scope=scope.evidence_scope())
        if (ref['schema_version'] != 1 or ref['source_kind'] != 'knowledge'
                or ref['provenance']['kind'] not in ('local', 'synthetic')
                or ref['access']['policy_ref'] != data['policy']):
            raise ValueError('invalid publication reference')
        identity = _identity(ref)
        if identity in seen:
            raise ValueError('duplicate reference')
        seen.add(identity)
    return scope, data['policy'], references


class _PublicationReview(KnowledgeReview):
    def verified_records(self, references):
        # Verify the store binding and every admitted original in one read-only
        # transaction. Never enumerate the DB or search proposals/other scopes.
        with self._transaction('ro') as db:
            self._check_installation(db, self._tables(db))
            query = self._query(db, published_only=True)
            records = []
            for ref in references:
                detail = query.archive(self.scope, ref)
                if detail is None or _encode(detail.record.reference) != _encode(ref):
                    raise ValueError('unverified publication reference')
                self._source(ref, detail.record.payload)
                records.append(detail.record)
            return records


def _load(data_dir, manifest_sha256):
    if manifest_sha256 is None or manifest_sha256 == '':
        return 'unconfigured', []
    if type(manifest_sha256) is not str or not _DIGEST.fullmatch(manifest_sha256):
        return 'not_verified', []
    try:
        directory = Path(data_dir).absolute() / 'atlas-product'
        directory_info = directory.lstat()
        _private(directory_info, stat.S_ISDIR, 0o700)
        manifest_path = directory / 'publication.json'
        raw, manifest_info = _read_file(manifest_path, _MAX_MANIFEST + 1)
        if len(raw) > _MAX_MANIFEST or not compare_digest(sha256(raw).hexdigest(), manifest_sha256):
            raise ValueError('wrong publication pin')
        scope, policy, references = _manifest(raw)
        database = directory / 'published.sqlite3'
        header, database_info = _read_file(database, 100)
        # A dedicated rollback-mode store needs no WAL/shm or hot-journal repair.
        if (len(header) != 100 or header[:16] != b'SQLite format 3\0'
                or header[18:20] != b'\x01\x01'):
            raise ValueError('invalid publication database or journal mode')
        for suffix in ('-wal', '-shm', '-journal'):
            try:
                database.with_name(database.name + suffix).lstat()
            except FileNotFoundError:
                continue
            raise ValueError('publication database has a sidecar')
        records = _PublicationReview(database, scope, policy).verified_records(references)
        if any(_stamp(path.lstat()) != _stamp(info) for path, info in (
                (directory, directory_info), (manifest_path, manifest_info), (database, database_info))):
            raise ValueError('publication changed during read')
        return 'available', records
    except (OSError, sqlite3.OperationalError):
        return 'unavailable', []
    except (ValueError, TypeError, RuntimeError, sqlite3.DatabaseError):
        return 'not_verified', []


def read_product_atlas_summary(data_dir, manifest_sha256=None):
    """Return status and exact references, never proposal rows or originals."""
    status, records = _load(data_dir, manifest_sha256)
    return {'status': status, 'source': _SOURCE,
            'manifest_sha256': manifest_sha256 if status == 'available' else None,
            'count': len(records) if status == 'available' else None,
            'references': [record.reference for record in records]}


def _detail(record):
    return {'reference': record.reference, 'original_bytes_hex': record.payload.hex()}


def read_product_atlas_page(data_dir, pin, cursor, limit):
    """Return one freshly verified bounded page for the local Ingress reader."""
    status, records = _load(data_dir, pin)
    if status != 'available':
        return {'error': ('publication_not_configured' if status == 'unconfigured'
                          else 'publication_unavailable')}, 503
    if cursor and cursor >= len(records):
        return {'error': 'invalid_catalog_cursor'}, 400
    result = []
    end = cursor + limit
    for record in records[cursor:end]:
        loc = record.reference['locator']
        result.append(_detail(record) | {
            'revision_text': str(record.reference['revision']),
            'locator_text': loc['passage_id'] if 'passage_id' in loc else
                            f"Zeilen {loc['line_start']}–{loc['line_end']}",
        })
    return {'source': 'pilotsuite', 'records': result,
            'next_after': str(end) if end < len(records) else None}, 200


def _exact_record(records, reference):
    if type(reference) is not dict:
        return None
    try:
        key = _encode(reference)
    except (TypeError, ValueError, RecursionError):
        return None
    return next((record for record in records if _encode(record.reference) == key), None)


def read_product_atlas_detail(data_dir, manifest_sha256=None, *, reference):
    """Return the admitted exact original, never a different or newer revision."""
    status, records = _load(data_dir, manifest_sha256)
    record = _exact_record(records, reference) if status == 'available' else None
    if status == 'available' and record is None:
        status = 'not_found'
    return {'status': status, 'source': _SOURCE,
            'manifest_sha256': manifest_sha256 if status == 'available' else None,
            'record': _detail(record) if record is not None else None}


def _machine_response(data_dir, pin, operation, body):
    invalid = {'error': 'invalid_request'}, 400
    after, limit = 0, 16
    if type(body) is not dict:
        return invalid
    if operation == 'catalog':
        if body.keys() - {'after', 'limit'}:
            return invalid
        after, limit = body.get('after', after), body.get('limit', limit)
        if (type(after) is not int or not 0 <= after < _MAX_REFERENCES
                or type(limit) is not int or not 1 <= limit <= 32):
            return invalid
    elif operation == 'detail':
        if body.keys() != {'reference'} or type(body['reference']) is not dict:
            return invalid
    else:
        return {'error': 'not_found'}, 404
    status, records = _load(data_dir, pin)
    if status != 'available':
        return {'error': 'knowledge_store_unavailable'}, 503
    if operation == 'detail':
        record = _exact_record(records, body['reference'])
        return (_detail(record), 200) if record is not None else ({'error': 'not_found'}, 404)
    if after and after >= len(records):
        return invalid
    end = after + limit
    return {'references': [record.reference for record in records[after:end]],
            'next_after': end if end < len(records) else None}, 200


def _peer_supported():
    return ((sys.platform.startswith('linux') and _SO_PEERCRED is not None)
            or (sys.platform == 'darwin' and _LOCAL_PEERCRED is not None))


def _peer_uid(transport):
    peer = transport.get_extra_info('socket') if transport is not None else None
    if peer is None or peer.family != socket.AF_UNIX:
        return None
    try:
        if sys.platform.startswith('linux') and _SO_PEERCRED is not None:
            # Linux struct ucred: signed PID, unsigned UID and GID.
            pid, uid, _ = struct.unpack('=iII', peer.getsockopt(socket.SOL_SOCKET, _SO_PEERCRED, 12))
            return uid if pid > 0 else None
        if sys.platform == 'darwin' and _LOCAL_PEERCRED is not None:
            # Darwin SOL_LOCAL=0: xucred starts with a version and effective UID.
            version, uid = struct.unpack_from('=II', peer.getsockopt(0, _LOCAL_PEERCRED, 256))
            return uid if version == 0 else None
    except (OSError, struct.error):
        pass
    return None


@asynccontextmanager
async def serve_product_atlas(data_dir, manifest_sha256=None, *, peer_uid=None, socket_directory=None):
    """Explicit private AF_UNIX HTTP provider; yield its Path or None if disabled.

    Default: 0600 socket inside the 0700 store, useful for an isolated same-UID
    test. For a separate reader UID, provision a separate service-owned 0710
    socket directory with a dedicated shared group and traversable ancestors;
    only the 0660 socket is exposed there, never the publication files. Both
    modes require an exact kernel UID match, not a header or password.
    Never bridge this socket to Ingress or an ambient TCP listener.

    POST /api/v1/local-knowledge/catalog with {} or {limit, after}; returns
    {references, next_after}. Use the supplied cursor or restart at zero after
    a pin change. POST /api/v1/local-knowledge/detail with {reference}; returns
    {reference, original_bytes_hex}. Only the L418 route/body shape is shared;
    the old loopback relay and bearer-based adapter are not registered here.
    """
    if (type(peer_uid) is not int or not 0 <= peer_uid < 2**32 - 1 or not _peer_supported()
            or type(manifest_sha256) is not str or not _DIGEST.fullmatch(manifest_sha256)):
        yield None
        return

    from aiohttp import web

    data_dir = Path(data_dir).absolute()
    directory = data_dir / 'atlas-product' if socket_directory is None else Path(socket_directory).absolute()
    directory_info = directory.lstat()
    _private(directory_info, stat.S_ISDIR, 0o700 if socket_directory is None else 0o710)
    path = directory / 'read.sock'
    prefix = '/api/v1/local-knowledge/'

    async def handle(request):
        def response(data, status):
            return web.json_response(data, status=status, headers={'Cache-Control': 'no-store'})

        if (_peer_uid(request.transport) != peer_uid
                or any(name.lower() in {'origin', 'forwarded'}
                       or name.lower().startswith(('x-forwarded-', 'x-ingress-')) for name in request.headers)):
            return response({'error': 'local_knowledge_access_required'}, 403)
        operation = request.match_info.route.name
        if request.raw_path != prefix + operation or request.content_type != 'application/json':
            return response({'error': 'invalid_request'}, 400)
        try:
            body = _strict_json(await request.read())
        except (ValueError, RecursionError):
            return response({'error': 'invalid_request'}, 400)
        result, status = await asyncio.to_thread(_machine_response, data_dir, manifest_sha256, operation, body)
        return response(result, status)

    reader = web.Application(client_max_size=8192)
    for operation in ('catalog', 'detail'):
        reader.router.add_post(prefix + operation, handle, name=operation)
    runner = web.AppRunner(reader, access_log=None, shutdown_timeout=2)
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
        # bind() does not unlink a stale socket or replace an existing listener.
        listener.bind(str(path))
        owned = path.lstat()
        try:
            if socket_directory is None:
                path.chmod(0o600)
            else:
                os.chown(path, -1, directory_info.st_gid, follow_symlinks=False)
                path.chmod(0o660)
            listener.listen(16)
            listener.setblocking(False)
            await runner.setup()
            await web.SockSite(runner, listener).start()
            yield path
        finally:
            try:
                await runner.cleanup()
            finally:
                try:
                    current = path.lstat()
                    if (current.st_dev, current.st_ino) == (owned.st_dev, owned.st_ino):
                        path.unlink()
                except FileNotFoundError:
                    pass
