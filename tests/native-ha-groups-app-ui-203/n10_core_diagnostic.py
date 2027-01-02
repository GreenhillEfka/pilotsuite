"""Fixed startup witness: no exception strings, paths, IDs or input data.
This only reports phases of the artificial fixture on its private stdout pipe.
"""
import json

PHASES=frozenset({'imports','isolation','versions','core_initialize','core_bootstrap','bootstrap_base','bootstrap_core_components','bootstrap_core_config','bootstrap_remaining_components','bootstrap_base_false','bootstrap_core_components_false','bootstrap_core_config_invalid','bootstrap_core_config_error','bootstrap_core_config_requirements','bootstrap_components','native_panel','native_owner','fixture_login','service_auth','core_started','native_http','group_component','fixture_labels','fixture_sources','group_schema_plan','group_options_form','group_options_submit','group_options_reload','group_options_readback','group_ready','group_flow_menu','group_flow_form','group_flow_submit','group_entry_loaded','zone_reference','house_reference','snapshot','event_monitor','seed_ready','native_audit'})
ROLES=frozenset({'none','presence','temperature','humidity','house_lux'})
FAILURES=frozenset({'none','missing_module','import_error','pin_or_assertion','attribute_error','type_error','value_error','runtime_error','os_error','timeout','cancelled','other_error'})


def category(exc):
    if isinstance(exc,ModuleNotFoundError):return 'missing_module'
    if isinstance(exc,ImportError):return 'import_error'
    if isinstance(exc,AssertionError):return 'pin_or_assertion'
    if isinstance(exc,AttributeError):return 'attribute_error'
    if isinstance(exc,TypeError):return 'type_error'
    if isinstance(exc,ValueError):return 'value_error'
    if isinstance(exc,TimeoutError):return 'timeout'
    if isinstance(exc,OSError):return 'os_error'
    if isinstance(exc,RuntimeError):return 'runtime_error'
    if isinstance(exc,(KeyboardInterrupt,SystemExit)):return 'cancelled'
    return 'other_error'


class Diagnostic:
    def __init__(self,emit=None):
        self.phase='imports';self.role='none';self.failed=False
        self.emit=emit if emit is not None else self._write
    @staticmethod
    def _write(obj):print('STAGE3_CORE_DIAG:'+json.dumps(obj,sort_keys=True),flush=True)
    def mark(self,phase,role=None):
        if self.failed:return
        if phase not in PHASES or (role is not None and role not in ROLES):raise AssertionError('unrecognised diagnostic phase')
        self.phase=phase
        if role is not None:self.role=role
        self.emit({'phase':self.phase,'role':self.role,'failure':'none'})
    def fail(self,exc):
        if self.failed:return
        self.failed=True
        self.emit({'phase':self.phase,'role':self.role,'failure':category(exc)})

core=Diagnostic()
