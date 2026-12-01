"""Ingress view for Atlas ← PilotSuite; no routes are mounted automatically."""
import asyncio
from hashlib import sha256
import json
from pathlib import Path
import re

from aiohttp import ClientError, ClientSession, ClientTimeout, DummyCookieJar, UnixConnector, web

from .core.evidence_bundle import validate_reference
from .core.knowledge_query import Scope


PAGE = '/belege/atlas'
_WEB = Path(__file__).with_name('web')
_PROVIDER = 'http://localhost/api/v1/local-knowledge/'
_CURSOR = re.compile(r'after=([1-9][0-9]{0,18})')
_INT64_MAX = (1 << 63) - 1
_RESPONSE_LIMIT = 256 * 1024
_HEADERS = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; "
                               "connect-src 'self'; base-uri 'none'; form-action 'none'",
}


def _unique_pairs(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('duplicate provider field')
    return result


async def _catalog(socket_path, reader_token, scope, policy, cursor, page_size):
    connector = UnixConnector(path=str(socket_path))
    headers = {'Authorization': f'Bearer {reader_token}'} if reader_token is not None else {}
    async with ClientSession(connector=connector, trust_env=False, auto_decompress=False,
                             cookie_jar=DummyCookieJar(), timeout=ClientTimeout(total=2),
                             headers=headers) as client:
        async def post(operation, body):
            async with client.post(_PROVIDER + operation, json=body, allow_redirects=False) as response:
                if (response.status != 200 or response.content_type != 'application/json'
                        or 'Content-Encoding' in response.headers):
                    raise ValueError('provider refusal')
                try:
                    await response.content.readexactly(_RESPONSE_LIMIT + 1)
                except asyncio.IncompleteReadError as end:
                    return json.loads(end.partial.decode('utf-8'), object_pairs_hook=_unique_pairs)
                raise ValueError('provider response too large')

        page = await post('catalog', {'limit': page_size, 'after': cursor})
        if type(page) is not dict or set(page) != {'references', 'next_after'}:
            raise ValueError('invalid catalog envelope')
        refs, after = page['references'], page['next_after']
        if (type(refs) is not list or len(refs) > page_size or (cursor and not refs)
                or (after is not None and (len(refs) != page_size or type(after) is not int
                                           or not cursor < after <= _INT64_MAX))):
            raise ValueError('incomplete catalog page')

        records, seen = [], set()
        for ref in refs:
            validate_reference(ref, request_scope=scope)
            if (ref['source_kind'] != 'knowledge' or ref['access']['policy_ref'] != policy
                    or ref['provenance']['kind'] not in {'local', 'synthetic'}):
                raise ValueError('unadmitted reference')
            identity = (ref['source_id'], ref['revision'], json.dumps(ref['locator'], sort_keys=True))
            if identity in seen:
                raise ValueError('duplicate reference')
            seen.add(identity)
            detail = await post('detail', {'reference': ref})
            if (type(detail) is not dict or set(detail) != {'reference', 'original_bytes_hex'}
                    or json.dumps(detail['reference'], sort_keys=True) != json.dumps(ref, sort_keys=True)):
                raise ValueError('reference mismatch')
            raw = detail['original_bytes_hex']
            if (type(raw) is not str or re.fullmatch(r'(?:[a-f0-9]{2}){1,16384}', raw) is None
                    or sha256(bytes.fromhex(raw)).hexdigest() != ref['hash']['digest']):
                raise ValueError('unverified original')
            loc = ref['locator']
            locator_text = (loc['passage_id'] if 'passage_id' in loc else
                            f"Zeilen {loc['line_start']}–{loc['line_end']}")
            records.append(detail | {'revision_text': str(ref['revision']), 'locator_text': locator_text})
        return {'source': 'pilotsuite', 'records': records, 'next_after': str(after) if after is not None else None}


def register_product_atlas_reader(app, *, socket_path: Path | None = None, reader_token: str | None = None,
                                  scope: Scope | None = None, policy: str | None = None, page_size: int = 16,
                                  local_page=None):
    """Mount behind the existing Ingress guard, never a public listener.

    Trusted startup configuration supplies the private socket and expected scope
    and policy. By default the provider authorizes the kernel peer UID; the
    optional bearer is only for the existing L417 private publication fixture.
    """
    configured = any(value is not None for value in (socket_path, reader_token, scope, policy))
    invalid_token = reader_token is not None and (
        not isinstance(reader_token, str) or re.fullmatch(r'[A-Za-z0-9_-]{43}', reader_token) is None)
    if (type(page_size) is not int or not 1 <= page_size <= 32 or (local_page is not None and configured)
            or invalid_token or (configured and (not isinstance(socket_path, Path) or not isinstance(scope, Scope)
                                                or not isinstance(policy, str) or not policy))):
        raise ValueError('invalid Atlas reader configuration')
    evidence_scope = scope.evidence_scope() if scope is not None else None

    def asset(filename, content_type):
        async def handler(_request):
            return web.Response(body=(_WEB / filename).read_bytes(), content_type=content_type, headers=_HEADERS)
        return handler

    async def catalog(request):
        def error(code, status):
            return web.json_response({'error': code}, status=status, headers=_HEADERS)

        if request.headers.getall('Sec-Fetch-Site', []) not in ([], ['none'], ['same-origin']):
            return error('cross_origin_read_denied', 403)
        query = request.rel_url.raw_query_string
        match = _CURSOR.fullmatch(query)
        if query and (match is None or int(match[1]) > _INT64_MAX):
            return error('invalid_catalog_cursor', 400)
        cursor = int(match[1]) if match is not None else 0
        if local_page is not None:
            try:
                result, status = await asyncio.wait_for(asyncio.to_thread(local_page, cursor, page_size), 8)
            except TimeoutError:
                return error('publication_unavailable', 503)
            return web.json_response(result, status=status, headers=_HEADERS)
        if not configured:
            return error('publication_not_configured', 503)
        try:
            async with asyncio.timeout(8):
                result = await _catalog(socket_path, reader_token, evidence_scope, policy,
                                        cursor, page_size)
            return web.json_response(result, headers=_HEADERS)
        except (ClientError, OSError, TimeoutError, ValueError, RecursionError, KeyError, TypeError):
            return error('publication_unavailable', 503)

    app.router.add_get(PAGE, asset('product-atlas.html', 'text/html'), allow_head=False)
    app.router.add_get(PAGE + '/catalog', catalog, allow_head=False)
    app.router.add_get(PAGE + '/reader.js', asset('product-atlas.js', 'text/javascript'), allow_head=False)
    app.router.add_get(PAGE + '/reader.css', asset('product-atlas.css', 'text/css'), allow_head=False)
