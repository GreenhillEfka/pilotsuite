"""Offline review of a coherent legacy managed-scene backup. Never a HA route.

The caller supplies already-authorized immutable backup bytes and two independently
captured, complete registry exports (one from the backup, one current). Digests
detect mismatched input bytes; they do not establish acquisition authorization.
No path, network, HA session, grant, write, import, restore or activation API.
"""
from collections import Counter
from copy import deepcopy
from hashlib import sha256
import json
import math
import re
import sqlite3

from .managed_scene_store import ManagedSceneStore
from .managed_scene_device_config import device_action_config
from pilotsuite.core.ha_references import entity_references

_LEGACY = "pilotsuite_single_action"
_ROOT = "habitus_zone"
_UID = re.compile(r"pilotsuite_[a-f0-9]{32}")
_REGISTRY = re.compile(r"[a-f0-9]{32}")
_ENTITY = re.compile(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}")
_LABEL = re.compile(r"[a-z0-9_]{1,128}")
_DIGEST = re.compile(r"[a-f0-9]{64}")
_DB_LIMIT = 32 * 1024 * 1024
_JSON_LIMIT = 16 * 1024 * 1024
_REFERENCE_KINDS = {"automation", "script", "scene", "dashboard", "group", "config_entry", "other"}
_GROUP_FIELDS = {"entity_id", "entity_ids", "group", "is_group", "group_members"}


class _PreviewHold(ValueError):
    """Categorical only; never includes private raw data."""


def _need(condition, reason):
    if not condition:
        raise _PreviewHold(reason)


def _token(value, pattern):
    return type(value) is str and pattern.fullmatch(value) is not None


def _text(value, maximum=512):
    return (type(value) is str and 0 < len(value) <= maximum and bool(value.strip())
            and not any(ord(ch) < 32 or ord(ch) == 127 for ch in value))


def _digest(data, expected, limit):
    _need(type(data) is bytes and 0 < len(data) <= limit and _token(expected, _DIGEST)
          and sha256(data).hexdigest() == expected, "input_digest_or_size")
    return expected


def _object(pairs):
    row = {}
    for key, value in pairs:
        _need(key not in row, "duplicate_json_key")
        row[key] = value
    return row


def _constant(_):
    raise _PreviewHold("invalid_json_number")


def _json(raw):
    try:
        value = json.loads(raw, object_pairs_hook=_object, parse_constant=_constant)
    except (ValueError, UnicodeError, RecursionError, TypeError) as exc:
        raise _PreviewHold("invalid_json") from exc
    pending = [(value, 0)]
    count = 0
    while pending:
        node, depth = pending.pop()
        count += 1
        _need(depth <= 32 and count <= 400000, "json_structure_limit")
        if type(node) is dict:
            pending.extend((v, depth + 1) for v in node.values())
        elif type(node) is list:
            pending.extend((v, depth + 1) for v in node)
        elif type(node) is float:
            _need(math.isfinite(node), "invalid_json_number")
    return value


def _rows(rows, limit, key, pattern=None):
    _need(type(rows) is list and len(rows) <= limit, "registry_roster_invalid")
    out = {}
    for row in rows:
        _need(type(row) is dict and key in row and
              (_token(row[key], pattern) if pattern else _text(row[key], 256)), "registry_row_invalid")
        _need(row[key] not in out, "registry_identity_collision")
        out[row[key]] = row
    return out


def _tags(value):
    _need(type(value) is list and len(value) <= 128 and
          all(_token(tag, _LABEL) for tag in value) and len(set(value)) == len(value), "label_roster_invalid")
    return set(value)


