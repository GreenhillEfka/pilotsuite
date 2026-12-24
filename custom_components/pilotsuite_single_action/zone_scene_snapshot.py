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


# Deliberate, session-local departure coverage. None of these facts may come
# from a guessed zone name, a CONTROL_LABEL, a generic outlet class or a
# client-supplied authority assertion. The future authenticated native adapter
# must resolve exact registry, physical scope, live leaf and static scene
# identities together. This pure projector neither discovers nor calls HA.
_DEPARTURE_LIMIT = 32
_DEPARTURE_SCOPE = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}\Z")
_DEPARTURE_LEAF = re.compile(r"(?:light|switch)\.[a-z0-9_]{1,128}\Z")
_DEPARTURE_SCENE = re.compile(r"scene\.[a-z0-9_]{1,128}\Z")
_DEPARTURE_REGISTRY = re.compile(r"[0-9a-f]{32}\Z")
_DEPARTURE_REVISION = re.compile(r"[0-9a-f]{64}\Z")


def _departure_matches(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


@dataclass(frozen=True)
class DepartureScope:
    anchor: str
    registry_id: str
    revision: str  # exact authenticated owner/zone scope, not an action proof

    def valid(self):
        return (_departure_matches(_DEPARTURE_SCOPE, self.anchor)
                and _departure_matches(_DEPARTURE_REGISTRY, self.registry_id)
                and _departure_matches(_DEPARTURE_REVISION, self.revision))


@dataclass(frozen=True)
class DepartureIdentity:
    scope: DepartureScope
    entity: str
    registry_id: str
    revision: str  # exact current native leaf identity, independent of power

    def valid_for(self, scope):
        return (type(self.scope) is DepartureScope and self.scope == scope
                and _departure_matches(_DEPARTURE_LEAF, self.entity)
                and _departure_matches(_DEPARTURE_REGISTRY, self.registry_id)
                and self.registry_id != scope.registry_id
                and _departure_matches(_DEPARTURE_REVISION, self.revision))


@dataclass(frozen=True)
class DepartureCurrentLeaf:
    identity: DepartureIdentity
    # True only after trusted, current native admission. Facts are separate
    # so e.g. a readable group or foreign physical area cannot qualify.
    readable: bool
    enabled: bool
    visible: bool
    direct: bool
    single_leaf: bool
    state_entity: str | None
    state: str | None
    restored: bool
    assumed: bool

    def valid_for(self, scope):
        return (type(self.identity) is DepartureIdentity and self.identity.valid_for(scope)
                and all(getattr(self, flag) is True for flag in (
                    "readable", "enabled", "visible", "direct", "single_leaf"))
                and (self.state_entity == self.identity.entity
                     or self.state_entity is None and self.state is None))

    def current_power(self):
        if (self.state_entity == self.identity.entity and self.restored is False
                and self.assumed is False and type(self.state) is str and self.state in ("on", "off")):
            return self.state
        return None


@dataclass(frozen=True)
class DepartureTarget:
    identity: DepartureIdentity
    state: str


@dataclass(frozen=True)
class DepartureSceneIdentity:
    scope: DepartureScope
    entity: str
    registry_id: str
    revision: str  # exact selected loaded target-content proof

    def valid_for(self, scope):
        return (type(self.scope) is DepartureScope and self.scope == scope
                and _departure_matches(_DEPARTURE_SCENE, self.entity)
                and _departure_matches(_DEPARTURE_REGISTRY, self.registry_id)
                and self.registry_id != scope.registry_id
                and _departure_matches(_DEPARTURE_REVISION, self.revision))


@dataclass(frozen=True)
class DepartureStaticScene:
    scope: DepartureScope
    entity: str
    registry_id: str
    # Dedicated loaded static target-content revision, NOT the existing
    # ordinary native scene binding revision (which covers membership only).
    revision: str
    readable: bool
    verified_static: bool
    targets: tuple[DepartureTarget, ...]

    def identity(self):
        return DepartureSceneIdentity(self.scope, self.entity, self.registry_id, self.revision)

    def valid_for(self, scope):
        return (self.identity().valid_for(scope)
                and self.readable is True and self.verified_static is True
                and type(self.targets) is tuple and 1 <= len(self.targets) <= _DEPARTURE_LIMIT
                and all(type(target) is DepartureTarget and type(target.identity) is DepartureIdentity
                        and target.identity.valid_for(scope) and type(target.state) is str and target.state == "off"
                        for target in self.targets))


@dataclass(frozen=True)
class DepartureCoverageRow:
    entity: str
    status: str
    # Separate actual known HA state from the configuration. Being covered
    # does not mean currently off, or that a scene was ever successfully run.
    current_state: str | None
    scene_target: str | None


@dataclass(frozen=True)
class DepartureCoverage:
    scope: DepartureScope
    scene_entity: str
    scene_revision: str
    rows: tuple[DepartureCoverageRow, ...]
    basis: str = "explicit_selected_zone_leaves_only"


def project_departure_coverage(*, scope, selected_scene, scene, checked, exempt, current_leaves):
    """Compare only consciously selected, exactly admitted original leaves.

    selected_scene is the exact previously presented scene identity/revision.
    checked/exempt are distinct explicit session-local selections, not action
    grants or persistent safety classifications. The trusted adapter must
    supply the exact current identity closure of those selections and the
    already verified static all-off scene targets, no extra inventory rows.
    Unknown power is not off. Ambiguous/stale identity, foreign/hidden/
    unreadable/group/dynamic input and conflicting choices return None, with
    no partial rows, missing IDs or fallback. A script is not a static scene.
    The returned basis is deliberately not a whole-zone or whole-house
    denominator, safety judgement, execution receipt or recommendation.
    """
    if (type(scope) is not DepartureScope or not scope.valid()
            or type(selected_scene) is not DepartureSceneIdentity or not selected_scene.valid_for(scope)
            or type(scene) is not DepartureStaticScene or not scene.valid_for(scope) or scene.identity() != selected_scene
            or type(checked) is not tuple or type(exempt) is not tuple
            or not 1 <= len(checked) + len(exempt) <= _DEPARTURE_LIMIT
            or type(current_leaves) is not tuple or not 1 <= len(current_leaves) <= 2 * _DEPARTURE_LIMIT):
        return None
    selections = checked + exempt
    if not all(type(identity) is DepartureIdentity and identity.valid_for(scope) for identity in selections):
        return None
    targets = tuple(target.identity for target in scene.targets)
    # Duplicate original IDs (even when display/entity IDs differ), repeated
    # selections, and a selected exemption that the scene itself turns off
    # cannot be presented as coverage. Do not select one conflicting winner.
    def unique(identities):
        return (len({item.entity for item in identities}) == len(identities)
                and len({item.registry_id for item in identities}) == len(identities))

    if not unique(selections) or not unique(targets):
        return None
    target_by_entity = {item.entity: item for item in targets}
    target_ids = {item.registry_id for item in targets}
    if any(item.entity in target_by_entity or item.registry_id in target_ids for item in exempt):
        return None
    expected = {}
    registry_entities = {}
    for identity in (*selections, *targets):
        if (identity.registry_id == scene.registry_id
                or identity.entity in expected and expected[identity.entity] != identity
                or identity.registry_id in registry_entities and registry_entities[identity.registry_id] != identity.entity):
            return None
        expected[identity.entity] = identity
        registry_entities[identity.registry_id] = identity.entity
    if len(current_leaves) != len(expected):
        return None
    by_entity = {}
    for leaf in current_leaves:
        if type(leaf) is not DepartureCurrentLeaf or not leaf.valid_for(scope):
            return None
        identity = leaf.identity
        if identity.entity in by_entity or expected.get(identity.entity) != identity:
            return None
        by_entity[identity.entity] = leaf
    if set(by_entity) != set(expected):
        return None
    rows = []
    for identity, consciously_exempt in [*((item, False) for item in checked),
                                          *((item, True) for item in exempt)]:
        current = by_entity[identity.entity].current_power()
        scene_target = "off" if identity.entity in target_by_entity else None
        status = ("exempt" if consciously_exempt else "covered" if scene_target is not None
                  else "outside-on" if current == "on" else "outside-off" if current == "off" else "unknown")
        rows.append(DepartureCoverageRow(identity.entity, status, current, scene_target))
    return DepartureCoverage(scope, scene.entity, scene.revision,
                             tuple(sorted(rows, key=lambda row: row.entity)))
