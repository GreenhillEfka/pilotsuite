"""Pure duration projection of *already attested* single-source UTC intervals.

No Recorder read, stored history, score or independently issued proof.
The optional finite source seam retains the original explicit purpose and lease. A caller must independently verify continuous source and authority;
sampled states/events alone do not satisfy this contract. Uncovered gaps
produce no duration (never inferred absence or even explicit unknown).
"""
from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

_BASIS = "same_source_attested_utc_intervals_only"
_STATES = ("present", "absent", "unknown")
_KEYS = {"source", "authority", "start", "end", "state"}
_MAX_INTERVALS = 4096
_MAX_SPAN = timedelta(days=31)
_MIN_UTC = datetime(1970, 1, 1, tzinfo=timezone.utc)
_MAX_UTC = datetime(2101, 1, 1, tzinfo=timezone.utc)
_TICK = timedelta(microseconds=1)


def _token(value):
    return type(value) is str and 0 < len(value) <= 128 and bool(value.strip())


def _utc(value):
    if type(value) is not datetime or value.utcoffset() != timedelta(0):
        return None
    value = value.astimezone(timezone.utc)
    return value if _MIN_UTC <= value <= _MAX_UTC else None


def _microseconds(delta):
    return ((delta.days * 86400 + delta.seconds) * 1000000 + delta.microseconds)


def _signature(utc, zone):
    local = utc.astimezone(zone)
    return local.utcoffset(), local.fold


def _next_boundary(utc, end, zone):
    local = utc.astimezone(zone)
    # First nominal civil-hour edge under the current UTC offset. Actual
    # positive/negative offset transitions within this span are split at the
    # exact UTC instant, including sub-hour changes and the end of fold=1.
    # The supported modern IANA range has isolated offset transitions: in
    # one nominal hour the offset cannot change and return to its old value.
    nominal = local.replace(tzinfo=None, minute=0, second=0, microsecond=0) + timedelta(hours=1)
    limit = min(end, utc + (nominal - local.replace(tzinfo=None)))
    before = _signature(utc, zone)
    if _signature(limit - _TICK, zone) == before:
        return limit
    # Binary search exact discrete datetime boundaries. Never round a state
    # or sample minutes, and never subtract local wall-clock timestamps to
    # measure elapsed duration; only UTC differences are accumulated.
    lo, hi = 0, _microseconds(limit - utc) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if _signature(utc + timedelta(microseconds=mid), zone) == before:
            lo = mid
        else:
            hi = mid
    return utc + timedelta(microseconds=hi)


def project_presence_civil_hours(intervals, *, source, authority, timezone_name):
    """Project exact attested intervals into civil dates/hours of one IANA zone.

    All rows must identify the caller's exact source and current authority,
    contain aware UTC endpoints and explicit present/absent/unknown state,
    be nonempty and nonoverlapping. The supplied range is at most 31 days,
    at most 4096 rows, modern UTC 1970–2100. Out-of-order rows are sorted,
    gaps are excluded, and a single malformed row invalidates the batch.
    Caller-owned attestation is a prerequisite, not created by this helper.

    Durations are integer microseconds: divide by 1,000,000 for exact actual
    elapsed seconds. Separate fold rows preserve repeated civil hours and
    the grouped rows combine both folds into one hour on one civil date.
    Neither output asserts full-hour/day coverage. No source/authority IDs,
    interval endpoints or raw history appear in the response.
    """
    unavailable = {"basis": _BASIS, "status": "unavailable"}
    if (type(intervals) not in (list, tuple) or len(intervals) > _MAX_INTERVALS
            or not _token(source) or not _token(authority) or not _token(timezone_name)):
        return unavailable
    try:
        zone = ZoneInfo(timezone_name)
        rows = []
        for row in intervals:
            if (type(row) is not dict or set(row) != _KEYS or type(row["source"]) is not str
                    or type(row["authority"]) is not str or row["source"] != source
                    or row["authority"] != authority or type(row["state"]) is not str
                    or row["state"] not in _STATES):
                return unavailable
            start, end = _utc(row["start"]), _utc(row["end"])
            if start is None or end is None or start >= end:
                return unavailable
            rows.append((start, end, row["state"]))
        rows.sort()
        if rows and (max(end for _,end,_ in rows) - rows[0][0] > _MAX_SPAN
                     or any(a[1] > b[0] for a,b in zip(rows, rows[1:]))):
            return unavailable
        def zero():
            return {state + "_microseconds": 0 for state in _STATES}
        folds = defaultdict(zero)
        for start,end,state in rows:
            while start < end:
                local = start.astimezone(zone)
                key = (local.date().isoformat(), local.hour, local.fold)
                boundary = _next_boundary(start, end, zone)
                if not start < boundary <= end:
                    return unavailable
                folds[key][state + "_microseconds"] += _microseconds(boundary - start)
                start = boundary
        grouped = defaultdict(zero)
        for (day,hour,_fold),durations in folds.items():
            for kind,duration in durations.items():
                grouped[(day,hour)][kind] += duration
        return {"basis": _BASIS, "status": "projected" if rows else "empty",
                "timezone": timezone_name,
                "folds": [{"date": day,"hour": hour,"fold": fold,**durations}
                          for (day,hour,fold),durations in sorted(folds.items())],
                "hours": [{"date": day,"hour": hour,**durations}
                          for (day,hour),durations in sorted(grouped.items())]}
    except (ValueError,TypeError,OverflowError,ZoneInfoNotFoundError,OSError):
        return unavailable


