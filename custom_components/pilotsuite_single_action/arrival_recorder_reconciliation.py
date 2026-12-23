"""Private exact state-chain comparison; no inference from Recorder alone."""
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import re


@dataclass(frozen=True)
class ArrivalStateEdge:
    entity: str
    at: datetime
    before: str
    after: str


def valid_state(row, entity):
    """Match the exact state identity and reject unreliable state placeholders."""
    if (row is None or getattr(row,"entity_id",None)!=entity
            or row.state not in ("on","off") or not isinstance(row.attributes,Mapping)
            or row.attributes.get("restored") or row.attributes.get("assumed_state")):
        return None
    return row.state


def reconciled_arrival_window(keys, start, end, baseline, final, journal, rows):
    """Require independent ordered scoped bus and committed Recorder agreement.

    No raw states escape the comparison. A start sample is mandatory; every
    valid state-change timestamp and state edge must match the independent
    bus journal exactly, as well as both live boundary snapshots.
    Recorder's synthetic initial row may be stamped at the requested start.
    """
    try:
        if (not 2<=len(keys)<=33 or len(set(keys))!=len(keys)
                or start.utcoffset() is None or end.utcoffset() is None or end<=start
                or set(baseline)!=set(keys) or set(final)!=set(keys)
                or not isinstance(rows,Mapping) or set(rows)!=set(keys)
                or len(journal)>2048):
            return False
        state=dict(baseline)
        if any(value not in ("on","off") for value in state.values()):
            return False
        expected={key:[] for key in keys}
        previous=start
        for edge in journal:
            if (type(edge) is not ArrivalStateEdge or edge.entity not in state
                    or edge.at.utcoffset() is None or not previous<edge.at<end
                    or edge.before!=state[edge.entity] or edge.after not in ("on","off")
                    or edge.before==edge.after):
                return False
            expected[edge.entity].append(edge)
            state[edge.entity]=edge.after
            previous=edge.at
        if state!=dict(final):
            return False
        total=0
        for key in keys:
            series=rows[key]
            if not isinstance(series,Sequence) or not series:
                return False
            total+=len(series)
            if total>4096:return False
            actual=[]
            state=None
            previous=None
            seeded=False
            for row in series:
                at=row.last_updated
                value=valid_state(row,key)
                if (at.utcoffset() is None or at>=end or previous is not None and at<=previous
                        or value is None):
                    return False
                if at<=start:
                    if seeded:return False
                    seeded=True
                    state=value
                    if state!=baseline[key]:return False
                elif not seeded:
                    return False
                elif value!=state:
                    actual.append(ArrivalStateEdge(key,at,state,value))
                    state=value
                previous=at
            if not seeded or actual!=expected[key] or state!=final[key]:
                return False
        return True
    except (AttributeError,TypeError,ValueError,KeyError):
        return False


@dataclass(frozen=True)
class ReconciledAnchorDuration:
    """One finite anchor-state observation, not person/occupancy duration.

    Integer microseconds avoid rounding partial minutes or adding unknown time.
    No transitions, state history, actor or profile identifiers are returned.
    The exact UTC boundaries are necessary to prevent overlapping aggregation.
    """
    start_utc: datetime
    end_utc: datetime
    known_microseconds: int
    on_microseconds: int


def reconciled_anchor_duration(keys, start, end, baseline, final, journal, rows, *, anchor):
    """Private projection of the existing independently reconciled finite cut.

    Only complete UTC windows of at most 900 seconds qualify. A missing seed,
    unknown/restored state, discontinuity or mismatch with Recorder returns
    None (unavailable, never zero minutes). Caller must separately prove the
    existing current actor, source lifetime, consent and scope lease. This
    helper does not establish those facts, persist or expose a new capability.

    No wall-clock buckets are inferred here: local calendar/DST projection must
    split a future aggregation at actual UTC boundaries, not re-label this
    whole interval as an arbitrary local hour or fill unobserved gaps.
    """
    try:
        if (type(keys) is not tuple or not keys or anchor!=keys[0]
                or type(anchor) is not str or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}",anchor)
                or type(journal) not in (list,tuple) or len(journal)>2048
                or type(start) is not datetime or type(end) is not datetime
                or start.utcoffset()!=timedelta(0) or end.utcoffset()!=timedelta(0)
                or not timedelta(0)<end-start<=timedelta(seconds=900)):
            return None
        # All timestamps from the real source are UTC. Never compare ambiguous
        # local wall times (including repeated DST hours) in a state chain.
        if any(type(edge) is not ArrivalStateEdge or edge.at.utcoffset()!=timedelta(0) for edge in journal):return None
        if not reconciled_arrival_window(keys,start,end,baseline,final,journal,rows):return None
        # Only the already bounded and verified raw rows are checked here.
        if any(row.last_updated.utcoffset()!=timedelta(0) for series in rows.values() for row in series):return None
        def micros(delta):return delta//timedelta(microseconds=1)
        last=start;state=baseline[anchor];on=0
        for edge in journal:
            if edge.entity!=anchor:continue
            if state=="on":on+=micros(edge.at-last)
            last=edge.at;state=edge.after
        if state=="on":on+=micros(end-last)
        known=micros(end-start)
        if not 0<=on<=known:return None
        return ReconciledAnchorDuration(start.astimezone(timezone.utc),end.astimezone(timezone.utc),known,on)
    except (AttributeError,TypeError,ValueError,KeyError,OverflowError):
        return None
