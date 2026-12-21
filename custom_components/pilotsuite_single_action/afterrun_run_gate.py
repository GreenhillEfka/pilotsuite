"""One future timer run, admitting no recommendation and no actuator."""
from collections.abc import Mapping
from copy import deepcopy

from .afterrun_enrollment import ObserverEnrollment
from .afterrun_evidence import context, field, stamp
from .afterrun_run_bridge import candidate, finish_candidate


class NativeRunGate:
    def __init__(self,enrollment,proof):
        if (not isinstance(enrollment,ObserverEnrollment) or not isinstance(proof,Mapping)
                or proof.get("binding")!=enrollment.binding
                or type(proof.get("baseline")) is not int or not 5<=proof["baseline"]<=30):
            raise ValueError("observer binding changed")
        self.enrollment=enrollment
        self.proof=deepcopy(dict(proof))
        self.guards={guard.entity:guard.clear_when for guard in enrollment.guards}
        self.boundary=self.edge=self.run=self.started=self.deadline=self.idle=self.finished=None
        self.closed=False

    def close(self):
        self.closed=True
        self.edge=self.run=None

    def expected_start_context(self):
        return self.run.context_id if self.run and self.started is None and not self.closed else None

    def consume(self,event,boundary):
        if self.closed or not isinstance(event,Mapping) or boundary.binding!=self.enrollment.binding:
            return False
        if self.boundary is None:
            self.boundary=boundary
        if boundary!=self.boundary:
            return False
        kind,entity=event.get("kind"),event.get("entity_id")
        anchor,rule,_,helper,timer=boundary.binding
        if kind in ("state","state_report"):
            row=event.get("after")
            value,attrs=field(row,"state"),field(row,"attributes")
            if field(row,"entity_id")!=entity or not isinstance(attrs,Mapping) or attrs.get("restored") or attrs.get("assumed_state"):
                return False
            if entity in self.guards:
                return value==self.guards[entity]
            if entity==helper:
                return str(value) in (str(self.proof["baseline"]),str(float(self.proof["baseline"])))
            if entity==anchor:
                if value not in ("on","off") or (self.edge is not None and value=="on"):
                    return False
                before=event.get("before")
                if kind=="state" and field(before,"state")=="on" and value=="off":
                    if self.edge is not None or self.run is not None:
                        return False
                    self.edge=before,row
                return True
            if entity!=timer:
                return False
            if kind=="state_report":
                return value in ("idle","active")
            prior=field(event.get("before"),"state")
            if prior=="idle" and value=="active" and self.run and self.started is not None and self.deadline is None:
                self.deadline=stamp(attrs.get("finishes_at"))
                return self.deadline is not None and context(row)==self.run.context_id and 0<self.deadline-self.started<=11800
            if prior=="active" and value=="idle" and self.deadline is not None and self.idle is None:
                self.idle=stamp(field(row,"last_updated"))
                return self.idle is not None and self.deadline<=self.idle<=self.deadline+5
            return False
        if kind=="automation_start":
            if entity!=rule or self.edge is None or self.run is not None:
                return False
            self.run=candidate(proof=self.proof,data=event.get("data"),event_context=event.get("context"),
                               time_fired=event.get("at"),anchor_before=self.edge[0],anchor_after=self.edge[1])
            return self.run is not None and self.run.event_time>=boundary.starts_wall
        if kind=="native_start":
            at=stamp(event.get("at"))
            if (entity!=timer or not self.run or self.started is not None or at is None
                    or not 0<=at-self.run.event_time<=5 or event.get("context_id")!=self.run.context_id):
                return False
            self.started=at
            return True
        if kind=="timer_event" and entity==timer:
            if event.get("event_type")=="timer.started":
                return self.started is not None and self.deadline is not None and self.idle is None
            if event.get("event_type")=="timer.finished":
                at=stamp(event.get("at"))
                if (self.finished is not None or self.idle is None or at is None
                        or not self.idle<=at<=self.deadline+5 or stamp(event.get("finished_at"))!=self.deadline):
                    return False
                self.finished=at
                return True
        return False

    async def exact_trace(self,*,is_current,resolve,read_trace):
        if self.closed or self.finished is None or not is_current():
            return None
        raw=await finish_candidate(self.run,resolve=resolve,read_trace=read_trace)
        return raw if not self.closed and is_current() else None
