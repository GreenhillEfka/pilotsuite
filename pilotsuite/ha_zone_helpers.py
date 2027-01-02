"""Owner-confirmed creation of one new, zone-labelled HA helper. No edits to existing helpers."""
from collections import Counter
from http.client import HTTPConnection, HTTPException
import json
from math import isfinite
import re
import secrets
from threading import Lock
from time import monotonic, time
from unicodedata import normalize

from websockets.exceptions import WebSocketException

from brain_layout import valid_anchors
from ha_rules import signature
from ha_user_data import Problem, narrow, read_view
from member_view import candidates, reading

GROUPS = {
    "presence": ("Präsenz", ("motion", "occupancy", "presence"), (None,)),
    "lux": ("Helligkeitsmessung", ("illuminance",), ("lx",)),
    "temperature": ("Temperatur", ("temperature",), ("°C", "°F")),
    "humidity": ("Luftfeuchte", ("humidity",), ("%",)),
}
VALUES = {
    "timer": ("Timer", 1, 1440, "min"),
    "duration": ("Nachlauf", 0, 1440, "min"),
    "threshold": ("Lichtschwelle", 1, 200000, "lx"),
    "brightness": ("Lichtstärke", 1, 100, "%"),
}
ERRORS = (OSError, HTTPException, WebSocketException, ValueError, TypeError, KeyError,
          AttributeError, OverflowError, RecursionError)


def _require(ok, reason="helper_unavailable"):
    if not ok:
        raise Problem(reason)


def light_sets(raw, members):
    """Compare complete local groups by existing zone member IDs only.

    Only a read-time equivalence of endpoint IDs. Never expand a command, add
    members, infer capabilities or treat one group's rules as another's.
    """
    states = {s["entity_id"]: s for s in raw["states"]}
    zones = {}
    for (zone, tag, member, eid), (_, platform, _) in members.items():
        if eid.startswith("light.") and platform:
            zones.setdefault((zone, tag), {})[eid] = (member, platform)
    result = []
    for (zone, tag), local in zones.items():
        def endpoints(root):
            # A repeated leaf through different nested groups counts once.
            # Reject a cycle, an opaque subgroup or even one foreign leaf.
            leaves, seen, active = set(), set(), set()

            def visit(eid):
                if eid in active or eid not in local:
                    return False
                if eid in seen:
                    return True
                if len(active) >= 12 or len(seen) >= 256:
                    return False
                seen.add(eid)
                state = states.get(eid, {})
                attrs = state.get("attributes")
                if (not isinstance(attrs, dict) or state.get("state") not in ("on", "off")
                        or any(attrs.get(key, False) is not False for key in ("restored", "assumed_state"))):
                    return False
                if local[eid][1] != "group":
                    if "entity_id" in attrs:
                        return False
                    leaves.add(eid)
                    return True
                children = attrs.get("entity_id")
                if (not isinstance(children, list) or not 1 <= len(children) <= 128
                        or not all(isinstance(k, str) for k in children) or len(set(children)) != len(children)):
                    return False
                active.add(eid)
                complete = all(visit(k) for k in children)
                active.remove(eid)
                return complete

            return frozenset(leaves) if visit(root) else None

        equivalent = {}
        for eid, (member, platform) in local.items():
            if platform == "group":
                keys = endpoints(eid)
                if keys:
                    equivalent.setdefault(keys, []).append(member)
        for keys, groups in equivalent.items():
            # Only the previously admitted local endpoints, once per exact
            # set. Never return the native list, the nesting or an HA state.
            refs = sorted(local[eid][0] for eid in keys)
            if len(set(refs)) == len(keys):
                result.append(dict(zone_id=zone, label_id=tag, total=len(keys),
                                   groups=sorted(groups), members=refs))
    return result


