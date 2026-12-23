"""Private test-only loader: verify and execute one exact bounded bundled blob."""
from hashlib import sha256
import os
from pathlib import Path
import stat
import sys
from types import ModuleType
from uuid import uuid4

FIXTURE=Path(__file__).resolve().with_name('reference_band_contract_fixture.py')
CONTRACT_HASH='8d30af7fb7a1745a05340339acd0836a516a7bc8a1f4e2d63a642cef902f9374'
MAX_BYTES=64*1024


def load_contract():
    # The executed bytes are exactly those checked, never a second path read.
    with os.fdopen(os.open(FIXTURE,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as file:
        info=os.fstat(file.fileno())
        if not stat.S_ISREG(info.st_mode) or not 1<=info.st_size<=MAX_BYTES:
            raise ValueError('invalid fixture source size/type')
        raw=file.read(MAX_BYTES+1)
        if len(raw)!=info.st_size or len(raw)>MAX_BYTES:
            raise ValueError('fixture source changed or oversized')
    if sha256(raw).hexdigest()!=CONTRACT_HASH:
        raise ValueError('exact bundled admission contract required')
    # Dataclasses resolve their defining namespace via sys.modules during
    # class construction. Keep only a temporary isolated module, then remove
    # it even on failure. No runtime import registration or external source.
    name='_ps_reference_fixture_'+uuid4().hex
    module=ModuleType(name)
    module.__file__=str(FIXTURE)
    sys.modules[name]=module
    try:
        exec(compile(raw,str(FIXTURE),'exec',dont_inherit=True),module.__dict__)
        if module.__dict__.get('REFERENCE_BAND_READY') is not False:
            raise ValueError('reference fixture gate must remain disabled')
        return dict(module.__dict__)
    finally:
        sys.modules.pop(name,None)
