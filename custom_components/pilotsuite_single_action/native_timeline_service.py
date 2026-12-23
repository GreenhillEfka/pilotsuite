"""Default-inert coordinator for attaching and re-reading native timeline proof."""
from dataclasses import dataclass

from .native_timeline_run import (
    attach_timeline_receipts,
    exact_run_step,
    plan_timeline_probes,
)


@dataclass(frozen=True, slots=True)
class TimelineScope:
    anchor: str
    actor: str
    readable_lights: frozenset[str]
    readable_rules: frozenset[str]
    scope_proof: str | None = None

    def values(self):
        return {"readable_entities": self.readable_lights, "readable_rules": self.readable_rules}


async def populate_timeline_receipts(report, connection, anchor, *,
                                     receipts, resolve_scope, read_steps, verify_recorder):
    """Call only from an explicit scoped timeline read; fall back to plain rows."""
    try:
        scope = await resolve_scope(connection, anchor)
        if not isinstance(scope, TimelineScope) or scope.anchor != anchor:
            return report
        steps = await read_steps(scope)
        if await resolve_scope(connection, anchor) != scope:
            return report
        planned = plan_timeline_probes(report, steps, anchor=anchor, **scope.values())
        if not planned:
            return report
        proven = await verify_recorder(planned)
        if await resolve_scope(connection, anchor) != scope:
            return report
        exact = [event for event in planned if event in proven]
        return attach_timeline_receipts(report, exact, steps, receipts=receipts,
                                       connection=connection, actor=scope.actor,
                                       anchor=anchor, **scope.values())
    except (ValueError, KeyError, TypeError, RuntimeError, AttributeError):
        return report


async def recheck_timeline_receipt(connection, actor, event, step, *,
                                   resolve_scope, read_steps, verify_recorder):
    """Read the exact branch again; a changed rule or scope does not substitute."""
    scope = await resolve_scope(connection, event.zone)
    if not isinstance(scope, TimelineScope) or scope.anchor != event.zone or scope.actor != actor:
        return None
    steps = await read_steps(scope)
    if exact_run_step(event, steps, zone=scope.anchor, **scope.values()) != step:
        return None
    proven = await verify_recorder((event,))
    if event not in proven or await resolve_scope(connection, event.zone) != scope:
        return None
    return event, step
