"""Observation of the exact four native bootstrap None branches.
No wrapper replaces a Core function, no result/exception is altered, no
frame locals/payload or arbitrary log strings are inspected. The temporary
line observer is restricted to two source-verified code objects and restored.
"""
import ast
import hashlib
from pathlib import Path
import sys

BOOTSTRAP_BLOB='2c64dadf406fa0dbf41372d06e1d24359a912051'
CORE_CONFIG_BLOB='1bbc5f13c48e185e50bcd149cb33ceafc9a1078e'
START_LINE=535
PROGRESS={550:'bootstrap_base',556:'bootstrap_core_components',575:'bootstrap_core_config',587:'bootstrap_remaining_components'}
FAIL={551:'bootstrap_base_false',569:'bootstrap_core_components_false',580:'bootstrap_core_config_invalid',585:'bootstrap_core_config_error'}


def checked_source(module,digest):
    p=Path(module.__file__)
    assert p.is_file() and not p.is_symlink()
    raw=p.read_bytes();assert hashlib.sha1(f'blob {len(raw)}\0'.encode()+raw).hexdigest()==digest
    return raw


def verify_return_lines(raw):
    defs=[n for n in ast.parse(raw).body if isinstance(n,ast.AsyncFunctionDef) and n.name=='async_from_config_dict']
    assert len(defs)==1 and defs[0].lineno==START_LINE
    actual={n.lineno for n in ast.walk(defs[0]) if isinstance(n,ast.Return) and isinstance(n.value,ast.Constant) and n.value.value is None}
    assert actual==set(FAIL)


class BootstrapLineObserver:
    def __init__(self,bootstrap_code,core_config_code,requirement_error,witness,progress=PROGRESS,failures=FAIL):
        self.bootstrap_code=bootstrap_code;self.core_config_code=core_config_code;self.requirement_error=requirement_error
        self.witness=witness;self.progress=progress;self.failures=failures;self.requirement_exception=False
        self.branch=None
    def global_trace(self,frame,event,arg):
        if frame.f_code is self.bootstrap_code or frame.f_code is self.core_config_code:return self.local_trace
        return None
    def local_trace(self,frame,event,arg):
        if frame.f_code is self.core_config_code:
            if event=='exception' and isinstance(arg[1],self.requirement_error):self.requirement_exception=True
            return self.local_trace
        if frame.f_code is self.bootstrap_code:
            line=frame.f_lineno
            if event=='line' and line in self.progress:self.witness.mark(self.progress[line])
            # Python coroutines may also emit a return event when suspended
            # at an await. The four source-verified lines are literal return
            # None statements (not awaits); require the actual return event,
            # not mere execution of a branch/conditional line.
            if event=='return' and arg is None and line in self.failures:
                self.branch=self.failures[line]
                if self.branch=='bootstrap_core_config_error' and self.requirement_exception:self.branch='bootstrap_core_config_requirements'
                self.witness.mark(self.branch)
        return self.local_trace


async def observed_bootstrap(bootstrap,core_config,requirements,config,hass,witness):
    raw=checked_source(bootstrap,BOOTSTRAP_BLOB);verify_return_lines(raw)
    checked_source(core_config,CORE_CONFIG_BLOB)
    fn=bootstrap.async_from_config_dict
    assert fn.__code__.co_firstlineno==START_LINE and bootstrap.async_process_ha_core_config is core_config.async_process_ha_core_config
    assert sys.gettrace() is None,'unexpected pre-existing tracing context'
    observer=BootstrapLineObserver(fn.__code__,core_config.async_process_ha_core_config.__code__,requirements.RequirementsNotFound,witness)
    sys.settrace(observer.global_trace)
    try:result=await fn(config,hass)
    finally:sys.settrace(None)
    # The native return is never converted to success. An unclassified None
    # is also a hard block; a successful non-identical object is unacceptable.
    if result is None:
        assert observer.branch is not None,'unclassified pinned native bootstrap None'
        raise AssertionError('actual native bootstrap returned None')
    assert result is hass and observer.branch is None
    return result
