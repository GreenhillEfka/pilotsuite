"""Independent, finite accounting of scoped departure opportunities.

The existing NativeRunGate remains a one-run witness. This private ledger
accounts for returns irrespective of whether that witness can admit a run.
It does not produce QualityAttestations or activate the public scorer: the
complete action-writer and return/restart semantics still need proof.
"""
from collections.abc import Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass
from math import isfinite
from datetime import datetime,timezone
from hashlib import sha256
import json
from re import fullmatch

from .afterrun_enrollment import ObserverEnrollment, clear_snapshot
from .afterrun_evidence import context, field, stamp, exact_timer_start
from .afterrun_observer_lifecycle import Boundary, MAX_WINDOW_SECONDS
from .afterrun_run_bridge import (candidate, finish_candidate, declared_completion,
                                 completion_candidate, finish_completion_candidate)

_MAX_EDGES=2048
_MAX_CASES=256


@dataclass(frozen=True,slots=True)
class _Point:
    value: str
    updated: float
    context: str
    deadline: float | None = None


@dataclass(slots=True)
class _Departure:
    at: float
    before: object
    after: object
    returned: float | None = None
    run: object | None = None
    start: float | None = None
    deadline: float | None = None
    idle: float | None = None
    finished: float | None = None
    finish_context: str | None = None
    completion_run: object | None = None
    completion_trace_verified: bool = False
    trace_verified: bool = False
    trace_start: float | None = None
    trace_seconds: int | None = None
    unresolved: bool = False


def _time(value):
    return type(value) in (float,int) and isfinite(value) and 0<=value<=1e15


def _point(row,entity,allowed,*,context_required=True):
    attrs=field(row,'attributes');value=field(row,'state');updated=stamp(field(row,'last_updated'));ctx=context(row)
    if (field(row,'entity_id')!=entity or value not in allowed or not isinstance(attrs,Mapping) or
            attrs.get('restored') or attrs.get('assumed_state') or not _time(updated) or
            context_required and (not isinstance(ctx,str) or not fullmatch(r'[A-Za-z0-9_-]{1,128}',ctx))):return None
    deadline=stamp(attrs.get('finishes_at')) if entity.startswith('timer.') and value=='active' else None
    if entity.startswith('timer.') and value=='active' and not _time(deadline):return None
    return _Point(value,updated,ctx if context_required else "",deadline)


@dataclass(frozen=True,slots=True)
class RecorderContextAttestation:
    boundary: Boundary
    end: float
    digest: str


def _expected(initial,edges):
    return tuple((entity,point.updated,point.value,point.context) for entity in sorted(initial)
                 for point in (initial[entity],*edges[entity]))


def _digest(initial,edges):
    return sha256(json.dumps(_expected(initial,edges),separators=(",",":"),ensure_ascii=True).encode()).hexdigest()


def exact_recorder_contexts(session,*,boundary,end,initial,edges):
    """One read-only bounded query; no raw Recorder rows leave this function.

    Core public history intentionally removes original context IDs. Match
    exact state/context/microsecond independently in schema 53, including the
    initial boundary samples and every scoped row during the window.
    """
    from sqlalchemy import and_,or_,select
    from homeassistant.components.recorder.db_schema import SCHEMA_VERSION,States,StatesMeta
    from .native_undo_recorder import _context_bin
    if (SCHEMA_VERSION!=53 or not isinstance(boundary,Boundary) or not _time(end) or
            not boundary.starts_wall<end<boundary.starts_wall+MAX_WINDOW_SECONDS or
            len(initial)!=6 or set(initial)!=set(edges) or not {boundary.binding[0],boundary.binding[3],boundary.binding[4]}<=set(initial) or
            sum(map(len,edges.values()))>_MAX_EDGES):return None
    expected=_expected(initial,edges)
    def key(entity,at,value,ctx):
        return (entity,datetime.fromtimestamp(at,timezone.utc),value,ctx)
    wanted=[]
    for entity,at,value,ctx in expected:
        encoded=_context_bin(ctx)
        if encoded is None:return None
        wanted.append(key(entity,at,value,encoded))
    states=States.__table__;meta=StatesMeta.__table__
    initial_ranges=[and_(meta.c.entity_id==entity,states.c.last_updated_ts.between(point.updated-.000001,point.updated+.000001))
                    for entity,point in initial.items()]
    query=select(meta.c.entity_id,states.c.last_updated_ts,states.c.state,states.c.context_id_bin).select_from(
        states.join(meta,states.c.metadata_id==meta.c.metadata_id)).where(meta.c.entity_id.in_(tuple(initial)),
        or_(states.c.last_updated_ts.between(boundary.starts_wall-.000001,end+.000001),*initial_ranges)).limit(len(wanted)+1)
    rows=session.execute(query).all()
    if len(rows)!=len(wanted):return None
    actual=[key(*row) for row in rows]
    if len(set(actual))!=len(actual) or set(actual)!=set(wanted):return None
    return RecorderContextAttestation(boundary,end,_digest(initial,edges))


