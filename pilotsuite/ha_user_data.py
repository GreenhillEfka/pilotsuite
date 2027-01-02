"""One explicit Home Assistant grant per Ingress user. Fixed read-only projection.

Only this process holds the credentials for its registered OAuth client.
No Supervisor API, browser storage, arbitrary commands or caller-defined URLs.
"""
import base64
from collections import Counter
import math
from datetime import datetime, timezone, timedelta
import hashlib
from http.client import HTTPSConnection
import json
import os
from pathlib import Path
import re
import secrets
import ssl
import tempfile
from threading import RLock
import time
from urllib.parse import parse_qs, urlencode, urlsplit

from websockets.sync.client import connect
from brain_layout import Layout
from ha_reference_roles import station_evidence
import member_view

READS = (
    ("labels", "config/label_registry/list"),
    ("entities", "config/entity_registry/list"),
    ("areas", "config/area_registry/list"),
    ("devices", "config/device_registry/list"),
    ("states", "get_states"),
)
DOMAINS = frozenset("binary_sensor sensor light switch media_player climate fan cover "
                    "input_boolean input_number number select input_select timer automation "
                    "scene script camera humidifier vacuum".split())


class Problem(Exception):
    """Fixed status, never caller content, user IDs, addresses or upstream errors."""


def owner(headers):
    ids = headers.get_all("X-Remote-User-Id", [])
    if len(ids) != 1 or not re.fullmatch(r"[a-f0-9]{32}", ids[0]):
        raise Problem("owner_unknown")
    return ids[0]


def prefix(headers):
    paths = headers.get_all("X-Forwarded-Prefix", [])
    if not paths:
        paths = headers.get_all("X-Ingress-Path", [])
    if len(paths) != 1 or not re.fullmatch(r"/api/hassio_ingress/[a-zA-Z0-9_=-]+/?", paths[0]):
        raise Problem("ingress_missing")
    return paths[0].rstrip("/")


def origin_for(value):
    # Provisioned locally through the regular HA app options, never a request parameter.
    if not isinstance(value, str) or not re.fullmatch(r"https://[a-zA-Z0-9.-]+(?::[0-9]{1,5})?/?", value):
        raise Problem("configuration")
    parsed = urlsplit(value)
    try:
        if not parsed.hostname or parsed.port == 0:
            raise Problem("configuration")
        port = parsed.port
    except ValueError:
        raise Problem("configuration") from None
    return "https://" + parsed.hostname + ("" if port in (None, 443) else f":{port}")


def form(origin, path, body):
    # HTTPSConnection verifies host and trust chain and does not follow redirects.
    conn = HTTPSConnection(urlsplit(origin).netloc, timeout=10, context=ssl.create_default_context())
    try:
        conn.request("POST", path, urlencode(body), {"Content-Type": "application/x-www-form-urlencoded"})
        res = conn.getresponse()
        raw = res.read(65537)
        if res.status != 200 or len(raw) > 65536:
            if res.status in (400, 401, 403) and path == "/auth/token":
                raise Problem("approval_required")
            raise Problem("ha_unavailable")
        if path == "/auth/revoke":
            return None
        obj = json.loads(raw)
        if (not isinstance(obj, dict) or str(obj.get("token_type")).lower() != "bearer"
                or not isinstance(obj.get("access_token"), str) or not obj["access_token"]):
            raise Problem("ha_unavailable")
        return obj
    finally:
        conn.close()


def read_ha(origin, access, user, *, snapshot, detail=None):
    with connect("wss://" + urlsplit(origin).netloc + "/api/websocket",
                 open_timeout=10, close_timeout=2, max_size=32 * 1024 * 1024,
                 ssl=ssl.create_default_context()) as ws:
        deadline = time.monotonic() + 18

        def receive():
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise Problem("ha_unavailable")
            obj = json.loads(ws.recv(timeout=min(remaining, 10)))
            if not isinstance(obj, dict):
                raise Problem("ha_unavailable")
            return obj

        if receive().get("type") != "auth_required":
            raise Problem("ha_unavailable")
        ws.send(json.dumps({"type": "auth", "access_token": access}))
        if receive().get("type") != "auth_ok":
            raise Problem("ha_unavailable")

        def command(number, name, **options):
            ws.send(json.dumps({"id": number, "type": name, **options}))
            message = receive()
            if (message.get("type") != "result" or message.get("id") != number
                    or message.get("success") is not True):
                raise Problem("read_unavailable")
            return message["result"]

        actor = command(1, "auth/current_user")
        if not isinstance(actor, dict) or actor.get("id") != user:
            raise Problem("owner_mismatch")
        if not snapshot:
            return None
        return read_view(command, detail)


def read_view(command, detail):
    # The data producer is fixed. No client-supplied command or filter.
    def inventory(first):
        return {key: command(i, name) for i, (key, name) in enumerate(READS, first)}

    rows = inventory(2)
    if detail is None:
        return rows
    kind, marker, (key, identity), snapshot_unit = detail
    eid = key[-1]
    climate = eid.startswith("climate.")

    def verify(inventory_rows):
        view = narrow(inventory_rows, marker)
        if member_view.candidates(view, marker).get(key) != identity:
            raise Problem("selection_expired")
        if kind == "history" and climate and member_view.climate_unit(view, eid) != snapshot_unit:
            raise Problem("selection_expired")

    verify(rows)
    if kind == "original":
        return {"status": "verified", "entity_id": eid}
    unit = snapshot_unit if climate else identity[-1]
    if kind != "history" or not (climate or eid.startswith("sensor.")) or unit is None:
        raise Problem("history_unavailable")
    window, options = member_view.period(eid)
    records = command(7, "history/history_during_period", **options)
    # Recheck the exact join within the same user's opened HA connection.
    verify(inventory(8))
    try:
        return (member_view.climate_series if climate else member_view.series)(records, eid, unit, window)
    except ValueError:
        raise Problem("history_unavailable") from None


def media_source(value):
    """Only a short source name, never a stream address, URI or file path."""
    if (isinstance(value, str) and re.fullmatch(r"[\w &()'+–’-]{1,160}", value)
            and any(c.isalnum() for c in value)):
        return value.strip()
    return None


