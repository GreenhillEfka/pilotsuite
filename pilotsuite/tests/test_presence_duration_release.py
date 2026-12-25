"""Private release contract only; no operational duration enrollment or Store."""
from datetime import datetime,timedelta,timezone
from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest

ROOT=Path(__file__).resolve().parents[2]
def module(name,file):
    spec=spec_from_file_location(name,ROOT/"custom_components/pilotsuite_single_action"/file)
    result=module_from_spec(spec);sys.modules[spec.name]=result;spec.loader.exec_module(result)
    return result
recon=module("duration_release_recon","arrival_recorder_reconciliation.py")
civil=module("duration_release_civil","presence_civil_hours.py")
arrival=module("duration_release_observation","arrival_observation.py")
A,L="binary_sensor.demo","light.demo"
S=SimpleNamespace(actor="actor",session="session",revision="revision",anchor=A,lights=(L,))
START=datetime(2026,10,25,0,55,tzinfo=timezone.utc)
END=START+timedelta(seconds=900)
def at(s):return START+timedelta(seconds=s)
def row(entity,value,t,attrs=None):
    return SimpleNamespace(entity_id=entity,state=value,last_updated=at(t),attributes=attrs or {})
def edge(entity,t,before,after):return recon.ArrivalStateEdge(entity,at(t),before,after)


