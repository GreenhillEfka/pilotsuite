"""Measured dimensions on already authorized original HA devices.

No power attribution to individual actuators, direction or energy savings;
no totals (a shared device could appear in more than one zone), freshness,
registry/state lookups or additional reads.
"""
from collections import Counter
from math import isfinite
import re

_SENSOR = re.compile(r"sensor\.[a-z0-9_]{1,128}\Z")
_DEVICE = re.compile(r"[0-9a-f]{32}\Z")
_NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\Z")
_UNITS = {"power": ("W", "kW"), "energy": ("Wh", "kWh")}


def project_device_energy_observation(sensors, device_scope):
    """Retain solely singleton readings paired to one exact existing device.

    An observed W/kW dimension does not identify import/export/consumption;
    an observed Wh/kWh dimension is not a time-window delta. Cumulative
    semantics require both HA-declared energy and total/total_increasing;
    no semantics are reconstructed from unit or device name alone. Missing or
    ambiguous rows remain unknown. Signed negative power requires explicit
    HA power/measurement metadata; its direction is not established. Negative
    cumulative energy or unit-only power remains unknown. Registry-known
    candidate dimensions remain counted when no current state/unit is reported;
    conflicting metadata never promotes a singleton. HA state_class
    attests state semantics, not physical measurement versus estimation.
    """
    result = {"basis": "workspace_sensor_device_scope_only", "devices": []}
    if type(sensors) is not dict or sensors.get("truncated") is not False or type(device_scope) is not dict:
        return result
    readings, devices = sensors.get("items"), device_scope.get("devices")
    if type(readings) is not list or len(readings) > 512 or type(devices) is not list or len(devices) > 1024:
        return result
    if any(type(row) is not dict or type(row.get("entity")) is not str for row in readings):
        return result
    if any(type(row) is not dict or type(row.get("id")) is not str or _DEVICE.fullmatch(row["id"]) is None
           or type(row.get("entities")) is not list or len(row["entities"]) > 1024
           or any(type(entity) is not str for entity in row["entities"]) for row in devices):
        return result
    device_counts = Counter(row["id"] for row in devices)
    membership = Counter(entity for row in devices for entity in row["entities"])
    reading_counts = Counter(row["entity"] for row in readings)
    by_entity = {}
    for row in readings:
        by_entity.setdefault(row["entity"], []).append(row)
    for device in sorted(devices, key=lambda row: row["id"]):
        if device_counts[device["id"]] != 1:
            continue
        candidates = {"power": [], "energy": []}
        for entity in sorted(set(device["entities"])):
            if _SENSOR.fullmatch(entity) is None:
                continue
            matching = by_entity.get(entity, ())
            if matching:
                for kind, allowed in _UNITS.items():
                    # Preserve duplicate readings as ambiguity, even if the
                    # last duplicate has an invalid or conflicting unit.
                    if any(item.get("unit") in allowed or
                           item.get("device_class")==kind and any(item.get("unit") in units for units in _UNITS.values())
                           or type(item.get("energy_candidate_dimensions")) is list
                           and (kind in item["energy_candidate_dimensions"]
                                or bool(item["energy_candidate_dimensions"]) and item.get("device_class")==kind)
                           for item in matching):
                        candidates[kind].append(matching[0])
        if not any(candidates.values()):
            continue
        item = {"device_id": device["id"]}
        for kind, rows in candidates.items():
            item[kind] = {"status": "unknown"}
            if len(rows) != 1:
                continue
            row = rows[0]
            entity, unit, state = row["entity"], row.get("unit"), row.get("state")
            metadata=row.get("energy_candidate_dimensions")
            if (membership[entity] != 1 or reading_counts[entity] != 1 or unit not in _UNITS[kind]
                    or row.get("energy_candidate_conflict") is True
                    or metadata is not None and metadata != [kind]
                    or row.get("device_class") in ("power","energy") and row["device_class"]!=kind
                    or type(state) is not str or len(state) > 96 or _NUMBER.fullmatch(state) is None):
                continue
            try:
                value = float(state)
            except (TypeError, ValueError, OverflowError):
                continue
            declared_power=(kind=="power" and row.get("device_class")=="power"
                            and row.get("state_class")=="measurement")
            if isfinite(value) and (value >= 0 or declared_power):
                if kind=="energy":
                    semantics=("cumulative_energy" if row.get("device_class")=="energy"
                               and row.get("state_class") in ("total","total_increasing")
                               else "energy_amount_cumulative_unknown")
                else:
                    semantics=("power_measurement" if row.get("device_class")=="power"
                               and row.get("state_class")=="measurement"
                               else "power_dimension_semantics_unknown")
                item[kind] = {"status": "observed", "entity": entity, "value": value,
                              "unit": unit, "semantics": semantics}
        result["devices"].append(item)
    return result