def timer_fields(state, attrs, platform):
    """Project the same state-specific timer facts for snapshot and live updates."""
    out = {}

    def timer_interval(value):
        if isinstance(value, str) and re.fullmatch(r"[0-9]{1,11}:[0-5][0-9]:[0-5][0-9]", value):
            return tuple(map(int, value.split(":")))
        return None

    # An active timer retains its start/resume duration. Only
    # the paused value represents a frozen remaining interval.
    end, left = attrs.get("finishes_at"), attrs.get("remaining")
    if state == "active" and isinstance(end, str) and re.fullmatch(
            r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-5][0-9]:[0-5][0-9]"
            r"(?:\.[0-9]{1,6})?(?:Z|[+-](?:(?:0[0-9]|1[0-3]):[0-5][0-9]|14:00))", end):
        try:
            datetime.fromisoformat(end)
        except ValueError:
            pass
        else:
            out["finishes_at"] = end
    elif state == "paused" and end is None:
        remaining = timer_interval(left)
        duration = timer_interval(attrs.get("duration", left))
        if remaining is not None and duration is not None and remaining <= duration:
            out["remaining"] = left
    elif state == "idle" and end is None and left is None:
        # The idle duration is a report, never a remaining time or a run.
        duration = timer_interval(attrs.get("duration"))
        if (platform == "timer" and duration and not duration[2]
                and (duration[0] or duration[1])):
            out["duration"] = attrs["duration"]
        if attrs.get("last_transition") in ("finished", "cancelled"):
            out["last_transition"] = attrs["last_transition"]
    return out


# Display-only subset of the native light entity contract. Adapt the bounds
# and single-mode state validation from zone_scene_snapshot; do not activate
# the retired companion transport or add a new command.
_COLOR_CHANNELS = {"hs": ("hs_color", (360,100)), "xy": ("xy_color", (1,1)),
                   "rgb": ("rgb_color", (255,)*3), "rgbw": ("rgbw_color", (255,)*4),
                   "rgbww": ("rgbww_color", (255,)*5)}
_COLOR_MODES = frozenset((*_COLOR_CHANNELS, "color_temp", "onoff", "brightness", "white"))


def light_color_fields(state, attrs):
    if (state not in ("on","off") or not isinstance(attrs,dict) or "entity_id" in attrs or
            any(attrs.get(k,False) is not False for k in ("restored","assumed_state"))):
        return None
    modes=attrs.get("supported_color_modes")
    if (not isinstance(modes,list) or not modes or len(modes)>len(_COLOR_MODES) or
            not all(isinstance(m,str) and m in _COLOR_MODES for m in modes) or len(set(modes))!=len(modes)):
        return None
    out=dict(modes=sorted(m for m in modes if m in _COLOR_CHANNELS),effect_active=False)
    if "color_temp" in modes:
        low,high=attrs.get("min_color_temp_kelvin"),attrs.get("max_color_temp_kelvin")
        if type(low) is int and type(high) is int and 1<=low<=high<=20000:
            out["modes"]=sorted([*out["modes"],"color_temp"])
            out["kelvin"]=[low,high]
    if not out["modes"]:
        return None
    # An off light can be selected by its native capability, never by stale
    # reported colour/effect attributes. The draft must not turn it on.
    if state=="off":
        return out
    if attrs.get("effect") not in (None,"off"):
        out["effect_active"]=True
        return out
    mode=attrs.get("color_mode")
    if mode not in out["modes"]:
        return out
    if mode=="color_temp":
        value=attrs.get("color_temp_kelvin")
        if type(value) is int and out["kelvin"][0]<=value<=out["kelvin"][1]:
            out["current"]={"mode":mode,"value":value}
    else:
        key,bounds=_COLOR_CHANNELS[mode]
        value=attrs.get(key)
        if (isinstance(value,(tuple,list)) and len(value)==len(bounds) and
                all(type(v) in ((int,float) if mode in ("hs","xy") else (int,)) and
                    0<=v<=limit and math.isfinite(v) for v,limit in zip(value,bounds))):
            out["current"]={"mode":mode,"value":list(value)}
    return out


def _color_identity(row):
    platform,uid=row.get("platform"),row.get("unique_id")
    if isinstance(platform,str) and platform.strip() and isinstance(uid,str) and uid.strip():
        return row["entity_id"].partition(".")[0],platform,uid
    return None


_HOUSE_CONDITIONS = ("clear-night","cloudy","exceptional","fog","hail","lightning","lightning-rainy",
                                      "partlycloudy","pouring","rainy","snowy","snowy-rainy","sunny","windy","windy-variant")


def _house_weather(rows, states, counts):
    # The historic, explicitly assigned house marker is not a new domain in
    # the zone/action inventory. This uses only the already supplied native
    # registry and states, with no weather discovery, forecast or extra call.
    marker="pilotsuite_wetterreferenz"
    labels=[l for l in rows["labels"] if l["label_id"]==marker and l.get("name")=="PilotSuite Wetterreferenz"]
    claims=[r for r in rows["entities"] if isinstance(r.get("labels"),list) and marker in r["labels"]]
    if len(labels)!=1 or len(claims)!=1:
        return None
    r=claims[0]; eid=r["entity_id"]; state=states.get(eid,{})
    # Compatibility projection uses the same exclusive native role proof as
    # the owner-only house context, without expanding non-owner access.
    native_roles={spec[0] for spec in _HOUSE_ROLES.values()}
    if (not all(isinstance(t,str) and t for t in r["labels"])
        or len(set(r["labels"]))!=len(r["labels"])
        or native_roles.intersection(r["labels"])!={marker}):
        return None
    identity=_color_identity(r)
    attrs=state.get("attributes")
    if (not re.fullmatch(r"weather\.[a-z0-9_]{1,192}",eid) or r.get("disabled_by",True) is not None or
            r.get("hidden_by",True) is not None or not isinstance(r.get("id"),str) or not re.fullmatch("[a-f0-9]{32}",r["id"]) or
            identity is None or counts[identity]!=1 or not isinstance(attrs,dict) or
            any(attrs.get(k,False) is not False for k in ("restored","assumed_state")) or
            state.get("state") not in _HOUSE_CONDITIONS):
        return None
    stamp=state.get("last_reported",state.get("last_updated"))
    try:
        if not isinstance(stamp,str) or len(stamp)>40:
            return None
        at=datetime.fromisoformat(stamp)
        if at.tzinfo is None or not 0<=(datetime.now(timezone.utc)-at).total_seconds()<10800:
            return None
    except (ValueError,TypeError):
        return None
    return dict(status="observed",basis="explicit_native_house_weather_reference",condition=state["state"],
                observed_at=stamp,entity_id=eid,member_id="registry:"+r["id"])