def _snapshot(raw, expected, *, current, backup_digest):
    _digest(raw, expected, _JSON_LIMIT)
    data = _json(raw)
    fields = {"schema", "source", "backup_database_sha256", "registry_complete", "entities", "areas", "labels", "states",
              "managed_scene_entry", "stock_scene_ids", "stock_scene_ids_complete",
              "references", "reference_scope"}
    _need(type(data) is dict and set(data) == fields and data["schema"] == "pilotsuite-managed-scene-offline-export-v1"
          and data["registry_complete"] is True, "registry_snapshot_incomplete")
    _need(data["source"] == ("current" if current else "backup") and
          data["backup_database_sha256"] == (None if current else backup_digest), "registry_backup_binding_unproven")
    entities = _rows(data["entities"], 8192, "entity_id", _ENTITY)
    by_id = _rows(data["entities"], 8192, "id", _REGISTRY)
    areas = _rows(data["areas"], 1024, "area_id")
    labels = _rows(data["labels"], 2048, "label_id", _LABEL)
    states = _rows(data["states"], 8192, "entity_id", _ENTITY)
    _need(_ROOT in labels, "habitus_label_missing")
    identity_fields = {"id", "entity_id", "platform", "unique_id", "device_id", "area_id", "config_entry_id",
                       "translation_key", "labels", "disabled_by", "hidden_by"}
    for row in entities.values():
        _need(set(row) == identity_fields and _text(row["platform"], 128) and _text(row["unique_id"]) and
              (row["device_id"] is None or _token(row["device_id"], _REGISTRY)) and
              (row["config_entry_id"] is None or _text(row["config_entry_id"], 128)) and
              (row["area_id"] is None or _text(row["area_id"], 256)) and
              (row["translation_key"] is None or _text(row["translation_key"], 128)) and
              all(row[k] is None or _text(row[k], 128) for k in ("disabled_by", "hidden_by")) and
              _tags(row["labels"]) <= labels.keys(), "registry_row_invalid")
    keys = [(r["entity_id"].partition(".")[0], r["platform"], r["unique_id"]) for r in entities.values()]
    _need(len(set(keys)) == len(keys), "registry_identity_collision")
    for row in areas.values():
        _need(set(row) == {"area_id", "labels"} and _tags(row["labels"]) <= labels.keys(), "area_row_invalid")
    _need(all(set(row) == {"label_id"} for row in labels.values()), "label_row_invalid")
    _need(all(set(row) == {"entity_id", "state", "attributes"} and type(row["state"]) is str and
              type(row["attributes"]) is dict for row in states.values()), "state_row_invalid")
    legacy = data["managed_scene_entry"]
    if legacy is not None:
        _need(type(legacy) is dict and set(legacy) == {"id", "domain", "unique_id", "kind", "version"} and
              _text(legacy["id"], 128) and legacy["domain"] == _LEGACY and
              legacy["unique_id"] == "pilotsuite_managed_scenes" and legacy["kind"] == "managed_scenes" and
              type(legacy["version"]) is int and legacy["version"] == 1, "managed_scene_entry_unproven")
    _need(current or legacy is not None, "managed_scene_entry_unproven")
    ids = data["stock_scene_ids"]
    _need(type(ids) is list and len(ids) <= 4096 and all(_text(v, 255) for v in ids)
          and len(set(ids)) == len(ids), "stock_scene_inventory_invalid")
    _need(type(data["stock_scene_ids_complete"]) is bool, "stock_scene_inventory_invalid")
    if current:
        _need(data["stock_scene_ids_complete"] is True, "stock_scene_inventory_incomplete")
    docs = data["references"]
    _need(type(docs) is list and len(docs) <= 1024 and type(data["reference_scope"]) is str and
          data["reference_scope"] in {"selected_documents", "authorized_documents", "unavailable"}, "reference_inventory_invalid")
    doc_keys = set()
    for doc in docs:
        _need(type(doc) is dict and set(doc) == {"kind", "key", "content"} and
              type(doc["kind"]) is str and doc["kind"] in _REFERENCE_KINDS and _text(doc["key"], 256) and type(doc["content"]) in (dict, list),
              "reference_inventory_invalid")
        pair = doc["kind"], doc["key"]
        _need(pair not in doc_keys, "reference_inventory_invalid")
        doc_keys.add(pair)
    _need(data["reference_scope"] != "unavailable" or not docs, "reference_inventory_invalid")
    # All declared roots, including hidden/disabled and wrong-domain rows, can
    # create a conflict. Never silently pick a winner among them.
    claims = Counter(tag for row in entities.values() if _ROOT in row["labels"] for tag in row["labels"] if tag != _ROOT)
    area_claims = Counter(tag for row in areas.values() for tag in row["labels"] if tag != _ROOT)
    return {"entities": entities, "by_id": by_id, "areas": areas, "labels": labels, "states": states,
            "legacy": legacy, "stock_ids": set(ids), "reference_index": _reference_index(docs), "reference_scope": data["reference_scope"],
            "claims": claims, "area_claims": area_claims}


