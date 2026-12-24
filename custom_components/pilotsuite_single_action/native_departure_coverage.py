"""One deliberate read-only scene coverage interaction, no executor or discovery.

The authenticated scene_difference handler supplies the current actor/session.
Every opaque proof is short-lived, domain-separated and derived again from
the exact loaded original and request-local registry snapshot. It grants no
HA permission, and it cannot be used in the ordinary scene execution path.
"""
from collections import Counter
from collections.abc import Mapping
from hashlib import sha256
from hmac import compare_digest, new
import json
from math import isfinite
import re
from secrets import token_hex
from time import monotonic

from .zone_scene_snapshot import (DepartureScope, DepartureIdentity, DepartureCurrentLeaf,
    DepartureTarget, DepartureStaticScene, project_departure_coverage)
from .scene_scope import SCENE_LABEL, native_scene, mixed_scene_dry

_LIMIT = 32
_REGISTRY_LIMIT = 20000
_TTL = 120
_ENTITY = re.compile(r"(?:light|switch)\.[a-z0-9_]{1,128}\Z")
_ANCHOR = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}\Z")
_SCENE = re.compile(r"scene\.[a-z0-9_]{1,128}\Z")
_RID = re.compile(r"[0-9a-f]{32}\Z")
_DIGEST = re.compile(r"[0-9a-f]{64}\Z")
_SCENE_PROOF = re.compile(r"([0-9a-f]{32})\.([0-9]{1,16})\.([0-9a-f]{64})\Z")


def _match(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _canonical(value):
    """Bound even malformed loaded config before allocating its JSON proof."""
    nodes, chars = 8192, 65536
    def check(item, depth):
        nonlocal nodes, chars
        nodes -= 1
        if nodes < 0 or depth > 30:
            return False
        if item is None or type(item) is bool:
            return True
        if isinstance(item, str):
            chars -= len(item)
            return chars >= 0
        if type(item) is int:
            return item.bit_length() <= 256
        if type(item) is float:
            return isfinite(item)
        if isinstance(item, (list, tuple)):
            return all(check(v, depth+1) for v in item)
        if isinstance(item, dict):
            return all(isinstance(k, str) and check(k, depth+1) and check(v, depth+1)
                       for k, v in item.items())
        return False
    if not check(value, 0):
        raise ValueError("unconfirmed content")
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True,
                         allow_nan=False).encode()
    if len(encoded) > 65536:
        raise ValueError("unconfirmed content")
    return encoded


def _hash(value):
    return sha256(_canonical(value)).hexdigest()


def _mac(key, value):
    return new(key, _canonical(value), sha256).hexdigest()


def valid_departure_request(choices, coverage):
    """Closed explicit modes; no arbitrary nested data or repeated entity IDs."""
    if (choices is None) == (coverage is None):
        return False
    if choices is not None:
        if type(choices) is not dict or set(choices) != {"candidates"}:
            return False
        items = choices["candidates"]
        return (type(items) is list and 1 <= len(items) <= _LIMIT
                and all(_match(_ENTITY, item) for item in items) and len(set(items)) == len(items))
    if type(coverage) is not dict or set(coverage) != {"scene_proof", "selected"}:
        return False
    items = coverage["selected"]
    return (_match(_SCENE_PROOF, coverage["scene_proof"]) and type(items) is list
            and 1 <= len(items) <= _LIMIT
            and all(type(item) is dict and set(item) == {"entity", "proof", "role"}
                    and _match(_ENTITY, item["entity"]) and _match(_DIGEST, item["proof"])
                    and item["role"] in ("check", "exempt") for item in items)
            and len({item["entity"] for item in items}) == len(items))


def _registry_scan(registry):
    if len(registry.entities) > _REGISTRY_LIMIT:
        return None
    ids, entities = Counter(), Counter()
    anchors, owners = [], {}
    for row in registry.entities.values():
        rid, entity = getattr(row, "id", None), getattr(row, "entity_id", None)
        if isinstance(rid, str):
            ids[rid] += 1
        if isinstance(entity, str):
            entities[entity] += 1
        if "habitus_zone" in row.labels:
            anchors.append(row)
            owner = rid if _match(_RID, rid) else object()
            for label in row.labels - {"habitus_zone"}:
                owners.setdefault(label, set()).add(owner)
    return {"anchors": anchors, "index": (registry, owners), "ids": ids, "entities": entities, "samples": {}}