# Observation only: no zone membership, admission to an action or implicit
# transfer of a household role. Only the exact native role on the entity counts.
_HOUSE_ROLES = {
    # direct marker, exact label name, maximum HA report age (seconds)
    "weather": ("pilotsuite_wetterreferenz", "PilotSuite Wetterreferenz", 10800),
    "lux": ("pilotsuite_aussenhelligkeit", "PilotSuite Außenhelligkeit", 900),
    "lux_mean": ("pilotsuite_aussenhelligkeit_mittel", "PilotSuite Außenhelligkeit Mittel", 900),
    "rain": ("pilotsuite_regenmenge", "PilotSuite Regenmenge", 1500),
    "temperature": ("pilotsuite_aussentemperatur", "PilotSuite Außentemperatur", 10800),
    "humidity": ("pilotsuite_aussenfeuchte", "PilotSuite Außenfeuchte", 10800),
}
_HOUSE_UNITS = {
    "lux": ("illuminance", "lx", 0, 1000000), "lux_mean": ("illuminance", "lx", 0, 1000000),
    "rain": ("precipitation", "mm", 0, 100000),
    "temperature": ("temperature", "°C", -100, 100), "humidity": ("humidity", "%", 0, 100),
}
_SUN_KEYS = ("next_rising", "next_setting", "next_dawn", "next_dusk")


def _instant(value):
    if not isinstance(value, str) or not re.fullmatch(
            r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)", value, re.ASCII):
        return None
    try:
        return datetime.fromisoformat(value).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None


def _iso(at):
    return at.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _number(value, low, high):
    return type(value) in (float, int) and low <= value <= high


def _measured(role, row, state):
    attrs = state["attributes"]
    if role == "weather":
        if state["state"] not in _HOUSE_CONDITIONS:
            return None
        values = {"condition": state["state"]}
        if _number(attrs.get("cloud_coverage"), 0, 100):
            values["cloud_coverage"] = attrs["cloud_coverage"]
        return values
    cls, unit, low, high = _HOUSE_UNITS[role]
    value = state["state"]
    if (attrs.get("device_class") != cls or attrs.get("unit_of_measurement") != unit
            or not isinstance(value, str) or len(value) > 40
            or not re.fullmatch(r"[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d{1,3})?", value, re.ASCII)
            or not low <= float(value) <= high):
        return None
    out = dict(value=float(value), unit=unit)
    if role == "lux_mean":
        if row["platform"] != "statistics" or attrs.get("source_value_valid") is not True:
            return None
        if _number(attrs.get("age_coverage_ratio"), 0, 1):
            out["age_coverage_ratio"] = attrs["age_coverage_ratio"]
    return out