def _active(row):
    return row is not None and row["hidden_by"] is None and row["disabled_by"] is None


def _zone(snapshot, row, *, live):
    _need(_active(row) and row["entity_id"].startswith("binary_sensor.") and _ROOT in row["labels"], "zone_unproven")
    area = snapshot["areas"].get(row["area_id"])
    _need(area is not None, "zone_area_unproven")
    matching = (_tags(row["labels"]) & _tags(area["labels"])) - {_ROOT}
    _need(len(matching) == 1, "zone_label_ambiguous")
    tag = next(iter(matching))
    _need(snapshot["claims"][tag] == snapshot["area_claims"][tag] == 1, "zone_label_ambiguous")
    if live:
        state = snapshot["states"].get(row["entity_id"])
        _need(state is not None and state["attributes"].get("device_class") in ("presence", "occupancy")
              and not state["attributes"].get("restored") and not state["attributes"].get("assumed_state"), "zone_state_unproven")
    return tag


def _identity(old, new):
    # Same registry ID plus domain/platform/private unique ID and physical
    # association. A display-name or entity-id reuse cannot substitute a row.
    return (_active(old) and _active(new) and
            old["entity_id"].partition(".")[0] == new["entity_id"].partition(".")[0] and
            all(old[key] == new[key] for key in ("id", "platform", "unique_id", "device_id", "config_entry_id", "translation_key")))


def _target(snapshot, row, tag, desired=None):
    _need(_active(row) and row["entity_id"].startswith("light.") and row["platform"] not in ("group", "template", "switch_as_x")
          and _ROOT not in row["labels"] and tag in row["labels"], "target_membership_unproven")
    _need({label for label in row["labels"] if snapshot["claims"][label]} == {tag}, "target_shared_or_ambiguous")
    if desired is None:
        return
    state = snapshot["states"].get(row["entity_id"])
    _need(state is not None and state["state"] in ("on", "off"), "target_state_unproven")
    attrs = state["attributes"]
    _need(not attrs.get("restored") and not attrs.get("assumed_state") and not (_GROUP_FIELDS & attrs.keys()), "target_leaf_unproven")
    # Current stock App has an independently identified Hue individual leaf
    # via this exact translator key and physical device. Other unproven
    # classes remain archived, not guessed from a name or generic bitmask.
    _need(row["platform"] == "hue" and row["translation_key"] == "hue_light" and
          _token(row["device_id"], _REGISTRY), "target_leaf_class_unproven")
    if desired["state"] == "on":
        available = attrs.get("supported_color_modes")
        _need(type(available) is list and desired.get("color_mode") in available and
              attrs.get("effect") in (None, "off"), "target_colour_mode_unproven")
        if "color_temp_kelvin" in desired:
            low, high = attrs.get("min_color_temp_kelvin"), attrs.get("max_color_temp_kelvin")
            _need(type(low) is int and type(high) is int and low <= desired["color_temp_kelvin"] <= high,
                  "target_kelvin_unproven")


_SCENE_COLS = [("uid", "TEXT", 0, None, 1, 0), ("zone", "TEXT", 1, None, 0, 0),
               ("name", "TEXT", 1, None, 0, 0), ("targets", "TEXT", 1, None, 0, 0)]
