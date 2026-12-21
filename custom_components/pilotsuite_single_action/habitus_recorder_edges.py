"""Extract bounded state edges from scoped, full native Recorder state rows."""
from collections.abc import Mapping, Sequence
from datetime import datetime
import re

_LIGHT = re.compile(r"light\.[a-z0-9_]{1,128}")
_CONTEXT = re.compile(r"[A-Za-z0-9_-]{1,128}")


def scoped_light_recorder_edges(rows: Mapping, scope, start: datetime, end: datetime, *, verified_contexts=None):
    """Return observation edges and coverage, never manual or rule attribution.

    Each light needs a known sample at the beginning of the window; gaps,
    restored/assumed values or nonmonotone ordering invalidate its coverage.
    Only a caller with exact, verified Recorder scope may call this adapter.
    Stock Recorder history rows can carry one shared EMPTY_CONTEXT value.
    A context is returned only if an independent trusted server-side source
    attests the exact (entity, UTC timestamp, context ID) tuple.
    """
    if start.utcoffset() is None or end.utcoffset() is None or end <= start:
        raise ValueError("invalid recorder window")
    scope = frozenset(scope)
    if len(scope) > 128 or any(not isinstance(key, str) or not _LIGHT.fullmatch(key) for key in scope):
        raise ValueError("invalid light scope")
    edges, incomplete = [], []
    total = 0
    for entity in sorted(scope):
        series = rows.get(entity, ())
        if not isinstance(series, Sequence):
            raise ValueError("invalid recorder rows")
        total += len(series)
        if total > 4096:
            raise ValueError("recorder event limit")
        prior, previous, seeded = None, None, False
        for row in series:
            if not isinstance(row, Mapping) or row.get('entity_id') != entity:
                raise ValueError("unexpected record identity")
            ts = row.get('last_updated')
            if not isinstance(ts, str):
                raise ValueError("full recorder rows required")
            at = datetime.fromisoformat(ts)
            if at.utcoffset() is None or previous is not None and at <= previous:
                raise ValueError("invalid recorder chronology")
            previous = at
            if at >= end:
                break
            attrs = row.get('attributes')
            state = row.get('state')
            valid = isinstance(attrs, Mapping) and state in ('on','off') and not (
                attrs.get('restored') or attrs.get('assumed_state'))
            if at <= start:
                seeded = valid
            if not valid:
                if at >= start:
                    incomplete.append(entity)
                prior = None
                continue
            if at > start and prior == 'off' and state == 'on':
                context = row.get('context')
                ctx = context.get('id') if isinstance(context, Mapping) else None
                proved = isinstance(ctx,str) and _CONTEXT.fullmatch(ctx) and verified_contexts is not None and (
                    entity,at,ctx) in verified_contexts
                edges.append({'entity':entity,'at':at.isoformat(),'before':'off','after':'on',
                              'context_id':ctx if proved else None})
            prior = state
        if not seeded:
            incomplete.append(entity)
    return {'edges':edges,'incomplete_entities':sorted(set(incomplete))}
