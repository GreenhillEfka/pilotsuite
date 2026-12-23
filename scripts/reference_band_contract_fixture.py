"""Private reference-band contract; no trustworthy current Recorder adapter.

A future trusted scoped source must independently attest exact original
registry identity, statistic identity, unit, sensor epoch and complete
individual hour summaries. Stock Recorder statistics do not do so. Never
accept these claims from a browser or infer them from current metadata.
"""
from dataclasses import dataclass
from datetime import datetime, time, timedelta, timezone
from math import fsum, isfinite
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

REFERENCE_BAND_READY = False
_SENSOR = re.compile(r"sensor\.[a-z0-9_]{1,128}\Z")
_REGISTRY_ID = re.compile(r"[a-f0-9]{32}\Z")
_EPOCH = re.compile(r"[a-f0-9]{64}\Z")
_TIMEZONE = re.compile(r"[A-Za-z0-9_+/-]{1,128}\Z")
_BASIS = "same_local_hour_weekday_weekend_28_days"


def _utc(value):
    if not isinstance(value,datetime):return None
    try:
        return value.astimezone(timezone.utc) if value.utcoffset() is not None else None
    except (ValueError,TypeError,OverflowError):
        return None


def _unique_local_instant(wall, zone):
    # Round-trip both folds. Missing and repeated wall times are never
    # assigned the other day's value or arbitrarily resolved.
    candidates=set()
    for fold in (0,1):
        instant=wall.replace(tzinfo=zone,fold=fold).astimezone(timezone.utc)
        if instant.astimezone(zone).replace(tzinfo=None)==wall:
            candidates.add(instant)
    return next(iter(candidates)) if len(candidates)==1 else None


def _slot(day,hour,zone):
    wall=datetime.combine(day,time(hour))
    start=_unique_local_instant(wall,zone)
    end=_unique_local_instant(wall+timedelta(hours=1),zone)
    # Also skip non-hour timezone transitions and uncertain end boundaries.
    return (start,end) if start is not None and end is not None and end-start==timedelta(hours=1) else None


def reference_slots(now, timezone_name):
    """Prior 28 local calendar days, at most one exact hour per matching day.

    Monday-Friday and Saturday-Sunday groups are not a holiday or work
    schedule inference. Today's incomplete hour is never included.
    """
    now=_utc(now)
    if (now is None or type(timezone_name) is not str or _TIMEZONE.fullmatch(timezone_name) is None
            or ".." in timezone_name or timezone_name.startswith("/")):
        return None
    try:
        zone=ZoneInfo(timezone_name)
        local=now.astimezone(zone);today=local.date();hour=local.hour;weekend=today.weekday()>=5
        if _slot(today,hour,zone) is None:return None
        slots=[]
        for age in range(28,0,-1):
            day=today-timedelta(days=age)
            if (day.weekday()>=5)!=weekend:continue
            if (slot:=_slot(day,hour,zone)) is not None:
                slots.append((day.isoformat(),*slot))
        return {"local_hour":hour,"day_group":"weekend" if weekend else "weekday","slots":tuple(slots)}
    except (ZoneInfoNotFoundError,ValueError,TypeError,OverflowError):
        return None


def _finite(value):
    try:return type(value) in (int,float) and isfinite(value) and abs(value)<=1e15
    except OverflowError:return False


def _quartile(sorted_values,numerator):
    # Inclusive linear empirical interpolation, n>=7. No distribution or
    # probability model; these are descriptive quartiles of hourly means.
    lower,remainder=divmod((len(sorted_values)-1)*numerator,4)
    if not remainder:return sorted_values[lower]
    return (sorted_values[lower]*(4-remainder)+sorted_values[lower+1]*remainder)/4


def project_reference_band(rows, *, entity, registry_id, statistic_id, unit, epoch, now, timezone_name):
    """Future server-side proof input only: exact complete same-epoch slots.

    An unresolved expected slot, duplicate, inconsistent identity or unit,
    or unproven coverage withholds the entire band. No zero filling,
    interpolation across gaps, extrapolation, alert or qualification score.
    """
    unavailable={"basis":_BASIS,"status":"unknown"}
    if (type(entity) is not str or _SENSOR.fullmatch(entity) is None or statistic_id!=entity
            or type(registry_id) is not str or _REGISTRY_ID.fullmatch(registry_id) is None
            or type(epoch) is not str or _EPOCH.fullmatch(epoch) is None
            or type(unit) is not str or unit!=unit.strip() or not 1<=len(unit)<=16
            or any(ord(char)<32 or ord(char)==127 for char in unit)):
        return unavailable
    scope=reference_slots(now,timezone_name)
    if scope is None or len(scope["slots"])<7 or type(rows) is not list or len(rows)>28:return unavailable
    expected={start:(day,end) for day,start,end in scope["slots"]}
    seen={}
    required={"entity","registry_id","statistic_id","unit","epoch","start","end","mean","complete"}
    for row in rows:
        if (type(row) is not dict or set(row)!=required or row["entity"]!=entity
                or row["registry_id"]!=registry_id or row["statistic_id"]!=statistic_id
                or row["unit"]!=unit or row["epoch"]!=epoch or row["complete"] is not True
                or not _finite(row["mean"])):
            return unavailable
        start,end=_utc(row["start"]),_utc(row["end"])
        if start not in expected or start in seen or end!=expected[start][1]:return unavailable
        seen[start]=row["mean"]
    if set(seen)!=set(expected):return unavailable
    values=sorted(seen.values())
    return {"basis":_BASIS,"status":"observed","unit":unit,"local_hour":scope["local_hour"],
            "day_group":scope["day_group"],"independent_days":len(values),
            "band_method":"inclusive_empirical_quartiles_of_hourly_means",
            "lower":_quartile(values,1),"median":_quartile(values,2),"upper":_quartile(values,3)}