_RECOVERY_COLS = [("uid", "TEXT", 0, None, 1, 0), ("payload", "TEXT", 1, None, 0, 0)]


def _read_database(data):
    _need(data[:16] == b"SQLite format 3\x00" and len(data) >= 100 and data[18:20] == b"\x01\x01",
          "coherent_sqlite_image_required")
    page = int.from_bytes(data[16:18], "big")
    page = 65536 if page == 1 else page
    _need(512 <= page <= 65536 and not page & (page - 1) and len(data) % page == 0 and
          data[24:28] == data[92:96] and int.from_bytes(data[28:32], "big") == len(data) // page,
          "coherent_sqlite_image_required")
    con = sqlite3.connect(":memory:")
    try:
        con.deserialize(data)
        con.execute("PRAGMA query_only=ON")
        con.execute("PRAGMA trusted_schema=OFF")
        con.execute("PRAGMA temp_store=MEMORY")
        con.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, 200000)
        ticks = 0

        def progress():
            nonlocal ticks
            ticks += 1
            return int(ticks > 5000)

        con.set_progress_handler(progress, 1000)
        version = con.execute("PRAGMA user_version").fetchone()[0]
        _need(version in (1, 2, 3), "unsupported_database_schema")
        expected = {"scene"} | ({"revision_recovery"} if version == 3 else set())
        schema = con.execute("SELECT type,name,tbl_name,sql FROM sqlite_master").fetchall()
        tables = {name for kind, name, table, _ in schema if kind == "table" and name == table}
        _need(tables == expected and all(kind == "table" and name in expected and type(sql) is str and
              sql.lstrip().upper().startswith("CREATE TABLE ") or kind == "index" and
              table in expected and name == "sqlite_autoindex_" + table + "_1" and sql is None
              for kind, name, table, sql in schema), "unsupported_database_schema")
        columns = lambda table: [tuple(row[1:]) for row in con.execute("PRAGMA table_xinfo(" + table + ")").fetchall()]
        _need(columns("scene") == _SCENE_COLS + ([("revision", "INTEGER", 1, "1", 0, 0)] if version >= 2 else []),
              "unsupported_database_schema")
        if version == 3:
            _need(columns("revision_recovery") == _RECOVERY_COLS, "unsupported_database_schema")
        _need(con.execute("PRAGMA quick_check(1)").fetchall() == [("ok",)], "database_integrity_unproven")
        if version == 3:
            fence = con.execute("SELECT uid FROM revision_recovery ORDER BY uid LIMIT 33").fetchall()
            _need(not fence, "revision_recovery_pending")
        revision = "revision" if version >= 2 else "1"
        rows = con.execute("SELECT uid,zone,name,targets," + revision + " FROM scene ORDER BY uid LIMIT 257").fetchall()
        _need(len(rows) <= 256, "managed_scene_limit")
        return version, rows
    except (sqlite3.Error, UnicodeError) as exc:
        raise _PreviewHold("database_read_unavailable") from exc
    finally:
        con.close()


def _record(row):
    uid, anchor, name, raw, revision = row
    _need(_token(uid, _UID) and _token(anchor, _ENTITY) and anchor.startswith("binary_sensor.") and
          _text(name, 120) and name == name.strip() and type(revision) is int and 1 <= revision < 2**63,
          "managed_scene_record_invalid")
    try:
        _need(type(raw) is str and len(raw.encode("utf-8")) <= 65536, "managed_scene_record_invalid")
    except UnicodeError as exc:
        raise _PreviewHold("managed_scene_record_invalid") from exc
    saved = _json(raw)
    _need(type(saved) is dict and 1 <= len(saved) <= 128, "managed_scene_record_invalid")
    targets, bindings = {}, {}
    for registry_id, item in saved.items():
        _need(_token(registry_id, _REGISTRY) and type(item) is dict and set(item) == {"last_entity", "state"} and
              _token(item["last_entity"], _ENTITY) and item["last_entity"].startswith("light.") and
              item["last_entity"] not in targets and type(item["state"]) is dict, "managed_scene_record_invalid")
        targets[item["last_entity"]] = item["state"]
        bindings[item["last_entity"]] = registry_id
    try:
        verified, _ = ManagedSceneStore._validated(anchor, name, targets, bindings, uid)
    except (ValueError, TypeError, RecursionError, OverflowError) as exc:
        raise _PreviewHold("managed_scene_state_invalid") from exc
    _need(verified == saved, "managed_scene_state_invalid")
    return uid, anchor, name, revision, verified


