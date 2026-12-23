"""Exact native handler AST with a narrow Recorder API test double (no HA runtime)."""
import ast
import importlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace as N
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, Mock, patch

NATIVE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
package=ModuleType('ps_extended_observation_fixture');package.__path__=[str(NATIVE)];sys.modules[package.__name__]=package


class ExtendedObservationTests(IsolatedAsyncioTestCase):
    anchor='binary_sensor.demo';lamp='light.fixture';now=datetime(2026,1,1,10,tzinfo=timezone.utc)

    def setUp(self):
        funcs={node.name:node for node in ast.walk(ast.parse((NATIVE/'native.py').read_text()))
               if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)) and node.name in
               {'extended_observation_scope','read_extended_observation','zone_activity'}}
        for node in funcs.values():node.decorator_list=[]
        self.user=N(id='fixture');self.session=N(send_result=Mock(),send_error=Mock());self.scope={self.anchor,self.lamp,'sensor.fixture_temperature'}
        self.hass=N(async_add_executor_job=AsyncMock(side_effect=self.execute))
        self.reader=Mock(side_effect=self.history)
        self.recorder=N(async_add_executor_job=AsyncMock(side_effect=self.execute))
        module=ModuleType('homeassistant.components.recorder');module.get_instance=Mock(return_value=self.recorder);module.history=N(get_significant_states=self.reader)
        self.module=module
        self.ns={'__package__':package.__name__,'hass':self.hass,'datetime':datetime,'timedelta':timedelta,'timezone':timezone,
                 'source':N(_principal=AsyncMock(return_value=self.user),_active=Mock(return_value=True)),
                 'zone_activity_scope':Mock(return_value=self.scope),'read_zone_activity':AsyncMock(return_value={'timeline':[],'actions':[]}),
                 'extended_observation_identity':Mock(return_value=('registry:fixture',((self.lamp,'id','revision'),))),
                 'timeline_run_preview':True,'undo_range_preview':True,'combined_undo':False,'scene_live_test':None,
                 'direct_undo':None}
        exec(compile(ast.Module(body=list(funcs.values()),type_ignores=[]),str(NATIVE/'native.py'),'exec'),self.ns)

    async def execute(self,fn,*args):return fn(*args)

    def history(self,hass,start,end,entities,*_):
        self.assertEqual(end-start,timedelta(hours=6));self.assertEqual(entities,[self.anchor,self.lamp]);self.assertIs(hass,self.hass)
        def row(entity,when,state):return N(entity_id=entity,last_changed=when,state=state,attributes={})
        return {self.anchor:[row(self.anchor,start,'off'),row(self.anchor,start+timedelta(seconds=30),'on')],
                self.lamp:[row(self.lamp,start,'off'),row(self.lamp,start+timedelta(seconds=45),'on')]}

    async def call(self,**params):
        with patch.dict(sys.modules,{'homeassistant.components.recorder':self.module}):
            await self.ns['zone_activity'](self.hass,self.session,{'id':1,'anchor':self.anchor,**params})

    async def test_real_projection_exact_six_hour_read_no_timeline_or_proof(self):
        await self.call(observation_hours=6)
        self.reader.assert_called_once();self.recorder.async_add_executor_job.assert_awaited_once()
        report=self.session.send_result.call_args.args[1]
        self.assertEqual(set(report),{'zone','revision','observation_hours','habitus_observed'})
        self.assertEqual(report['observation_hours'],6)
        summary=report['habitus_observed'];self.assertEqual(summary['near_light_ons'],1)
        self.assertIs(summary['coverage_confirmed'],False);self.assertEqual(summary['origin'],'unknown')
        self.assertEqual(summary['light_patterns']['lights'],[{'entity':self.lamp,'light_ons':1,'near_light_ons':1,
                         'arrival_starts_with_near_light_on':1,'light_series_known_gap':False}])
        self.assertEqual(self.ns['extended_observation_identity'].call_count,2)
        self.ns['read_zone_activity'].assert_not_awaited()

    async def test_unbound_identity_returns_only_aggregate(self):
        self.ns['extended_observation_identity'].return_value=None
        await self.call(observation_hours=6)
        self.assertNotIn('light_patterns',self.session.send_result.call_args.args[1]['habitus_observed'])
        self.reader.assert_called_once()

    async def test_changed_identity_disallows_pattern_and_result(self):
        self.ns['extended_observation_identity'].side_effect=[('registry:fixture',((self.lamp,'id','r1'),)),
                                                               ('registry:fixture',((self.lamp,'id','r2'),))]
        await self.call(observation_hours=6)
        self.reader.assert_called_once();self.session.send_result.assert_not_called()
        self.assertEqual(self.session.send_error.call_args.args[1],'changed')

    async def test_reject_oversized_scope_and_run_proofs_before_read(self):
        await self.call(observation_hours=6,run_proofs=True)
        self.session.send_error.assert_called_once();self.reader.assert_not_called()
        self.session.send_error.reset_mock()
        self.ns['zone_activity_scope'].return_value={self.anchor,*[f'light.fixture_{i}' for i in range(32)]}
        await self.call(observation_hours=6)
        self.session.send_error.assert_called_once();self.reader.assert_not_called()

    async def test_scope_revocation_drops_result_and_original_two_hour_unchanged(self):
        self.ns['zone_activity_scope'].side_effect=[self.scope,{self.anchor}]
        await self.call(observation_hours=6)
        self.reader.assert_called_once();self.session.send_result.assert_not_called()
        self.assertEqual(self.session.send_error.call_args.args[1],'changed')
        self.ns['zone_activity_scope'].side_effect=None;self.ns['zone_activity_scope'].return_value=self.scope
        self.session.send_error.reset_mock();await self.call()
        self.ns['read_zone_activity'].assert_awaited_once_with(self.anchor,self.scope)
        self.assertEqual(self.session.send_result.call_args.args[1],{'timeline':[],'actions':[],'undo_range_preview':True})


    async def test_witnessed_undo_capability_excludes_legacy_and_extended(self):
        module=importlib.import_module(package.__name__+'.native_scene_live_test')
        self.user.is_admin=True
        self.ns['combined_undo']=True
        self.ns['scene_live_test']=object()
        with patch.object(module,'ZONE_UNDO_TIMELINE_READY',True):
            await self.call()
            self.assertEqual(self.session.send_result.call_args.args[1],
                             {'timeline':[],'actions':[],'witnessed_undo_available':True})
            await self.call(observation_hours=6)
            report=self.session.send_result.call_args.args[1]
            self.assertNotIn('witnessed_undo_available',report)
            self.assertNotIn('undo_range_preview',report)
        # Fresh runtime payload avoids fixture reuse of a mutated dict.
        self.ns['read_zone_activity'].return_value={'timeline':[],'actions':[]}
        await self.call()
        self.assertNotIn('undo_range_preview',self.session.send_result.call_args.args[1])
        self.assertNotIn('witnessed_undo_available',self.session.send_result.call_args.args[1])