def _house_sources(raw, now):
    """Value and private binding proof side by side. Called after narrow() validates IDs."""
    names = {r["label_id"]: r.get("name") for r in raw["labels"]}
    entities = {r["entity_id"]: r for r in raw["entities"]}
    states = {s["entity_id"]: s for s in raw["states"]}
    counts = Counter(k for r in entities.values() if (k := _color_identity(r)))
    markers = {spec[0]: role for role, spec in _HOUSE_ROLES.items()}
    claims = {k: [] for k in (*_HOUSE_ROLES, *_SUN_KEYS)}
    for row in entities.values():
        labels = row.get("labels")
        if not isinstance(labels, list):
            continue
        for tag in labels:
            if isinstance(tag, str) and tag in markers:
                claims[markers[tag]].append(row)
        key = row.get("translation_key")
        if (row.get("platform") == "sun" and key in _SUN_KEYS
                and "haushalt" in labels and "wetter" in labels):
            claims[key].append(row)

    def proof(row, domain):
        eid = row["entity_id"]
        identity = _color_identity(row)
        labels = row.get("labels")
        if (not re.fullmatch(domain+r"\.[a-z0-9_]{1,192}", eid)
                or not isinstance(row.get("id"),str) or not re.fullmatch("[a-f0-9]{32}", row["id"])
                or row.get("hidden_by", True) is not None or row.get("disabled_by", True) is not None
                or not identity or counts[identity] != 1
                or not isinstance(labels,list) or not all(isinstance(t,str) and t for t in labels)
                or len(labels) != len(set(labels)) or len(markers.keys() & set(labels)) > 1):
            return None
        return (eid, row["id"], identity, row.get("config_entry_id"), row.get("translation_key"))

    def health(s):
        if not s or s.get("state") in (None, "unknown", "unavailable"):
            return "unavailable"
        attrs = s.get("attributes")
        if (not isinstance(s.get("state"),str) or not isinstance(attrs, dict)
                or any(attrs.get(k,False) is not False for k in ("restored","assumed_state"))):
            return "invalid"
        return None

    def observation(eid, ttl, basis, values_for):
        state = states.get(eid)
        issue = health(state)
        if issue:
            return dict(status=issue, basis=basis)
        stamp = _instant(state.get("last_reported",state.get("last_updated")))
        if not stamp or stamp > now:
            return dict(status="invalid", basis=basis)
        if (now-stamp).total_seconds() >= ttl:
            return dict(status="stale", basis=basis)
        values = values_for(state)
        if not values:
            return dict(status="invalid", basis=basis)
        end = stamp + timedelta(seconds=ttl)
        if basis == "native_sun":
            end = min(end, *(dt for key in _SUN_KEYS if (dt := _instant(values.get(key)))))
        return dict(status="observed", basis=basis, entity_id=eid, observed_at=_iso(stamp),
                    expires_at=_iso(end), values=values)

    def solar():
        # sun.sun is a native system state, often *without* a registry row.
        # Neither the reserved name nor a device label may unlock it. Require
        # two direct registry roles and match their future instants to the
        # native record to the second (HA timestamp sensors truncate fractions).
        failure = lambda reason: (None, dict(status=reason, basis="native_sun"))
        if not any(claims[k] for k in _SUN_KEYS):
            return failure("unbound")
        if names.get("haushalt") != "Haushalt" or names.get("wetter") != "Wetter":
            return failure("invalid")
        keys = []
        instants = {}
        for key in _SUN_KEYS:
            rows = claims[key]
            if len(rows) > 1:
                return failure("ambiguous")
            if not rows:
                if key in _SUN_KEYS[:2]:
                    return failure("unavailable")
                continue
            row = rows[0]
            binding = proof(row, "sensor")
            entry = row.get("config_entry_id")
            if not binding or not isinstance(entry,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}",entry):
                return failure("invalid")
            if keys and keys[0][3] != entry:
                return failure("ambiguous")
            keys.append(binding)
            state = states.get(row["entity_id"])
            issue = health(state)
            event = _instant(state.get("state")) if not issue else None
            if (not event or event <= now or state["attributes"].get("device_class") != "timestamp"):
                if key in _SUN_KEYS[:2]:
                    return failure(issue or "invalid")
                continue
            instants[key] = event
        if "sun.sun" in entities:
            row = entities["sun.sun"]
            binding = proof(row, "sun")
            if not binding or row.get("platform") != "sun" or binding[3] != keys[0][3]:
                return failure("invalid")
            keys.append(binding)

        def values(state):
            attrs = state["attributes"]
            if state["state"] not in ("above_horizon", "below_horizon"):
                return None
            result = dict(horizon=state["state"])
            for key, event in instants.items():
                native = _instant(attrs.get(key))
                if (not native or native <= now or event.replace(microsecond=0) != native.replace(microsecond=0)):
                    if key in _SUN_KEYS[:2]:
                        return None
                    continue
                result[key] = _iso(native)
            for key, low, high in (("elevation",-90,90), ("azimuth",0,360)):
                if _number(attrs.get(key),low,high):
                    result[key] = attrs[key]
            return result
        return tuple(keys), observation("sun.sun", 900, "native_sun", values)

    results = {"sun": solar()}
    for role, (marker, name, ttl) in _HOUSE_ROLES.items():
        rows = claims[role]
        binding = proof(rows[0],"weather" if role == "weather" else "sensor") if len(rows) == 1 else None
        if not rows:
            info = dict(status="unbound", basis="native_label")
        elif len(rows) != 1:
            info = dict(status="ambiguous", basis="native_label")
        elif names.get(marker) != name or not binding:
            info = dict(status="invalid", basis="native_label")
            binding = None
        else:
            info = observation(rows[0]["entity_id"], ttl, "native_label",
                               lambda s: _measured(role, rows[0], s))
        results[role] = binding, info
    # Owner read-only inventory. A lux sensor is a choice, not a declaration
    # that it is outdoors. In particular, never infer roles from friendly names.
    pool = {}
    complete = True
    for eid, row in entities.items():
        state = states.get(eid, {})
        attrs = state.get("attributes")
        if (not eid.startswith("sensor.") or not isinstance(attrs, dict)
                or attrs.get("device_class") != "illuminance"
                or attrs.get("unit_of_measurement") != "lx"):
            continue
        identity = proof(row, "sensor")
        if not identity:
            complete = False
            continue
        platform = row["platform"]
        kind = ("aggregate" if platform == "min_max" else "statistics" if platform == "statistics"
                else "derived" if platform in ("template", "group", "integration", "derivative",
                                                "filter", "trend", "average", "utility_meter")
                or any(key in attrs for key in ("entity_id", "group_entities", "group_members"))
                or any(attrs.get(key, False) is not False for key in ("is_group", "is_hue_group"))
                else "sensor")
        # Only direct, non-repeating lists of known lux sources underneath
        # Min/Max. The state alone cannot prove its algorithm, an aggregation
        # window, HA config editability, or any transitive dependency.
        refs = attrs.get("entity_id") if kind == "aggregate" else None
        if not (isinstance(refs,list) and 0 < len(refs) <= 64
                and all(isinstance(s,str) and s != eid for s in refs) and len(set(refs)) == len(refs)):
            refs = []
        identity = (identity, kind, row.get("device_id"), row.get("area_id"), sorted(row["labels"]), sorted(refs))
        pool[eid] = (identity, row, state, attrs, kind, sorted(refs))

    candidates = {}
    for eid, (identity, row, state, attrs, kind, refs) in pool.items():
        exact = bool(refs) and all(t in pool and pool[t][4] == "sensor" for t in refs)
        members = [pool[t][0] for t in refs] if exact else []
        name = next((s for s in (attrs.get("friendly_name"),row.get("name"),row.get("original_name"))
                     if isinstance(s,str) and 0 < len(s.strip()) <= 160 and s.isprintable()),eid)
        metric = "lux_mean" if kind == "statistics" else "lux"
        info = observation(eid, _HOUSE_ROLES[metric][2], "native_label", lambda s: _measured(metric, row, s))
        # Bind the actual source set, including registry identity of each leaf.
        # Neither live values nor display names are structural revisions.
        rev = hashlib.sha256(json.dumps(["lux-v1",identity,members],sort_keys=True).encode()).hexdigest()
        candidates[eid] = dict(entity_id=eid, member_id="registry:"+row["id"], revision=rev,
                               name=name, kind=kind, role=None, source_ids=refs if exact else [],
                               sources_complete=exact, consumers=[], consumers_complete=False,
                               **{k:info[k] for k in ("status","values","observed_at","expires_at") if k in info})
    return results, candidates, complete


def _lux_consumers(candidates, programs):
    # Reuse only the admitted graph. Do not follow templates, aliases, names,
    # area selectors, or non-visible automations. These are references, not runs.
    for eid in sorted(programs):
        rule = programs[eid]
        if (not re.fullmatch(r"automation\.[a-z0-9_]{1,192}", eid)
                or not isinstance(rule.get("revision"),str)
                or not re.fullmatch("[a-f0-9]{64}", rule["revision"])):
            continue
        direct = {step["entity"] for step in rule.get("steps",())
                  if step.get("kind") in ("condition","trigger") and step.get("label") in ("state","numeric_state")
                  and step.get("entity") in candidates}
        for target in direct:
            refs = candidates[target]["consumers"]
            if len(refs) < 32:
                refs.append(dict(entity_id=eid, revision=rule["revision"]))