def _reference_index(docs):
    """One bounded document scan. Never executes templates or emits raw configs."""
    scene_token = re.compile(r"(?<![a-z0-9_])scene\.[a-z0-9_]{1,192}(?![a-z0-9_])")
    uid_token = re.compile(r"(?<![a-z0-9_])pilotsuite_[a-f0-9]{32}(?![a-z0-9_])")
    index = []
    for doc in docs:
        content = doc["content"]
        literal = set()
        possible = set()
        dedicated = set()
        opaque = set()
        limits = set()
        pending = [content]
        while pending:
            node = pending.pop()
            if type(node) is dict:
                key = node.get("scene_uid")
                if _token(key, _UID):
                    (dedicated if device_action_config(node) else opaque).add(key)
                if set(node) & {"device_id", "area_id", "label_id", "floor_id", "use_blueprint"}:
                    limits.add("indirect_reference_not_resolved")
                pending.extend(node.values())
            elif type(node) is list:
                pending.extend(node)
            elif type(node) is str:
                if node.startswith("scene.") and _token(node, _ENTITY) or _token(node, _UID):
                    literal.add(node)
                possible.update(scene_token.findall(node))
                possible.update(uid_token.findall(node))
                if any(marker in node for marker in ("{{", "{%", "{#")):
                    limits.add("dynamic_template_not_evaluated")
        index.append({"kind": doc["kind"], "key": doc["key"], "entities": entity_references(content),
                      "literal": literal, "possible": possible, "dedicated": dedicated, "opaque": opaque,
                      "limits": sorted(limits)})
    return index


def _reference_review(old, current, entities, uid):
    entities = set(entities)
    out = []
    for scope, snapshot in (("backup", old), ("current", current)):
        for row in snapshot["reference_index"]:
            reasons = set()
            if entities & row["entities"]:
                reasons.add("literal_entity_reference_unresolved")
            if uid in row["dedicated"]:
                reasons.add("dedicated_action_requires_review")
            if uid in row["opaque"]:
                reasons.add("opaque_uid_reference_unresolved")
            if entities & row["literal"] or uid in row["literal"]:
                reasons.add("literal_token_review")
            if entities & row["possible"] or uid in row["possible"]:
                reasons.add("possible_text_reference_unresolved")
            if reasons:
                out.append({"scope": scope, "kind": row["kind"], "key": row["key"], "reasons": sorted(reasons)})
    out.sort(key=lambda row: (row["scope"], row["kind"], row["key"]))
    return {"count": len(out), "rows": out[:128], "omitted": max(0, len(out) - 128), "complete": False}


def _reference_limitations(snapshot):
    return [{"kind": row["kind"], "key": row["key"], "reasons": row["limits"]}
            for row in snapshot["reference_index"] if row["limits"]]

