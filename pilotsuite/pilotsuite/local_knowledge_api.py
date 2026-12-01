"""Opt-in local machine authority for the product knowledge adapter."""
from __future__ import annotations

import asyncio
from dataclasses import asdict
from hmac import compare_digest
import json
import os
import re
import sqlite3
import stat

from aiohttp import web

from .core.evidence_bundle import EvidenceInvalid, _shape
from .core.knowledge_query import Scope, Stand
from .core.knowledge_review import KnowledgeReview, ProposalNotFound, ReviewConflict


PREFIX = '/api/v1/local-knowledge/'
LOOPBACK = {'127.0.0.1', '::1'}
_KEY = web.AppKey('local_knowledge', KnowledgeReview)
_ROUTE_PREFIX = 'local-knowledge-'
NATIVE_SCOPE = Scope('pilotsuite-lab', 'native-haos-lab', 'retro', 'demo-hardware-A')
NATIVE_POLICY = 'knowledge-lab-v1'


def local_knowledge_peer(request):
    name = request.match_info.route.name or ''
    return _KEY in request.app and request.remote in LOOPBACK and name.startswith(_ROUTE_PREFIX)


def _body(payload, fields):
    if not _shape(payload, fields):
        raise EvidenceInvalid('invalid_request')
    return payload


def _original(data):
    raw = data['original_bytes_hex']
    if type(raw) is not str or not re.fullmatch(r'(?:[a-f0-9]{2}){1,16384}', raw):
        raise EvidenceInvalid('invalid_original_bytes')
    return bytes.fromhex(raw)


def _detail(record):
    return {'reference': record.reference, 'original_bytes_hex': record.payload.hex()}


def _result(result):
    return {'stand': asdict(result.stand), 'retrieval': result.retrieval,
            'hits': [hit.reference for hit in result.hits],
            'conflicts': [[hit.reference for hit in cohort] for cohort in result.conflicts]}


def _stand(data):
    return Stand(**_body(data, 'label effective_at as_known_at'))


def _dispatch(store, operation, data, ident, *, atlas=False):
    if operation == 'baseline':
        _body(data, 'claim reference original_bytes_hex')
        return store.baseline(data['claim'], data['reference'], _original(data)), 201
    if operation == 'propose':
        _body(data, 'claim base_revision base_reference reference original_bytes_hex')
        return store.propose(data['claim'], data['base_revision'], data['base_reference'],
                             data['reference'], _original(data)), 201
    if operation == 'proposal':
        return store.proposal(ident), 200
    if operation == 'decision':
        return store.decide(ident, _body(data, 'action')['action']), 200
    if operation == 'catalog':
        if type(data) is not dict or data.keys() - {'after', 'limit'}:
            raise EvidenceInvalid('invalid_request')
        return store.published_page(data.get('after', 0), data.get('limit', 16)), 200
    with store.query(published_only=atlas) as query:
        if operation == 'compare':
            _body(data, 'question left right')
            sides = query.compare(store.scope, data['question'], _stand(data['left']), _stand(data['right']))
            return [_result(side) for side in sides], 200
        detail = query.archive(store.scope, _body(data, 'reference')['reference'])
        return (_detail(detail.record), 200) if detail else ({'error': 'not_found'}, 404)


