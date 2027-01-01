"""One explicit Home Assistant grant per Ingress user. Fixed read-only projection.

Only this process holds the credentials for its registered OAuth client.
No Supervisor API, browser storage, arbitrary commands or caller-defined URLs.
"""
import base64
from datetime import datetime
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
    kind, marker, (key, identity) = detail
    eid = key[-1]
    if member_view.candidates(narrow(rows, marker), marker).get(key) != identity:
        raise Problem("selection_expired")
    if kind == "original":
        return {"status": "verified", "entity_id": eid}
    unit = identity[-1]
    if kind != "history" or not eid.startswith("sensor.") or unit is None:
        raise Problem("history_unavailable")
    window, options = member_view.period(eid)
    records = command(7, "history/history_during_period", **options)
    # Recheck the exact join within the same user's opened HA connection.
    if member_view.candidates(narrow(inventory(8), marker), marker).get(key) != identity:
        raise Problem("selection_expired")
    try:
        return member_view.series(records, eid, unit, window)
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
        entities.append(row)
        s = states[eid]
        rpt = take(s, "entity_id state last_updated last_reported")
        attrs = s.get("attributes")
        if isinstance(attrs, dict):
            rpt["attributes"] = take(attrs, "unit_of_measurement friendly_name device_class brightness restored assumed_state")
            # Keep card details on the already admitted entity only. Never copy a
            # group's members, playback URLs, capability trees or nested payloads.
            if all(attrs.get(k, False) is False for k in ("restored", "assumed_state")):
                state, out = s.get("state"), rpt["attributes"]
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
    return dict(entities=entities, states=reports, devices=devices, areas=areas,
                incomplete=incomplete,
                labels=[take(l, "label_id name") for l in rows["labels"] if l["label_id"] in tags])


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

    def detail(self, user, request, kind):
        with self._lock(user):
            selected = member_view.selection(request, self.layouts.get(user))
            if selected is None or kind not in ("history", "original"):
                raise Problem("selection_expired")
            return self._read(user, (kind, self.marker, selected))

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