def house_context(before, raw, at=None, *, programs=None):
    """Read-only owner DTO. Never return credentials, labels, members of zones or forecasts."""
    at = at or datetime.now(timezone.utc)
    current, pool, ok = _house_sources(raw, at)
    first, prior, known = (current, pool, ok) if before is raw else _house_sources(before, at)
    sources = {}
    for key, (binding, report) in current.items():
        if (report["status"] == "observed" or binding is not None) and first[key][0] != binding:
            report = dict(status="invalid", basis=report["basis"])
        sources[key] = report
    candidates = {eid:pool[eid] for eid in sorted(pool)
                  if prior.get(eid,{}).get("revision") == pool[eid]["revision"]}
    complete = known and ok and len(candidates) <= 96 and set(candidates) == set(prior) == set(pool)
    candidates = dict(list(candidates.items())[:96])
    for candidate in candidates.values():
        if any(eid not in candidates for eid in candidate["source_ids"]):
            candidate.update(source_ids=[], sources_complete=False)
    for role in ("lux","lux_mean"):
        # Configuration identity and a current observation are independent.
        # A stale/missing reading cannot silently remove a known role binding.
        binding=current[role][0]
        if binding and first[role][0]==binding:
            eid=binding[0]
            if eid not in candidates or (role=="lux_mean" and candidates[eid]["kind"]!="statistics"):
                sources[role] = dict(status="invalid",basis="native_label")
            else:
                candidates[eid]["role"] = role
    _lux_consumers(candidates, programs or {})
    return dict(schema=1, read_at=_iso(at), sources=sources,
                lux_candidates=list(candidates.values()), lux_candidates_complete=complete)



def zone_air_reports(before, raw, members, context):
    """Owner-only HA humidity comparison, not a control, forecast or room measurement.

    The native model owns the math. Four private source IDs, station identities and
    free-form attributes stay here. Only the original four HA report times'
    bounds and exact span augment the native verdict, not their current repeats.
    No assumption about simultaneous physical measurements or new age limit.
    """
    now = _instant(context.get("read_at"))
    if not now:
        return []
    # The gateway serializes read_at to millisecond precision, while native
    # reports may still include the shorter remaining fraction.
    now += timedelta(microseconds=999)
    roles = {"habitus_status", "virtual_sensor", "klima"}
    labels = {row["label_id"]:row.get("name") for row in raw["labels"]}
    if labels.get("wetter") != "Wetter" or labels.get("haushalt") != "Haushalt":
        return []
    tags = {tag for _,tag,_,_ in members}
    states = {row["entity_id"]:row for row in raw["states"]}
    # Do not let an unrelated climate template count as a second
    # comparison. Require the native verdict shape, even for an invalid
    # model; ambiguity is checked before any validity or freshness test.
    models = {eid for *_, eid in members if isinstance(states.get(eid,{}).get("attributes"),dict)
              and "vergleich" in states[eid]["attributes"]}
    if not models:
        return []
    stations = {row["id"]:row for row in raw["devices"]}
    areas = {row["area_id"]:row for row in raw["areas"]}
    prior_stations = {row["id"]:row for row in before["devices"]}
    prior_areas = {row["area_id"]:row for row in before["areas"]}

    def inventory(data):
        identities = Counter(k for row in data["entities"] if (k := _color_identity(row)))
        comparable = {row["entity_id"] for row in data["states"] if isinstance(row.get("attributes"),dict)
                      and "vergleich" in row["attributes"]}
        entries, claims = {}, {}
        for row in data["entities"]:
            eid, markers = row["entity_id"], row.get("labels")
            if not (eid.startswith("sensor.") and isinstance(markers,list)
                    and all(isinstance(t,str) and t for t in markers)):
                continue
            if eid in comparable and roles.issubset(markers) and row.get("platform") == "template":
                for tag in tags.intersection(markers):
                    claims.setdefault(tag,[]).append(eid)
            identity = _color_identity(row)
            if (not identity or identities[identity] != 1 or len(markers) != len(set(markers))
                    or not isinstance(row.get("id"),str) or not re.fullmatch("[a-f0-9]{32}", row["id"])
                    or row.get("hidden_by",True) is not None or row.get("disabled_by",True) is not None):
                continue
            entries[eid] = (row["id"], identity, row.get("config_entry_id"),
                            row.get("device_id"), row.get("area_id"), set(markers))
        return entries, claims

    def reported(state):
        attrs = state.get("attributes")
        if (not isinstance(state.get("state"),str) or not isinstance(attrs, dict)
                or any(attrs.get(k,False) is not False for k in ("restored","assumed_state"))):
            return None
        return _instant(state.get("last_reported",state.get("last_updated")))

    initial, old_claims = inventory(before)
    entries, claims = inventory(raw)

    def comparison(tag, eid):
        state = states.get(eid,{})
        observed = reported(state)
        if not observed or not 0 <= (now-observed).total_seconds() < 300:
            return None
        v = state["attributes"].get("vergleich")
        if (not isinstance(v,dict) or v.get("valid") is not True or v.get("condensation_boundary") is not False
                or v.get("status") != state.get("state") or not isinstance(v.get("source_reports"),dict)
                or len(v["source_reports"]) != 4 or not _number(v.get("deadband_pp"), 0, 100)
                or not _number(v.get("difference_pp"), -100, 100)
                or not _number(v.get("outside_rh_at_room_temperature"), 0, 100)
                or not _number(v.get("max_raw_ha_report_age_seconds"), 1, 10800)):
            return None
        delta = v["difference_pp"]
        if abs(delta) <= v["deadband_pp"]:
            return None
        effect = "trockener" if delta > 0 else "feuchter"
        if state["state"] != "Außenluft wäre " + effect:
            return None
        oldest, latest_origin = observed, None
        devices, seen = {}, set()
        for source, stamp in v["source_reports"].items():
            entry = entries.get(source)
            if not entry or entry != initial.get(source):
                return None
            _, identity, _, device, area, markers = entry
            station = stations.get(device) if isinstance(device,str) else None
            if (not station or not device or station.get("hidden_by") is not None or station.get("disabled_by") is not None
                    or any(station.get(k) != prior_stations.get(device,{}).get(k)
                           for k in ("id","hidden_by","disabled_by","area_id","labels","identifiers","connections"))
                    or identity[1] in ("template", "group", "min_max", "statistics")):
                return None
            reading = states.get(source,{})
            origin, latest = _instant(stamp), reported(reading)
            if not origin or not latest or origin > observed or not origin <= latest <= now:
                return None
            # Repeated reports may be newer than the model; a later change
            # cannot validate a prior observation, even if the value returned.
            if latest != origin:
                changed = _instant(reading.get("last_changed",reading.get("last_updated")))
                if not changed or changed > origin:
                    return None
            oldest = min(origin,oldest)
            latest_origin = origin if latest_origin is None else max(origin,latest_origin)
            role = reading["attributes"].get("device_class")
            if role not in ("temperature","humidity"):
                return None
            value = _measured(role, {}, reading)
            if not value:
                return None
            outdoor = {"wetter", "haushalt"}.issubset(markers)
            if outdoor:
                declared = context["sources"][role]
                if not (declared["status"] == "unbound" or
                        (declared["status"] == "observed" and declared["entity_id"] == source)):
                    return None
                side = "outdoor"
            else:
                local = areas.get(area or station.get("area_id")) if isinstance(area or station.get("area_id"),str) else None
                area_tags = local.get("labels") if local else None
                if (not isinstance(area_tags,list) or not all(isinstance(t,str) for t in area_tags)
                        or prior_areas.get(local["area_id"],{}).get("labels") != area_tags
                        or tags.intersection(area_tags) != {tag} or markers.intersection({"wetter","haushalt"})
                        or tags.intersection(markers) - {tag}):
                    return None
                side = "indoor"
            key = side + "_" + role
            if (devices.setdefault(side,device) != device or key in seen
                    or not _number(v.get(key), -100, 100) or v[key] != value["value"]):
                return None
            seen.add(key)
        if (len(set(devices.values())) != 2 or
                abs(v["indoor_humidity"] - v["outside_rh_at_room_temperature"] - delta) > .02):
            return None
        indoor, outdoor = (station_evidence(stations[devices[side]]) for side in ("indoor", "outdoor"))
        if indoor is None or outdoor is None or indoor.intersection(outdoor):
            return None
        expiry = min(oldest + timedelta(seconds=v["max_raw_ha_report_age_seconds"]),
                     observed + timedelta(minutes=5))
        if expiry <= now:
            return None
        span=latest_origin-oldest
        # Public timestamps retain millisecond precision for compatibility;
        # exact microsecond duration avoids rounding distinct reports to zero.
        span_us=span.days*86400000000+span.seconds*1000000+span.microseconds
        return dict(effect=effect, difference_pp=delta, source_at=_iso(oldest),
                    latest_source_at=_iso(latest_origin), source_span_us=span_us,
                    observed_at=_iso(observed), expires_at=_iso(expiry))

    output = []
    for zid, tag, member, eid in members:
        if (eid not in models or claims.get(tag) != [eid] or old_claims.get(tag) != [eid] or eid not in entries
                or entries[eid] != initial.get(eid) or tags.intersection(entries[eid][-1]) != {tag}
                or member != "registry:" + entries[eid][0]):
            continue
        result = comparison(tag,eid)
        if result:
            output.append(dict(zone_id=zid, label_id=tag, member_id=member, **result))
        if len(output) >= 128:
            break
    return output