def group_summaries(raw, view, marker):
    """Report source coverage for an admitted HA group, never its inputs or a new value."""
    members = candidates(view, marker)
    states = {s["entity_id"]: s for s in raw["states"]}
    rows = {r["entity_id"]: r for r in raw["entities"]
            if all(isinstance(r.get(k), str) and r[k] for k in ("id", "platform", "unique_id"))}
    identities = Counter((eid.partition(".")[0], r["platform"], r["unique_id"])
                         for eid, r in rows.items())

    def local(zone, tag, eid):
        row = rows.get(eid)
        state = states.get(eid, {})
        attrs = state.get("attributes")
        if not row or not isinstance(attrs, dict):
            return None
        unit = attrs.get("unit_of_measurement")
        key = (zone, tag, "registry:" + row["id"], eid)
        if (members.get(key) != (row.get("device_id"), row["platform"], unit)
                or identities[eid.partition(".")[0], row["platform"], row["unique_id"]] != 1):
            return None
        cls = attrs.get("device_class") or row.get("device_class") or row.get("original_device_class")
        return row, state.get("state"), attrs, cls, unit

    result = []
    for (zone, tag, member, eid), (_, platform, _) in members.items():
        domain = eid.partition(".")[0]
        if platform != "group" or domain not in ("binary_sensor", "sensor"):
            continue
        group = local(zone, tag, eid)
        if not group or tag not in group[0]["labels"]:
            continue
        _, _, attrs, cls, unit = group
        sources = attrs.get("entity_id")
        if (not isinstance(sources, list) or not 2 <= len(sources) <= 128
                or not all(isinstance(e, str) and e.startswith(domain+".") for e in sources)
                or len(set(sources)) != len(sources)):
            continue
        # The stock binary group can omit its own class. Every source must still qualify.
        if domain == "binary_sensor":
            if unit is not None or (cls is not None and cls not in GROUPS["presence"][1]):
                continue
            kind = "presence"
        else:
            kind = next((k for k, (_, classes, units) in GROUPS.items()
                         if k != "presence" and cls in classes and unit in units), None)
            if kind is None:
                continue
        reported = 0
        for source in sources:
            match = local(zone, tag, source)
            if not match:
                break
            row, value, attrs, source_class, source_unit = match
            if (row["platform"] == "group" or "entity_id" in attrs
                    or source_class not in GROUPS[kind][1] or source_unit != unit):
                break
            if kind == "presence":
                if value in ("on", "off") and all(attrs.get(k, False) is False for k in ("restored", "assumed_state")):
                    reported += 1
            else:
                _, number = reading({"s": value, "a": attrs}, unit)
                if (number is not None and (kind == "temperature" or number >= 0)
                        and (kind != "humidity" or number <= 100)):
                    reported += 1
        else:
            result.append(dict(zone_id=zone, label_id=tag, member_id=member, kind=kind,
                               total=len(sources), reported=reported))
    return result


def _fields(data):
    _require(isinstance(data, dict) and set(data) == {
        "ref", "zone_id", "label_id", "kind", "sources", "method", "value"
    } and all(isinstance(data[k], str) and data[k] for k in ("ref", "zone_id", "label_id", "kind")),
             "invalid_request")
    kind, sources, method, value = (data[k] for k in ("kind", "sources", "method", "value"))
    _require(isinstance(sources, list), "invalid_request")
    if kind == "scene":
        _require(value is None and method is None and 1 <= len(sources) <= 32
                 and all(isinstance(e, str) and re.fullmatch(r"light\.[a-z0-9_]{1,192}", e)
                         for e in sources) and len(set(sources)) == len(sources), "invalid_request")
    elif kind in GROUPS:
        domain = "binary_sensor" if kind == "presence" else "sensor"
        methods = ("any",) if kind == "presence" else ("min", "max", "mean", "median")
        _require(value is None and method in methods and 2 <= len(sources) <= 128
                 and all(isinstance(e, str) and re.fullmatch(domain+r"\.[a-z0-9_]{1,192}", e)
                         for e in sources) and len(set(sources)) == len(sources), "invalid_request")
    else:
        _require(kind in VALUES and not sources and method is None and type(value) is int
                 and VALUES[kind][1] <= value <= VALUES[kind][2], "invalid_request")
    return dict(data, sources=sorted(sources))


def _scene_light(state, attrs):
    """State and raw brightness only. Never copy color, effect or stale off attributes."""
    _require(state in ("on", "off"))
    if state == "off":
        return {"state": "off"}
    level = attrs.get("brightness")
    if attrs.get("supported_color_modes") == ["onoff"]:
        _require(level is None and attrs.get("color_mode", "onoff") == "onoff")
        return {"state": "on"}
    _require(type(level) is int and 1 <= level <= 255 and attrs.get("color_mode") != "onoff")
    return {"state": "on", "brightness": level}