def project_reconciled_cut(keys, start, end, baseline, final, journal, rows, *,
                                   scope, opted_in, lease, compare_duration, timezone_name):
    """Project one exact complete finite cut, not multiple stored observations.

    The caller supplies the existing trusted reconciled_anchor_duration at
    the live seam and its exact current scope lease. Source and authorization
    tokens are ephemeral within this single call, never a cross-cut identity.
    Present/absent describe the configured binary anchor's reported state.
    Unknown/restored/missing/censored rows invalidate the existing whole cut;
    they cannot become explicit unknown duration or prove physical absence.
    """
    try:
        # Scope type is owned by the originating source. Demand its complete
        # exact anchor/leaf roster and all actor/session/revision fields, not
        # a separately selected raw entity or a name-based association.
        anchor=scope.anchor
        if (opted_in is not True or type(keys) is not tuple or
                keys!=(anchor,*scope.lights) or
                any(type(x) is not str or not x or len(x)>128
                    for x in (scope.actor,scope.session,scope.revision,anchor)) or
                not callable(lease) or not callable(compare_duration) or lease(scope) is not True):
            return None
        fact=compare_duration(keys,start,end,baseline,final,journal,rows,anchor=anchor)
        if fact is None or lease(scope) is not True:return None
        # No raw record is persisted or returned. Use temporary exact edge
        # spans only, and independently compare total and on duration to
        # the already verified finite-cut aggregate before releasing summary.
        intervals=[];previous=fact.start_utc;state=baseline[anchor]
        source_token,authority_token="single-cut-anchor","single-cut-lease"
        def add(a,b,value):
            intervals.append({"start":a,"end":b,"state":{"on":"present","off":"absent"}[value],
                              "source":source_token,"authority":authority_token})
        for edge in journal:
            if edge.entity!=anchor:continue
            add(previous,edge.at,state);previous=edge.at;state=edge.after
        add(previous,fact.end_utc,state)
        result=project_presence_civil_hours(intervals,source=source_token,authority=authority_token,
                                           timezone_name=timezone_name)
        if result["status"]!="projected" or lease(scope) is not True:return None
        totals={key:sum(row[key] for row in result["hours"]) for key in
                ("present_microseconds","absent_microseconds","unknown_microseconds")}
        if (totals["present_microseconds"]!=fact.on_microseconds or
                totals["unknown_microseconds"]!=0 or
                totals["present_microseconds"]+totals["absent_microseconds"]!=fact.known_microseconds or
                fact.end_utc-fact.start_utc!=timedelta(microseconds=fact.known_microseconds)):
            return None
        return result
    except (AttributeError,TypeError,ValueError,KeyError,OverflowError,RuntimeError):
        return None