def has_light_members(attrs):
    """The same explicit aggregate evidence in a snapshot and live reports."""
    return isinstance(attrs, dict) and (attrs.get("is_hue_group") is True
            or "entity_id" in attrs or "group_entities" in attrs)


def _native_light_kind(row,attrs,devices,counts):
    """Read-time light entity type only, never a physical lamp/device count.

    No raw member lists or registry internals leave the scoped snapshot.
    Explicit group/virtual evidence wins; absent positive evidence is unknown.
    """
    platform=row.get("platform")
    if platform=="template":return "virtual"
    if platform=="group" or has_light_members(attrs):
        return "group"
    key=_color_identity(row)
    if not key or counts[key]!=1 or not isinstance(attrs,dict):
        return "unknown"
    if platform=="hue" and attrs.get("is_hue_group") is False:
        return "leaf"
    # Direct native device integration and unique registry identity. Other
    # integration/aggregate shapes remain unqualified, not guessed by name.
    device=devices.get(row.get("device_id"))
    if (platform in ("hue","zwave_js","zha","matter","esphome","shelly") and device
            and device.get("hidden_by") is None and device.get("disabled_by") is None
            and attrs.get("is_hue_group",False) is False):
        return "leaf"
    return "unknown"


def narrow(rows, marker):
    """Leave only state-backed, directly labelled candidates. JS resolves W02 once."""
    def take(row, fields):
        return {key: row[key] for key in fields.split() if key in row}

    for key, field in (("labels", "label_id"), ("entities", "entity_id"), ("states", "entity_id"),
                       ("areas", "area_id"), ("devices", "id")):
        seq = rows[key]
        if (not isinstance(seq, list) or not all(isinstance(r, dict) and isinstance(r.get(field), str)
                and r[field] for r in seq) or len({r[field] for r in seq}) != len(seq)):
            raise Problem("inconsistent_data")
    registered = rows["entities"]
    color_counts=Counter(identity for r in registered if (identity:=_color_identity(r)) is not None)
    ids = [r["id"] for r in registered if isinstance(r.get("id"), str)]
    if len(ids) != len(set(ids)):
        raise Problem("inconsistent_data")
    states = {s["entity_id"]: s for s in rows["states"]}
    anchors, incomplete = member_view.anchor_labels(rows, marker)
    tags = {marker}
    for r in registered:
        eid = r["entity_id"]
        if eid not in anchors:
            continue
        cls = states.get(eid, {}).get("attributes", {}).get("device_class") or r.get("device_class") or r.get("original_device_class")
        if (eid not in states or r.get("disabled_by", True) is not None
                or r.get("hidden_by", True) is not None or cls not in ("occupancy", "presence")
                or not isinstance(r.get("id"),str) or not re.fullmatch(r"[0-9a-f]{32}",r["id"])):
            incomplete = True
            continue
        tags.add(anchors[eid])
    registered_labels = {row["label_id"] for row in rows["labels"]}
    tags = tags.intersection(registered_labels) if marker in registered_labels else set()
    # Only explicit HA tags grant display membership. Area co-location
    # never adds an entity. Never promote a device tag to a presence anchor.
    device_tags = {}
    raw_devices={d["id"]:d for d in rows["devices"]}
    for d in rows["devices"]:
        labels = d.get("labels")
        if (isinstance(labels,list) and all(isinstance(v,str) for v in labels)
                and d.get("disabled_by") is None and d.get("hidden_by") is None):
            device_tags[d["id"]] = [v for v in labels if v in tags and v!=marker]
    entities, reports = [], []
    for r in registered:
        eid, labels = r["entity_id"], r.get("labels")
        if not isinstance(labels,list) or any(not isinstance(v,str) for v in labels):
            continue
        if marker not in labels and eid.partition(".")[0] not in ("automation","scene","script"):
            extra = device_tags.get(r.get("device_id"), ())
            labels = list(dict.fromkeys([*labels,*extra]))
        if (eid not in states or eid.partition(".")[0] not in DOMAINS or not isinstance(labels, list)
                or not (tags.intersection(labels) - {marker}) or r.get("disabled_by", True) is not None
                or r.get("hidden_by", True) is not None or (marker in labels and anchors.get(eid) not in tags)):
            continue
        row = take(r, "entity_id id area_id device_id platform name original_name device_class original_device_class hidden_by disabled_by")
        row["labels"] = [marker, anchors[eid]] if marker in labels else [l for l in labels if l in tags]
        # Only the two explicitly reported native diagnostic categories.
        # Useful to keep technical environmental readings from becoming
        # physical-room hints; absent/unknown is not a classification.
        if r.get("entity_category") in ("diagnostic","config"):
            row["entity_category"]=r["entity_category"]
        entities.append(row)
        s = states[eid]
        rpt = take(s, "entity_id state last_updated last_reported")
        attrs = s.get("attributes")
        if eid.startswith("light."):
            row["light_kind"]=_native_light_kind(r,attrs,raw_devices,color_counts)
        if isinstance(attrs, dict):
            rpt["attributes"] = take(attrs, "unit_of_measurement friendly_name device_class brightness restored assumed_state")
            # Keep card details on the already admitted entity only. Never copy a
            # group's members, playback URLs, capability trees or nested payloads.
            if all(attrs.get(k, False) is False for k in ("restored", "assumed_state")):
                state, out = s.get("state"), rpt["attributes"]
                if eid.startswith("light.") and len(set(labels).intersection(tags)-{marker})==1 and r.get("platform") not in ("group","template"):
                    identity=_color_identity(r)
                    color=light_color_fields(state,attrs) if identity and color_counts[identity]==1 else None
                    if color is not None:
                        out["color_info"]=color
                if eid.startswith("input_number.") and all(
                    type(attrs.get(k)) in (float, int) and -1e12 <= attrs[k] <= 1e12
                    for k in ("min","max","step")
                ) and attrs["min"] < attrs["max"] and attrs["step"] > 0:
                    out.update(take(attrs, "min max step"))
                if eid.startswith("media_player.") and state in ("playing", "paused", "buffering"):
                    value = attrs.get("media_title")
                    if isinstance(value, str) and 0 < len(value) <= 160 and value.isprintable():
                        out["media_title"] = value
                    source = media_source(attrs.get("source"))
                    if source:
                        out["source"] = source
                    features = attrs.get("supported_features")
                    if type(features) is int and 0 <= features <= 2147483647:
                        out["supported_features"] = features
                        modes = attrs.get("sound_mode_list")
                        if (features & 65536 and isinstance(modes,list) and 0 < len(modes) <= 40
                                and all(isinstance(m,str) and m == m.strip() and m.isprintable()
                                        and 0 < len(m) <= 80 for m in modes)
                                and len(set(modes)) == len(modes)):
                            out["sound_mode_list"] = modes
                            if attrs.get("sound_mode") in modes:
                                out["sound_mode"] = attrs["sound_mode"]
                    level = attrs.get("volume_level")
                    if type(level) in (int, float) and 0 <= level <= 1:
                        out["volume_level"] = level
                    if type(attrs.get("is_volume_muted")) is bool:
                        out["is_volume_muted"] = attrs["is_volume_muted"]
                elif eid.startswith("climate.") and state in ("heat", "cool", "heat_cool", "auto", "dry", "fan_only"):
                    action = attrs.get("hvac_action")
                    if action in ("heating", "cooling", "drying", "fan", "defrosting", "preheating", "idle", "off"):
                        out["hvac_action"] = action
                    unit = attrs.get("temperature_unit")
                    if unit in ("°C", "°F") and attrs.get("unit_of_measurement", unit) == unit:
                        out["temperature_unit"] = unit
                        for key in ("current_temperature", "temperature", "target_temp_low", "target_temp_high"):
                            value = attrs.get(key)
                            if type(value) in (int, float) and abs(value) < float("inf"):
                                out[key] = value
                elif eid.startswith("timer."):
                    out.update(timer_fields(state, attrs, r.get("platform")))
        reports.append(rpt)
    dids = {e.get("device_id") for e in entities}
    devices = [take(d, "id name name_by_user area_id") for d in rows["devices"] if d["id"] in dids]
    aids = {e.get("area_id") for e in entities + devices}
    local = {e["entity_id"] for e in entities}
    areas = []
    for area in rows["areas"]:
        if area["area_id"] in aids:
            safe = take(area, "area_id")
            for key in ("temperature_entity_id", "humidity_entity_id"):
                if key in area and (area[key] is None or area[key] in local):
                    safe[key] = area[key]
            areas.append(safe)
    weather=_house_weather(rows,states,color_counts)
    return dict(entities=entities, states=reports, devices=devices, areas=areas,
                incomplete=incomplete,
                labels=[take(l, "label_id name") for l in rows["labels"] if l["label_id"] in tags],
                **({"house_weather":weather} if weather is not None else {}))


