"""Pure test of the existing exact duration comparator + civil projection seam."""
from datetime import datetime, timedelta, timezone
from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest

ROOT=Path(__file__).resolve().parents[2]
spec=spec_from_file_location("presence_cut_existing_comparator",ROOT/"custom_components/pilotsuite_single_action/arrival_recorder_reconciliation.py")
recon=module_from_spec(spec);sys.modules[spec.name]=recon;spec.loader.exec_module(recon)
# Scripts are an isolated research fixture, never a product runtime import.
sys.path.insert(0,str(ROOT/"scripts"))
try:
    from presence_reconciled_cut import project_reconciled_fixture_cut
finally:
    sys.path.pop(0)
A,L="binary_sensor.demo","light.demo"
S=SimpleNamespace(actor="actor",session="session",revision="revision",anchor=A,lights=(L,))
START=datetime(2026,10,25,0,59,50,tzinfo=timezone.utc)
END=START+timedelta(seconds=30)
def at(s):return START+timedelta(seconds=s)
def row(entity,value,t,attrs=None):
    return SimpleNamespace(entity_id=entity,state=value,last_updated=at(t),attributes=attrs or {})
def edge(entity,t,before,after):return recon.ArrivalStateEdge(entity,at(t),before,after)


class ReconciledCutTests(unittest.TestCase):
    def setUp(self):
        self.baseline={A:"off",L:"off"}
        self.final={A:"off",L:"off"}
        self.journal=[edge(A,2,"off","on"),edge(L,4,"off","on"),edge(L,12,"on","off"),edge(A,20,"on","off")]
        self.rows={A:[row(A,"off",0),row(A,"on",2),row(A,"off",20)],
                   L:[row(L,"off",0),row(L,"on",4),row(L,"off",12)]}
    def read(self,**changes):
        kwargs=dict(keys=(A,L),start=START,end=END,baseline=self.baseline,final=self.final,
            journal=self.journal,rows=self.rows,scope=S,opted_in=True,lease=lambda candidate:candidate is S,
            compare_duration=recon.reconciled_anchor_duration,timezone_name="Europe/Berlin")
        return project_reconciled_fixture_cut(**(kwargs|changes))
    def test_exact_fall_folds_from_on_off_edges_not_light_events(self):
        result=self.read()
        self.assertEqual([(x["hour"],x["fold"],x["present_microseconds"],x["absent_microseconds"]) for x in result["folds"]],
                         [(2,0,8_000_000,2_000_000),(2,1,10_000_000,10_000_000)])
        self.assertEqual(result["hours"][0]["present_microseconds"],18_000_000)
        self.assertEqual(result["hours"][0]["absent_microseconds"],12_000_000)
        self.assertEqual(result["hours"][0]["unknown_microseconds"],0)
        self.assertNotIn(A,str(result));self.assertNotIn("session",str(result))
    def test_missing_unknown_mismatch_not_explicit_unknown(self):
        for fault in ("seed","unknown","restored","bus","boundary","foreign"):
            with self.subTest(fault=fault):
                self.setUp()
                if fault=="seed":self.rows[A].pop(0)
                elif fault=="unknown":self.rows[A][1]=row(A,"unknown",2)
                elif fault=="restored":self.rows[A][1]=row(A,"on",2,{"restored":True})
                elif fault=="bus":self.journal.pop(0)
                elif fault=="boundary":self.final[A]="on"
                elif fault=="foreign":self.rows[A][1]=row(L,"on",2)
                self.assertIsNone(self.read())
    def test_opt_in_and_explicit_current_lease_required_through_return(self):
        self.assertIsNone(self.read(opted_in=False))
        self.assertIsNone(self.read(lease=lambda _:False))
        self.assertIsNone(self.read(keys=(A,)))
        self.assertIsNone(self.read(scope=SimpleNamespace(**(vars(S)|{"anchor":"binary_sensor.other"}))))
        for values in ([True,False],[True,True,False]):
            values=iter(values)
            self.assertIsNone(self.read(lease=lambda _:next(values)))