@dataclass(frozen=True)
class DurationPurpose:
    """Private, explicitly distinct purpose; a flag alone never grants access.

    Existing manual-arrival enrollment does not construct this object. The
    dedicated current-purpose validator must establish the same actor,
    authorized enrollment, workspace, owner and scope at the actual source.
    """
    scope: object
    workspace_entry_id: str
    owner_registry_id: str
    timezone_name: str
    purpose: str = "configured_anchor_state_duration"

    def matches(self, scope):
        try:
            return (self.purpose=="configured_anchor_state_duration" and self.scope==scope
                    and type(self.owner_registry_id) is str and re.fullmatch(r"[a-f0-9]{32}",self.owner_registry_id) is not None
                    and _token(self.workspace_entry_id) and _token(self.timezone_name)
                    and all(_token(value) for value in (scope.actor,scope.session,scope.revision,scope.anchor))
                    and ZoneInfo(self.timezone_name).key==self.timezone_name)
        except (AttributeError,TypeError,ValueError,ZoneInfoNotFoundError,OSError):
            return False

    def aggregate_identity(self):
        # Never retain raw actor/session/source identifiers in a duration
        # receipt. Session still remains mandatory for each live lease.
        return sha256(repr((self.purpose,self.scope.actor,self.workspace_entry_id,
            self.owner_registry_id,self.scope.anchor,self.scope.revision,self.timezone_name)).encode()).hexdigest()


@dataclass(frozen=True)
class CivilHourDuration:
    date: str
    hour: int
    fold: int
    present_microseconds: int
    absent_microseconds: int


@dataclass(frozen=True)
class CompletedDurationWindow:
    """One exact 900s anchor-state receipt, not a household usage estimate."""
    binding: str
    start_utc: datetime
    end_utc: datetime
    timezone_name: str
    civil_hours: tuple[CivilHourDuration, ...]


@dataclass(frozen=True)
class CompletedArrivalWindow:
    """Private combined return. No raw transitions, states, actor or session IDs."""
    episodes: tuple
    duration: CompletedDurationWindow


class DurationRelease:
    """One source-owned, one-shot release after its genuine finish succeeds.

    The canonical exact-cut comparator supplies the projection, not a browser
    claim. Optional purpose consent/lease is checked before, through and after
    the existing finishing function; an interrupted source cannot emit a
    duration even if its preliminary civil arithmetic succeeds.
    """
    def __init__(self, purpose, scope, start, end):
        self.purpose,self.scope,self.start,self.end=purpose,scope,start,end
        self.consumed=False

    def finish(self, keys, baseline, final, journal, rows, *, current, compare_duration, finish_arrivals):
        if self.consumed:return None
        self.consumed=True
        try:
            if (type(self.purpose) is not DurationPurpose or not self.purpose.matches(self.scope)
                    or _utc(self.start)!=self.start or _utc(self.end)!=self.end
                    or self.end-self.start!=timedelta(seconds=900) or current() is not True):
                return None
            projected=project_reconciled_cut(keys,self.start,self.end,baseline,final,journal,rows,
                scope=self.scope,opted_in=True,lease=lambda candidate:candidate==self.scope and current() is True,
                compare_duration=compare_duration,timezone_name=self.purpose.timezone_name)
            if projected is None or current() is not True:return None
            # This callback is the actual existing observation.finish, which
            # independently attests coverage, unsubscribes and consumes once.
            episodes=finish_arrivals()
            if type(episodes) is not tuple or current() is not True:return None
            hours=tuple(CivilHourDuration(row["date"],row["hour"],row["fold"],
                row["present_microseconds"],row["absent_microseconds"]) for row in projected["folds"])
            if (not hours or sum(row.present_microseconds+row.absent_microseconds for row in hours)!=900_000_000
                    or current() is not True):
                return None
            return CompletedArrivalWindow(episodes,CompletedDurationWindow(self.purpose.aggregate_identity(),
                self.start.astimezone(timezone.utc),self.end.astimezone(timezone.utc),self.purpose.timezone_name,hours))
        except (AttributeError,TypeError,ValueError,KeyError,OverflowError,RuntimeError):
            return None


