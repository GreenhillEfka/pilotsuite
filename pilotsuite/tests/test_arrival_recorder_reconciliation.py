"""Private boundary comparison on inert rows, not a Core coverage claim."""
from datetime import datetime, timedelta, timezone
from importlib.util import spec_from_file_location, module_from_spec
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest

SOURCE=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action/arrival_recorder_reconciliation.py"
spec=spec_from_file_location("arrival_reconciliation_fixture",SOURCE)
mod=module_from_spec(spec);sys.modules[spec.name]=mod;spec.loader.exec_module(mod)

ANCHOR="binary_sensor.demo"
LIGHT="light.demo"
KEYS=(ANCHOR,LIGHT)
START=datetime(2026,1,1,tzinfo=timezone.utc)
END=START+timedelta(seconds=30)

def at(n):return START+timedelta(seconds=n)
def row(entity,value,n,attrs=None):
    return SimpleNamespace(entity_id=entity,state=value,last_updated=at(n),attributes=attrs or {})
def edge(entity,n,before,after):return mod.ArrivalStateEdge(entity,at(n),before,after)


class ArrivalReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.baseline=dict.fromkeys(KEYS,"off")
        self.final=dict.fromkeys(KEYS,"off")
        self.journal=[edge(ANCHOR,2,"off","on"),edge(LIGHT,3,"off","on"),
                      edge(LIGHT,10,"on","off"),edge(ANCHOR,20,"on","off")]
        self.rows={ANCHOR:[row(ANCHOR,"off",0),row(ANCHOR,"on",2),row(ANCHOR,"off",20)],
                   LIGHT:[row(LIGHT,"off",0),row(LIGHT,"on",3),row(LIGHT,"on",4),row(LIGHT,"off",10)]}
    def read(self):
        return mod.reconciled_arrival_window(KEYS,START,END,self.baseline,self.final,self.journal,self.rows)
    def test_exact_agreement_and_same_state_attributes(self):
        self.assertTrue(self.read())
    def test_missing_extra_duplicate_and_wrong_timestamp(self):
        for fault in ("missing","extra","duplicate","time","missing_anchor_seed","unknown","wrong_id","restored"):
            with self.subTest(fault=fault):
                self.setUp()
                if fault=="missing":self.rows[LIGHT].pop(1);self.rows[LIGHT].pop(1)
                elif fault=="extra":self.rows[LIGHT].extend([row(LIGHT,"on",11),row(LIGHT,"off",12)])
                elif fault=="duplicate":self.rows[LIGHT].insert(2,row(LIGHT,"on",3))
                elif fault=="time":self.rows[LIGHT][1]=row(LIGHT,"on",2.5)
                elif fault=="missing_anchor_seed":self.rows[ANCHOR].pop(0)
                elif fault=="unknown":self.rows[LIGHT][2]=row(LIGHT,"unknown",4)
                elif fault=="wrong_id":self.rows[LIGHT][2]=row(ANCHOR,"on",4)
                elif fault=="restored":self.rows[LIGHT][2]=row(LIGHT,"on",4,{"restored":True})
                self.assertFalse(self.read())
    def test_bus_gap_and_live_end_mismatch(self):
        self.journal.pop(1)
        self.assertFalse(self.read())
        self.setUp();self.final[LIGHT]="on"
        self.assertFalse(self.read())
    def test_empty_light_chain_needs_real_seed_and_matching_final(self):
        self.journal=[edge(ANCHOR,2,"off","on"),edge(ANCHOR,20,"on","off")]
        self.rows[LIGHT]=[row(LIGHT,"off",0)]
        self.assertTrue(self.read())
        self.rows[LIGHT]=[]
        self.assertFalse(self.read())
