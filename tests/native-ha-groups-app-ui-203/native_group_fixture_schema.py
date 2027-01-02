"""Exact synthetic group setup payloads for pinned native Core only.
This is not a product adapter or generic Options client. All requests made
from these payloads are confined to the new artificial pre-observation HA
fixture, whose selected sources are known and initially visible.
"""
from pathlib import Path
import hashlib

GROUP_CONFIG_FLOW_BLOB='3f878d43e7ad80ce7e44ea0901bbb6e15a279d17'


def verify_pinned_group_schema(path):
    p=Path(path);assert p.is_file() and not p.is_symlink() and p.resolve()==p
    raw=p.read_bytes();assert hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()==GROUP_CONFIG_FLOW_BLOB


def fixture_group_inputs(kind,title,member_ids,options):
    # Native pinned group/config_flow.py SENSOR_CONFIG_SCHEMA accepts type,
    # but NOT ignore_non_numeric. That member belongs in SENSOR_OPTIONS.
    # Reject anything outside the two artificial source types and the fixed
    # fixture methods. Do not silently drop fields or change group semantics.
    assert type(title) is str and title.startswith('PS Lab ')
    assert type(member_ids) is list and len(member_ids)==2 and len(set(member_ids))==2
    assert all(type(mid) is str and mid.startswith(kind+'.ps_lab_') for mid in member_ids)
    basic={'name':title,'entities':list(member_ids),'hide_members':False}
    if kind=='binary_sensor':
        assert options=={'all':False} and type(options['all']) is bool
        create={**basic,'all':False};configure=None;expected={'group_type':kind,**create}
    elif kind=='sensor':
        assert options=={'type':'mean','ignore_non_numeric':True} and type(options['ignore_non_numeric']) is bool
        create={**basic,'type':'mean'}
        configure={'entities':list(member_ids),'hide_members':False,'type':'mean','ignore_non_numeric':True}
        expected={'group_type':kind,**create,'ignore_non_numeric':True}
    else:raise AssertionError('unsupported artificial fixture group type')
    return create,configure,expected
