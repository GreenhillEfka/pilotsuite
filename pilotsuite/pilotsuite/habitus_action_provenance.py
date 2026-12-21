"""Match scoped Recorder edges to concrete, trusted action attestations."""
from dataclasses import dataclass
from datetime import datetime
import re

_LIGHT = re.compile(r"light\.[a-z0-9_]{1,128}")
_CONTEXT = re.compile(r"[a-zA-Z0-9_-]{1,128}")
_MAX_EVENTS = 4096


@dataclass(frozen=True)
class LightStateEdge:
    at: datetime
    entity: str
    before: str
    after: str
    context_id: str | None
    restored: bool = False
    assumed: bool = False


@dataclass(frozen=True)
class ActionWitness:
    at: datetime
    entity: str
    context_id: str
    origin: str


def _bounded(iterable):
    for index, value in enumerate(iterable):
        if index >= _MAX_EVENTS:
            raise ValueError("incomplete evidence: event limit exceeded")
        yield value


def normalize_light_actions(edges, witnesses, *, start, end, zone_lights):
    """Return one origin per switching edge; never infer origin by proximity.

    The caller must attest that witnesses come from direct user commands or
    concrete automation trace targets; Recorder alone is not an attestation.
    """
    if start.utcoffset() is None or end.utcoffset() is None or end <= start:
        raise ValueError("invalid evidence window")
    scope = frozenset(e for e in _bounded(zone_lights)
                      if isinstance(e, str) and _LIGHT.fullmatch(e))
    lookup = {}
    for witness in _bounded(witnesses):
        if (witness.entity in scope and witness.at.utcoffset() is not None
                and isinstance(witness.context_id, str)
                and _CONTEXT.fullmatch(witness.context_id)
                and start <= witness.at < end):
            lookup.setdefault((witness.entity, witness.context_id), set()).add(witness)
    actions = set()
    for edge in _bounded(edges):
        if (edge.entity not in scope or (edge.before, edge.after) != ("off", "on")
                or edge.at.utcoffset() is None or not start <= edge.at < end):
            continue
        matches = lookup.get((edge.entity, edge.context_id), ())
        timely = [w for w in matches if w.at <= edge.at]
        origin = "unknown"
        if not (edge.restored or edge.assumed) and len(timely) == 1:
            if timely[0].origin in {"manual", "automation"}:
                origin = timely[0].origin
        actions.add((edge.entity, origin))
    return tuple(sorted(actions))