def _exact_row(row, entity, registry, scan):
    return (row is not None and row.entity_id == entity and registry.async_get(entity) is row
            and _match(_RID, row.id) and scan["ids"][row.id] == 1 and scan["entities"][entity] == 1
            and isinstance(row.unique_id, str) and bool(row.unique_id)
            and isinstance(row.platform, str) and bool(row.platform)
            and not row.disabled and not row.hidden_by and row.entity_category is None)


def _device(row, devices):
    ref = row.device_id
    dev = devices.async_get(ref) if ref else None
    if ref and (dev is None or dev.id != ref or dev.disabled_by):
        raise ValueError("unconfirmed device")
    return dev


def _identity(row, device):
    return [row.id, row.entity_id, row.platform, row.unique_id, row.device_id, row.area_id,
            getattr(row, "config_entry_id", None), sorted(row.labels),
            getattr(device, "area_id", None), sorted(getattr(device, "labels", ())) ]


def _scope(hass, user, session, anchor, registry, scan, devices, areas, labels):
    from homeassistant.auth.permissions.const import POLICY_READ
    if not user.permissions.check_entity(anchor, POLICY_READ):
        return None
    a = registry.async_get(anchor)
    if (not _exact_row(a, anchor, registry, scan) or a.domain != "binary_sensor"
            or "habitus_zone" not in a.labels or not labels.async_get_label("habitus_zone")):
        return None
    dev = _device(a, devices)
    area_id = a.area_id or getattr(dev, "area_id", None)
    area = areas.async_get_area(area_id) if area_id else None
    if not area or area.id != area_id:
        return None
    tags = {tag for tag in a.labels & area.labels if tag != "habitus_zone" and labels.async_get_label(tag)}
    if len(tags) != 1:
        return None
    tag, = tags
    if scan["index"][1].get(tag) != {a.id} or [r.id for r in areas.areas.values() if tag in r.labels] != [area.id]:
        return None
    state = hass.states.get(anchor)
    if (not state or state.entity_id != anchor or state.state not in ("on", "off")
            or state.attributes.get("device_class") not in ("presence", "occupancy")
            or state.attributes.get("restored") or state.attributes.get("assumed_state")):
        return None
    identity = _hash(["departure-scope/1", user.id, session, user.is_admin, _identity(a, dev),
                      area.id, sorted(area.labels), tag])
    scope = DepartureScope(anchor, a.id, identity)
    return scope, area, tag


def _direct(row, dev, area, tag, scan, *, scene=False):
    combined = row.labels | set(getattr(dev, "labels", ()))
    foreign = set(scan["index"][1]) - {tag, "habitus_zone"}
    physical = row.area_id or getattr(dev, "area_id", None)
    return (tag in row.labels and not combined & (foreign | {"habitus_zone"})
            and (physical in (None, area.id) if scene else physical == area.id))


def _leaf(hass, user, scope, area, tag, registry, scan, devices, entity, *,
          cached=None, allow_unknown=False, captured_native=False):
    from homeassistant.auth.permissions.const import POLICY_READ
    from .native import current
    from .parameters import native_component
    from .scene_leaf_identity import single_leaf
    if not _match(_ENTITY, entity) or not user.permissions.check_entity(entity, POLICY_READ):
        return None
    row = registry.async_get(entity)
    if (not _exact_row(row, entity, registry, scan) or row.domain != entity.split(".", 1)[0]
            or row.platform in ("group", "template", "switch_as_x")):
        return None
    dev = _device(row, devices)
    if not _direct(row, dev, area, tag, scan):
        return None
    component = native_component(hass, row.domain)
    leaf = component.get_entity(entity) if component else None
    if (not leaf or leaf.hass is not hass or leaf.entity_id != entity or leaf.unique_id != row.unique_id):
        return None
    # Native scene validation already used current(); mixed-dry validation
    # captured the exact State but did not check native outlet admission.
    if cached is not None:
        if cached[0] is not row:
            return None
        sample = cached[1]
    else:
        sample = None
    admitted = None
    if not captured_native:
        admitted = current(hass, scope.anchor, entity, _inventory=True, _anchor_index=scan["index"])
        if admitted is not None:
            if sample is not None and admitted[1] is not sample:
                return None
            sample = admitted[1]
        elif sample is None:
            sample = hass.states.get(entity)
    if (not sample or sample.entity_id != entity or not isinstance(sample.attributes, Mapping)
            or not single_leaf(hass, row, sample)):
        return None
    attrs = sample.attributes
    # Outlet is an existing inventory type requirement, not evidence that
    # the attached load is safe to switch. A contradictory class is denied.
    outlet_class = None
    if row.domain == "switch":
        present = [v for v in (attrs.get("device_class"), getattr(row, "device_class", None),
                               getattr(row, "original_device_class", None)) if v is not None]
        if not present or any(v != "outlet" for v in present):
            return None
        outlet_class = "outlet"
    unknown = (sample.state not in ("on", "off") or attrs.get("restored") or attrs.get("assumed_state"))
    if not captured_native and admitted is None and (not allow_unknown or not unknown):
        return None
    identity = DepartureIdentity(scope, entity, row.id, _hash([
        "departure-leaf/1", _identity(row, dev), area.id, tag, outlet_class,
        type(leaf).__module__, type(leaf).__qualname__, id(leaf)]))
    # No raw attributes or state names leave the adapter.
    return DepartureCurrentLeaf(identity, True, True, True, True, True, entity,
        sample.state, attrs.get("restored", False), attrs.get("assumed_state", False))


