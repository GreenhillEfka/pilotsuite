"""Finite observation of an explicitly started, read-only afterrun trial."""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


def utc(value):
    if not isinstance(value, datetime) or value.utcoffset() is None:
        raise ValueError('timezone-aware datetime required')
    return value.astimezone(timezone.utc)


@dataclass(frozen=True)
class Trial:
    binding: tuple[str, str, str, str, str]
    baseline: int
    candidate: int
    start_helper_revision: str
    starts: datetime
    expires: datetime

    def __post_init__(self):
        if type(self.binding) is not tuple or len(self.binding) != 5 or any(not isinstance(x,str) or not x for x in self.binding):
            raise ValueError('missing exact native binding')
        if any(type(x) is not int or not 5 <= x <= 30 for x in (self.baseline,self.candidate)):
            raise ValueError('invalid pilot value')
        if not isinstance(self.start_helper_revision,str) or not self.start_helper_revision:
            raise ValueError('missing helper revision')
        if not timedelta(0) < utc(self.expires) - utc(self.starts) <= timedelta(days=14):
            raise ValueError('pilot must end within 14 days')


def evaluate(trial, *, now, binding, receipts=(), observations=(), daily=False, last_daily_day=None):
    """Distinguish verified native readback from comparison on new data.

    Caller must authorize the native rule and verify a complete receipt chain.
    This function never applies or changes the helper.
    """
    now,start,end = utc(now),utc(trial.starts),utc(trial.expires)
    day = now.date().isoformat()
    result = dict(state='pending', applied=False, comparison_ids=(), observed_ids=(), daily_key=None)
    if binding != trial.binding:
        return dict(result,state='binding_changed')
    if now < start:
        return result
    if daily and last_daily_day == day:
        return dict(result,state='cached')
    cutoff = min(now,end)
    revision,last,applied = trial.start_helper_revision,start,None
    for receipt in receipts:
        at = utc(receipt['at'])
        if not start <= at < end or at > cutoff:
            continue
        next_revision = receipt.get('revision')
        if (receipt.get('binding') != binding or receipt.get('from_revision') != revision or at <= last
            or not isinstance(next_revision,str) or not next_revision or next_revision == revision
            or receipt.get('chain_complete') is not True or applied is not None
            or receipt.get('source') != 'native_editor' or receipt.get('readback_verified') is not True
            or type(receipt.get('value')) is not int or receipt['value'] != trial.candidate):
            return dict(result,state='helper_changed')
        revision,last,applied = next_revision,at,at
    compared,observed,seen = [],[],set()
    for row in observations:
        at,finish = utc(row['at']),utc(row['until'])
        ident = row.get('id')
        if (row.get('binding') != binding or row.get('eligible') is not True or not start <= at < finish <= cutoff
            or not isinstance(ident,str) or not ident or ident in seen):
            continue
        seen.add(ident)
        expected = trial.start_helper_revision if applied is None or finish <= applied else revision if at > applied else None
        if expected is not None and row.get('revision') == expected:
            (observed if applied is not None and at > applied else compared).append(ident)
    return dict(state='expired' if now >= end else 'observing',applied=applied is not None,
                comparison_ids=tuple(compared),observed_ids=tuple(observed),daily_key=day if daily else None)
