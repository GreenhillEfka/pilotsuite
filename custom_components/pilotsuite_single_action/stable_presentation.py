"""Data-only native host presentation contract; no loader or transport.

A SHA digest detects corruption, not origin. Only an independently enrolled
trusted App channel and version source may call this projection. No dynamic
JavaScript, HTML, URLs, generic command, or HA permission is representable.
Production transport remains unregistered until actual Supervisor proof.
"""
from hashlib import sha256
import json
import re

PRESENTATION_CHANNEL_READY=False
SCHEMA='pilotsuite/native-presentation/1'
VERSION=re.compile(r'0\.1\.0-alpha\.[1-9][0-9]{0,3}\Z')
DIGEST=re.compile(r'[a-f0-9]{64}\Z')
MAX_BYTES=65536


def _pairs(items):
    out={}
    for key,value in items:
        if key in out:raise ValueError('duplicate field')
        out[key]=value
    return out


def _text(value,limit):
    return (type(value) is str and 0<len(value)<=limit and value.strip() and
            all(c in '\n\t' or ord(c)>=32 and ord(c)!=127 for c in value) and
            '<' not in value and '>' not in value)


LAYOUT_SCHEMA='pilotsuite/zone-summary-layout/1'
LAYOUT_METRICS=frozenset(('temperature','humidity','illuminance','coverage'))


def validate_layout(value):
    """Only a complete permutation and predefined spacing; never hide a card."""
    if (type(value) is not dict or set(value)!={'schema','order','density'} or value['schema']!=LAYOUT_SCHEMA
            or type(value['order']) is not list or len(value['order'])!=4
            or any(type(key) is not str for key in value['order']) or set(value['order'])!=LAYOUT_METRICS
            or value['density'] not in ('standard','compact')):return None
    return {'schema':LAYOUT_SCHEMA,'order':list(value['order']),'density':value['density']}

def validate_snapshot(raw,*,installed_version,expected_digest,channel_confirmed):
    """Strict data projection, bound to independent current version/hash.

    Callers must never source expected_digest/channel_confirmed from the raw
    bytes or treat a validated data descriptor as executable or authority.
    """
    if (channel_confirmed is not True or type(installed_version) is not str or not VERSION.fullmatch(installed_version)
            or type(expected_digest) is not str or not DIGEST.fullmatch(expected_digest)
            or type(raw) is not bytes or not 1<=len(raw)<=MAX_BYTES or sha256(raw).hexdigest()!=expected_digest):return None
    try:
        value=json.loads(raw.decode('utf-8','strict'),object_pairs_hook=_pairs,
            parse_constant=lambda _:(_ for _ in ()).throw(ValueError('constant')))
        if (type(value) is not dict or set(value) not in ({'schema','version','cards'},{'schema','version','cards','layout'}) or value['schema']!=SCHEMA
                or value['version']!=installed_version or type(value['cards']) is not list or not 1<=len(value['cards'])<=16):return None
        rows=[];seen=set()
        for card in value['cards']:
            if (type(card) is not dict or set(card)!={'key','title','body'} or type(card['key']) is not str
                    or not re.fullmatch(r'[a-z][a-z0-9-]{0,39}',card['key']) or card['key'] in seen
                    or not _text(card['title'],120) or not _text(card['body'],4000)):return None
            seen.add(card['key']);rows.append({key:card[key] for key in ('key','title','body')})
        result={'schema':SCHEMA,'version':installed_version,'cards':rows}
        if 'layout' in value:
            layout=validate_layout(value['layout'])
            if layout is None:return None
            result['layout']=layout
        return result
    except (ValueError,TypeError,UnicodeError,RecursionError):return None
