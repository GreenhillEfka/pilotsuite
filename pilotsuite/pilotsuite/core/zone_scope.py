"""Transport-free registry membership shared by runtime and offline preview."""
from __future__ import annotations

from typing import Any


def entity_area_id(registry: dict[str, Any], devices: dict[str, dict[str, Any]]) -> str | None:
    direct = registry.get("area_id")
    if isinstance(direct, str) and direct:
        return direct
    device_id = registry.get("device_id")
    device = devices.get(device_id, {}) if device_id else {}
    inherited = device.get("area_id")
    return inherited if isinstance(inherited, str) and inherited else None


def scope_membership(entity_id, registry, devices, areas, extras):
    """Exclude disabled rows; otherwise use effective area or explicit extra ID."""
    if registry.get("disabled_by") is not None:
        return False, None
    area_id = entity_area_id(registry, devices)
    return area_id in areas or entity_id in extras, area_id