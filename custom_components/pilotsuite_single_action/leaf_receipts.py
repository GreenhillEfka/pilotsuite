"""Classify fresh native observations for explicit individual light targets."""
from dataclasses import dataclass
from math import isfinite
import re

LEAF = re.compile(r'light\.[a-z0-9_]{1,128}')
CTX = re.compile(r'[A-Za-z0-9_-]{16,64}')


@dataclass(frozen=True, repr=False)
class Reading:
    entity_id: str
    state: str
    changed_at: float
    context: str | None = None
    reliable: bool = True


def _time(v):
    return type(v) in (float,int) and isfinite(v)


def _known(row, leaf, read_at):
    return (type(row) is Reading and row.entity_id == leaf and row.reliable is True
            and row.state in ('on','off') and _time(row.changed_at) and 0 <= row.changed_at <= read_at)


def leaf_receipts(leaves, desired, before, after, *, dispatch_context, dispatched_at, read_at=None, settled=False):
    """Use only independently read leaves, never a group's aggregate state."""
    if (type(leaves) not in (tuple,list) or not 1 <= len(leaves) <= 128
            or any(not isinstance(leaf,str) or not LEAF.fullmatch(leaf) for leaf in leaves)
            or len(set(leaves)) != len(leaves) or desired not in ('on','off')
            or not isinstance(dispatch_context,str) or not CTX.fullmatch(dispatch_context)
            or not _time(dispatched_at) or dispatched_at < 0 or type(settled) is not bool):
        raise ValueError('invalid native dispatch receipt')
    if not settled:
        return [{'entity_id':leaf,'status':'submitted'} for leaf in leaves]
    result=[]
    for leaf in leaves:
        old=before.get(leaf) if isinstance(before,dict) else None
        new=after.get(leaf) if isinstance(after,dict) else None
        status='unknown'
        if _time(read_at) and dispatched_at <= read_at and _known(new,leaf,read_at):
            if new.state != desired:
                status='mismatch'
            elif _known(old,leaf,dispatched_at) and old.state == desired and old.changed_at == new.changed_at:
                status='already_at_target'
            elif (_known(old,leaf,dispatched_at) and old.state != desired
                  and old.changed_at < new.changed_at and dispatched_at <= new.changed_at
                  and new.context == dispatch_context):
                status='confirmed'
        result.append({'entity_id':leaf,'status':status})
    return result
