"""Isolated orchestrator check: real plan/witness/receipt code, fake executor.
No HA service dispatch. Genuine Core route coverage is separate in CI.
"""
import asyncio
from dataclasses import dataclass
from datetime import datetime,timedelta,timezone
from pathlib import Path
from types import ModuleType,SimpleNamespace as NS
import sys

package=ModuleType('isolated_native')
package.__path__=[str(Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action')]
sys.modules[package.__name__]=package
from isolated_native.native_scene_live_test import SceneLiveTest
from isolated_native.native_turnon_undo import NativeTurnOnUndo

@dataclass(frozen=True)
class Binding:
    zone_id:str='binary_sensor.demo'
    registry_id:str='registry'
    revision:str='revision'
    member_id:str='light.demo'

async def run():
    binding=Binding();actor=NS(id='owner',is_admin=True,permissions=NS(check_entity=lambda *_:True))
    conn=NS(user=actor,refresh_token_id='session',subscriptions={})
    now=datetime(2026,1,1,tzinfo=timezone.utc)
    def state(power,context,at):
        return NS(entity_id=binding.member_id,state=power,last_updated=at,last_changed=at,context=NS(id=context),
                  attributes={'supported_color_modes':['onoff'],**({'color_mode':'onoff'} if power=='on' else {})})
    states={binding.member_id:state('off','before',now)}
    entry=NS(id=binding.registry_id,entity_id=binding.member_id,domain='light',platform='fixture',disabled=False,hidden_by=None,entity_category=None)
    async def job(fn,*args):return fn(*args)
    grants={'turn_on','turn_off'};epoch=[1];calls=[];mode=['ok']
    class Source:
        _guard=asyncio.Lock()
        _hass=NS(states=states,async_add_executor_job=job)
        peer=NS(allows=lambda *_:True)
        _ledger=NS(grant_snapshot=lambda keys:(epoch[0],frozenset(key for key in keys if key[3] in grants)))
        @staticmethod
        async def _principal(connection):return connection.user
        @staticmethod
        def _active():return True
        @staticmethod
        def _key(actor,binding,op):return (actor,binding.zone_id,binding.registry_id,op,binding.revision)
    source=Source()
    class Executor:
        _source=source
        _turn_on_undo=NativeTurnOnUndo(clock=lambda:10)
        _pending={}
        async def confirm(self,connection,proof,message):
            request=self._pending.pop(actor.id)
            assert request.proof==proof
            calls.append(proof)
            if mode[0]=='refused':return None
            before=states[binding.member_id]
            if mode[0]=='changed_before':before=state('off','changed',now)
            if mode[0]=='revoked':grants.discard('turn_off');epoch[0]+=1
            if mode[0]=='disconnect':
                for callback in list(connection.subscriptions.values()):callback()
            key=self._turn_on_undo.record(connection,binding,before,'command')
            states[binding.member_id]=state('on','foreign' if mode[0]=='foreign' else 'command',now+timedelta(seconds=1))
            return {'status':'submitted','context':'command','undo_candidate':key}
    executor=Executor()
    runtime=SceneLiveTest(source,executor,registry=NS(async_get=lambda entity:entry),
        resolve=lambda *_:(binding,states[binding.member_id]),capable=lambda *_:True,
        enabled=lambda:True,policy_read='read',policy_control='control',clock=lambda:10)
    async def once(case,paired=True,stamp=None):
        grants.clear();grants.add('turn_on')
        if paired:grants.add('turn_off')
        states[binding.member_id]=state('off','before',now);runtime.undo.clear();mode[0]=case
        executor._pending[actor.id]=NS(connection=conn,proof='p'*32,action='turn_on',undo=False,amount=None,binding=binding,
                                      deadline=20,stamp=NS(epoch=epoch[0] if stamp is None else stamp),observed=now)
        count=len(calls)
        answer=await runtime.direct_confirm(conn,'p'*32,{})
        assert len(calls)==count+1
        if answer:assert 'undo_candidate' not in answer
        return answer
    answer=await once('ok');assert answer['witnessed_undo_available'] and len(runtime.undo)==1
    assert (await runtime.timeline(conn,binding.zone_id))['actions'][0]['entity']==binding.member_id
    for case in ['changed_before','revoked','disconnect','foreign','refused']:
        answer=await once(case)
        assert not (answer and answer.get('witnessed_undo_available')) and not runtime.undo,case
    answer=await once('ok',paired=False)
    assert not answer.get('witnessed_undo_available') and not runtime.undo
    grants.add('turn_off');assert (await runtime.timeline(conn,binding.zone_id))['actions']==[]
    answer=await once('ok',stamp=epoch[0]-1)
    assert not answer.get('witnessed_undo_available') and not runtime.undo
    print('PASS direct paired orchestrator: exact before/context/epoch, missing or later grant, revoke, disconnect, refused, single original confirmation')
if __name__=='__main__':asyncio.run(run())