class DurationAggregate:
    """Bounded current-session aggregate of complete internally issued cuts.

    There is no Store, wire decoder or raw event input. The manager owns the
    exact purpose/session lease; this object owns only validated duration
    receipts and their nonoverlap/retention. The high-water mark persists
    through local pruning, never through an explicit purpose revocation.
    """
    MAX_WINDOWS=64
    RETENTION=timedelta(days=14)

    def __init__(self,purpose):
        self.purpose=purpose
        self.windows=()
        self.last_end=None

    def _valid(self,receipt,start,end,now):
        try:
            if (type(self.purpose) is not DurationPurpose or not self.purpose.matches(self.purpose.scope)
                    or type(receipt) is not CompletedDurationWindow
                    or any(_utc(value)!=value for value in (start,end,now,receipt.start_utc,receipt.end_utc))
                    or receipt.binding!=self.purpose.aggregate_identity() or receipt.timezone_name!=self.purpose.timezone_name
                    or receipt.start_utc!=start or receipt.end_utc!=end or end-start!=timedelta(seconds=900)
                    or end>now or start<now-self.RETENTION or self.last_end is not None and start<self.last_end
                    or type(receipt.civil_hours) is not tuple or not receipt.civil_hours):
                return False
            # Reuse canonical civil boundaries to validate exact per-fold
            # elapsed budgets. No state is inferred from this temporary row.
            elapsed=project_presence_civil_hours([{"start":start,"end":end,"state":"unknown",
                    "source":"duration-cut","authority":"duration-budget"}],source="duration-cut",
                    authority="duration-budget",timezone_name=self.purpose.timezone_name)
            if elapsed.get("status")!="projected":return False
            expected={(row["date"],row["hour"],row["fold"]):row["unknown_microseconds"] for row in elapsed["folds"]}
            if len(receipt.civil_hours)!=len(expected):return False
            seen={}
            for row in receipt.civil_hours:
                if (type(row) is not CivilHourDuration or type(row.date) is not str
                        or type(row.hour) is not int or type(row.fold) is not int
                        or type(row.present_microseconds) is not int or type(row.absent_microseconds) is not int
                        or row.present_microseconds<0 or row.absent_microseconds<0):
                    return False
                key=(row.date,row.hour,row.fold)
                if key not in expected or key in seen:return False
                seen[key]=row.present_microseconds+row.absent_microseconds
            return seen==expected and sum(seen.values())==900_000_000
        except (AttributeError,TypeError,ValueError,KeyError,OverflowError,RuntimeError):
            return False

    def append(self,receipt,*,start,end,now):
        if not self._valid(receipt,start,end,now):return False
        # Reject clock regression; do not make a future previous cut apparent.
        if self.last_end is not None and now<self.last_end:return False
        kept=tuple(row for row in self.windows if row.start_utc>=now-self.RETENTION)
        self.windows=(kept+(receipt,))[-self.MAX_WINDOWS:]
        self.last_end=end
        return True

    def snapshot(self,now):
        try:
            if _utc(now)!=now or self.last_end is not None and now<self.last_end:return None
            self.windows=tuple(row for row in self.windows if row.start_utc>=now-self.RETENTION)
            cells=defaultdict(lambda:[0,0])
            for receipt in self.windows:
                for row in receipt.civil_hours:
                    cell=cells[(row.date,row.hour,row.fold)]
                    cell[0]+=row.present_microseconds;cell[1]+=row.absent_microseconds
            return {"basis":"completed_scoped_anchor_state_windows_only","timezone":self.purpose.timezone_name,
                "completed_windows":len(self.windows),"observed_microseconds":len(self.windows)*900_000_000,
                "retention_days":14,"max_retained_windows":self.MAX_WINDOWS,
                "civil_hours":tuple(CivilHourDuration(*key,*values) for key,values in sorted(cells.items())),
                "continuous_coverage":"unavailable"}
        except (AttributeError,TypeError,ValueError,OverflowError):
            return None

    def clear(self):
        self.windows=();self.last_end=None
