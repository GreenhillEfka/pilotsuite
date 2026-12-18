"""Canonical read-only follow-on review. A pin authenticates reviewed inputs, not causality."""
import asyncio
from dataclasses import asdict
from hashlib import sha256
from hmac import compare_digest
import json
from pathlib import Path
import re
import sqlite3

from aiohttp import web

from .core.brain_replay import timestamp
from .core.follow_on_advisory import Episode, Scope, follow_on_advisory
from .core.follow_on_receipts import Coverage, DeviceOff, NativeOff, compile_episode
from .core.follow_on_feedback import DECISIONS, read_feedback, save_feedback
from .core.reviewed_product_runs import _read_bytes, _reject_constant, _unique_object

FILE = 'reviewed-follow-on.json'
SCHEMA = 'pilotsuite-reviewed-follow-on-v1'
RECEIPT_SCHEMA = 'pilotsuite-reviewed-follow-on-v2'
TOKEN = re.compile(r'[A-Za-z0-9._:-]{1,128}')
TIMES = ('departure', 'native_off', 'output_off', 'coverage_until')
FLAGS = ('exact_native_trace', 'independent_occupancy', 'protected_or_manual')


def _valid_token(value):
    return isinstance(value, str) and TOKEN.fullmatch(value) is not None



def _read_receipt(binding, row, ep):
    if type(ep) is not dict or set(ep) != {'native', 'device', 'coverage'}:
        raise ValueError('invalid receipt')
    native = dict(ep['native'])
    device = dict(ep['device'])
    coverage = dict(ep['coverage'])
    for item, keys in ((native, ('departure', 'dispatch')), (device, ('time',)), (coverage, ('start', 'end'))):
        for key in keys:
            item[key] = timestamp(item[key])
    if coverage.get('first_return') is not None:
        coverage['first_return'] = timestamp(coverage['first_return'])
    return compile_episode(binding, anchor=row['anchor'], independent_signal=row['independent_signal'],
        output=row['output'], current_seconds=row['current_seconds'],
        native=NativeOff(binding, **native), device=DeviceOff(binding, **device),
        coverage=Coverage(binding, **coverage))

def read_review(data_dir, pin, scope, current_seconds, receipt_authority=None):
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
        if (type(doc) is not dict or set(doc) != {'schema', 'reviews'} or doc['schema'] not in (SCHEMA, RECEIPT_SCHEMA)
                or type(doc['reviews']) is not list or len(doc['reviews']) > 64):
            raise ValueError('invalid catalog')
        selected, seen = None, set()
        typed = doc['schema'] == RECEIPT_SCHEMA
        keys = {'scope', 'current_seconds', 'candidate_seconds', 'episodes'}
        if typed:
            keys |= {'anchor', 'independent_signal', 'output'}
        for row in doc['reviews']:
            if (type(row) is not dict or set(row) != keys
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
                if typed:
                    episodes.append(_read_receipt(binding, row, ep))
                    continue
                if (type(ep) is not dict or set(ep) != {'trace_id', 'first_return', *TIMES, *FLAGS}
                        or not _valid_token(ep['trace_id']) or not all(type(ep[k]) is bool for k in FLAGS)):
                    raise ValueError('invalid episode')
                episodes.append(Episode(scope=binding, trace_id=ep['trace_id'],
                    **{k: timestamp(ep[k]) for k in TIMES}, **{k: ep[k] for k in FLAGS},
                    first_return=timestamp(ep['first_return']) if ep['first_return'] is not None else None))
            if binding == scope and row['current_seconds'] == current_seconds:
                if typed and (receipt_authority is None
                        or (row['anchor'], row['output']) != receipt_authority[:2]
                        or row['independent_signal'] not in receipt_authority[2]):
                    return {'status': 'binding_unverified', 'executable': False}
                selected = (row, episodes)
        if selected is None:
            return {'status': 'scope_unreviewed', 'executable': False}
        row, episodes = selected
        result = follow_on_advisory(scope, episodes, current_seconds=current_seconds,
                                    candidate_seconds=row['candidate_seconds'])
        if 'scope' in result:
            result['scope'] = asdict(result['scope'])
            result['source'] = 'operator_reviewed_receipts' if typed else 'operator_reviewed_catalog'
        return result
    except (KeyError, ValueError, TypeError, RecursionError, OverflowError):
        return {'status': 'invalid', 'executable': False}
    except OSError:
        return {'status': 'unavailable', 'executable': False}


def register_follow_on_review(app, *, data_dir, pin, resolve_scope, feedback_path=None):
    """Resolver returns (Scope, current fixed seconds) only for current authorized native bindings."""
    async def review(request):
        headers = {'Cache-Control': 'no-store'}
        def respond(status, code):
            return web.json_response({'status':status, 'executable': False}, status=code, headers=headers)
        if len(request.query) != 2 or set(request.query) != {'zone', 'rule'} or not all(map(_valid_token, request.query.values())):
            return respond('invalid_selection', 400)
        writing = request.method == 'POST'
        payload = None
        if writing:
            if (request.headers.getall('X-PilotSuite-Intent', []) != ['follow-on-feedback']
                    or request.headers.getall('Sec-Fetch-Site', []) not in ([], ['same-origin'])
                    or request.content_type != 'application/json'):
                return respond('feedback_forbidden', 403)
            try:
                payload = json.loads(await request.read(), object_pairs_hook=_unique_object, parse_constant=_reject_constant)
                if (type(payload) is not dict or set(payload) != {'candidate', 'decision', 'revision'}
                        or not isinstance(payload['candidate'], str)
                        or not re.fullmatch(r'[a-f0-9]{64}', payload['candidate'])
                        or payload['decision'] not in DECISIONS
                        or type(payload['revision']) is not int or not 0 <= payload['revision'] < 2**53-1):
                    raise ValueError('invalid feedback')
            except (ValueError, RecursionError):
                return respond('invalid_feedback', 400)
        if not pin:
            return respond('disabled', 200)
        try:
            async with asyncio.timeout(15):
                args = (request.query['zone'], request.query['rule'])
                binding = await resolve_scope(*args)
                if binding is None:
                    return respond('binding_unverified', 404)
                scope, seconds, *authorities = binding
                args_for_review = (data_dir, pin, scope, seconds, *authorities)
                result = await asyncio.to_thread(read_review, *args_for_review)
                if await resolve_scope(*args) != binding:
                    return respond('binding_changed', 409)
                if feedback_path is not None and result['status'] == 'review_candidate':
                    key = sha256(json.dumps([pin, asdict(scope), seconds, result['candidate_seconds']],
                                            sort_keys=True, separators=(',', ':')).encode()).hexdigest()
                    if writing:
                        if not compare_digest(payload['candidate'], key):
                            return respond('candidate_changed', 409)
                        feedback = await asyncio.to_thread(save_feedback, feedback_path, key,
                                                           payload['decision'], payload['revision'])
                        if feedback is None:
                            return respond('feedback_changed', 409)
                    else:
                        feedback = await asyncio.to_thread(read_feedback, feedback_path, key)
                    result['feedback'] = {'candidate': key, **feedback}
                elif writing:
                    return respond('candidate_unverified', 409)
        except (TimeoutError, ValueError, OSError, sqlite3.Error):
            return respond('unavailable', 503)
        return web.json_response(result, headers=headers)
    app.router.add_get('/api/v1/habitus-follow-on-review', review, allow_head=False)
    app.router.add_post('/api/v1/habitus-follow-on-review', review)