def bind_native_publication(app, settings):
    """Serve a dedicated synthetic store from the native lab App, not Ingress."""
    if not (settings.local_test_build and settings.supervisor_token):
        return
    directory = settings.data_dir / 'atlas-native'
    key_file = directory / 'reader-key'
    socket_dir = directory / 'socket'
    socket_path = socket_dir / 'read.sock'
    database = directory / 'published.sqlite3'

    def grant():
        try:
            directory_info, key_info = directory.lstat(), key_file.lstat()
            if (not stat.S_ISDIR(directory_info.st_mode) or stat.S_IMODE(directory_info.st_mode) != 0o700
                    or not stat.S_ISREG(key_info.st_mode) or stat.S_IMODE(key_info.st_mode) != 0o600
                    or directory_info.st_uid != os.getuid() or key_info.st_uid != os.getuid()
                    or key_info.st_size != 43):
                return None
            value = key_file.read_bytes()
            return b'Bearer '+value if re.fullmatch(rb'[A-Za-z0-9_-]{43}', value) else None
        except OSError:
            return None

    async def publication(_):
        authority = grant()
        if authority is None or not database.is_file() or database.is_symlink():
            yield
            return
        socket_info = socket_dir.lstat()
        if (not stat.S_ISDIR(socket_info.st_mode) or stat.S_IMODE(socket_info.st_mode) != 0o700
                or socket_info.st_uid != os.getuid()):
            raise RuntimeError('Invalid native publication socket directory')
        store = KnowledgeReview(database, NATIVE_SCOPE, NATIVE_POLICY)
        await asyncio.to_thread(store.open, read_only=True)
        reader = web.Application(client_max_size=8192)

        async def handle(request):
            def response(data, status):
                return web.json_response(data, status=status, headers={'Cache-Control': 'no-store'})

            auth = request.headers.getall('Authorization', [])
            current = grant()
            if (current is None or not compare_digest(current, authority) or len(auth) != 1
                    or not compare_digest(auth[0].encode('utf-8', errors='surrogatepass'), authority)):
                return response({'error': 'local_knowledge_access_required'}, 403)
            try:
                if request.query or request.content_type != 'application/json':
                    raise EvidenceInvalid('invalid_request')
                operation = request.match_info.route.name
                data = await request.json()
                result, status = await asyncio.to_thread(_dispatch, store, operation, data, None, atlas=True)
            except (EvidenceInvalid, UnicodeError, json.JSONDecodeError, RecursionError):
                return response({'error': 'invalid_request'}, 400)
            except (OSError, sqlite3.Error, ReviewConflict):
                return response({'error': 'knowledge_store_unavailable'}, 503)
            if grant() != authority:
                return response({'error': 'local_knowledge_access_required'}, 403)
            return response(result, status)

        for operation in ('catalog', 'detail'):
            reader.router.add_post(PREFIX+operation, handle, name=operation)
        runner = web.AppRunner(reader, access_log=None)
        await runner.setup()
        site = web.UnixSite(runner, str(socket_path))
        bound = False
        try:
            await site.start()
            bound = True
            socket_path.chmod(0o600)
            yield
        finally:
            await runner.cleanup()
            if bound:
                socket_path.unlink(missing_ok=True)

    app.cleanup_ctx.append(publication)


def register_local_knowledge(app, settings):
    config = settings.local_knowledge
    if config is None:
        return
    if settings.host not in LOOPBACK or settings.supervisor_token:
        raise RuntimeError('Local knowledge requires a loopback-only app without a Supervisor token')
    store = KnowledgeReview(settings.data_dir.resolve() / 'knowledge.sqlite3', config.scope, config.policy)
    app[_KEY] = store
    atlas = config.mode == 'atlas-ro'
    read_only = config.mode != 'rw'
    authority = b'Bearer ' + config.token.encode('ascii')

    async def startup(_):
        await asyncio.to_thread(store.open, read_only=read_only)

    app.on_startup.append(startup)

    def register(method, path, operation, *, write=False):
        async def handle(request):
            def response(data, status):
                return web.json_response(data, status=status, headers={'Cache-Control': 'no-store'})

            presented = request.headers.getall('Authorization', [])
            if (not local_knowledge_peer(request) or len(presented) != 1
                    or not compare_digest(presented[0].encode('utf-8', errors='surrogatepass'), authority)):
                return response({'error': 'local_knowledge_access_required'}, 403)
            if read_only and write:
                return response({'error': 'read_only'}, 405)
            if atlas and operation == 'proposal':
                return response({'error': 'local_knowledge_access_required'}, 403)
            try:
                data = await request.json() if method == 'POST' else None
                if method == 'POST' and request.content_type != 'application/json':
                    raise EvidenceInvalid('invalid_request')
                return response(*await asyncio.to_thread(_dispatch, store, operation, data,
                                                          request.match_info.get('ident'), atlas=atlas))
            except (EvidenceInvalid, UnicodeError, json.JSONDecodeError, RecursionError) as exc:
                return response({'error': str(exc) if isinstance(exc, EvidenceInvalid) else 'invalid_request'}, 400)
            except ProposalNotFound:
                return response({'error': 'not_found'}, 404)
            except ReviewConflict as exc:
                return response({'error': str(exc)}, 409)
            except sqlite3.IntegrityError:
                return response({'error': 'knowledge_integrity_conflict'}, 409)
            except sqlite3.Error:
                return response({'error': 'knowledge_store_unavailable'}, 503)

        app.router.add_route(method, PREFIX + path, handle, name=_ROUTE_PREFIX + operation)

    register('POST', 'baseline', 'baseline', write=True)
    register('POST', 'proposals', 'propose', write=True)
    register('GET', r'proposals/{ident:[0-9a-f]{32}}', 'proposal')
    register('POST', r'proposals/{ident:[0-9a-f]{32}}/decision', 'decision', write=True)
    register('POST', 'compare', 'compare')
    register('POST', 'detail', 'detail')
    if atlas:
        register('POST', 'catalog', 'catalog')
