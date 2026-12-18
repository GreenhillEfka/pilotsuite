"""Private, read-only snapshot of operator-reviewed new routine evidence."""
import asyncio
from datetime import date
from hashlib import sha256
from hmac import compare_digest
import json
from pathlib import Path
import re
import sqlite3

from .core.follow_on_feedback import DECISIONS, read_feedback, save_feedback

from aiohttp import web, ClientError

from .core.reviewed_product_runs import _read_bytes, _reject_constant, _unique_object
from .core.routine_discovery import Opportunity, RoutineScope, discover_routine
from .core.zone_logic import Changed
from .ha.client import HomeAssistantError

FILE = 'reviewed-routines.json'
PIN = re.compile(r'[a-f0-9]{64}')
ANCHOR = re.compile(r'binary_sensor\.[a-z0-9_]{1,128}')


def read_catalog(data_dir, pin, authority):
    try:
        raw = _read_bytes(Path(data_dir), filename=FILE)
        if not compare_digest(sha256(raw).hexdigest(), pin):
            return {'status': 'invalid'}
        doc = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object, parse_constant=_reject_constant)
        if (type(doc) is not dict or set(doc) != {'schema', 'reviews'}
                or doc['schema'] != 'pilotsuite-reviewed-routines-v1'
                or type(doc['reviews']) is not list or len(doc['reviews']) > 64):
            return {'status': 'invalid'}
        zone, revision, native, members = authority
        selected = []
        seen = set()
        for row in doc['reviews']:
            if (type(row) is not dict or set(row) != {'scope', 'period', 'split_day', 'coverage', 'opportunities'}
                    or type(row['scope']) is not dict or type(row['opportunities']) is not list
                    or len(row['opportunities']) > 400):
                return {'status': 'invalid'}
            binding = RoutineScope(**row['scope'])
            key = (binding, row['period'])
            if key in seen:
                return {'status': 'invalid'}
            seen.add(key)
            if (binding.zone_id, binding.zone_revision, binding.native_revision) != (zone, revision, native):
                continue
            if binding.input_id not in members or binding.output_id not in members:
                continue
            opportunities = [Opportunity(binding, date.fromisoformat(r['day']), row['period'], r['status'])
                             for r in row['opportunities']
                             if type(r) is dict and set(r) == {'day', 'status'}]
            if len(opportunities) != len(row['opportunities']):
                return {'status': 'invalid'}
            result = discover_routine(binding, opportunities, period=row['period'],
                                      split_day=date.fromisoformat(row['split_day']), native_coverage=row['coverage'])
            selected.append(dict(result, period=row['period'], input_id=binding.input_id, output_id=binding.output_id))
        return {'status': 'current' if selected else 'scope_unreviewed', 'reviews': selected}
    except (ValueError, KeyError, TypeError, RecursionError, OverflowError):
        return {'status': 'invalid'}
    except OSError:
        return {'status': 'unavailable'}


def register_routine_review(app, *, data_dir, pin, read_authority, read_native=None, native_enabled=False, feedback_path=None):
    async def review(request):
        def reply(status, code=200, **details):
            return web.json_response({'status': status, 'execution_allowed': False, **details},
                                     status=code, headers={'Cache-Control': 'no-store'})
        if len(request.query) != 1 or set(request.query) != {'zone'} or not ANCHOR.fullmatch(request.query['zone']):
            return reply('invalid_selection', 400)
        writing = request.method == 'POST'
        payload = None
        if writing:
            if (request.headers.getall('X-PilotSuite-Intent', []) != ['routine-feedback']
                    or request.headers.getall('Sec-Fetch-Site', []) not in ([], ['same-origin'])):
                return reply('forbidden', 403)
            try:
                payload = await request.json(loads=lambda text: json.loads(text, object_pairs_hook=_unique_object))
                if (type(payload) is not dict or set(payload) != {'candidate','revision','decision'}
                        or not isinstance(payload['candidate'],str) or not PIN.fullmatch(payload['candidate'])
                        or payload['decision'] not in DECISIONS or type(payload['revision']) is not int
                        or not 0 <= payload['revision'] < 2**53):
                    raise ValueError()
            except (ValueError,TypeError,RecursionError):
                return reply('invalid_feedback',400)
        pinned = isinstance(pin,str) and PIN.fullmatch(pin) is not None
        if not pinned and not native_enabled:
            return reply('disabled')
        try:
            async with asyncio.timeout(30):
                anchor = request.query['zone']
                auth = await read_authority(anchor)
                if auth is None:
                    return reply('binding_unverified', 404)
                result = await asyncio.to_thread(read_catalog, data_dir, pin, auth) if pinned else {'status':'scope_unreviewed'}
                native = await read_native(anchor,auth) if native_enabled and read_native else []
                if auth != await read_authority(anchor):
                    return reply('binding_changed', 409)
                if native:
                    pairs = {(row['input_id'],row['output_id'],row['period']) for row in native}
                    others = [row for row in result.get('reviews',()) if
                              (row['input_id'],row['output_id'],row['period']) not in pairs]
                    result = {'status':'current', 'reviews':native+others}
                for row in result.get('reviews', ()):
                    if feedback_path is None:
                        continue
                    family = sha256(json.dumps(['routine-v1', anchor, *auth[:3], row['input_id'],
                                               row['output_id'],row['period']], separators=(',',':')).encode()).hexdigest()
                    candidate = sha256(json.dumps([family,row,pin],sort_keys=True,separators=(',',':')).encode()).hexdigest()
                    row.pop('evidence_revision', None)
                    feedback = await asyncio.to_thread(read_feedback,feedback_path,family)
                    if writing and compare_digest(candidate,payload['candidate']):
                        if row['status'] != 'reviewable' and payload['decision'] != 'unset':
                            return reply('candidate_changed',409)
                        saved = await asyncio.to_thread(save_feedback,feedback_path,family,
                                                       payload['decision'],payload['revision'])
                        if saved is None:
                            return reply('feedback_changed',409)
                        return reply('current',feedback={'candidate':candidate,**saved},proactive_eligible=False)
                    if row['status'] == 'reviewable' or feedback['decision'] != 'unset':
                        row['feedback'] = {'candidate':candidate,**feedback}
                        row['proactive_eligible'] = row['status']=='reviewable' and feedback['decision']=='unset'
                if writing:
                    return reply('candidate_changed',409)
                return reply(**result, source='native_observation' if native else 'operator_reviewed_catalog')
        except Changed:
            return reply('binding_changed', 409)
        except (HomeAssistantError, ClientError, TimeoutError, ValueError, TypeError, RecursionError, OSError, sqlite3.Error):
            return reply('unavailable', 503)

    app.router.add_get('/api/v1/habitus-routine-review', review, allow_head=False)
    app.router.add_post('/api/v1/habitus-routine-review', review)