_ANCHOR = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}\Z")
_IDENTIFIER = re.compile(r"[A-Za-z0-9_.-]{1,128}\Z")


@dataclass(frozen=True)
class SensorHourScope:
    actor: str
    session: str
    anchor: str
    entity: str
    registry_id: str
    epoch: str
    unit: str
    revision: str


@dataclass(frozen=True)
class NumericState:
    entity: str
    unit: str
    at: datetime
    value: float
    restored: bool = False
    assumed: bool = False


@dataclass(frozen=True)
class NumericEdge:
    before: NumericState
    after: NumericState


@dataclass(frozen=True)
class SensorHourWitness:
    """Trusted future native observer assertions, never accepted over a route.

    A producer must independently observe all boundaries, cancel on any
    entity/registry/actor/session/config/unit or Recorder disruption, and
    establish current source reporting/availability, not assume a silent
    state is a functioning measure. No such producer is enabled.
    """
    before: SensorHourScope
    after: SensorHourScope
    start_run: int
    end_run: int
    opted_in: bool
    authority_continuous: bool
    registry_epoch_continuous: bool
    recorder_run_continuous: bool
    recorder_filter_continuous: bool
    journal_complete: bool
    recorder_committed: bool
    source_reporting_continuous: bool


def _hour_scope_valid(scope):
    return (type(scope) is SensorHourScope
            and all(type(value) is str and _IDENTIFIER.fullmatch(value) for value in (scope.actor,scope.session))
            and type(scope.anchor) is str and _ANCHOR.fullmatch(scope.anchor) is not None
            and type(scope.entity) is str and _SENSOR.fullmatch(scope.entity) is not None
            and type(scope.registry_id) is str and _REGISTRY_ID.fullmatch(scope.registry_id) is not None
            and all(type(value) is str and _EPOCH.fullmatch(value) for value in (scope.epoch,scope.revision))
            and type(scope.unit) is str and scope.unit==scope.unit.strip() and 1<=len(scope.unit)<=16
            and all(32<=ord(char)!=127 for char in scope.unit))


def _numeric_state(state,scope):
    return (type(state) is NumericState and state.entity==scope.entity and state.unit==scope.unit
            and _utc(state.at) is not None and _finite(state.value)
            and state.restored is False and state.assumed is False)


def _same_numeric_state(a,b):
    return (a.entity==b.entity and a.unit==b.unit and _utc(a.at)==_utc(b.at) and a.value==b.value)


def admit_sensor_hour(witness, *, start, end, baseline, final, journal, committed):
    """Admit exactly one complete time-weighted *reported-state* hour.

    The independent observer's ordered edges and committed full native
    Recorder rows must agree exactly. Recorder may stamp one synthetic
    baseline at the requested start. No raw states/journal are returned or
    stored. The accepted row is solely the future reference-band input.
    """
    if type(witness) is not SensorHourWitness:return None
    scope=witness.before
    start,end=_utc(start),_utc(end)
    if (not _hour_scope_valid(scope) or type(witness.after) is not SensorHourScope
            or witness.after!=scope or type(witness.start_run) is not int or witness.start_run<=0
            or type(witness.end_run) is not int or witness.start_run!=witness.end_run
            or any(flag is not True for flag in (witness.opted_in,witness.authority_continuous,
                witness.registry_epoch_continuous,witness.recorder_run_continuous,
                witness.recorder_filter_continuous,witness.journal_complete,witness.recorder_committed,
                witness.source_reporting_continuous))
            or start is None or end is None or end-start!=timedelta(hours=1)
            or not _numeric_state(baseline,scope) or not _numeric_state(final,scope)
            or _utc(baseline.at)>start or _utc(final.at)>=end
            or type(journal) is not tuple or len(journal)>4095
            or type(committed) is not tuple or len(committed)!=len(journal)+1):
        return None
    first=committed[0]
    if (not _numeric_state(first,scope) or _utc(first.at) not in (_utc(baseline.at),start)
            or first.value!=baseline.value):
        return None
    prior=baseline;at=start;terms=[]
    for edge,row in zip(journal,committed[1:],strict=True):
        if (type(edge) is not NumericEdge or not _numeric_state(edge.before,scope)
                or not _numeric_state(edge.after,scope) or not _numeric_state(row,scope)
                or not _same_numeric_state(edge.before,prior) or not _same_numeric_state(row,edge.after)
                or not at<_utc(edge.after.at)<end):
            return None
        next_at=_utc(edge.after.at)
        terms.append(prior.value*(next_at-at).total_seconds())
        prior=edge.after;at=next_at
    if not _same_numeric_state(final,prior):return None
    terms.append(prior.value*(end-at).total_seconds())
    mean=fsum(terms)/3600
    if not _finite(mean):return None
    return {"entity":scope.entity,"registry_id":scope.registry_id,"statistic_id":scope.entity,
            "unit":scope.unit,"epoch":scope.epoch,"start":start,"end":end,"mean":mean,"complete":True}
