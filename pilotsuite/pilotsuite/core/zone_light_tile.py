"""Pure projection for a read-only zone light tile; no discovery or actions.

The caller supplies current, directly admitted evidence for one zone. Source
keys are opaque stable registry identities, not labels or entity IDs. Do not
reuse an old snapshot or pass an unverified candidate as a role binding.
"""

from collections import Counter, defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from math import isfinite

_METRICS = {
    'illumination_actual': ('%', ('sensor',)),
    'illumination_target': ('%', ('input_number', 'number')),
    'illuminance': ('lx', ('sensor',)),
    'dimmer_level': ('%', ('light',)),
}


@dataclass(frozen=True)
class MetricBinding:
    role: str
    zone: str
    source: str


@dataclass(frozen=True)
class MetricReading:
    zone: str
    source: str
    domain: str
    unit: str | None
    state: str | int | float | None


@dataclass(frozen=True)
class LightNode:
    """One verified light or group; aliases must share one canonical key."""

    key: str
    kind: str
    state: str | None = None
    members: Sequence[str] | None = None


@dataclass(frozen=True)
class LightInventory:
    """Zone-admitted graph; complete certifies coverage of the chosen scope.

    Supply only nodes reachable from roots, not the wider entity catalog.
    """

    zone: str
    roots: Sequence[str]
    nodes: Sequence[LightNode]
    complete: bool = False


def _metrics(zone, bindings, readings):
    by_role = defaultdict(list)
    source_uses = Counter()
    by_source = defaultdict(list)
    for binding in bindings:
        if binding.zone == zone and binding.role in _METRICS:
            by_role[binding.role].append(binding.source)
            source_uses[binding.source] += 1
    for reading in readings:
        if reading.zone == zone:
            by_source[reading.source].append(reading)
    result = {}
    for role, (unit, domains) in _METRICS.items():
        status, value = 'unproven', None
        sources = by_role[role]
        if len(sources) == 1 and sources[0] and source_uses[sources[0]] == 1:
            samples = by_source[sources[0]]
            if len(samples) == 1 and samples[0].domain in domains and samples[0].unit == unit:
                status, value = _value(samples[0].state, unit)
        result[role] = {'status': status, 'unit': unit, 'value': value}
    return result


def _value(state, unit):
    if state == 'unknown':
        return 'unknown', None
    if state == 'unavailable':
        return 'unavailable', None
    if type(state) not in (str, int, float):
        return 'unproven', None
    # Compare as Decimal before conversion so rounding cannot turn an invalid
    # negative or out-of-range percentage into a valid zero or 100.
    try:
        number = Decimal(str(state))
        if not number.is_finite() or number < 0 or (unit == '%' and number > 100):
            return 'unproven', None
        value = float(number)
    except (InvalidOperation, ValueError, OverflowError):
        return 'unproven', None
    if not isfinite(value) or (value == 0 and number != 0):
        return 'unproven', None
    return 'current', value or 0


def _light_count(zone, inventory):
    unproven = dict(status='unproven', on=None, off=None, unknown=None, unavailable=None)
    if inventory is None or inventory.zone != zone or inventory.complete is not True:
        return unproven
    nodes = {node.key: node for node in inventory.nodes}
    if len(nodes) != len(inventory.nodes) or '' in nodes:
        return unproven

    counts = dict.fromkeys(('on', 'off', 'unknown', 'unavailable'), 0)
    active, visited = set(), set()
    stack = [(key, False) for key in reversed(inventory.roots)]
    while stack:
        key, exiting = stack.pop()
        if exiting:
            active.remove(key)
            continue
        if key in active or key not in nodes:
            return unproven
        if key in visited:
            continue
        visited.add(key)
        node = nodes[key]
        if node.kind == 'group' and node.members:
            active.add(key)
            stack.append((key, True))
            stack.extend((member, False) for member in reversed(node.members))
        elif node.kind == 'light' and node.members is None:
            state = node.state
            if state is None or state not in counts:
                return unproven
            counts[state] += 1
        else:
            return unproven

    if len(visited) != len(nodes):
        return unproven
    if counts['unknown'] or counts['unavailable']:
        # A known topology can tell us what is offline, but not how many are on.
        return dict(status='incomplete', **{**counts, 'on': None, 'off': None})
    return dict(status='current', **counts)


def project_light_tile(
    zone: str, *, bindings: Sequence[MetricBinding] = (), readings: Sequence[MetricReading] = (),
    inventory: LightInventory | None = None,
) -> dict:
    """Return JSON-ready metrics and count without exposing source identities.

    Bindings are explicit and role-exclusive. Readings are current observations
    in the declared unit; no raw brightness or conversions between metrics.
    Inventory is optional and its completeness is independent of the metrics.
    Pass no inventory after a failed, partial or stale fetch. Never promote
    catalog rows or a group's aggregate state to proof of an individual light.
    Missing or invalid leaf states leave the count unproven; only explicitly
    observed 'unknown' and 'unavailable' states contribute to those buckets.
    """
    return {'metrics': _metrics(zone, bindings, readings),
            'light_count': _light_count(zone, inventory)}
