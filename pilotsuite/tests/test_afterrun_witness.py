import unittest

from test_afterrun_evidence import at, B, TIMER
from test_afterrun_review import package
import importlib

TimerWitness=importlib.import_module(package.__name__+".afterrun_witness").TimerWitness


class TimerWitnessTest(unittest.TestCase):
    def setUp(self):
        self.w=TimerWitness(B)
        self.tick(10)
        self.assertTrue(self.service("start",10))
        self.assertTrue(self.event("timer.started",10,idle_before=True))

    def tick(self,n,clear=True):
        return self.w.checkpoint(binding=B,wall=n,monotonic=n,continuous=True,guard_clear=clear)

    def event(self,kind,n,idle_before=False):
        return self.w.accept(binding=B,event_type=kind,
            data={"entity_id":TIMER,"finished_at":at(330)},time_fired=at(n),idle_before=idle_before)

    def service(self, action, n, *, context="rule", entity=TIMER, extra=None):
        return self.w.observe_service(binding=B,data={"domain":"timer","service":action,
            "service_data":{"entity_id":entity,**(extra or {})}},time_fired=at(n),
            context_id=context,expected_start_context="rule")

    def completed(self):
        return self.w.completion(binding=B,started=10,expected_deadline=331)

    def advance(self,first,last):
        for n in range(first,last+1):
            self.assertTrue(self.tick(n))

    def test_exact_native_expiry(self):
        self.advance(11,330)
        self.assertTrue(self.event("timer.finished",330))
        self.assertEqual(self.completed(),330)

    def test_early_finish_is_not_expiry(self):
        self.advance(11,20)
        self.assertFalse(self.event("timer.finished",20))
        self.assertIsNone(self.completed())

    def test_gap_cannot_resume_old_observation(self):
        self.assertFalse(self.tick(330))
        self.assertFalse(self.event("timer.finished",330))
        self.assertIsNone(self.completed())

    def test_unknown_guard_clears_window(self):
        self.assertFalse(self.tick(11,clear=False))
        self.advance(12,330)
        self.assertFalse(self.event("timer.finished",330))

    def test_restart_cannot_finish_old_run(self):
        self.advance(11,12)
        self.assertFalse(self.event("timer.restarted",12))
        self.advance(13,330)
        self.assertFalse(self.event("timer.finished",330))


    def test_start_signal_without_service_receipt_is_not_evidence(self):
        self.w.reset()
        self.tick(10)
        self.assertFalse(self.event("timer.started",10,idle_before=True))
        self.assertIsNone(self.completed())

    def test_manual_finish_invalidates_even_at_exact_deadline(self):
        self.advance(11,330)
        self.assertFalse(self.service("finish",330,context="manual"))
        self.assertFalse(self.event("timer.finished",330))
        self.assertIsNone(self.completed())

    def test_unrelated_explicit_timer_does_not_invalidate(self):
        self.advance(11,329)
        self.assertFalse(self.service("finish",329,entity="timer.other"))
        self.advance(330,330)
        self.assertTrue(self.event("timer.finished",330))

    def test_unresolved_area_target_invalidates(self):
        self.advance(11,330)
        self.assertFalse(self.service("finish",330,entity="timer.other",extra={"area_id":"lab"}))
        self.assertFalse(self.event("timer.finished",330))
