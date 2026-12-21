"""Bounded native timer witness, without live subscription or historical claims."""
from collections import deque
from math import isfinite

from .afterrun_call_scope import classify_timer_call
from .afterrun_evidence import stamp


def number(value):
    return type(value) in (float,int) and abs(value)<=1e15 and isfinite(value)


class TimerWitness:
    """Require caller-attested continuity and absence of external timer writers.

    Core uses the same event for natural, manual and restored completion.
    Producer must invalidate on manual/unknown writers, gaps, resets,
    unavailable state, or unverifiable guard or actor.
    """
    def __init__(self, binding):
        self.binding=binding
        self.timer=binding[4]
        self.service_start=None
        self.pending=None
        self.finished=deque(maxlen=32)
        self.last=None
        self.healthy=False

    def reset(self):
        self.service_start=None
        self.pending=None
        self.finished.clear()
        self.last=None
        self.healthy=False

    def checkpoint(self, *, binding, wall, monotonic, continuous, guard_clear):
        if (binding!=self.binding or not number(wall) or not number(monotonic)
                or continuous is not True or guard_clear is not True):
            self.reset()
            return False
        if self.last is not None:
            duration=monotonic-self.last[1]
            if not 0<=duration<=5 or abs((wall-self.last[0])-duration)>1:
                self.reset()
                return False
        self.last=wall,monotonic
        self.healthy=True
        while self.finished and wall-self.finished[0][1]>86400:
            self.finished.popleft()
        return True

    def observe_service(self, *, binding, data, time_fired, context_id, expected_start_context):
        """Join a verified rule-context start; other writers break continuity."""
        if binding!=self.binding:
            self.reset()
            return False
        if not self.healthy or self.last is None:
            return False
        result=classify_timer_call(data,timer=self.timer,context_id=context_id,
                                   expected_start_context=expected_start_context)
        if result in ("outside_timer_services","different_timer"):
            return False
        fired=stamp(time_fired)
        if (result!="native_start" or fired is None or not self.last[0]<=fired<=self.last[0]+5
                or self.service_start is not None or self.pending is not None):
            self.reset()
            return False
        self.service_start=fired
        return True

    def accept(self, *, binding, event_type, data, time_fired, idle_before=False):
        if binding!=self.binding:
            self.reset()
            return False
        if not self.healthy or self.last is None:
            return False
        fired=stamp(time_fired)
        if fired is None or not self.last[0]<=fired<=self.last[0]+5 or not isinstance(data,dict):
            self.reset()
            return False
        if data.get("entity_id")!=self.timer:
            return False
        if event_type=="timer.started":
            source,self.service_start=self.service_start,None
            if (idle_before is not True or self.pending is not None or source is None
                    or not 0<=fired-source<=5):
                self.reset()
                return False
            self.pending=fired
            return True
        if event_type=="timer.finished" and self.pending is not None:
            deadline=stamp(data.get("finished_at"))
            started=self.pending
            self.pending=None
            if deadline is not None and 0<deadline-started<=11800 and deadline<=fired<=deadline+5:
                self.finished.append((started,fired,deadline))
                return True
            return False
        self.reset()
        return False

    def completion(self, *, binding, started, expected_deadline):
        if (binding!=self.binding or not self.healthy or not number(started)
                or not number(expected_deadline)):
            return None
        found=[fired for native_start,fired,deadline in self.finished
               if 0<=native_start-started<=5 and abs(deadline-expected_deadline)<=5]
        return found[0] if len(found)==1 else None