class DepartureLedger:
    """One explicitly opened generation; never retains raw events beyond memory.

    Call ``begin`` immediately after the existing lifecycle establishes its
    subscribed boundary, with that exact initial snapshot. Feed its same
    scoped dispatch and call ``invalidate`` whenever the lifecycle is closed
    unexpectedly. The producer must check exact scope before and after the
    bounded Recorder read; this class does not grant authority.
    """
    def __init__(self,enrollment,proof,baseline,variant,*,window_seconds=None):
        if (not isinstance(enrollment,ObserverEnrollment) or not isinstance(proof,Mapping) or
                proof.get('binding')!=enrollment.binding or type(baseline) is not int or
                type(variant) is not int or proof.get('baseline')!=baseline or
                not 5<=baseline<=30 or not 5<=variant<=30 or abs(baseline-variant) not in (1,2)):
            raise ValueError('scope or comparison changed')
        if window_seconds is not None and (type(window_seconds) is not int or not 1<=window_seconds<MAX_WINDOW_SECONDS-5):
            raise ValueError('invalid fixed observation window')
        self._window_seconds=window_seconds;self.planned_end=None;self.sealed_end=None
        self.enrollment=enrollment;self.proof=deepcopy(dict(proof));self.baseline=baseline;self.variant=variant
        self.completion_contract=declared_completion(self.proof)
        self.anchor,self.rule,_,self.helper,self.timer=enrollment.binding
        self.allowed={self.anchor:('on','off'),self.helper:(str(baseline),str(float(baseline))),self.timer:('idle','active'),
                      **{guard.entity:(guard.clear_when,) for guard in enrollment.guards}}
        self.boundary=None;self.initial={};self.states={};self.edges={};self.cases=[];self.last=None
        self.pending=None;self.owned=None;self.valid=False;self.reason='not_started';self.sealed=False

    def begin(self,boundary,snapshot):
        if (self.boundary is not None or not isinstance(boundary,Boundary) or boundary.binding!=self.enrollment.binding or
                not _time(boundary.starts_wall) or not isinstance(snapshot,Mapping) or set(snapshot)!=set(self.allowed) or
                not clear_snapshot(self.enrollment,binding=boundary.binding,states=snapshot)):
            return False
        points={entity:_point(snapshot[entity],entity,allowed) for entity,allowed in self.allowed.items()}
        if (any(point is None or point.updated>boundary.starts_wall for point in points.values()) or
                points[self.anchor].value!='on' or points[self.timer].value!='idle'):return False
        self.boundary=boundary;self.initial=points.copy();self.states=points;self.edges={entity:[] for entity in points}
        self.last=boundary.starts_wall;self.valid=True;self.reason='observing'
        if self._window_seconds is not None:self.planned_end=boundary.starts_wall+self._window_seconds
        return True

    def invalidate(self,reason='coverage_lost'):
        self.valid=False;self.reason=reason
        # A broken cohort coverage proof cannot certify any partial case.
        for row in self.cases:row.unresolved=True
        return False

    def expected_start_context(self):
        case=self.pending
        return case.run.context_id if self.valid and case is not None and case.run and case.start is None else None

    def consume(self,event,boundary):
        if not self.valid or self.sealed:return False
        if boundary!=self.boundary or not isinstance(event,Mapping):return self.invalidate()
        at=stamp(event.get('at'));kind=event.get('kind');entity=event.get('entity_id')
        if kind=='invalidate':return self.invalidate('unconfirmed_writer_or_source')
        if not _time(at) or at<self.last or at-boundary.starts_wall>=MAX_WINDOW_SECONDS:return self.invalidate()
        self.last=at
        if kind in ('state','state_report'):
            if entity not in self.allowed:return self.invalidate()
            row=event.get('after');point=_point(row,entity,self.allowed[entity]);previous=self.states[entity]
            if point is None or point.updated>at or point.updated<previous.updated:return self.invalidate('state_or_configuration_changed')
            if kind=='state_report':return point==previous or self.invalidate('unaccounted_state_report')
            old=_point(event.get('before'),entity,self.allowed[entity])
            if old!=previous or point.updated<=previous.updated:return self.invalidate('state_chain_changed')
            if sum(map(len,self.edges.values()))>=_MAX_EDGES:return self.invalidate('window_limit')
            self.edges[entity].append(point);self.states[entity]=point
            if entity==self.anchor and previous.value!=point.value:
                if point.value=='off':
                    if len(self.cases)>=_MAX_CASES:return self.invalidate('window_limit')
                    if self.pending is not None and self.pending.finished is None:self.pending.unresolved=True
                    # Create before considering timer/trace result: every departure counts.
                    item=_Departure(point.updated,deepcopy(event.get('before')),deepcopy(row))
                    self.cases.append(item);self.pending=item
                else:
                    if not self.cases or self.cases[-1].returned is not None:return self.invalidate('return_without_departure')
                    self.cases[-1].returned=point.updated
            if entity==self.timer:
                if previous.value=='idle' and point.value=='active':
                    case=self.pending
                    if (case is None or case.run is None or case.start is None or self.owned is not None or
                            point.context!=case.run.context_id or not case.start<point.deadline<=case.start+11800):
                        return self.invalidate('unknown_timer_start')
                    case.deadline=point.deadline;self.owned=case
                elif previous.value=='active' and point.value=='idle':
                    case=self.owned
                    if case is None or not case.deadline<=point.updated<=case.deadline+5:return self.invalidate('unknown_timer_end')
                    case.idle=point.updated
                elif point.deadline!=previous.deadline:return self.invalidate('unknown_timer_rewrite')
            return True
        if kind=='automation_start' and entity==self.rule:
            case=self.pending
            if case is None:return self.invalidate('unknown_automation_run')
            if case.run is not None:
                if (self.completion_contract is None or case.finished is None or case.completion_run is not None):
                    return self.invalidate('unknown_automation_run')
                case.completion_run=completion_candidate(proof=self.proof,data=event.get('data'),
                    event_context=event.get('context'),time_fired=event.get('at'),
                    finish_context=case.finish_context,finish_time=case.finished,deadline=case.deadline)
                return True if case.completion_run is not None else self.invalidate('unconfirmed_completion_run')
            case.run=candidate(proof=self.proof,data=event.get('data'),event_context=event.get('context'),
                               time_fired=event.get('at'),anchor_before=case.before,anchor_after=case.after)
            if case.run is None:return self.invalidate('unknown_automation_run')
            return True
        if kind=='native_start' and entity==self.timer:
            case=self.pending
            if (case is None or case.run is None or case.start is not None or self.owned is not None or
                    event.get('context_id')!=case.run.context_id or not 0<=at-case.run.event_time<=5):
                return self.invalidate('unknown_timer_start')
            case.start=at;return True
        if kind=='timer_event' and entity==self.timer:
            case=self.owned;event_type=event.get('event_type')
            if event_type=='timer.started' and case is not None and case.idle is None:return True
            if (event_type=='timer.finished' and case is not None and case.idle is not None and
                    case.idle<=at<=case.deadline+5 and stamp(event.get('finished_at'))==case.deadline):
                ctx=event.get('context_id')
                if self.completion_contract is not None and (not isinstance(ctx,str)
                        or not fullmatch(r'[A-Za-z0-9_-]{1,128}',ctx) or event.get('user_id') is not None):
                    return self.invalidate('unconfirmed_completion_context')
                case.finished=at;case.finish_context=ctx;self.owned=None;return True
            return self.invalidate('unresolved_timer_lifecycle')
        return self.invalidate('unknown_event')

    async def verify_traces(self,*,is_current,resolve,read_trace):
        # Do not silently drop non-return or returned cases whose trace was lost.
        async def exact_resolve():
            value=await resolve()
            return value if value==self.proof else None
        for case in self.cases:
            if not self.valid or not is_current():return self.invalidate()
            if case.finished is None or case.run is None:continue
            raw=await finish_candidate(case.run,resolve=exact_resolve,read_trace=read_trace)
            if not self.valid or not is_current():return self.invalidate()
            case.trace_verified=raw is not None
            if self.completion_contract is not None:
                case.completion_trace_verified=await finish_completion_candidate(
                    case.completion_run,resolve=exact_resolve,read_trace=read_trace)
                if not self.valid or not is_current():return self.invalidate()
                if not case.completion_trace_verified:case.unresolved=True
            if not case.trace_verified:case.unresolved=True
            else:
                start=exact_timer_start(raw,timer=self.timer,baseline=self.baseline,expected_path=self.proof.get('path'))
                if (start is not None and case.start is not None and case.deadline is not None and
                        case.at<=start[0]<=case.at+5 and 0<=case.start-start[0]<=5
                        and abs(case.deadline-start[0]-start[1])<=5):
                    case.trace_start,case.trace_seconds=start
        return True

    def reconcile(self,*,boundary,end,final,rows,current,context_proof=None):
        """Compare a complete independently acquired bounded Recorder slice.

        ``current`` must be the exact source's before/after authorization and
        lifecycle proof. Recorder's synthetic initial sample may be stamped at
        start; every subsequent scoped state/context/time must exactly agree.
        The result is accounting only, not a quality cohort or a score.
        """
        if (self.sealed or not self.valid or current is not True or boundary!=self.boundary or
                not _time(end) or not self.last<=end<boundary.starts_wall+MAX_WINDOW_SECONDS or
                not isinstance(final,Mapping) or not isinstance(rows,Mapping) or
                set(final)!=set(self.allowed) or set(rows)!=set(self.allowed) or
                context_proof!=RecorderContextAttestation(boundary,end,_digest(self.initial,self.edges))):
            self.invalidate();return self.summary()
        count=0
        for entity,allowed in self.allowed.items():
            if _point(final[entity],entity,allowed)!=self.states[entity]:self.invalidate();return self.summary()
            series=rows[entity]
            if not isinstance(series,Sequence) or not series:self.invalidate();return self.summary()
            count+=len(series)
            if count>_MAX_EDGES+len(self.allowed):self.invalidate('window_limit');return self.summary()
            points=[_point(row,entity,allowed,context_required=False) for row in series]
            if (any(point is None for point in points) or points[0].updated>boundary.starts_wall or
                    (points[0].value,points[0].deadline)!=(self.initial[entity].value,self.initial[entity].deadline) or
                    any(point.updated>=end for point in points[1:]) or points[1:]!=[_Point(point.value,point.updated,"",point.deadline) for point in self.edges[entity]]):
                self.invalidate('recorder_mismatch');return self.summary()
        self.sealed=True;self.sealed_end=end;self.reason='reconciled_accounting';return self.summary()

    def summary(self):
        return dict(status=self.reason,departures=len(self.cases),returns=sum(case.returned is not None for case in self.cases),
                    without_observed_return=sum(case.returned is None for case in self.cases),
                    owned_finishes=sum(case.finished is not None for case in self.cases),
                    trace_verified=sum(case.trace_verified for case in self.cases),
                    unresolved=sum(case.unresolved or case.finished is None or not case.trace_verified for case in self.cases),
                    recorder_reconciled=self.sealed and self.valid,quality_available=False)