def _static_scene(hass, user, session, anchor, entity, revision, mixed, registry, scan, devices, areas, labels):
    from homeassistant.auth.permissions.const import POLICY_READ
    from homeassistant.components.homeassistant.scene import DATA_PLATFORM, HomeAssistantScene
    scope_data = _scope(hass, user, session, anchor, registry, scan, devices, areas, labels)
    if scope_data is None or not user.permissions.check_entity(entity, POLICY_READ):
        return None
    scope, area, tag = scope_data
    scene_row = registry.async_get(entity)
    if (not _exact_row(scene_row, entity, registry, scan) or scene_row.domain != "scene"
            or scene_row.platform != "homeassistant" or scene_row.device_id is not None
            or SCENE_LABEL not in scene_row.labels or not _direct(scene_row, None, area, tag, scan, scene=True)):
        return None
    if mixed:
        result = mixed_scene_dry(hass, anchor, entity, user, _departure=scan)
        if not result or result[0]["revision"] != revision:
            return None
        members = tuple(item["entity"] for item in result[1])
    else:
        result = native_scene(hass, anchor, entity, user, _departure=scan)
        if not result or result[0].revision != revision:
            return None
        members = result[2]
    platform = hass.data.get(DATA_PLATFORM)
    obj = platform.entities.get(entity) if platform else None
    state = hass.states.get(entity)
    if (type(obj) is not HomeAssistantScene or obj.from_service is not False
            or obj.hass is not hass or obj.entity_id != entity or obj.unique_id != scene_row.unique_id
            or not state or state.entity_id != entity or state.state == "unavailable"
            or state.attributes.get("id") != scene_row.unique_id
            or state.attributes.get("restored") or state.attributes.get("assumed_state")):
        return None
    saved, reported = obj.scene_config.states, state.attributes.get("entity_id")
    if (not isinstance(saved, dict) or not isinstance(reported, (list, tuple))
            or not 1 <= len(saved) <= _LIMIT or not all(_match(_ENTITY, key) for key in saved)
            or not all(isinstance(key, str) for key in reported) or len(reported) != len(saved)
            or set(reported) != set(saved) or set(members) != set(saved) or len(members) != len(saved)
            or set(scan["samples"]) != set(saved)):
        return None
    targets, samples, content = [], {}, []
    for key in sorted(saved):
        target = saved[key]
        if (target.entity_id != key or target.state != "off" or not isinstance(target.attributes, Mapping)
                or "entity_id" in target.attributes or "group" in target.attributes
                or target.attributes.get("is_hue_group") not in (None, False)
                or target.attributes.get("restored") or target.attributes.get("assumed_state")):
            return None
        fact = _leaf(hass, user, scope, area, tag, registry, scan, devices, key,
                     cached=scan["samples"][key], captured_native=not mixed, allow_unknown=True)
        if fact is None or fact.identity.registry_id in (scope.registry_id, scene_row.id):
            return None
        targets.append(DepartureTarget(fact.identity, "off"))
        samples[key] = fact
        content.append([key, fact.identity.registry_id, fact.identity.revision, target.state, dict(target.attributes)])
    if len({item.identity.registry_id for item in targets}) != len(targets):
        return None
    content_revision = _hash(["departure-static-scene/1", scope.revision, _identity(scene_row, None),
                              id(obj), revision, mixed, content])
    scene = DepartureStaticScene(scope, entity, scene_row.id, content_revision, True, True, tuple(targets))
    return scene, area, tag, samples


