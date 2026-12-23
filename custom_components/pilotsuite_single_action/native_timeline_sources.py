"""Read-only pinned Home Assistant timeline sources."""

from datetime import timedelta

from .brain_provenance import project_trace, resolved_step_targets
from .native_timeline_run import project_completed_light_steps
from .native_timeline_recorder import exact_timeline_events


async def read_completed_timeline_steps(hass, scope, bindings):
    """Project only recent, finished light steps within a resolved zone scope."""
    from homeassistant.components.trace.util import async_get_trace, async_restore_traces
    from homeassistant.util.dt import utcnow
    from .native import recent_native_trace_candidates
    from .parameters import native_component
    from .automation_yaml import revision
    from homeassistant.components.automation.entity import AutomationEntity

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
        component=native_component(hass,'automation')
        loaded=component.get_entity(rule) if component else None
        if (type(loaded) is not AutomationEntity or loaded.unique_id!=binding.native_rule_id
            or not isinstance(loaded.raw_config,dict) or not loaded.raw_config):
            continue
        try:
            expected=revision(loaded.raw_config)
            raw=await async_get_trace(hass,"automation."+binding.native_rule_id,run)
            component_latest=native_component(hass,'automation')
            if (not isinstance(raw,dict) or not component_latest or component_latest.get_entity(rule) is not loaded
                or revision(loaded.raw_config)!=expected or not isinstance(raw.get('config'),dict) or revision(raw['config'])!=expected):
                continue
        except (ValueError,TypeError,KeyError,AttributeError):
            continue
        steps.extend(project_completed_light_steps(
            raw, binding, run, can_read=scope.readable_lights.__contains__,
            project_trace=project_trace, resolved_targets=resolved_step_targets,
            rule_revision=expected,scope_proof=scope.scope_proof))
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
