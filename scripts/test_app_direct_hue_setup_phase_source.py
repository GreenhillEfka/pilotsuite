#!/usr/bin/env python3
"""Pure finite startup witness source canaries; never import Core or run a fixture."""
import ast,contextlib,io,pathlib,sys,unittest
ROOT=pathlib.Path(__file__).parent
CORE=(ROOT/'app_direct_core_fixture.py').read_text();HUE=(ROOT/'app_direct_hue_scene_fixture.py').read_text()
CT=ast.parse(CORE);HT=ast.parse(HUE)
selected=lambda n:isinstance(n,ast.ClassDef) and n.name=='HueSetupWitness' or isinstance(n,ast.FunctionDef) and n.name=='hue_setup_witness' or isinstance(n,ast.Assign) and [ast.unparse(t) for t in n.targets]==['HUE_CORE_SETUP_PHASES']
PURE={'sys':sys};exec(compile(ast.Module(body=[n for n in CT.body if selected(n)],type_ignores=[]),'<actual finite Hue setup>', 'exec'),PURE)
PHASES=PURE['HUE_CORE_SETUP_PHASES'];activate=['--main-app','--scene-hue-activate'];env={'PROBE_WIDTH':'320','PILOTSUITE_QA_FAILURE_RECEIPT':'1'}

class HueSetupPhase(unittest.TestCase):
    def test_exact_representative_only_and_no_hidden_authority(self):
        make=PURE['hue_setup_witness'];self.assertIsInstance(make(activate,env),PURE['HueSetupWitness'])
        for args in ([],['--main-app'],['--main-app','--hue-original-device'],['--main-app','--scene-hue-aftercheck'],activate+['--extra']):self.assertIsNone(make(args,env))
        for e in ({},{**env,'PROBE_WIDTH':'1280'},{**env,'PILOTSUITE_QA_FAILURE_RECEIPT':'0'}):self.assertIsNone(make(activate,e))
        self.assertEqual(len(PHASES),22);self.assertEqual(len(set(PHASES)),22)
    def test_exact_first_label_only_even_cleanup_and_completed_owner(self):
        for phase in PHASES:
            with self.subTest(phase=phase),contextlib.redirect_stderr(io.StringIO()) as out:
                w=PURE['hue_setup_witness'](activate,env);w.mark(phase);w.failed();w.cleanup_failed();w.failed();w.complete();w.failed()
                self.assertEqual(out.getvalue(),'Direct Hue Core fixture failed at '+phase+'\n')
        with contextlib.redirect_stderr(io.StringIO()) as out:
            w=PURE['hue_setup_witness'](activate,env);w.cleanup_failed();w.failed();self.assertEqual(out.getvalue(),'Direct Hue Core fixture failed at core-setup-cleanup\n')
        with contextlib.redirect_stderr(io.StringIO()) as out:
            w=PURE['hue_setup_witness'](activate,env);w.complete();w.mark('hue-entry-load');w.failed();w.cleanup_failed();self.assertEqual(out.getvalue(),'')
        with contextlib.redirect_stderr(io.StringIO()) as out:
            w=PURE['hue_setup_witness'](activate,env);self.assertRaises(AssertionError,w.mark,'private unknown');w.phase='private unknown';w.failed();self.assertEqual(out.getvalue(),'')
    def test_all_actual_marks_closed_and_before_exact_existing_setup_operations(self):
        marks=lambda tree,name:{n.args[0].value for n in ast.walk(tree) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id==name and len(n.args)==1 and isinstance(n.args[0],ast.Constant) and isinstance(n.args[0].value,str)}
        self.assertEqual(marks(CT,'hue_mark')|marks(HT,'mark')|{'core-fixture-start','core-setup-cleanup'},set(PHASES))
        for phase,target in [('hue-package-qualification','from contextlib import ExitStack'),('scene-config-seed','if rules_scenes:'),('core-bootstrap','assert await async_from_config_dict(config,hass) is hass'),('core-start','await hass.async_start()'),('zone-registry-seed','labels=label_registry.async_get(hass)'),('ordinary-entity-seed',"anchor=row('binary_sensor'"),('rule-scene-registry','rule=registry.async_get_entity_id'),('recorder-state-seed','start=(datetime.now(UTC)'),('rule-scene-receipt','light_row=registry.async_get(light)'),('hue-audit-arm','hue_audit=hue_arm('),('initial-receipt',"reply({'port':port")]:
            at=CORE.index("hue_mark('"+phase+"')");self.assertLess(CORE.index(target,at),at+300)
        for phase,target in [('hue-prepare-imports','require_pinned_hue()'),('hue-controller-create','api = Mock('),('hue-resource-init','data = resources()'),('hue-entry-build','ctor = stack.enter_context('),('hue-entry-load','await hass.config_entries.async_add(entry)'),('hue-leaf-registry','assert registry.async_get_entity_id'),('hue-device-registry','device = devices.async_get'),('hue-membership-seed','row = registry.async_update_entity')]:
            at=HUE.index("mark('"+phase+"')");self.assertLess(HUE.index(target,at),at+300)
        self.assertEqual(CORE.count('setup_mark=hue_mark)'),2)
    def test_setup_body_observed_before_original_cleanup_and_complete_before_any_audit(self):
        a=CORE.index("hue_mark('initial-receipt')");b=CORE.index('hue_setup.complete()',a);c=CORE.index('while line:=await asyncio.to_thread(sys.stdin.readline):',b);self.assertLess(a,b);self.assertLess(b,c)
        a=CORE.rindex('except BaseException:\n            # Observe the first setup/body failure');b=CORE.index('hue_setup.failed()',a);c=CORE.index('if hue_stop:await hue_stop()',b);d=CORE.index('await hass.async_stop()',c);e=CORE.index('if hue_stack:hue_stack.close()',d);f=CORE.index('hue_setup.cleanup_failed()',e);self.assertLess(a,b);self.assertLess(b,c);self.assertLess(c,d);self.assertLess(d,e);self.assertLess(e,f)
        self.assertIn('if setup is not None:setup.failed()\n        raise',CORE)
        # No added source operation/provider/wire: the witness itself contains
        # only phase assignment and a finite stderr print, before any runtime.
        node=next(n for n in CT.body if isinstance(n,ast.ClassDef) and n.name=='HueSetupWitness')
        names={ast.unparse(c.func) for c in ast.walk(node) if isinstance(c,ast.Call)};self.assertEqual(names,{'print','self.mark','self.failed'})

if __name__=='__main__':unittest.main()