def _review(record, old, current):
    uid, old_anchor, name, revision, targets = record
    old_zone = old["entities"].get(old_anchor)
    old_tag = _zone(old, old_zone, live=False)
    new_zone = current["by_id"].get(old_zone["id"])
    _need(_identity(old_zone, new_zone) and old_zone["area_id"] == new_zone["area_id"], "zone_identity_changed")
    tag = _zone(current, new_zone, live=True)
    _need(tag == old_tag, "zone_label_changed")
    scenes = [row for row in old["entities"].values() if row["entity_id"].startswith("scene.")
              and row["platform"] == _LEGACY and row["unique_id"] == uid]
    _need(len(scenes) == 1 and _active(scenes[0]) and scenes[0]["config_entry_id"] == old["legacy"]["id"],
          "source_scene_identity_unproven")
    scene = scenes[0]
    scene_labels = _tags(scene["labels"])
    _need(_ROOT not in scene_labels and not {x for x in scene_labels if old["claims"][x]} - {tag},
          "source_scene_zone_conflict")
    _need(scene_labels <= current["labels"].keys(), "source_scene_label_missing")
    _need(uid not in current["stock_ids"] and not any(row["entity_id"].startswith("scene.") and
          row["platform"] != _LEGACY and row["unique_id"] == uid for row in current["entities"].values()),
          "stock_scene_id_conflict")
    same_legacy = [row for row in current["entities"].values() if row["entity_id"].startswith("scene.")
                   and row["platform"] == _LEGACY and row["unique_id"] == uid]
    _need(not same_legacy or len(same_legacy) == 1 and _identity(scene, same_legacy[0]) and
          current["legacy"] is not None and same_legacy[0]["config_entry_id"] == current["legacy"]["id"],
          "source_scene_identity_changed")
    # The former registry UUID must be vacant or identify this exact
    # surviving legacy row, even when its entity_id has changed.
    registry_slot = current["by_id"].get(scene["id"])
    _need(registry_slot is None or bool(same_legacy) and registry_slot is same_legacy[0],
          "source_scene_identity_changed")
    if same_legacy:
        _need(_tags(same_legacy[0]["labels"]) == scene_labels and same_legacy[0]["area_id"] == scene["area_id"],
              "source_scene_labels_or_area_changed")
    # Old entity-ID reuse by a different current row never becomes a proposed
    # destination. Keep the candidate completely blocked until reviewed.
    old_slot = current["entities"].get(scene["entity_id"])
    _need(old_slot is None or bool(same_legacy) and old_slot is same_legacy[0], "source_scene_entity_id_reused")
    mapped, identities = {}, []
    for registry_id, item in sorted(targets.items()):
        prior = old["by_id"].get(registry_id)
        now = current["by_id"].get(registry_id)
        _need(_identity(prior, now) and prior["entity_id"] == item["last_entity"], "target_identity_changed")
        _need(prior["area_id"] == now["area_id"], "target_area_changed")
        _target(old, prior, tag)
        _target(current, now, tag, item["state"])
        _need(now["entity_id"] not in mapped, "target_identity_collision")
        mapped[now["entity_id"]] = deepcopy(item["state"])
        identities.append({"registry_id": registry_id, "old_entity": prior["entity_id"], "current_entity": now["entity_id"],
                           "old_labels": sorted(prior["labels"]), "current_labels": sorted(now["labels"])})
    references = _reference_review(old, current, [scene["entity_id"], *(row["entity_id"] for row in same_legacy)], uid)
    return {
        "uid": uid, "revision": revision, "status": "proposal_only",
        "source_scene": {"registry_id": scene["id"], "entity_id": scene["entity_id"], "native_row_still_present": bool(same_legacy),
                         "current_native_entity": same_legacy[0]["entity_id"] if same_legacy else None},
        "zone": {"registry_id": old_zone["id"], "old_anchor": old_anchor, "current_anchor": new_zone["entity_id"], "label": tag},
        "target_identities": identities,
        # Standard HA scene YAML shape. Neither a predicted scene entity_id
        # nor a write or an activation request.
        "stock_scene_proposal": {"id": uid, "name": name, "entities": mapped},
        "label_review_only": {"previous_labels": sorted(scene_labels), "proposed_required_labels": sorted(scene_labels | {tag})},
        "unresolved_references": references,
        "reference_scope": {"backup": old["reference_scope"], "current": current["reference_scope"]}, "reference_coverage_complete": False,
        "stock_entity_id": None,
        "activation_equivalent": False,
        "execution_allowed": False,
        "adoption_allowed": False,
        "blockers": ["fresh_user_and_target_permissions", "stock_entity_id_and_labels_unconfirmed",
                     "review_all_consumers_and_opaque_or_dynamic_references", "device_area_and_effect_not_proven",
                     "review_different_stock_scene_execution_authority", "no_automatic_conversion_of_native_grants"],
    }


