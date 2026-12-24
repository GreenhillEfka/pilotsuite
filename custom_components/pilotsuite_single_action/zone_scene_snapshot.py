"""Pure zone scene planning. Never saves or applies a Home Assistant scene."""
from collections.abc import Mapping, Set
from dataclasses import dataclass
import math
import re

_DOMAINS = {"light", "switch", "media_player"}
_ENTITY = re.compile(r"[a-z0-9_]+\.[a-z0-9_]+")
_COLORS = {"hs": ("hs_color", (360, 100)), "xy": ("xy_color", (1, 1)),
           "rgb": ("rgb_color", (255,) * 3), "rgbw": ("rgbw_color", (255,) * 4),
           "rgbww": ("rgbww_color", (255,) * 5)}


@dataclass(frozen=True)
class Capture:
    entities: dict[str, dict]
    skipped: dict[str, str]


@dataclass(frozen=True)
class Difference:
    entity: str
    status: str
    current: dict | None
    target: dict


def _number(value, maximum):
    return type(value) in (int, float) and math.isfinite(value) and 0 <= value <= maximum


def _domain(entity):
    if isinstance(entity, str) and _ENTITY.fullmatch(entity):
        return entity.partition(".")[0]
    return None


def _serialize(entity, row, qualified):
    domain = _domain(entity)
    if domain not in _DOMAINS or not isinstance(row, Mapping) or row.get("entity_id") != entity:
        return None
    state, attrs = row.get("state"), row.get("attributes")
    if not isinstance(attrs, Mapping) or attrs.get("restored") or attrs.get("assumed_state"):
        return None
    if state not in ("off", "on"):
        return None
    if domain != "light":
        # Explicit runtime allowlist provided by the native permission/safety
        # adapter. Generic switches must not silently capture arbitrary loads.
        if entity not in qualified or (domain == "media_player" and state != "off"):
            return None
        return {"state": state}
    if attrs.get("entity_id"):  # no virtual/group light payload
        return None
    data = {"state": state}
    if state == "off":
        return data
    mode = attrs.get("color_mode")
    if not isinstance(mode, str) or attrs.get("effect") not in (None, "off"):
        return None
    data["color_mode"] = mode
    if mode == "onoff":
        return data
    brightness = attrs.get("brightness")
    if type(brightness) is not int or not 1 <= brightness <= 255:
        return None
    data["brightness"] = brightness
    if mode in ("brightness", "white"):
        return data
    if mode == "color_temp":
        kelvin = attrs.get("color_temp_kelvin")
        if type(kelvin) is not int or not 1 <= kelvin <= 20000:
            return None
        lo, hi = attrs.get("min_color_temp_kelvin"), attrs.get("max_color_temp_kelvin")
        if (type(lo) is int and kelvin < lo) or (type(hi) is int and kelvin > hi):
            return None
        data["color_temp_kelvin"] = kelvin
        return data
    if mode not in _COLORS:
        return None
    key, ranges = _COLORS[mode]
    color = attrs.get(key)
    if (not isinstance(color, (list, tuple)) or len(color) != len(ranges)
        or not all(_number(v, m) and (mode in ("xy","hs") or type(v) is int)
                   for v, m in zip(color,ranges))):
        return None
    data[key] = list(color)
    return data


def capture_scene(
    states: Mapping,
    scope: Set[str],
    categories: Set[str],
    *,
    selected: Set[str] | None = None,
    qualified: Set[str] = frozenset(),
) -> Capture:
    """Return sanitized native scene entity targets for the explicit zone scope.

    Scope must be precomputed from authorized assigned leaf entities, including
    subrooms only when allowed. Ineligible scoped selections are reported but
    excluded. External IDs never enter either result.
    """
    eligible = scope if selected is None else scope & selected
    concepts, skipped = {}, {}
    for entity in sorted(eligible):
        domain = _domain(entity)
        if domain not in _DOMAINS or domain not in categories:
            continue
        payload = _serialize(entity, states.get(entity), qualified)
        if payload is None:
            skipped[entity] = "not_reliably_restorable"
        else:
            concepts[entity] = payload
    return Capture(concepts, skipped)


def compare_scene(targets: Mapping, states: Mapping, scope: Set[str], *,
                  qualified: Set[str] = frozenset()) -> tuple[Difference, ...]:
    """Read-only comparison; an unknown current property is not a change."""
    results = []
    for entity in sorted(scope.intersection(targets)):
        target = targets[entity]
        if _domain(entity) not in _DOMAINS or not isinstance(target, Mapping) or not target:
            continue
        current = _serialize(entity, states.get(entity), qualified)
        if current is None or ("state" not in target or target["state"] not in ("on","off")):
            status = "unknown"
        elif current["state"] != target["state"]:
            status = "changed"
        elif any(key not in current for key in target):
            status = "unknown"
        else:
            status = "unchanged" if all(current[key] == value for key,value in target.items()) else "changed"
        results.append(Difference(entity,status,current,dict(target)))
    return tuple(results)


def compare_loaded_light_scene(saved, live, leaves):
    """Compare exact HA State objects, without letting arbitrary attributes escape."""
    scope=set(leaves)
    if not scope or not isinstance(saved,Mapping) or set(saved)!=scope or not all(_domain(k)=='light' for k in scope):
        return None

    def snapshot(row,entity):
        if getattr(row,'entity_id',None)!=entity:
            return None
        return {'entity_id':entity,'state':row.state,'attributes':row.attributes}

    old={key:snapshot(saved[key],key) for key in scope}
    now={key:snapshot(live.get(key),key) for key in scope}
    targets=capture_scene(old,scope,{'light'}).entities
    known={diff.entity:diff for diff in compare_scene(targets,now,scope)}
    return tuple(known.get(entity, Difference(entity,'unknown',None,{})) for entity in sorted(scope))


def valid_draft_overlap_rows(rows, maximum):
    """Strict shared NEW/COPY draft comparison input; nothing executable."""
    return (isinstance(rows,list) and 1<=len(rows)<=maximum
            and all(type(row) is dict and set(row) in ({'entity','state'},{'entity','state','brightness'})
                    and isinstance(row.get('entity'),str) and re.fullmatch(r'light[.][a-z0-9_]{1,128}',row['entity'])
                    and row.get('state') in ('on','off') and ('brightness' not in row or
                        (row['state']=='on' and type(row['brightness']) is int and 1<=row['brightness']<=255)) for row in rows)
            and len({row['entity'] for row in rows})==len(rows))

def configured_scene_oppositions(config, targets):
    """Only literal direct light actions; never infer timing, execution or effects."""
    if not isinstance(config,Mapping) or config.get('variables') or config.get('trigger_variables') or 'use_blueprint' in config:return ()
    actions=config.get('actions',config.get('action'))
    if not isinstance(actions,list) or not 1<=len(actions)<=32:return ()
    directions={}
    for row in actions:
        if not isinstance(row,Mapping):return ()
        kind=row.get('action',row.get('service'))
        if ('action' in row and 'service' in row) or set(row)-{'action','service','target','data','alias','enabled'} or row.get('enabled',True) is not True:return ()
        if kind not in ('light.turn_on','light.turn_off') or row.get('data',{})!={}:return ()
        target=row.get('target')
        if not isinstance(target,Mapping) or set(target)!={'entity_id'}:return ()
        entity=target['entity_id']
        if _domain(entity)!='light':return ()
        directions.setdefault(entity,set()).add('on' if kind=='light.turn_on' else 'off')
    return tuple((entity,next(iter(values))) for entity,values in sorted(directions.items())
                 if entity in targets and len(values)==1 and next(iter(values))!=targets[entity])