def _context(app, layout, link, fields):
    """Reuse current label and registry admission. A new reading can remain a valid input."""
    raw = read_view(lambda _, cmd, **args: link.ask(cmd, **args), None)
    view = narrow(raw, app.marker)
    zone, tag, kind = fields["zone_id"], fields["label_id"], fields["kind"]
    pair = (zone, tag)
    _require(pair in layout.allowed and valid_anchors(view, app.marker).get(pair) == layout.allowed[pair],
             "selection_expired")
    label, = (r["name"] for r in view["labels"] if r["label_id"] == tag)
    _require(isinstance(label, str) and label.strip() and label.isprintable() and len(label) <= 120)
    local = {r["entity_id"]: r for r in view["entities"] if tag in r["labels"]}
    anchor, = (e for e, r in local.items() if app.marker in r["labels"] and "ha-zone-"+r["id"] == zone)
    members = candidates(view, app.marker)
    entities = {r["entity_id"]: r for r in raw["entities"]}
    keys = Counter((eid.partition(".")[0], r.get("platform"), r.get("unique_id"))
                   for eid, r in entities.items())
    states = {r["entity_id"]: r for r in raw["states"]}
    devices = {r["id"]: r for r in raw["devices"]}
    identities = []
    lights = {}
    unit = None
    for eid in [anchor, *fields["sources"]]:
        _require(eid in local, "selection_expired")
        r, s = entities[eid], states[eid]
        attrs = s["attributes"]
        device = devices.get(r.get("device_id"), {})
        cls = attrs.get("device_class") or r.get("device_class") or r.get("original_device_class")
        _require(all(isinstance(r.get(k), str) and r[k] for k in ("platform", "unique_id"))
                 and keys[eid.partition(".")[0], r["platform"], r["unique_id"]] == 1
                 and all(attrs.get(k, False) is False for k in ("restored", "assumed_state")),
                 "selection_expired")
        identities.append([eid, r["id"], r["unique_id"], r["platform"], r.get("config_entry_id"),
                           r.get("device_id"), r.get("area_id") or device.get("area_id"),
                           sorted(local[eid]["labels"]), cls])
        if eid == anchor:
            continue
        key = (zone, tag, "registry:"+r["id"], eid)
        _require(key in members and members[key] == layout.members.get(key)
                 and r["platform"] != "group" and "entity_id" not in attrs, "selection_expired")
        if kind == "scene":
            lights[eid] = _scene_light(s["state"], attrs)
            continue
        _require(cls in GROUPS[kind][1], "selection_expired")
        current = attrs.get("unit_of_measurement")
        _require(current in GROUPS[kind][2] and (unit is None or unit == current))
        unit = current
        if kind == "presence":
            _require(s["state"] in ("on", "off"))
        else:
            _require(isinstance(s["state"], str))
            number = float(s["state"])
            _require(isfinite(number) and (kind == "temperature" or number >= 0)
                     and (kind != "humidity" or number <= 100))
    if kind == "scene":
        domain, title = "scene", "Lichtszene"
    elif kind in GROUPS:
        domain = "binary_sensor" if kind == "presence" else "sensor"
        title = GROUPS[kind][0]
    else:
        domain = "timer" if kind == "timer" else "input_number"
        title, _, _, unit = VALUES[kind]
    # Stable suffix distinguishes subgroups. The displayed name never grants identity.
    suffix = signature([zone, kind, lights or sorted(i[1] for i in identities[1:])])[:10]
    name = f"PilotSuite · {label.strip()} · {title} · {suffix}"
    draft = {k: v for k, v in fields.items() if k != "ref"}
    draft.update(name=name, domain=domain, unit=unit, sources=list(fields["sources"]))
    if kind == "scene":
        draft["entities"] = lights
    return draft, signature([draft, identities]), raw


def _inventory(link, draft):
    group = bool(draft["sources"])
    rows = (link.ask("config_entries/get", domain="group") if group
            else link.ask(draft["domain"] + "/list"))
    key = "entry_id" if group else "id"
    _require(isinstance(rows, list) and all(isinstance(r.get(key), str) and r[key] for r in rows))
    items = {r[key]: r for r in rows}
    _require(len(items) == len(rows))
    return items


def _available(draft, raw, items, *, new=None):
    def canonical(name):
        return " ".join(normalize("NFKC", name).casefold().split()) if isinstance(name, str) else ""

    name = canonical(draft["name"])
    wanted = set(draft["sources"]) if draft["kind"] in GROUPS else set()
    current = {s["entity_id"]: s["attributes"] for s in raw["states"]}
    groups = set()
    group_entities = {r["entity_id"] for r in raw["entities"] if r.get("platform") in ("group", "min_max")}
    for eid, attrs in current.items():
        if eid == new:
            continue
        _require(canonical(attrs.get("friendly_name")) != name, "helper_exists")
        members = attrs.get("entity_id")
        if wanted and (eid in group_entities or eid.startswith("group.")) and isinstance(members, list):
            _require(set(members) != wanted, "helper_exists")
    for r in raw["entities"]:
        eid = r["entity_id"]
        if eid == new:
            continue
        _require(all(canonical(r.get(k)) != name for k in ("name", "original_name")), "helper_exists")
        if wanted and r.get("platform") == "group":
            groups.add(r.get("config_entry_id"))
            if eid.startswith(draft["domain"] + "."):
                members = current.get(eid, {}).get("entity_id")
                _require(isinstance(members, list) and members and all(isinstance(e, str) for e in members))
    for uid, item in items.items():
        _require(canonical(item.get("title" if wanted else "name")) != name, "helper_exists")
        if wanted:
            _require(item.get("domain") == "group" and uid in groups)