def preview_managed_scene_migration(database, *, database_sha256, backup_registry, backup_registry_sha256,
                                    current_registry, current_registry_sha256, coherent_backup, opaque_archives=()):
    """Return a finite review report. The byte arguments never leave this function.

    `coherent_backup` is a prerequisite attested by the already-authorized
    offline backup acquisition (no unresolved WAL/hot journal). This function
    cannot establish that provenance and never uses it as authority.
    """
    report = {"schema": "pilotsuite-managed-scene-offline-preview-v1", "status": "hold", "records": [],
              "execution_allowed": False, "adoption_allowed": False, "native_retire_ready": False,
              "rollback": {"automatic": False, "retain_original_backup_and_all_opaque_artifacts": True,
                           "restore_requires_separate_confirmed_plan": True},
              "opaque_archives_preserve": [], "backup_identity": None}
    try:
        _need(type(opaque_archives) in (tuple, list) and len(opaque_archives) <= 512, "archive_inventory_invalid")
        archive_seen = set()
        for row in opaque_archives:
            _need(type(row) is dict and set(row) == {"name", "sha256", "bytes"} and _text(row["name"], 256)
                  and not row["name"].startswith(("/", "\\")) and all(x not in ("", ".", "..") for x in row["name"].split("/"))
                  and "\\" not in row["name"] and row["name"] not in archive_seen and _token(row["sha256"], _DIGEST)
                  and type(row["bytes"]) is int and row["bytes"] >= 0, "archive_inventory_invalid")
            archive_seen.add(row["name"])
            report["opaque_archives_preserve"].append(dict(row))
        report["backup_identity"] = _digest(database, database_sha256, _DB_LIMIT)
        report["rollback"]["original_backup_sha256"] = database_sha256
        _need(coherent_backup is True, "coherent_backup_not_attested")
        version, rows = _read_database(database)
        old = _snapshot(backup_registry, backup_registry_sha256, current=False, backup_digest=database_sha256)
        current = _snapshot(current_registry, current_registry_sha256, current=True, backup_digest=database_sha256)
        report["rollback"]["backup_registry_sha256"] = backup_registry_sha256
        report["current_registry_sha256"] = current_registry_sha256
        report["database_version"] = version
        report["reference_scope_limitations"] = {"backup": _reference_limitations(old), "current": _reference_limitations(current),
                                                  "all_external_consumers_unverified": True}
        for row in rows:
            try:
                result = _review(_record(row), old, current)
            except _PreviewHold as exc:
                uid = row[0] if _token(row[0], _UID) else None
                result = {"uid": uid, "status": "hold",
                          "reason": str(exc), "stock_scene_proposal": None, "execution_allowed": False,
                          "adoption_allowed": False}
                matches = [scene for scene in old["entities"].values() if scene["entity_id"].startswith("scene.")
                           and scene["platform"] == _LEGACY and scene["unique_id"] == uid
                           and scene["config_entry_id"] == old["legacy"]["id"]]
                if uid and len(matches) == 1:
                    names = [matches[0]["entity_id"]]
                    exact = current["by_id"].get(matches[0]["id"])
                    if _identity(matches[0], exact):
                        names.append(exact["entity_id"])
                    result["unresolved_references"] = _reference_review(old, current, names, uid)
                else:
                    result["unresolved_references"] = {"complete": False, "reason": "source_scene_identity_unproven"}
            report["records"].append(result)
        report["status"] = "preview_only" if rows else "empty_in_this_backup_only"
    except _PreviewHold as exc:
        report["reason"] = str(exc)
    return report