def review_departure_coverage(hass, user, session, anchor, entity, revision, *, key,
                              mixed=False, choices=None, coverage=None, now=None):
    """Return one closed presentation sidecar or None. No await/state mutation."""
    from homeassistant.helpers import area_registry as ar, device_registry as dr
    from homeassistant.helpers import entity_registry as er, label_registry as lr
    if (not valid_departure_request(choices, coverage) or not user
            or not isinstance(user.id, str) or not user.id or not isinstance(session, str) or not session
            or type(key) is not bytes or len(key) < 32 or type(mixed) is not bool
            or not _match(_ANCHOR, anchor) or not _match(_SCENE, entity) or not _match(_DIGEST, revision)):
        return None
    now = int(monotonic()) if now is None else now
    if type(now) is not int or now < 0:
        return None
    if coverage is not None:
        nonce, deadline, _ = _SCENE_PROOF.fullmatch(coverage["scene_proof"]).groups()
        deadline = int(deadline)
        if not now < deadline <= now + _TTL:
            return None
    try:
        registry, devices, areas, labels = er.async_get(hass), dr.async_get(hass), ar.async_get(hass), lr.async_get(hass)
        scan = _registry_scan(registry)
        if scan is None:
            return None
        snapshot = _static_scene(hass, user, session, anchor, entity, revision, mixed, registry, scan, devices, areas, labels)
        if not snapshot:
            return None
        scene, area, tag, samples = snapshot
        scope = scene.scope
        basis = [scope.revision, scene.registry_id, scene.revision, revision, mixed, user.id, session]
        if choices is not None:
            nonce, deadline = token_hex(16), now + _TTL
        expected = _mac(key, ["departure-scene-proof/1", nonce, deadline, *basis])
        scene_proof = f"{nonce}.{deadline}.{expected}"
        if coverage is not None and not compare_digest(coverage["scene_proof"], scene_proof):
            return None
        def leaf_proof(fact):
            identity = fact.identity
            return _mac(key, ["departure-leaf-proof/1", scene_proof, identity.entity,
                              identity.registry_id, identity.revision])
        if choices is not None:
            admitted = []
            for item in choices["candidates"]:
                try:
                    fact = samples.get(item) or _leaf(hass, user, scope, area, tag, registry, scan, devices, item)
                except (AttributeError, KeyError, TypeError, ValueError, OverflowError, RuntimeError, RecursionError):
                    # An individually unconfirmed candidate is omitted exactly
                    # like a missing/denied ID; no reason or state escapes.
                    fact = None
                if fact and fact.identity.registry_id not in (scope.registry_id, scene.registry_id):
                    admitted.append({"entity":item, "proof":leaf_proof(fact)})
            return {"schema":"pilotsuite/departure-choices/1", "scene_proof":scene_proof,
                    "expires_in_seconds":_TTL, "choices":admitted}
        checked, exempt = [], []
        for item in coverage["selected"]:
            target = item["entity"]
            fact = samples.get(target) or _leaf(hass, user, scope, area, tag, registry, scan, devices,
                                                target, allow_unknown=True)
            if not fact or not compare_digest(item["proof"], leaf_proof(fact)):
                return None
            samples[target] = fact
            (checked if item["role"] == "check" else exempt).append(fact.identity)
        projected = project_departure_coverage(scope=scope, selected_scene=scene.identity(), scene=scene,
            checked=tuple(checked), exempt=tuple(exempt), current_leaves=tuple(samples.values()))
        if projected is None:
            return None
        return {"schema":"pilotsuite/departure-coverage/1", "basis":projected.basis,
                "rows":[{"entity":item.entity, "status":item.status, "current_state":item.current_state,
                         "scene_target":item.scene_target} for item in projected.rows]}
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError, RuntimeError, RecursionError):
        return None
