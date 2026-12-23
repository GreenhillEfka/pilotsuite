"""Conservative proof for a literal native numeric-state Lux dependency."""
from fractions import Fraction
import hashlib
import json
import re

HELPER=re.compile(r'input_number\.[a-z0-9_]{1,128}')
SENSOR=re.compile(r'sensor\.[a-z0-9_]{1,128}')


def grid(attrs, observed):
    if (type(attrs) is not dict or attrs.get('unit_of_measurement')!='lx'
            or any(type(attrs.get(k)) not in (int,float) for k in ('min','max','step'))):
        return None
    if type(observed) not in (str,int,float) or len(str(observed))>32:return None
    try:
        lo,hi,step,value=[Fraction(str(n)) for n in (*(attrs[k] for k in ('min','max','step')),observed)]
    except (ValueError,ZeroDivisionError):
        return None
    if not (0<=lo<hi<=1000000 and 1<=step<=hi-lo and lo<=value<=hi
            and all(n.denominator==1 for n in (lo,hi,step,value)) and (value-lo)%step==0):return None
    return tuple(map(int,(lo,hi,step,value)))


def declared_bound(doc, *, config_key, helper, sensors):
    if (type(doc) is not dict or type(config_key) is not str or doc.get('id')!=config_key
            or 'use_blueprint' in doc or type(helper) is not str or not HELPER.fullmatch(helper)
            or type(sensors) not in (set,frozenset)):return None
    hits=[]
    for section,old,spec in (('triggers','trigger',('trigger','platform')),('conditions','condition',('condition',))):
        if section in doc and old in doc:return None
        rows=doc.get(section,doc.get(old,[]))
        if type(rows) is not list or len(rows)>128:return None
        for index,row in enumerate(rows):
            if type(row) is not dict:return None
            if helper not in (row.get('above'),row.get('below')):continue
            kinds=[row[key] for key in spec if key in row]
            bounds=[key for key in ('above','below') if row.get(key)==helper]
            sensor=row.get('entity_id')
            if (kinds!=['numeric_state'] or len(bounds)!=1 or type(sensor) is not str or not SENSOR.fullmatch(sensor)
                    or sensor not in sensors or row.get('enabled',True) is not True
                    or set(row)-set(spec)-{'entity_id',bounds[0],'id','alias','enabled','for'}):return None
            hits.append((section,index,bounds[0],sensor))
    if len(hits)!=1:return None
    try:
        data=json.dumps(doc,ensure_ascii=True,allow_nan=False,sort_keys=True,separators=(',',':')).encode()
    except (ValueError,TypeError,RecursionError):
        return None
    if len(data)>128*1024 or data.count(helper.encode())!=1:return None
    return (*hits[0],hashlib.sha256(data).hexdigest())


def condition_projection(evidence, *, helper, attrs, observed, binding_revision):
    """Only a reviewed loaded top-level literal condition, never a trigger guess."""
    if (type(evidence) is not tuple or len(evidence)!=9 or type(helper) is not str or not HELPER.fullmatch(helper)
            or type(binding_revision) is not str or not re.fullmatch(r'[a-f0-9]{64}',binding_revision)):
        return None
    owner,sensor,rule_id,sensor_id,section,index,bound,proof_sensor,config_revision=evidence
    if (section!='conditions' or not isinstance(owner,str) or not re.fullmatch(r'automation\.[a-z0-9_]{1,128}',owner)
            or not isinstance(sensor,str) or not SENSOR.fullmatch(sensor) or proof_sensor!=sensor
            or type(rule_id) is not str or not rule_id or type(sensor_id) is not str or not sensor_id or type(index) is not int or not 0<=index<128
            or bound not in ('above','below') or not isinstance(config_revision,str)
            or not re.fullmatch(r'[a-f0-9]{64}',config_revision)):
        return None
    current=grid(attrs,observed)
    if current is None:return None
    return {'kind':'lux_condition','lx':current[3],'unit':'lx','condition_scope':'global',
            'condition_index':index,'condition_sensor':sensor,'condition_bound':bound,
            'config_revision':config_revision,'binding_revision':binding_revision}
