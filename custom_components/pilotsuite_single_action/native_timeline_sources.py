"""Installable but unmounted read-only Home Assistant timeline sources."""

from datetime import timedelta

from .brain_provenance import project_trace, resolved_step_targets
from .native_timeline_run import project_completed_light_steps
from .native_timeline_recorder import exact_timeline_events


async def read_completed_timeline_steps(hass, scope, bindings):
    """Project only recent, finished light steps within a resolved zone scope."""
    from homeassistant.components.trace.util import async_get_trace, async_restore_traces
    from homeassistant.util.dt import utcnow
    from .native import recent_native_trace_candidates

    scoped = {rule: binding for rule, binding in bindings.items()
              if rule in scope.readable_rules and binding.rule == rule and binding.anchor == scope.anchor}
    if not scoped:
        return ()
    await async_restore_traces(hass)
    now = utcnow()
    steps = []
    for _, rule, run in recent_native_trace_candidates(hass, scoped, now-timedelta(minutes=15), now):
        binding = scoped[rule]
        if not isinstance(run, str) or not run:
            continue
        raw = await async_get_trace(hass, "automation."+binding.native_rule_id, run)
        steps.extend(project_completed_light_steps(
            raw, binding, run, can_read=scope.readable_lights.__contains__,
            project_trace=project_trace, resolved_targets=resolved_step_targets))
        if len(steps) > 24:
            return ()
    return tuple(steps)


async def verify_timeline_recorder(hass, events):
    """Return only exact pre-planned matches; never send raw Recorder rows."""
    from homeassistant.components.recorder import get_instance
    from homeassistant.helpers.recorder import session_scope

    if not 1 <= len(events) <= 24:
        return frozenset()

    def read():
        with session_scope(hass=hass, read_only=True) as db:
            return exact_timeline_events(db, events)

    return await get_instance(hass).async_add_executor_job(read)
