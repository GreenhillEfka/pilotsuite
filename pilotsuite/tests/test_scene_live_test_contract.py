"""Dormant scene-test planner, one-shot receipt, observed native inverse witness."""
from datetime import datetime,timedelta,timezone
from dataclasses import replace
import importlib
from pathlib import Path
import sys
import types
import unittest

package=types.ModuleType('ps_scene_live_fixture')
package.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action')]
sys.modules[package.__name__]=package
mod=importlib.import_module(package.__name__+'.scene_live_test_contract')
save=importlib.import_module(package.__name__+'.managed_scene_save')
undo=importlib.import_module(package.__name__+'.native_turnon_undo')
N=types.SimpleNamespace


class SceneLiveTestTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.now=0;self.clock=lambda:self.now;self.at=datetime(2026,1,1,tzinfo=timezone.utc)
        self.entity='light.fixture';self.zone='binary_sensor.fixture';self.connection=N(user=N(id='actor'),refresh_token_id='session')
        self.binding=save.ScopeBinding('registry_fixture','revision_fixture')
        self.before=self.state('off','before',self.at)
        self.leaf=mod.TestLeaf(self.entity,self.binding,'native',self.before,True,True,True,True,True,True,True,4,8)
        self.preview=save.Preview('actor','session',self.zone,'scope',{self.entity:self.binding},{self.entity:{'state':'off'}})
        self.capabilities={self.entity:mod.DraftCapability(('onoff',),True,True)}
        self.desired=[{'entity':self.entity,'state':'on'}]

    def state(self,power,context,at):
        return N(entity_id=self.entity,state=power,last_updated=at,last_changed=at,context=N(id=context),
                 attributes={'supported_color_modes':['onoff'],**({'color_mode':'onoff'} if power=='on' else {})})

    def plan(self,leaf=None,desired=None,cap=None,preview=None):
        return mod.plan_scene_test(preview or self.preview,cap or self.capabilities,desired if desired is not None else self.desired,leaf or self.leaf)

    def test_only_one_proven_off_on_leaf_no_generic_commands_or_inverse_guess(self):
        plan=self.plan();self.assertIsNotNone(plan)
        self.assertEqual(plan.display(),{'status':'preview_only','execution_available':False,'undo_available':False,
            'confirmation_required':True,'atomic':False,'entity':self.entity,'from':'off','to':'on','seconds':10})
        for desired in [[],self.desired*2,[dict(entity=self.entity,state='off')],[dict(entity=self.entity,state='on',brightness=128)],
            [dict(entity=self.entity,state='on',color='red')],[dict(entity='light.foreign',state='on')]]:
            self.assertIsNone(self.plan(desired=desired))
        for changed in [dict(platform='group'),dict(platform='template'),dict(platform='switch_as_x'),dict(readable=False),
            dict(controllable=False),dict(can_turn_off=False),dict(visible=False),dict(enabled=False),dict(ordinary=False),
            dict(inverse_epoch=-1),dict(forward_epoch=True),dict(binding=save.ScopeBinding('other','revision_fixture'))]:
            self.assertIsNone(self.plan(leaf=replace(self.leaf,**changed)))
        for changed in [mod.DraftCapability(('brightness',),True,True),mod.DraftCapability(('onoff',),True,False)]:
            self.assertIsNone(self.plan(cap={self.entity:changed}))
        for power in ('on','unavailable'):
            self.assertIsNone(self.plan(leaf=replace(self.leaf,state=self.state(power,'before',self.at))))

    async def test_confirmation_expiry_foreign_and_no_replay(self):
        plan=self.plan();self.assertIsNone(mod.SceneTestReceipts(clock=self.clock).issue(self.connection,plan))
        receipts=mod.SceneTestReceipts(teststand=True,clock=self.clock)
        async def replan():return self.plan()
        receipt=receipts.issue(self.connection,plan)
        async def consume(receipt,**overrides):
            args=dict(zone=self.zone,token=receipt.token,fingerprint=receipt.fingerprint,confirmed=True,replan=replan)
            args.update(overrides);return await receipts.consume(self.connection,**args)
        foreign=N(user=N(id='actor'),refresh_token_id='session')
        self.assertIsNone(await receipts.consume(foreign,zone=self.zone,token=receipt.token,fingerprint=receipt.fingerprint,confirmed=True,replan=replan))
        self.assertEqual(await consume(receipt),plan)
        self.assertIsNone(await consume(receipt))
        for bad in [dict(confirmed=False),dict(fingerprint='0'*64),dict(zone='binary_sensor.other')]:
            receipt=receipts.issue(self.connection,plan);self.assertIsNone(await consume(receipt,**bad));self.assertIsNone(await consume(receipt))
        receipt=receipts.issue(self.connection,plan);self.now=11
        self.assertIsNone(await consume(receipt))

    async def test_exact_state_object_and_both_epoch_changes_revoke_receipt(self):
        plan=self.plan();receipts=mod.SceneTestReceipts(teststand=True,clock=self.clock)
        for leaf in [replace(self.leaf,state=self.state('off','before',self.at)),replace(self.leaf,forward_epoch=5),
                     replace(self.leaf,inverse_epoch=9),replace(self.leaf,binding=save.ScopeBinding('other','new'))]:
            receipt=receipts.issue(self.connection,plan)
            async def replan():return self.plan(leaf=leaf)
            self.assertIsNone(await receipts.consume(self.connection,zone=self.zone,token=receipt.token,fingerprint=receipt.fingerprint,confirmed=True,replan=replan))

    def test_observed_effect_and_actual_native_inverse_witness(self):
        plan=self.plan();native=undo.NativeTurnOnUndo(clock=self.clock)
        binding=types.SimpleNamespace(zone_id=self.zone)
        token=native.record(self.connection,binding,self.before,'dispatch')
        submission={'status':'submitted','context':'dispatch','undo_candidate':token}
        on=self.state('on','dispatch',self.at+timedelta(seconds=1));live=replace(self.leaf,state=on)
        verify=lambda key,scoped,state:scoped==self.binding and native.matches(key,self.connection,binding,state)
        match=mod.observe_scene_test(plan,submission=submission,live=live,witness_matches=verify)
        self.assertEqual(match,mod.TestEffect('observed',True))
        for changed in [replace(live,state=self.state('on','manual',on.last_updated)),replace(live,state=self.before),replace(live,state=self.state('on','dispatch',self.at))]:
            self.assertEqual(mod.observe_scene_test(plan,submission=submission,live=changed,witness_matches=verify),mod.TestEffect('submitted_unconfirmed'))
        self.assertEqual(mod.observe_scene_test(plan,submission=submission,live=replace(live,inverse_epoch=9),witness_matches=verify),mod.TestEffect('observed_no_undo'))
        self.assertEqual(mod.observe_scene_test(plan,submission=submission,live=live,witness_matches=lambda *_:False),mod.TestEffect('observed_no_undo'))
        self.assertTrue(native.consume(token,self.connection,binding,on));self.assertFalse(native.consume(token,self.connection,binding,on))
        self.assertEqual(mod.observe_scene_test(plan,submission=submission,live=live,witness_matches=verify),mod.TestEffect('observed_no_undo'))
