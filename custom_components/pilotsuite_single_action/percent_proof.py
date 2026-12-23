"""Conservative proof for a reviewed native lighting target, not lamp power."""
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json
import re

ROLE = 'pilotsuite_light_target_percent'
HELPER = re.compile(r'input_number\.[a-z0-9_]{1,128}')
ENTITY = re.compile(r'(automation|script)\.[a-z0-9_]{1,128}')


def _number(raw):
    if type(raw) not in (str,int,float) or len(str(raw))>24:return None
    try:
        value=Decimal(str(raw))
        return int(value) if value.is_finite() and 0<=value<=100 and value==value.to_integral_value() else None
    except (InvalidOperation,ValueError,TypeError):return None


def grid(attrs, observed):
    if attrs.get('unit_of_measurement')!='%' or attrs.get('editable') is not True:return None
    lo,hi,step,value=map(_number,(*(attrs.get(k) for k in ('min','max','step')),observed))
    if None in (lo,hi,step,value) or not (lo<hi and 0<step<=hi-lo and lo<=value<=hi and (value-lo)%step==0):return None
    return [lo,hi,step]


def direct_trigger(doc, config_key, helper):
    if (type(doc) is not dict or type(config_key) is not str or not config_key
            or doc.get('id')!=config_key or 'use_blueprint' in doc):return False
    keys=set(doc)&{'triggers','trigger'}
    rows=doc[next(iter(keys))] if len(keys)==1 else None
    if type(rows) is not list or not 1<=len(rows)<=200:return False
    matching=[]
    for row in rows:
        if type(row) is not dict:return False
        targets=row.get('entity_id')
        if targets==helper or (type(targets) is list and helper in targets):matching.append(row)
    if len(matching)!=1:return False
    row=matching[0]
    return (sum(row.get(k)=='state' for k in ('trigger','platform'))==1
            and not {'trigger','platform'}<=row.keys() and row.get('entity_id')==helper
            and row.get('enabled',True) is True
            and not set(row)-{'trigger','platform','entity_id','id','alias','enabled'})


def consumer_proof(helper, sources):
    """Return loaded literal consumers; never evaluate templates or return raw rules.

    A source is (entity ID, registry identity, native config key, raw config,
    admitted owner). This evidence cannot attest unknown/dynamic consumers.
    """
    if type(helper) is not str or not HELPER.fullmatch(helper) or len(sources)>2048:return None
    owners=[]; revisions=[]; size=0; seen=set()
    for entity,identity,key,doc,owns in sources:
        if (type(entity) is not str or not ENTITY.fullmatch(entity) or entity in seen
                or type(doc) is not dict):return None
        seen.add(entity)
        try:
            data=json.dumps(doc,ensure_ascii=True,allow_nan=False,sort_keys=True,separators=(',',':')).encode()
        except (ValueError,TypeError,RecursionError):return None
        size+=len(data)
        if len(data)>128*1024 or size>24*1024*1024:return None
        # Match complete entity tokens (avoid a longer ID with the same prefix).
        if not re.search(rb"(?<![a-zA-Z0-9_.])"+re.escape(helper.encode())+rb"(?![a-zA-Z0-9_.])",data):continue
        if type(identity) is not str or not identity or type(key) is not str or not key:return None
        revisions.append([entity,identity,key,sha256(data).hexdigest()])
        if len(revisions)>32:return None
        if owns is True and entity.startswith('automation.') and direct_trigger(doc,key,helper):owners.append(entity)
    if len(owners)!=1:return None
    revisions.sort()
    return {'owner':owners[0], 'consumers':[row[0] for row in revisions], 'revisions':revisions}


def trigger_projection(evidence, *, helper, attrs, observed, binding_revision):
    """The proven literal owner trigger, never a downstream lamp dim level."""
    if (type(evidence) is not dict or type(attrs) is not dict or type(helper) is not str or not HELPER.fullmatch(helper)
            or type(binding_revision) is not str or not re.fullmatch(r'[a-f0-9]{64}',binding_revision)):
        return None
    owner=evidence.get('owner');consumers=evidence.get('consumers');rows=evidence.get('revisions');scope=evidence.get('scope')
    if (not isinstance(owner,str) or not re.fullmatch(r'automation\.[a-z0-9_]{1,128}',owner)
            or type(consumers) is not list or type(rows) is not list or not 1<=len(rows)<=32
            or type(scope) is not list or len(scope)!=6 or not all(type(item) is str and item for item in scope[:4])
            or not all(type(item) is list and all(type(value) is str for value in item) for item in scope[4:])):
        return None
    if any(type(row) is not list or len(row)!=4 or type(row[0]) is not str or not ENTITY.fullmatch(row[0])
            or any(type(value) is not str or not value for value in row[1:]) or not re.fullmatch(r'[a-f0-9]{64}',row[3]) for row in rows):
        return None
    if consumers!=[row[0] for row in rows] or len(set(consumers))!=len(consumers):return None
    owners=[row for row in rows if row[0]==owner]
    if len(owners)!=1 or grid(attrs,observed) is None:return None
    return {'kind':'percent_trigger','percent':_number(observed),'unit':'%',
            'config_revision':owners[0][3],'binding_revision':binding_revision}