class DurationReleaseTests(unittest.TestCase):
    def setUp(self):
        self.baseline={A:"off",L:"off"}
        self.final={A:"on",L:"off"}
        self.journal=[edge(A,120,"off","on"),edge(L,150,"off","on"),edge(L,180,"on","off")]
        self.rows={A:[row(A,"off",0),row(A,"on",120)],L:[row(L,"off",0),row(L,"on",150),row(L,"off",180)]}
        self.purpose=civil.DurationPurpose(S,"workspace","a"*32,"Europe/Berlin")
        self.allowed=True;self.finishes=0
    def release(self,*,scope=S,start=START,end=END,purpose=None):
        return civil.DurationRelease(self.purpose if purpose is None else purpose,scope,start,end)
    def finish(self,release,**overrides):
        def completed():
            self.finishes+=1
            return ("existing episode",)
        args=dict(current=lambda:self.allowed,compare_duration=recon.reconciled_anchor_duration,
                  finish_arrivals=completed)
        return release.finish((A,L),self.baseline,self.final,self.journal,self.rows,**(args|overrides))
    def test_exact_full_window_only_and_fold(self):
        release=self.release();result=self.finish(release)
        self.assertIsNotNone(result)
        self.assertEqual(result.episodes,("existing episode",))
        self.assertEqual((result.duration.start_utc,result.duration.end_utc),(START,END))
        self.assertEqual([(r.hour,r.fold,r.present_microseconds,r.absent_microseconds) for r in result.duration.civil_hours],
                         [(2,0,180_000_000,120_000_000),(2,1,600_000_000,0)])
        self.assertEqual(self.finishes,1)
        self.assertIsNone(self.finish(release));self.assertEqual(self.finishes,1)
        self.assertNotIn(A,repr(result.duration));self.assertNotIn("session",repr(result.duration))
    def test_exact_2027_spring_and_fall_900s_civil_denominator(self):
        cases=(
            (datetime(2027,3,28,0,55,tzinfo=timezone.utc), [(1,0,180_000_000,120_000_000),(3,0,600_000_000,0)],
             [(1,180_000_000,300_000_000),(3,600_000_000,600_000_000)]),
            (datetime(2027,10,31,0,55,tzinfo=timezone.utc), [(2,0,180_000_000,120_000_000),(2,1,600_000_000,0)],
             [(2,780_000_000,900_000_000)]),
        )
        for start,folds,hours in cases:
            with self.subTest(start=start):
                end=start+timedelta(seconds=900); shift=start-START
                journal=[recon.ArrivalStateEdge(e.entity,e.at+shift,e.before,e.after) for e in self.journal]
                rows={key:[SimpleNamespace(entity_id=r.entity_id,state=r.state,last_updated=r.last_updated+shift,
                                           attributes=r.attributes) for r in series] for key,series in self.rows.items()}
                result=civil.DurationRelease(self.purpose,S,start,end).finish((A,L),self.baseline,self.final,journal,rows,
                    current=lambda:True,compare_duration=recon.reconciled_anchor_duration,finish_arrivals=lambda:())
                self.assertIsNotNone(result)
                self.assertEqual((result.duration.start_utc,result.duration.end_utc),(start,end))
                self.assertEqual([(r.hour,r.fold,r.present_microseconds,r.absent_microseconds)
                                  for r in result.duration.civil_hours],folds)
                self.assertTrue(all(r.date==start.date().isoformat() for r in result.duration.civil_hours))
                projection=civil.project_reconciled_cut((A,L),start,end,self.baseline,self.final,journal,rows,
                    scope=S,opted_in=True,lease=lambda candidate:candidate is S,
                    compare_duration=recon.reconciled_anchor_duration,timezone_name="Europe/Berlin")
                self.assertEqual([(r["hour"],r["present_microseconds"],r["present_microseconds"]+r["absent_microseconds"])
                                  for r in projection["hours"]],hours)
                self.assertTrue(all(r["unknown_microseconds"]==0 for r in projection["hours"]))
                self.assertEqual(sum(r["present_microseconds"]+r["absent_microseconds"] for r in projection["hours"]),900_000_000)
                # Scope is missing its start sample: no partial denominator or inferred absence.
                rows[A].pop(0)
                self.assertIsNone(civil.project_reconciled_cut((A,L),start,end,self.baseline,self.final,journal,rows,
                    scope=S,opted_in=True,lease=lambda candidate:candidate is S,
                    compare_duration=recon.reconciled_anchor_duration,timezone_name="Europe/Berlin"))

    def test_actual_observation_finish_consumes_and_denies_coverage_loss_under_synthetic_clock(self):
        scope=arrival.Scope(S.actor,S.session,S.revision,A,(L,))
        purpose=civil.DurationPurpose(scope,"workspace","a"*32,"Europe/Berlin")
        for covered in (True,False):
            clock=[0];receivers=[];stops=[]
            def subscribe(keys,receive):
                self.assertEqual(keys,(A,L));receivers.append(receive)
                return lambda:stops.append(True)
            obs=arrival.ArrivalObservation(scope,opted_in=True,clock=lambda:clock[0],
                lease=lambda candidate:candidate==scope and self.allowed,subscribe=subscribe,
                baseline=lambda keys:self.baseline,seconds=900,outcome_seconds=30)
            clock[0]=120;receivers[0](arrival.Change(A,"off","on","unknown"))
            clock[0]=150;receivers[0](arrival.Change(L,"off","on","manual"))
            clock[0]=180;receivers[0](arrival.Change(L,"on","off","manual"))
            clock[0]=900  # synthetic clock only; not a genuine elapsed 900s run
            release=civil.DurationRelease(purpose,scope,START,END)
            def complete():
                return obs.finish(coverage=lambda candidate,end:
                    candidate==scope and end==900 and covered and self.allowed)
            result=release.finish((A,L),self.baseline,self.final,self.journal,self.rows,current=lambda:self.allowed,
                compare_duration=recon.reconciled_anchor_duration,finish_arrivals=complete)
            self.assertEqual(stops,[True])
            if covered:self.assertEqual(result.episodes,(arrival.Episode(()),))
            else:self.assertIsNone(result)
            self.assertIsNone(complete())
            self.assertIsNone(release.finish((A,L),self.baseline,self.final,self.journal,self.rows,current=lambda:True,
                compare_duration=recon.reconciled_anchor_duration,finish_arrivals=complete))

    def test_short_cut_never_released(self):
        self.assertIsNone(self.finish(self.release(end=START+timedelta(seconds=5))))
        self.assertEqual(self.finishes,0)
    def test_bad_purpose_and_binding(self):
        for purpose in (civil.DurationPurpose(S,"workspace","a"*32,"Europe/Berlin","manual_arrival"),
                        civil.DurationPurpose(S,"workspace","x","Europe/Berlin"),
                        civil.DurationPurpose(S,"workspace","a"*32,"No/Zone")):
            self.assertIsNone(self.finish(self.release(purpose=purpose)))
        foreign=SimpleNamespace(**(vars(S)|{"revision":"foreign"}))
        self.assertIsNone(self.finish(self.release(scope=foreign)))
        self.assertEqual(self.finishes,0)
    def test_identity_separates_scope_owner_workspace_timezone_not_session(self):
        baseline=self.purpose.aggregate_identity()
        for other in (civil.DurationPurpose(S,"workspace2","a"*32,"Europe/Berlin"),
                      civil.DurationPurpose(S,"workspace","b"*32,"Europe/Berlin"),
                      civil.DurationPurpose(S,"workspace","a"*32,"UTC"),
                      civil.DurationPurpose(SimpleNamespace(**(vars(S)|{"revision":"other"})),"workspace","a"*32,"Europe/Berlin")):
            self.assertNotEqual(baseline,other.aggregate_identity())
        s2=SimpleNamespace(**(vars(S)|{"session":"next session"}))
        self.assertEqual(baseline,civil.DurationPurpose(s2,"workspace","a"*32,"Europe/Berlin").aggregate_identity())
    def test_revoke_before_and_after_actual_finish(self):
        self.allowed=False
        self.assertIsNone(self.finish(self.release()));self.assertEqual(self.finishes,0)
        self.allowed=True
        def completed():
            self.finishes+=1;self.allowed=False
            return ()
        release=self.release()
        self.assertIsNone(self.finish(release,finish_arrivals=completed));self.assertEqual(self.finishes,1)
        self.allowed=True;self.assertIsNone(self.finish(release))
    def test_interrupted_finish_never_releases(self):
        self.assertIsNone(self.finish(self.release(),finish_arrivals=lambda:None))
        self.assertIsNone(self.finish(self.release(),finish_arrivals=lambda:[]))
    def test_unreconciled_gap_no_zero_invention(self):
        for fault in ('missing','unknown','gap','foreign','restored','mismatch'):
            self.setUp()
            if fault=='missing':self.rows[A].pop(0)
            elif fault=='unknown':self.rows[A][-1]=row(A,"unknown",120)
            elif fault=='gap':self.journal.pop(0)
            elif fault=='foreign':self.rows[A][-1]=row(L,"on",120)
            elif fault=='restored':self.rows[A][-1]=row(A,"on",120,{"restored":True})
            elif fault=='mismatch':self.final[A]='off'
            self.assertIsNone(self.finish(self.release()))
            self.assertEqual(self.finishes,0)
