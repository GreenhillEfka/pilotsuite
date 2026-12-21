"""Isolated preview proof, never starts Home Assistant or dispatches."""
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
from types import SimpleNamespace as NS

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import Binding
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo
from custom_components.pilotsuite_single_action.native_undo_range import LiveLeaf,RecentSwitch,preview_undo_range


def run():
    t=datetime(2026,12,21,11,0,tzinfo=timezone.utc)
    clock=[100]
    witnesses=NativeTurnOnUndo(clock=lambda:clock[0])
    connection=NS(user=NS(id='owner'),refresh_token_id='session')
    other=NS(user=connection.user,refresh_token_id='session')
    zone='binary_sensor.demo_zone'
    events=[]
    states={}
    for i in range(5):
        at=t-timedelta(seconds=i)
        entity=f'light.leaf_{i}'
        binding=Binding(zone,f'registry_{i}',f'revision_{i}',entity)
        before=NS(state='off',last_updated=at-timedelta(seconds=99))
        context=f'witness-context-{i}'
        witness=witnesses.record(connection,binding,before,context)
        state=NS(entity_id=entity,state='on',attributes={},last_changed=at,last_updated=at,context=NS(id=context))
        events.append(RecentSwitch(f'event_{i}',zone,entity,at,witness))
        states[entity]=LiveLeaf(binding,at,state,42+i)

    def plan(n,*,history=None,selection=None,actor=connection,live=None):
        rows=events if history is None else history
        return preview_undo_range(zone=zone,newest_first=rows,
            selected=tuple(row.id for row in rows[:n]) if selection is None else selection,
            resolve_live=lambda row:(states if live is None else live).get(row.entity),
            verify_witness=lambda key,binding,state:witnesses.matches(key,actor,binding,state))

    for size in (2,3,4,5):
        preview=plan(size)
        assert tuple(row.grant_epoch for row in preview.rows)==tuple(range(42,42+size))
        shown=preview.display()
        assert shown['status']=='preview_only' and shown['execution_available'] is False
        assert shown['atomic'] is False and shown['confirmation_required'] is True
        assert len(shown['actions'])==size and shown['actions'][0]['at']==t.isoformat()
        assert 'receipt' not in repr(shown) and 'witness' not in repr(shown)
    assert plan(2), 'preview never consumes witnesses'
    assert plan(1) is None
    assert plan(2,selection=('event_0','event_2')) is None
    assert plan(2,actor=other) is None
    a,b,*tail=events
    assert plan(2,history=[a,replace(b,witness=None),*tail]) is None
    assert plan(2,history=[a,replace(b,entity=a.entity),*tail]) is None
    assert plan(2,history=[a,replace(b,at=a.at),*tail]) is None
    assert plan(2,history=[a,replace(b,zone='binary_sensor.other'),*tail]) is None
    assert plan(2,history=[a,replace(b,witness=a.witness),*tail]) is None
    original=states[b.entity]
    for denied in (
        None,
        replace(original,grant_epoch=-1),
        replace(original,binding=replace(original.binding,revision='stale')),
        replace(original,binding=replace(original.binding,registry_id=states[a.entity].binding.registry_id)),
        replace(original,reported=t),
        replace(original,state=NS(**{**vars(original.state),'context':NS(id='later-manual-change')})),
        replace(original,state=NS(**{**vars(original.state),'attributes':{'entity_id':['light.other']}})),
    ):
        assert plan(2,live={**states,b.entity:denied}) is None
    clock[0]+=121
    assert plan(2) is None
    print('PASS preview 2–5, exact actor and leaf witnesses, stale/conflict/unsupported refusal; no execution')


if __name__=='__main__':
    run()
