"""Canonical read-only follow-on review. A pin authenticates reviewed inputs, not causality."""
import asyncio
from dataclasses import asdict
from hashlib import sha256
from hmac import compare_digest
import json
from pathlib import Path
import re

from aiohttp import web

from .core.brain_replay import timestamp
from .core.follow_on_advisory import Episode, Scope, follow_on_advisory
from .core.reviewed_product_runs import _read_bytes, _reject_constant, _unique_object

FILE = 'reviewed-follow-on.json'
SCHEMA = 'pilotsuite-reviewed-follow-on-v1'
TOKEN = re.compile(r'[A-Za-z0-9._:-]{1,128}')
TIMES = ('departure', 'native_off', 'output_off', 'coverage_until')
FLAGS = ('exact_native_trace', 'independent_occupancy', 'protected_or_manual')


def _valid_token(value):
    return isinstance(value, str) and TOKEN.fullmatch(value) is not None


def read_review(data_dir, pin, scope, current_seconds):
    if not pin:
        return {'status': 'disabled', 'executable': False}
    if not isinstance(pin, str) or not re.fullmatch(r'[a-f0-9]{64}', pin):
        return {'status': 'invalid', 'executable': False}
    try:
        raw = _read_bytes(Path(data_dir), filename=FILE)
        if not compare_digest(sha256(raw).hexdigest(), pin):
            raise ValueError('pin mismatch')
        doc = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object,
                         parse_constant=_reject_constant)
        if (type(doc) is not dict or set(doc) != {'schema', 'reviews'} or doc['schema'] != SCHEMA
                or type(doc['reviews']) is not list or len(doc['reviews']) > 64):
            raise ValueError('invalid catalog')
        selected, seen = None, set()
        for row in doc['reviews']:
            if (type(row) is not dict or set(row) != {'scope', 'current_seconds', 'candidate_seconds', 'episodes'}
                    or type(row['scope']) is not dict or type(row['episodes']) is not list
                    or not 6 <= len(row['episodes']) <= 256
                    or type(row['current_seconds']) is not int or type(row['candidate_seconds']) is not int
                    or not 0 < row['candidate_seconds'] < row['current_seconds'] <= 86400):
                raise ValueError('invalid review')
            binding = Scope(**row['scope'])
            if (type(binding.zone_revision) is not int or not 0 <= binding.zone_revision <= 2**53-1
                    or not all(map(_valid_token, (binding.zone_id, binding.automation_identity, binding.rule_revision)))
                    or binding in seen):
                raise ValueError('invalid binding')
            seen.add(binding)
            episodes = []
            for ep in row['episodes']:
                if (type(ep) is not dict or set(ep) != {'trace_id', 'first_return', *TIMES, *FLAGS}
                        or not _valid_token(ep['trace_id']) or not all(type(ep[k]) is bool for k in FLAGS)):
                    raise ValueError('invalid episode')
                episodes.append(Episode(scope=binding, trace_id=ep['trace_id'],
                    **{k: timestamp(ep[k]) for k in TIMES}, **{k: ep[k] for k in FLAGS},
                    first_return=timestamp(ep['first_return']) if ep['first_return'] is not None else None))
            if binding == scope and row['current_seconds'] == current_seconds:
                selected = (row, episodes)
        if selected is None:
            return {'status': 'scope_unreviewed', 'executable': False}
        row, episodes = selected
        result = follow_on_advisory(scope, episodes, current_seconds=current_seconds,
                                    candidate_seconds=row['candidate_seconds'])
        if 'scope' in result:
            result['scope'] = asdict(result['scope'])
            result['source'] = 'operator_reviewed_catalog'
        return result
    except (ValueError, TypeError, RecursionError, OverflowError):
        return {'status': 'invalid', 'executable': False}
    except OSError:
        return {'status': 'unavailable', 'executable': False}


def register_follow_on_review(app, *, data_dir, pin, resolve_scope):
    """Resolver returns (Scope, current fixed seconds) only for current authorized native bindings."""
    async def review(request):
        headers = {'Cache-Control': 'no-store'}
        def respond(status, code):
            return web.json_response({'status':status, 'executable': False}, status=code, headers=headers)
        if len(request.query) != 2 or set(request.query) != {'zone', 'rule'} or not all(map(_valid_token, request.query.values())):
            return respond('invalid_selection', 400)
        if not pin:
            return respond('disabled', 200)
        try:
            async with asyncio.timeout(15):
                args = (request.query['zone'], request.query['rule'])
                binding = await resolve_scope(*args)
                if binding is None:
                    return respond('binding_unverified', 404)
                scope, seconds = binding
                result = await asyncio.to_thread(read_review, data_dir, pin, scope, seconds)
                if await resolve_scope(*args) != binding:
                    return respond('binding_changed', 409)
        except (TimeoutError, ValueError, OSError):
            return respond('unavailable', 503)
        return web.json_response(result, headers=headers)
    app.router.add_get('/api/v1/habitus-follow-on-review', review, allow_head=False)
