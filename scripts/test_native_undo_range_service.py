"""Test native range WS handler's call path without dispatch or a running home."""
import asyncio
from datetime import datetime,timedelta,timezone
from pathlib import Path
import sys
from types import SimpleNamespace as NS

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from custom_components.pilotsuite_single_action import Binding
from custom_components.pilotsuite_single_action.native_turnon_undo import NativeTurnOnUndo
from custom_components.pilotsuite_single_action.native_undo_range_service import preview_recent_range


async def run():
    owner=NS(id='owner',permissions=NS(check_entity=lambda *_:True))
    connection=NS(user=owner,refresh_token_id='session')
    zone='binary_sensor.demo_zone'
    report={'zone':zone,'actions':[]}
    states,entries,decisions={},{},{}
    witnesses=NativeTurnOnUndo(clock=lambda:100)
    t=datetime(2026,12,21,11,0,tzinfo=timezone.utc)
    for i in range(3):
        at=t-timedelta(seconds=i)
        entity=f'light.leaf_{i}'
        binding=Binding(zone,f'registry_{i}',f'rev_{i}',entity)
        decisions[(owner.id,zone,binding.registry_id,'turn_off',binding.revision)]=1
        ctx=f'context_{i}'
        witnesses.record(connection,binding,NS(state='off',last_updated=at-timedelta(seconds=9)),ctx)
        state=NS(entity_id=entity,state='on',attributes={},last_changed=at,last_updated=at,context=NS(id=ctx))
        states[entity]=(binding,state)
        entries[entity]=NS(id=binding.registry_id,entity_id=entity,domain='light',disabled=False,
            hidden_by=None,entity_category=None,platform='test_leaf')

        report['actions'].append({'id':f'{entity}|{at.isoformat()}|off>on','at':at.isoformat()})
    current_owner=[owner]
    scope=[set(states)]
    hass=NS()
    async def executor(fn,*args):return fn(*args)
    hass.async_add_executor_job=executor

    class Source:
        _hass=hass
        _guard=asyncio.Lock()
        _ledger=NS(decision=decisions.get)
        peer=NS(allows=lambda *_:True,domains=('light',))
        async def _principal(self,conn):return current_owner[0]
        def _active(self):return True
        async def _binding_matches(self,binding):return states[binding.member_id][0]==binding
        def _registry_entry(self,key):return next((r for r in entries.values() if r.id==key),None)
        def _key(self,who,binding,verb):return who,binding.zone_id,binding.registry_id,verb,binding.revision
    source=Source()
    async def read_history(anchor,entities):
        assert anchor==zone and entities==scope[0]
        return report
    async def prove(probes):return frozenset(probes)
    ids=[row['id'] for row in report['actions']]
    async def preview(selected=ids,evidence=prove):
        return await preview_recent_range(connection,zone,selected,source=source,
            scope_for=lambda _user,anchor:set(scope[0]) if anchor==zone else None,
            read_history=read_history,prove=evidence,witnesses=witnesses,
            resolve=lambda _h,_zone,entity:states.get(entity),
            registry=NS(async_get=entries.get),capable=lambda *_:True,
            policy_read='read',policy_control='control')
    shown=await preview()
    assert shown and shown['execution_available'] is False
    assert [row['id'] for row in shown['actions']]==ids
    assert await preview() and await preview(ids[1:]) is None
    async def change_owner(probes):
        current_owner[0]=NS(id='another')
        return frozenset(probes)
    assert await preview(evidence=change_owner) is None
    current_owner[0]=owner
    async def change_scope(probes):
        scope[0].remove('light.leaf_2')
        return frozenset(probes)
    assert await preview(evidence=change_scope) is None
    scope[0]=set(states)
    async def change_session(probes):
        connection.refresh_token_id='other'
        return frozenset(probes)
    assert await preview(evidence=change_session) is None
    connection.refresh_token_id='session'
    async def change_grant(probes):
        decisions.clear()
        return frozenset(probes)
    assert await preview(evidence=change_grant) is None
    print('PASS preview-only native orchestration; stale selection, actor/session/scope and revoked grant denied after Recorder await')

if __name__=='__main__':
    asyncio.run(run())
