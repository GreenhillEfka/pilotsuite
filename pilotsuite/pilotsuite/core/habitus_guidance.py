"""Read one explicitly published editorial document; never a source of HA evidence."""
import asyncio
from hashlib import sha256
import json
import os
import re
import stat

from aiohttp import ClientError, ClientSession, ClientTimeout, UnixConnector


MAX_SNAPSHOT = 16_384
_SCHEMA = 'pilotsuite-atlas-editorial-v1'
_TOPIC = 'habitus-evidence'
_PUBLICATION = 'http://localhost/archive/v1/pilotsuite-editorial/habitus-evidence'
_LOCAL = {
    'source': 'local', 'revision': 'builtin-v1', 'reference': None,
    'text': 'Die Hirnkarte trennt HA-Bereichslage, beobachtete Labels und bestätigte Rollen. '
            'Ein Regelverweis zeigt nicht, dass die Regel gelaufen ist. Ohne gebundenen Laufbeleg bleibt das Warum offen.',
}


def _unique_object(pairs):
    value = dict(pairs)
    if len(value) != len(pairs):
        raise ValueError('Duplicate keys')
    return value


def load_habitus_guidance(data_dir, pin):
    """The default and every rejection keep the same bundled explanation available."""
    if pin == '':
        return dict(_LOCAL, atlas_status='disabled')
    if not isinstance(pin, str) or not re.fullmatch(r'[a-f0-9]{64}', pin):
        return dict(_LOCAL, atlas_status='invalid')
    try:
        fd = os.open(data_dir / 'atlas-editorial.json', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, 'rb') as source:
            if not stat.S_ISREG(os.fstat(source.fileno()).st_mode):
                return dict(_LOCAL, atlas_status='invalid')
            raw = source.read(MAX_SNAPSHOT + 1)
    except OSError:
        return dict(_LOCAL, atlas_status='unavailable')
    return _verify(raw, pin, 'atlas_snapshot', 'invalid')


async def read_atlas_guidance(data_dir, pin):
    """A fixed publication over a private Unix socket; no HA or browser credentials."""
    invalid = dict(_LOCAL, atlas_status='live_invalid')
    if not isinstance(pin, str) or not re.fullmatch(r'[a-f0-9]{64}', pin):
        return invalid
    try:
        connector = UnixConnector(path=str(data_dir / 'atlas-editorial' / 'access.sock'))
        async with ClientSession(connector=connector, auto_decompress=False, trust_env=False,
                                 timeout=ClientTimeout(total=2)) as client:
            async with client.get(_PUBLICATION, allow_redirects=False) as response:
                if response.status >= 500:
                    return dict(_LOCAL, atlas_status='live_unavailable')
                if (response.status != 200 or response.content_type != 'application/json'
                        or response.headers.get('Content-Encoding') is not None):
                    return invalid
                try:
                    raw = await response.content.readexactly(MAX_SNAPSHOT + 1)
                except asyncio.IncompleteReadError as end:
                    raw = end.partial
    except (ClientError, OSError, TimeoutError):
        return dict(_LOCAL, atlas_status='live_unavailable')
    return _verify(raw, pin, 'atlas_live', 'live_invalid')


def _verify(raw, pin, source, invalid_status):
    if len(raw) > MAX_SNAPSHOT or sha256(raw).hexdigest() != pin:
        return dict(_LOCAL, atlas_status=invalid_status)
    revision_format = r'[A-Za-z0-9_.:-]{1,96}' if source == 'atlas_live' else r'[A-Za-z0-9_.-]{1,96}'
    try:
        doc = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object)
        if (not isinstance(doc, dict) or set(doc) != {'schema', 'topic', 'revision', 'reference', 'text'}
                or doc['schema'] != _SCHEMA or doc['topic'] != _TOPIC
                or any(not isinstance(doc[key], str) for key in ('reference', 'revision', 'text'))
                or not re.fullmatch(revision_format, doc['revision'])
                or not re.fullmatch(r'[A-Za-z0-9_./:#-]{1,240}', doc['reference'])
                or not doc['text'].strip() or len(doc['text']) > 2000
                or any(ord(char) < 32 and char not in '\n\t' for char in doc['text'])):
            raise ValueError('Invalid editorial envelope')
        doc['text'].encode('utf-8')
    except (ValueError, RecursionError):
        return dict(_LOCAL, atlas_status=invalid_status)
    return {'source': source, 'atlas_status': 'verified',
            'revision': doc['revision'], 'reference': doc['reference'], 'text': doc['text']}