class HomeAssistant:
    def __init__(self, options, folder):
        self.origin = origin_for(options.get("ha_url"))
        self.marker = options.get("zone_marker", "habitus_zone")
        if not isinstance(self.marker, str) or not self.marker or self.marker.strip() != self.marker:
            raise Problem("configuration")
        self.client = self.origin + "/pilotsuite/"
        self.folder = folder
        self.pending = {}
        self.layouts = {}
        self.locks = [RLock() for _ in range(32)]

    def _lock(self, user):
        return self.locks[int(user, 16) % len(self.locks)]

    def _file(self, user):
        # Only the Ingress identity is used. A changed instance never inherits an old grant.
        return self.folder / hashlib.sha256((self.origin + "|" + user).encode()).hexdigest()

    def _save(self, user, token):
        if not isinstance(token, str) or not token:
            raise Problem("approval_required")
        self.folder.mkdir(mode=0o700, exist_ok=True)
        fd, path = tempfile.mkstemp(dir=self.folder)
        try:
            with os.fdopen(fd, "w") as f:
                f.write(token)
                f.flush()
                os.fsync(f.fileno())
            os.replace(path, self._file(user))
        finally:
            Path(path).unlink(missing_ok=True)

    def start(self, user, base):
        with self._lock(user):
            if self._file(user).exists():
                raise Problem("already_connected")
            verifier = secrets.token_urlsafe(48)
            challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
            state = secrets.token_urlsafe(32)
            self.pending[user] = (state, verifier, base, time.monotonic() + 300)
            return self.origin + "/auth/authorize?" + urlencode({
                "client_id": self.client, "redirect_uri": self.origin + base + "/callback",
                "state": state, "code_challenge": challenge, "code_challenge_method": "S256",
                "response_type": "code",
            })

    def finish(self, user, base, query):
        q = parse_qs(query, keep_blank_values=True, max_num_fields=8)
        with self._lock(user):
            pending = self.pending.get(user)
            if (not pending or pending[2] != base or time.monotonic() > pending[3]
                    or q.get("state") != [pending[0]] or len(q.get("code", [])) != 1 or not q["code"][0]
                    or "error" in q or self._file(user).exists()):
                raise Problem("approval_required")
            self.pending.pop(user)
            grant = form(self.origin, "/auth/token", {
                "grant_type": "authorization_code", "client_id": self.client,
                "code": q["code"][0], "code_verifier": pending[1],
            })
            try:
                read_ha(self.origin, grant["access_token"], user, snapshot=False)
                self._save(user, grant.get("refresh_token"))
            except Exception:
                if grant.get("refresh_token"):
                    form(self.origin, "/auth/revoke", {"token": grant["refresh_token"]})
                raise

    def _read(self, user, detail=None):
        path = self._file(user)
        if not path.exists():
            raise Problem("approval_required")
        try:
            grant = form(self.origin, "/auth/token", {
                "grant_type": "refresh_token", "client_id": self.client,
                "refresh_token": path.read_text(),
            })
        except Problem as e:
            if str(e) == "approval_required":
                self.layouts.pop(user, None)
                path.unlink(missing_ok=True)
            raise
        data = read_ha(self.origin, grant["access_token"], user, snapshot=True, detail=detail)
        if "refresh_token" in grant:
            self._save(user, grant["refresh_token"])
        return data

    def _snapshot_rows(self, user, *, review=False):
        return narrow(self._read(user), self.marker)

    def snapshot(self, user, *, review=False):
        with self._lock(user):
            self.layouts.pop(user, None)
            rows = self._snapshot_rows(user, review=True) if review is True else self._snapshot_rows(user)
            layout = Layout(self._file(user).with_suffix(".layout"), rows, self.marker)
            layout.members = member_view.candidates(rows, self.marker)
            # Private, short-lived reader binding. Climate uses temperature_unit,
            # not the unit_of_measurement of ordinary sensor memberships.
            layout.climate_units = {
                s["entity_id"]: s["attributes"]["temperature_unit"]
                for s in rows["states"] if s["entity_id"].startswith("climate.")
                and s.get("attributes", {}).get("temperature_unit") in ("°C", "°F")
            }
            for entity in rows["entities"]:
                platform = entity.pop("platform", None)
                # Publish only a recognized derivation type, never registry
                # internals, related IDs, or assumptions about other sensors.
                if entity["entity_id"].startswith("timer.") and platform == "timer":
                    entity["value_origin"] = "timer"
                if entity["entity_id"].startswith(("binary_sensor.", "light.")) and platform == "group":
                    entity["value_origin"] = platform
                if (entity["entity_id"].startswith("sensor.")
                        and platform in ("template", "integration", "utility_meter",
                                         "derivative", "filter", "statistics",
                                         "group", "min_max", "trend", "average")):
                    entity["value_origin"] = platform
            self.layouts[user] = layout
            return {"status": "supplied", "marker": self.marker, "rows": rows, **layout.options()}

    def _read_member(self, user, request, kind, layout):
        selected = member_view.selection(request, layout)
        if selected is None or kind not in ("history", "original"):
            raise Problem("selection_expired")
        expected = layout.climate_units.get(selected[0][-1])
        return self._read(user, (kind, self.marker, selected, expected))

    def detail(self, user, request, kind):
        with self._lock(user):
            return self._read_member(user, request, kind, self.layouts.get(user))

    def save_layout(self, user, data):
        with self._lock(user):
            layout = self.layouts.get(user)
            if not layout or not self._file(user).is_file():
                raise Problem("layout_expired")
            try:
                return dict(status="saved", **layout.save(data))
            except ValueError:
                raise Problem("layout_expired") from None

    def disconnect(self, user):
        with self._lock(user):
            self.pending.pop(user, None)
            self.layouts.pop(user, None)
            path = self._file(user)
            if path.exists():
                form(self.origin, "/auth/revoke", {"token": path.read_text()})
                path.unlink()
            path.with_suffix(".layout").unlink(missing_ok=True)
            return {"status": "disconnected"}
