#!/usr/bin/env python3
"""Read-only source bind for the separate supplemental Hue diagnostic contract."""
import json,subprocess
from pathlib import Path
import current_hue_supplemental_receipts as hue
import current_family_receipts as shared

D=Path(__file__).resolve().parent
ROOT=D.parents[1]

def verify():
    raw=(D/'current-hue-supplemental-proof-contract.json').read_bytes()
    plan,entries=hue.load_contract(raw)
    assert len(entries)==12 and plan['runtimeVerified'] is False
    assert subprocess.check_output(['git','-C',str(ROOT),'rev-parse','HEAD:pilotsuite']).decode().strip()==plan['app']['tree']
    for name,row in plan['sourceFixturePins'].items():
        p=ROOT/name; raw=p.read_bytes()
        assert len(raw)==row['bytes'] and shared.sha(raw)==row['sha256'],name
        assert subprocess.check_output(['git','-C',str(ROOT),'rev-parse','HEAD:'+name]).decode().strip()==row['blob'],name
        if 'splitLines' in row: assert len(raw.split(b'\n'))==row['splitLines'],name
    meta=(ROOT/'pilotsuite/pilotsuite/app_asset_identity.json').read_bytes()
    assert shared.sha(meta)==plan['app']['metadataSHA256']
    assert json.loads(meta)['app_panel_generation']['generation']==plan['app']['generation']
    assert len(plan['sourceFixturePins'])==13
    print('HUE_SUPPLEMENTAL_SOURCE_PINS_EXACT_NOT_RUNTIME')

if __name__=='__main__': verify()
