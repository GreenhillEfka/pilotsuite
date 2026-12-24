"""Read-only comparison of exactly two explicitly selected sensor reports.

This is not an HA adapter or permission check. A future trusted caller must
resolve both current registry records, actual registered effective physical
areas, exact current States and read scope in the same authenticated request;
none of those facts may come from a client override or a guessed zone label.
The separately confirmed location proof, if used, must bind both exact
registry identities to an explicit same-location decision. No caller is
registered here and no collection, score, diagnosis, or action is performed.
"""
from collections.abc import Mapping, Set
from dataclasses import dataclass
from datetime import datetime
from math import isfinite
import re

from .zone_activity_evidence import project_sensor_report_times


_SENSOR_ID = re.compile(r"sensor\.[a-z0-9_]{1,128}\Z")
_NUMBER = re.compile(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\Z", re.ASCII)
# Closed subset of the existing workspace class/unit admission contract.
# Coverage percent is not relative humidity; power/energy are not comparable.
_UNITS = {"temperature": frozenset(("°C", "°F")), "humidity": frozenset(("%",)),
          "illuminance": frozenset(("lx", "lux"))}


def _identity_text(value):
    return isinstance(value, str) and 0 < len(value) <= 256 and value == value.strip() and value.isprintable()


@dataclass(frozen=True)
class SensorIdentity:
    entity: str
    registry_id: str
    platform: str
    unique_id: str

    def valid(self):
        return (isinstance(self.entity, str) and _SENSOR_ID.fullmatch(self.entity) is not None
                and all(_identity_text(value) for value in (self.registry_id, self.platform, self.unique_id)))


@dataclass(frozen=True)
class SensorRegistryFact:
    identity: SensorIdentity
    # None means the trusted caller explicitly cannot confirm an effective area.
    effective_area_id: str | None
    device_class: str
    unit: str
    disabled: bool
    hidden: bool


@dataclass(frozen=True)
class SameLocationConfirmation:
    """An explicit trusted same-location confirmation for these exact identities."""
    reference: SensorIdentity
    peer: SensorIdentity


def _registry_fact(identity, registry):
    fact = registry.get(identity.entity)
    if (type(fact) is not SensorRegistryFact or fact.identity != identity
            or fact.disabled is not False or fact.hidden is not False
            or fact.effective_area_id is not None and not _identity_text(fact.effective_area_id)
            or not isinstance(fact.device_class, str) or fact.device_class not in _UNITS
            or not isinstance(fact.unit, str) or fact.unit not in _UNITS[fact.device_class]):
        return None
    return fact


def _reported_reading(identity, fact, state, scope, evaluated_at):
    times = project_sensor_report_times(identity.entity, state, scope, evaluated_at=evaluated_at)
    if not times or times["state_status"] != "reported" or not times["last_reported"]:
        return None
    # The existing time projection checks exact serialized entity identity,
    # assumed/restored states, syntax, timezone and contradictory timestamps.
    # Only its last_reported field is used; there is never a fallback to an
    # update/change or inference of a physical measurement from a state report.
    try:
        stamp = datetime.fromisoformat(times["last_reported"])
        age = (evaluated_at - stamp).total_seconds()
        attrs = state["attributes"]
        unit = attrs.get("unit_of_measurement")
        raw = state["state"]
        if (not 0 <= age <= 300 or attrs.get("device_class") != fact.device_class
                or not isinstance(unit, str) or unit not in _UNITS[fact.device_class]
                or len(raw) > 96 or not _NUMBER.fullmatch(raw)):
            return None
        value = float(raw)
        if (not isfinite(value) or fact.device_class == "illuminance" and value < 0
                or fact.device_class == "humidity" and not 0 <= value <= 100):
            return None
        return stamp, value, unit
    except (TypeError, ValueError, OverflowError, KeyError):
        return None


def project_sensor_comparison(*, selected_reference, selected_peer, current_registry,
                              current_states, readable_entities, evaluated_at,
                              same_location_confirmation=None):
    """Compare only two current, readable, exactly bound HA State reports.

    Return None on missing/contradictory evidence: no substitute sensor,
    default reference, tolerance, diagnosis, or averaging. Selection is an
    exact registry identity captured by an authorized caller, not an entity
    name guessed from arbitrary state data. The location check permits no
    permission bypass: even explicit confirmation cannot override a known
    conflict between the two effective physical areas.
    """
    if (type(selected_reference) is not SensorIdentity or type(selected_peer) is not SensorIdentity
            or not selected_reference.valid() or not selected_peer.valid()
            or selected_reference.entity == selected_peer.entity
            or selected_reference.registry_id == selected_peer.registry_id
            or (selected_reference.platform, selected_reference.unique_id)
                == (selected_peer.platform, selected_peer.unique_id)
            or not isinstance(current_registry, Mapping) or not isinstance(current_states, Mapping)
            or not isinstance(readable_entities, Set)
            or selected_reference.entity not in readable_entities or selected_peer.entity not in readable_entities):
        return None
    ref = _registry_fact(selected_reference, current_registry)
    peer = _registry_fact(selected_peer, current_registry)
    if ref is None or peer is None or ref.device_class != peer.device_class:
        return None
    if ref.effective_area_id is not None and peer.effective_area_id is not None:
        if ref.effective_area_id != peer.effective_area_id:
            return None
        location_basis = "same_effective_registered_area"
    elif (type(same_location_confirmation) is SameLocationConfirmation
          and same_location_confirmation.reference == selected_reference
          and same_location_confirmation.peer == selected_peer):
        location_basis = "explicit_same_location_confirmation"
    else:
        return None
    first = _reported_reading(selected_reference, ref, current_states.get(selected_reference.entity),
                              readable_entities, evaluated_at)
    second = _reported_reading(selected_peer, peer, current_states.get(selected_peer.entity),
                               readable_entities, evaluated_at)
    if first is None or second is None:
        return None
    t_ref, ref_value, ref_unit = first
    t_peer, peer_value, peer_unit = second
    skew = abs((t_ref - t_peer).total_seconds())
    if skew > 60:
        return None
    # Difference is a signed numeric comparison in the selected reference's
    # unit. Do not compare Fahrenheit directly with Celsius or rename the
    # peer's original reported unit. lx/lux are equivalent unit spellings.
    comparable_peer = peer_value
    if ref_unit == "°C" and peer_unit == "°F":
        comparable_peer = (peer_value - 32) * (5 / 9)
    elif ref_unit == "°F" and peer_unit == "°C":
        comparable_peer = peer_value * (9 / 5) + 32
    difference = comparable_peer - ref_value
    if not isfinite(comparable_peer) or not isfinite(difference):
        return None
    return {
        "schema": "pilotsuite/sensor-comparison/1",
        "basis": "ha_state_machine_reports_only",
        "location_basis": location_basis,
        "kind": ref.device_class,
        "reference": {"entity": selected_reference.entity, "value": ref_value, "unit": ref_unit,
                      "last_reported": t_ref.isoformat()},
        "peer": {"entity": selected_peer.entity, "value": peer_value, "unit": peer_unit,
                 "last_reported": t_peer.isoformat()},
        "comparison_unit": ref_unit,
        "difference_peer_minus_reference": difference,
        "report_skew_seconds": skew,
    }
