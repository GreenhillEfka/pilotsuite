"""Pure duration projection of *already attested* single-source UTC intervals.

No producer, Recorder read, stored history, proof issuance, score or product
integration. A caller must independently verify continuous source and authority;
sampled states/events alone do not satisfy this contract. Uncovered gaps
produce no duration (never inferred absence or even explicit unknown).
"""
from collections import defaultdict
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
