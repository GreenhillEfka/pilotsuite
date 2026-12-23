"""Deterministic projection of already authorized workspace reference readings.

Presentation contract. No HA imports, registry lookups, history, time,
freshness or authority inference. Coverage is a separate observed percent, not
confidence, target brightness, a qualification score or an actuator decision.
"""
from math import isfinite
import re

_SENSOR = re.compile(r"sensor\.[a-z0-9_]{1,128}\Z")
_MAX_REFERENCE_ROWS = 16


def project_light_observation(readings):
    """Use at most one exact valid reference row per kind; never pick a duplicate.

    This is only the supplied workspace reference projection, not a sensor
    inventory. Missing rows may mean no valid singleton reference was provided.
    Returning an observed value does not establish recency or sensor health.
    """
    unknown = {"status": "unknown"}
    result = {"basis": "workspace_reference_readings_only",
              "illuminance": dict(unknown), "coverage": dict(unknown)}
    if type(readings) is not list or len(readings) > _MAX_REFERENCE_ROWS:
        return result
    values = {kind: [row for row in readings if type(row) is dict and row.get("kind") == kind]
              for kind in ("illuminance", "coverage")}
    for kind, allowed_units in (("illuminance", ("lx", "lux")), ("coverage", ("%",))):
        rows = values[kind]
        if len(rows) != 1:
            continue
        row = rows[0]
        entity, value, unit = row.get("entity"), row.get("value"), row.get("unit")
        if (type(entity) is not str or _SENSOR.fullmatch(entity) is None
                or type(unit) is not str or unit not in allowed_units
                or type(value) not in (int, float)):
            continue
        try:
            if not isfinite(value) or value < 0 or kind == "coverage" and value > 100:
                continue
        except OverflowError:
            continue
        result[kind] = {"status": "observed", "entity": entity, "value": value, "unit": unit}
    # One physical canonical sensor cannot simultaneously be both a lux
    # reference and a percent reference in this point-in-time input contract.
    identities = {kind: {row["entity"] for row in rows if type(row.get("entity")) is str}
                  for kind, rows in values.items()}
    if identities["illuminance"] & identities["coverage"]:
        result["illuminance"] = dict(unknown)
        result["coverage"] = dict(unknown)
    return result
