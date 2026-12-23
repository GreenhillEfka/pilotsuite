"""Logic fixture only; genuine Core paired executor/route check is separate."""
import asyncio
from dataclasses import dataclass
from datetime import datetime,timezone,timedelta
import importlib
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import AsyncMock

package=types.ModuleType('scene_live_runtime_fixture')
package.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action')]
sys.modules[package.__name__]=package
mod=importlib.import_module(package.__name__+'.native_scene_live_test')
undo=importlib.import_module(package.__name__+'.native_turnon_undo')
N=types.SimpleNamespace

@dataclass(frozen=True)
class Binding:
    zone_id:str='binary_sensor.zone'
    member_id:str='light.fixture'
    registry_id:str='registry'
    revision:str='revision'

class SceneLiveRuntimeTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.binding=Binding();self.anchor=self.binding.zone_id;self.entity=self.binding.member_id
        self.at=datetime(2026,1,1,tzinfo=timezone.utc);self.clock=0;self.epoch=5;self.enabled=True;self.has_pair=True
        self.state=self.sample('off','before');self.calls=[];self.user=N(id='admin',is_admin=True,permissions=N(check_entity=lambda *_:True));self.connection=N(user=self.user,refresh_token_id='session',subscriptions={})
        self.row=N(id='registry',entity_id=self.entity,domain='light',platform='fixture',disabled=False,hidden_by=None,entity_category=None)
        self.witness=undo.NativeTurnOnUndo(clock=lambda:self.clock)
        self.source=N(_guard=asyncio.Lock(),_active=lambda:True,_principal=AsyncMock(side_effect=lambda _:self.user),
            peer=N(allows=lambda *_:True),_key=lambda actor,binding,op:(actor,binding.zone_id,binding.registry_id,op,binding.revision))
        async def snapshot(_call,keys):
            self.assertTrue(self.source._guard.locked());return self.epoch,frozenset(keys if self.has_pair else keys[:1])
        self.source._ledger=N(grant_snapshot=lambda keys:None)
        self.source._hass=N(async_add_executor_job=snapshot,states=N(get=lambda _:self.state))
        async def submit(connection,message,binding,leaf,deadline,**kw):
            self.assertTrue(self.source._guard.locked());self.assertIs(leaf.state,self.state);self.assertLess(self.clock,deadline)
            before=self.state;restore=kw.get('restore',False);self.calls.append('off' if restore else 'on');ctx='restored' if restore else 'dispatch'
            self.at+=timedelta(seconds=1);self.state=self.sample('off' if restore else 'on',ctx)
            return {'status':'submitted','context':ctx,**({} if restore else {'undo_candidate':self.witness.record(connection,binding,before,ctx)})}
        executor=N(_source=self.source,_turn_on_undo=self.witness,_submit_scene_leaf=submit)
        self.runtime=mod.SceneLiveTest(self.source,executor,registry=N(async_get=lambda _:self.row),
            resolve=lambda _h,a,e:(self.binding,self.state) if a==self.anchor and e==self.entity else None,
            capable=lambda *_:True,enabled=lambda:self.enabled,policy_read='read',policy_control='control',clock=lambda:self.clock)
        self.desired=[{'entity':self.entity,'state':'on'}]

    def sample(self,state,context):return N(entity_id=self.entity,state=state,last_updated=self.at,last_changed=self.at,
        context=N(id=context),attributes={'supported_color_modes':['onoff'],**({'color_mode':'onoff'} if state=='on' else {})})
    async def prep(self):return await self.runtime.prepare(self.connection,self.anchor,self.desired)
    async def confirm(self,ticket,**overrides):
        args=dict(anchor=self.anchor,desired=self.desired,confirmed=True,receipt=ticket['receipt'],fingerprint=ticket['fingerprint']);args.update(overrides)
        return await self.runtime.confirm(self.connection,args)
    async def restore(self,ticket,**overrides):
        args=dict(anchor=self.anchor,receipt=ticket['undo'],confirmed=True);args.update(overrides)
        return await self.runtime.restore(self.connection,args)

    async def test_explicit_trial_and_exact_undo(self):
        self.assertIsNone(mod.register_scene_live_test(None,None,None,registry=None,resolve=None,capable=None))
        review=await self.prep();self.assertEqual(review['status'],'ready');self.assertEqual(self.calls,[])
        result=await self.confirm(review);self.assertEqual(result['status'],'observed');self.assertEqual(self.calls,['on'])
        self.assertEqual((await self.confirm(review))['status'],'unavailable')
        self.assertEqual((await self.restore(result))['status'],'restored');self.assertEqual(self.calls,['on','off'])
        self.assertEqual((await self.restore(result))['status'],'unavailable')

    async def test_no_pair_or_grant_revocation_or_scope_change_or_stale(self):
        self.has_pair=False;self.assertEqual((await self.prep())['status'],'unavailable');self.has_pair=True
        for mutation in ('revoke','epoch','state','role','scope','session','expiry','decline'):
            review=await self.prep();self.assertEqual(review['status'],'ready',mutation)
            previous=self.binding
            if mutation=='revoke':self.has_pair=False
            elif mutation=='epoch':self.epoch+=1
            elif mutation=='state':self.state=self.sample('off','before')
            elif mutation=='role':self.user.is_admin=False
            elif mutation=='scope':self.binding=Binding(revision='changed')
            elif mutation=='session':self.connection.refresh_token_id='different'
            elif mutation=='expiry':self.clock+=11
            self.assertEqual((await self.confirm(review,confirmed=mutation!='decline'))['status'],'unavailable',mutation)
            self.assertEqual(self.calls,[])
            self.has_pair=True;self.user.is_admin=True;self.binding=previous;self.connection.refresh_token_id='session'
        self.assertEqual((await self.runtime.prepare(self.connection,self.anchor,[dict(entity=self.entity,state='on',brightness=128)]))['status'],'unavailable')

    async def test_undo_context_change_or_policy_change(self):
        for reason in ('manual','epoch','expire','revoke'):
            self.state=self.sample('off','before');review=await self.prep();result=await self.confirm(review)
            self.assertEqual(result['status'],'observed')
            if reason=='manual':self.state=self.sample('on','other context')
            elif reason=='epoch':self.epoch+=1
            elif reason=='expire':self.clock+=61
            elif reason=='revoke':self.has_pair=False
            self.assertEqual((await self.restore(result))['status'],'unavailable');self.has_pair=True
        self.assertEqual(self.calls,['on']*4)

    async def test_changes_during_pair_snapshot_are_refused(self):
        review=await self.prep();original=self.source._hass.async_add_executor_job
        async def change_state(fn,keys):
            value=await original(fn,keys);self.state=self.sample('off','new state');return value
        self.source._hass.async_add_executor_job=change_state
        self.assertEqual((await self.confirm(review))['status'],'unavailable')
        self.assertEqual(self.calls,[])
        self.source._hass.async_add_executor_job=original
        review=await self.prep()
        async def change_role(fn,keys):
            value=await original(fn,keys);self.user.is_admin=False;return value
        self.source._hass.async_add_executor_job=change_role
        self.assertEqual((await self.confirm(review))['status'],'unavailable')
        self.assertEqual(self.calls,[])

    async def test_disconnect_during_paired_snapshot(self):
        review=await self.prep();original=self.source._hass.async_add_executor_job
        async def disconnect(fn,keys):
            value=await original(fn,keys)
            self.connection.subscriptions[self.runtime.subscription_key]()
            self.connection.subscriptions.clear()
            return value
        self.source._hass.async_add_executor_job=disconnect
        self.assertEqual((await self.confirm(review))['status'],'unavailable')
        self.assertEqual(self.calls,[])
        self.assertEqual(self.runtime.operations,{})
