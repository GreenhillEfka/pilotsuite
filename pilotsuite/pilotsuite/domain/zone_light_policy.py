"""Pure zone-light decision. No entity reads, templates, or action dispatch."""
from dataclasses import dataclass
from math import isfinite


@dataclass(frozen=True)
class Decision:
    base: str
    accents: bool
    reason: str


def _percent(value):
    return type(value) in (float,int) and 0<=value<=100 and isfinite(value)


def decide(*, event, present, dynamic, mood, override, target=None, coverage=None,
           fallback=None, supports_ramp=False):
    """Use one calibrated coverage target; raw lux belongs in the zone adapter.

    fallback is the existing zone's explicit decision for a missing reading.
    Physical dimming, state-change timing, ownership, and retries stay in Core.
    """
    if override is not False:
        return Decision('keep',False,'manual_scene_or_unknown')
    if present is not True:
        return Decision('keep',False,'presence_unconfirmed')
    if event not in ('entry','became_dark') or type(dynamic) is not bool:
        return Decision('keep',False,'unsupported_or_unconfirmed')
    if not dynamic:
        return Decision('on',mood is True,'brightness_filter_disabled') if event=='entry' else Decision('keep',False,'dynamic_disabled')
    if _percent(target) and _percent(coverage):
        if coverage>=target:
            return Decision('keep',False,'target_met')
        reason='below_target'
    elif fallback is True:
        reason='zone_fallback_dark'
    else:
        return Decision('keep',False,'zone_fallback_bright' if fallback is False else 'brightness_unknown')
    return Decision('ramp' if event=='became_dark' and supports_ramp is True else 'on',mood is True,reason)
