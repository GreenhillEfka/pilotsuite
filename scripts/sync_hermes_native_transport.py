"""Verify one shared Hermes transport and release gate in both package roots."""
from pathlib import Path
from argparse import ArgumentParser
import re,runpy

ROOT=Path(__file__).resolve().parents[1]
MODULES=('hermes_models_contract.py','hermes_catalog_tls.py','hermes_manual_chat.py','hermes_native_contract.py')
def check():
    source=ROOT/'pilotsuite/pilotsuite/core'
    target=ROOT/'custom_components/pilotsuite_single_action/hermes_transport'
    for name in MODULES:
        if (source/name).read_bytes()!=(target/name).read_bytes():
            raise SystemExit('Stale native Hermes transport mirror: '+name)
    gate=runpy.run_path(str(source/'hermes_native_contract.py'))
    if gate['NATIVE_HERMES_READY'] is True:
        versions=re.findall(r'^version: ([^\s]+)$',(ROOT/'pilotsuite/config.yaml').read_text(),re.M)
        if versions!=[gate['NATIVE_HERMES_APP_VERSION']]:raise SystemExit('Native Hermes activated against an unpinned App version')
    print('Verified exact shared Hermes transport and migration gate.')
if __name__=='__main__':
    parser=ArgumentParser(); parser.add_argument('--check',action='store_true',required=True)
    parser.parse_args(); check()