def _flow(key, payload, flow_id=None):
    """Only stock group creation, server-selected path and flow, never a reconfiguration."""
    path = "/core/api/config/config_entries/flow"
    if flow_id is not None:
        _require(isinstance(flow_id, str) and re.fullmatch(r"(?:[a-f0-9]{32}|[0-7][0-9A-HJKMNP-TV-Z]{25})", flow_id))
        path += "/" + flow_id
    conn = HTTPConnection("supervisor", timeout=12)
    try:
        conn.request("POST", path, json.dumps(payload, allow_nan=False),
                     {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
        response = conn.getresponse()
        raw = response.read(65537)
        _require(response.status == 200 and len(raw) <= 65536)
        result = json.loads(raw)
        _require(result["handler"] == "group" and (flow_id is None or result["flow_id"] == flow_id))
        return result
    finally:
        conn.close()


def _group_form(key, domain):
    menu = _flow(key, {"handler": "group"})
    _require(menu["type"] == "menu" and menu["step_id"] == "user"
             and isinstance(menu["menu_options"], list) and domain in menu["menu_options"])
    flow_id = menu["flow_id"]
    _require(flow_id is not None)
    form = _flow(key, {"next_step_id": domain}, flow_id)
    _require(form["type"] == "form" and form["step_id"] == domain and not form.get("errors"))
    return flow_id


def _payload(draft):
    kind, value = draft["kind"], draft["value"]
    body = {"name": draft["name"]}
    if kind in GROUPS:
        body.update(entities=draft["sources"], hide_members=False)
        body.update({"all": False} if kind == "presence" else {"type": draft["method"]})
    elif kind == "timer":
        body.update(duration=f"{value//60}:{value%60:02}:00", restore=False)
    else:
        _, low, high, unit = VALUES[kind]
        body.update(min=low, max=high, step=1, initial=value, mode="box", unit_of_measurement=unit)
    return body


def _matches(item, expected):
    return all(item.get(k) == v and isinstance(item[k], bool) == isinstance(v, bool)
               for k, v in expected.items())


def _create(key, link, draft, flow_id):
    body, domain = _payload(draft), draft["domain"]
    if flow_id is None:
        item = link.ask(domain + "/create", **body)
        _require(_matches(item, body))
        return item["id"]
    result = _flow(key, body, flow_id)
    _require(result["type"] == "create_entry" and result["title"] == body["name"]
             and signature(result["options"]) == signature(dict(body, group_type=domain)))
    entry = result["result"]
    _require(entry["domain"] == "group" and entry["title"] == body["name"]
             and entry["source"] == "user" and entry["state"] == "loaded")
    return entry["entry_id"]


def _new_entity(link, draft, uid, before, raw, started):
    domain, group = draft["domain"], bool(draft["sources"])
    platform = "group" if group else domain
    old_ids = {r.get("id") for r in before["entities"]}
    old_eids = {r["entity_id"] for records in ("states", "entities") for r in before[records]}
    _require(all(not (r.get("platform") == platform and r.get("unique_id") == uid)
                 and (not group or r.get("config_entry_id") != uid) for r in before["entities"]))
    item_list = _inventory(link, draft)
    item = item_list.pop(uid)
    expected = (dict(domain="group", title=draft["name"], state="loaded", source="user")
                if group else _payload(draft))
    _require(_matches(item, expected))
    row, = (r for r in raw["entities"] if r.get("platform") == platform and r.get("unique_id") == uid)
    eid = row["entity_id"]
    # HA may resurrect a deleted registry entry, including its original creation time.
    _require(type(row["created_at"]) in (int, float) and started <= row["created_at"] <= time())
    _require(re.fullmatch(r"[a-f0-9]{32}", row["id"]) and row["id"] not in old_ids
             and eid not in old_eids and re.fullmatch(domain+r"\.[a-z0-9_]{1,192}", eid)
             and row.get("config_entry_id") == (uid if group else None)
             and row["original_name"] == draft["name"] and row.get("name") is None
             and row["labels"] == [] and row["disabled_by"] is None and row["hidden_by"] is None)
    _available(draft, raw, item_list, new=eid)
    state, = (s for s in raw["states"] if s["entity_id"] == eid)
    attrs = state["attributes"]
    _require(all(attrs.get(k, False) is False for k in ("restored", "assumed_state")))
    if group:
        _require(sorted(attrs["entity_id"]) == draft["sources"])
        if domain == "sensor":
            _require(attrs.get("unit_of_measurement") == draft["unit"]
                     and attrs.get("device_class") in GROUPS[draft["kind"]][1]
                     and isfinite(float(state["state"])))
        else:
            _require(state["state"] in ("on", "off"))
    elif domain == "timer":
        _require(state["state"] == "idle" and attrs["duration"] == expected["duration"])
    else:
        _require(float(state["state"]) == draft["value"] and attrs["unit_of_measurement"] == draft["unit"])
    return {k: row[k] for k in ("entity_id", "id", "platform", "unique_id", "config_entry_id", "created_at",
                                "labels", "original_name", "name", "disabled_by", "hidden_by")}


class ZoneHelpers:
    def __init__(self):
        self.lock = Lock()
        self.pending = {}

    def handle(self, app, user, scope, link, path, data):
        with self.lock:
            previous = self.pending.pop(user, None)
            _require(link.human(user, owner=True) is True, "owner_required")
            preview = path == "/helper-preview"
            if preview:
                fields = _fields(data)
                deadline = None
            else:
                _require(path == "/helper-create" and previous and isinstance(data, dict)
                         and data == {"ticket": previous[0]} and scope == previous[1]
                         and monotonic() < previous[2], "expired")
                _, _, deadline, fields, proof = previous
            layout = app._reader(user, scope, fields["ref"])

            def current(*, created=False):
                _require(layout is app.layouts.get(user) and monotonic() < layout.until, "selection_expired")
                # Our own successful creation can invalidate the old structure stamp.
                # Afterwards check a fresh HA join and the same locked layout instead.
                if not created:
                    _require(app._reader(user, scope, fields["ref"]) is layout, "selection_expired")
                _require(deadline is None or monotonic() < deadline, "expired")

            def prepare():
                draft, stamp, raw = _context(app, layout, link, fields)
                items = {} if draft["kind"] == "scene" else _inventory(link, draft)
                _available(draft, raw, items)
                _require(link.human(user, owner=True) is True, "owner_required")
                current()
                return draft, stamp, raw, items

            try:
                current()
                draft, stamp, before, existing = prepare()
                if draft["kind"] == "scene":
                    # HA scene config is an unconditional upsert. Keep the editor draft read-only.
                    _require(preview, "expired")
                    return dict(status="scene_editor_required", **draft)
                if preview:
                    ticket = secrets.token_urlsafe(24)
                    self.pending[user] = (ticket, scope, monotonic()+120, fields, stamp)
                    return dict(status="helper_preview", ticket=ticket, **draft)
                _require(proof == stamp, "expired")
                flow_id = None
                if draft["sources"]:
                    flow_id = _group_form(app.key, draft["domain"])
                    draft, stamp, before, existing = prepare()
                    _require(proof == stamp, "expired")
            except ERRORS as exc:
                raise Problem("helper_unavailable") from exc

            try:
                started = time()
                uid = _create(app.key, link, draft, flow_id)
                _require(isinstance(uid, str) and uid and uid not in existing)
                _require(link.human(user, owner=True) is True, "owner_required")
                current(created=True)
                _, stamp, raw = _context(app, layout, link, fields)
                _require(proof == stamp)
                fresh = _new_entity(link, draft, uid, before, raw, started)
                eid = fresh["entity_id"]
                _require(link.human(user, owner=True) is True, "owner_required")
                _require(_matches(link.ask("config/entity_registry/get", entity_id=eid), fresh))
                current(created=True)
                labelled = dict(fresh, labels=[fields["label_id"]])
                ack = link.ask("config/entity_registry/update", entity_id=eid, labels=labelled["labels"])
                _require(_matches(ack["entity_entry"], labelled))
                _require(_matches(link.ask("config/entity_registry/get", entity_id=eid), labelled))
                _require(link.human(user, owner=True) is True, "owner_required")
                receipt = dict(status="helper_created", entity_id=eid, kind=fields["kind"])
                if draft["domain"] == "input_number":
                    receipt["member_id"] = "registry:" + fresh["id"]
                return receipt
            except (Problem, *ERRORS):
                # No automatic retry, adoption, rollback or deletion after a possible write.
                return {"status": "helper_uncertain"}
