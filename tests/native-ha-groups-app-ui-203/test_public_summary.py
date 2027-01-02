from pathlib import Path
import json
from tempfile import TemporaryDirectory
import unittest
from public_summary import result
from n10_core_diagnostic import Diagnostic,category

class PublicBoundary(unittest.TestCase):
    def test_bad_predecessors_or_success(self):
        for counts,rc in [((24,0,4),2),((24,7,4),0)]:
            with self.assertRaises(ValueError):result(Path('/not-used'),counts,'n10_393','not_run',rc)
    def test_raw_trace_or_token_data_not_copied(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json';secret='PRIVATE_DUMMY_DO_NOT_PUBLISH'
            p.write_text(json.dumps({'status':'BLOCKED_NOT_QUALIFIED','phase':'native_host','blocker':'unapproved_native_host_command','diagnostic_command':secret,'core_diagnostic':{'phase':'native_audit','role':'none','failure':'none','ipc':'none'},'native_http_diagnostic':{'category':'not_reported','source':'not_reported','method':'not_reported','query_present':False,'login_step':'not_reported','multiple':False,'asset_proof':'not_reported'},'full_app_gate':False}))
            a=result(root,(24,7,4),'n10_393','not_reached',2);self.assertNotIn(secret,json.dumps(a));self.assertEqual(a['full_app_variants_still_open'],66)
    def test_observations_require_private_structural_audit_and_never_qualify(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json'
            p.write_text(json.dumps({'status':'OBSERVATIONS_ONLY_NOT_QUALIFIED','phase':'observations_complete','blocker':'native_cleanup_and_complete_oracle_still_required','diagnostic_command':'not_reported','core_diagnostic':{'phase':'native_audit','role':'none','failure':'none','ipc':'none'},'native_http_diagnostic':{'category':'not_reported','source':'not_reported','method':'not_reported','query_present':False,'login_step':'not_reported','multiple':False,'asset_proof':'not_reported'},'full_app_gate':False}))
            a=result(root,(24,7,4),'trace_audit','rejected',2);b=result(root,(24,7,4),'trace_audit','structural_only',2)
            self.assertEqual(a['status'],'BLOCKED_NOT_QUALIFIED');self.assertEqual(b['status'],'OBSERVATIONS_ONLY_NOT_QUALIFIED');self.assertEqual(b['full_app_variants_qualified'],[])
    def test_no_outcome_has_no_native_claim(self):
        with TemporaryDirectory() as d:
            a=result(Path(d),(24,7,4),'n10_393','not_reached',2)
            self.assertEqual(a['status'],'BLOCKED_NOT_QUALIFIED');self.assertEqual(a['ui_phase'],'not_reported')

class CoreDiagnosticBoundary(unittest.TestCase):
    def test_category_not_exception_content(self):
        rows=[];d=Diagnostic(rows.append);d.mark('group_flow_submit','presence');d.fail(AssertionError('PRIVATE_TOKEN'));d.fail(RuntimeError('other'));d.mark('seed_ready')
        self.assertEqual(len(rows),2);self.assertEqual(rows[-1],{'phase':'group_flow_submit','role':'presence','failure':'pin_or_assertion'});self.assertNotIn('PRIVATE_TOKEN',json.dumps(rows))
    def test_actual_fixed_classes(self):
        expected=[(ModuleNotFoundError(),'missing_module'),(ImportError(),'import_error'),(AttributeError(),'attribute_error'),(TypeError(),'type_error'),(ValueError(),'value_error'),(TimeoutError(),'timeout'),(OSError(),'os_error'),(RuntimeError(),'runtime_error'),(KeyboardInterrupt(),'cancelled'),(Exception(),'other_error')]
        for exc,name in expected:self.assertEqual(category(exc),name)
    def test_public_diagnostic_only_closed_vocabulary(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json';secret='PRIVATE_DUMMY_DO_NOT_PUBLISH'
            p.write_text(json.dumps({'status':'BLOCKED_NOT_QUALIFIED','phase':'core_start','blocker':'core_fixture_startup_failed','diagnostic_command':'not_reported','core_diagnostic':{'phase':'group_flow_form','role':'humidity','failure':'type_error','ipc':secret},'native_http_diagnostic':{'category':'not_reported','source':'not_reported','method':'not_reported','query_present':False,'login_step':'not_reported','multiple':False,'asset_proof':'not_reported'},'full_app_gate':False}))
            a=result(root,(24,7,4),'n10_393','not_reached',2);self.assertNotIn(secret,json.dumps(a));self.assertEqual(a['core_diagnostic'],{'phase':'group_flow_form','role':'humidity','failure':'type_error','ipc':'none'})


from native_ui_dependencies import missing_pins
from native_bootstrap_witness import BootstrapLineObserver
import asyncio, ast, inspect, textwrap, sys
import importlib.metadata as md

class FakeRequirementsError(Exception):pass
class FakeConfigError(Exception):pass

async def fake_core_config(variant):
    if variant=='invalid':raise FakeConfigError()
    if variant=='requirements':raise FakeRequirementsError()
    if variant=='other':raise RuntimeError('private')

async def fake_bootstrap(variant):
    if variant=='base':return None
    if variant=='components':return None
    try:await fake_core_config(variant)
    except FakeConfigError:return None
    except (FakeRequirementsError,RuntimeError):return None
    return 'native_object_sentinel'

class NativeBootstrapObservation(unittest.TestCase):
    def test_exact_pins_only_missing_and_mismatch_fails(self):
        def installed(name):
            if name=='PyQRCode':raise md.PackageNotFoundError(name)
            if name=='pyotp':return '2.10.0'
            return '0'
        self.assertEqual(missing_pins(['pyotp==2.10.0','PyQRCode==1.2.1'],installed),['PyQRCode==1.2.1'])
        with self.assertRaises(ValueError):missing_pins(['pyotp==2.9.0'],installed)
    def test_four_caught_native_branches_and_requirements_subtype_observed_without_mutating_return(self):
        node=ast.parse(textwrap.dedent(inspect.getsource(fake_bootstrap))).body[0]
        exits=sorted(x.lineno+fake_bootstrap.__code__.co_firstlineno-1 for x in ast.walk(node) if isinstance(x,ast.Return) and isinstance(x.value,ast.Constant) and x.value.value is None)
        failures=dict(zip(exits,['bootstrap_base_false','bootstrap_core_components_false','bootstrap_core_config_invalid','bootstrap_core_config_error'],strict=True))
        async def run(variant):
            seen=[];d=Diagnostic(seen.append);obs=BootstrapLineObserver(fake_bootstrap.__code__,fake_core_config.__code__,FakeRequirementsError,d,progress={},failures=failures)
            prior=sys.gettrace();sys.settrace(obs.global_trace)
            try:value=await fake_bootstrap(variant)
            finally:sys.settrace(prior)
            return value,obs.branch,seen
        for variant,expected in [('base','bootstrap_base_false'),('components','bootstrap_core_components_false'),('invalid','bootstrap_core_config_invalid'),('other','bootstrap_core_config_error'),('requirements','bootstrap_core_config_requirements'),('success',None)]:
            value,actual,seen=asyncio.run(run(variant));self.assertEqual(actual,expected)
            self.assertEqual(value,'native_object_sentinel' if expected is None else None)
            if expected:self.assertEqual(seen[-1]['phase'],expected)
    def test_bootstrap_return_phase_is_safe_public_vocabulary(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json';p.write_text(json.dumps({'status':'BLOCKED_NOT_QUALIFIED','phase':'core_start','blocker':'core_fixture_startup_failed','diagnostic_command':'not_reported','core_diagnostic':{'phase':'bootstrap_core_config_requirements','role':'none','failure':'pin_or_assertion','ipc':'process_exit'},'native_http_diagnostic':{'category':'not_reported','source':'not_reported','method':'not_reported','query_present':False,'login_step':'not_reported','multiple':False,'asset_proof':'not_reported'},'full_app_gate':False}))
            a=result(root,(24,7,4),'n10_393','not_reached',2)
            self.assertEqual(a['core_diagnostic']['phase'],'bootstrap_core_config_requirements');self.assertEqual(a['full_app_variants_still_open'],66)


from native_group_fixture_schema import fixture_group_inputs
class NativeGroupFixtureSchema(unittest.TestCase):
    def test_numeric_create_never_submits_options_only_field(self):
        ids=['sensor.ps_lab_one_temperature_a','sensor.ps_lab_one_temperature_b']
        create,configure,expected=fixture_group_inputs('sensor','PS Lab Temperature one',ids,{'type':'mean','ignore_non_numeric':True})
        self.assertEqual(create,{'name':'PS Lab Temperature one','entities':ids,'hide_members':False,'type':'mean'})
        self.assertEqual(configure,{'entities':ids,'hide_members':False,'type':'mean','ignore_non_numeric':True})
        self.assertEqual(expected,{'group_type':'sensor',**create,'ignore_non_numeric':True})
        self.assertNotIn('name',configure);self.assertNotIn('ignore_non_numeric',create)
        self.assertIsNot(create['entities'],configure['entities']);self.assertIsNot(create['entities'],ids)
    def test_binary_uses_real_create_schema_without_separate_options_flow(self):
        ids=['binary_sensor.ps_lab_one_presence_a','binary_sensor.ps_lab_one_presence_b']
        create,configure,expected=fixture_group_inputs('binary_sensor','PS Lab Presence one',ids,{'all':False})
        self.assertEqual(configure,None);self.assertEqual(create,{'name':'PS Lab Presence one','entities':ids,'hide_members':False,'all':False})
        self.assertEqual(expected,{'group_type':'binary_sensor',**create})
    def test_numeric_fixture_never_silently_changes_method_visibility_or_opts(self):
        ids=['sensor.ps_lab_lux_a','sensor.ps_lab_lux_b']
        for options in ({'type':'mean'},{'type':'mean','ignore_non_numeric':False},{'type':'max','ignore_non_numeric':True},{'type':'mean','ignore_non_numeric':True,'hide_members':True},{'type':'mean','ignore_non_numeric':1}):
            with self.assertRaises(AssertionError):fixture_group_inputs('sensor','PS Lab Outdoor Lux',ids,options)
        for bad in ([ids[0],ids[0]],[ids[0],'sensor.foreign'],'sensor.ps_lab_lux_a',['binary_sensor.ps_lab_a','binary_sensor.ps_lab_b']):
            with self.assertRaises(AssertionError):fixture_group_inputs('sensor','PS Lab Outdoor Lux',bad,{'type':'mean','ignore_non_numeric':True})
    def test_new_fixture_setup_diagnostics_are_closed_public_labels(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json';p.write_text(json.dumps({'status':'BLOCKED_NOT_QUALIFIED','phase':'core_start','blocker':'core_fixture_startup_failed','diagnostic_command':'not_reported','core_diagnostic':{'phase':'group_options_readback','role':'temperature','failure':'pin_or_assertion','ipc':'process_exit'},'native_http_diagnostic':{'category':'not_reported','source':'not_reported','method':'not_reported','query_present':False,'login_step':'not_reported','multiple':False,'asset_proof':'not_reported'},'full_app_gate':False}))
            a=result(root,(24,7,4),'n10_393','not_reached',2)
            self.assertEqual(a['core_diagnostic']['phase'],'group_options_readback');self.assertEqual(a['full_app_variants_still_open'],66)


from public_summary import clean_http
class NativeHttpPublicDiagnostic(unittest.TestCase):
    def test_allowed_fixed_category_does_not_publish_raw_data(self):
        x=clean_http({'category':'native_sw_modern_script','source':'native_parent','method':'GET','query_present':True,'login_step':'username_field','multiple':False,'asset_proof':'exact_pinned_package_file'})
        self.assertEqual(x,{'category':'native_sw_modern_script','source':'native_parent','method':'GET','query_present':True,'login_step':'username_field','multiple':False,'asset_proof':'exact_pinned_package_file'})
    def test_values_cannot_smuggle_url_or_session_data(self):
        secret='PRIVATE_SECRET_VALUE';x=clean_http({'category':secret,'source':secret,'method':secret,'query_present':secret,'login_step':secret,'multiple':secret,'asset_proof':secret})
        self.assertNotIn(secret,json.dumps(x));self.assertEqual(x['category'],'not_reported');self.assertEqual(x['query_present'],False)
        self.assertEqual(clean_http({'category':'native_sw_modern_script','raw':secret})['category'],'not_reported')
    def test_http_diagnostic_stays_blocked_and_aggregate_only(self):
        with TemporaryDirectory() as d:
            root=Path(d);(root/'n10-private').mkdir();p=root/'n10-private/outcome.json';p.write_text(json.dumps({'status':'BLOCKED_NOT_QUALIFIED','phase':'native_login','blocker':'unapproved_native_http_read','diagnostic_command':'not_reported','core_diagnostic':{'phase':'seed_ready','role':'none','failure':'none','ipc':'none'},'native_http_diagnostic':{'category':'native_sw_modern_script','source':'native_parent','method':'GET','query_present':False,'login_step':'username_field','multiple':False,'asset_proof':'exact_pinned_package_file'},'full_app_gate':False}))
            ob=result(root,(24,7,4),'n10_393','not_reached',2);self.assertEqual(ob['native_http_diagnostic']['category'],'native_sw_modern_script');self.assertEqual(ob['full_app_variants_still_open'],66)


from native_frontend_asset_proof import frontend_asset_hashes
from hashlib import sha256
class NativeFrontendPackageAssetProof(unittest.TestCase):
    def test_only_exact_package_files_and_public_route_hashes(self):
        with TemporaryDirectory() as d:
            r=Path(d);(r/'index.html').write_text('fixture');(r/'sw-modern.js').write_text('fixture');(r/'authorize.html').write_text('fixture');(r/'frontend_latest').mkdir();(r/'frontend_latest'/'a b.js').write_text('fixture');(r/'secret').write_text('fixture');(r/'frontend_latest'/'foreign.js').symlink_to(r/'secret')
            expected=sorted(sha256(s.encode()).hexdigest() for s in ['/sw-modern.js','/auth/authorize','/frontend_latest/a%20b.js'])
            self.assertEqual(frontend_asset_hashes(r),expected)
