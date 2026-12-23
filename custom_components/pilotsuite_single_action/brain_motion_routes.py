"""Read-only motion sequences. Neither person identity nor traversal is inferred."""
from collections import Counter
from dataclasses import dataclass
from itertools import groupby
from math import isfinite


@dataclass(frozen=True, order=True)
class Place:
    zone: str
    room: str = ""


@dataclass(frozen=True)
class Motion:
    """Epoch seconds and a normalized recorder state change or coverage break."""

    at: float
    sensor: str
    before: str
    after: str


def motion_routes(events, assignments, confirmed, *, max_gap=45.0):
    """Count adjacent, unambiguous off→on sensor observations.

    assignments maps readable motion entity IDs to precisely one Place.
    confirmed contains undirected Place pairs, not inferred from observations.
    A break in required input coverage or a simultaneous multi-sensor bucket
    clears continuity. No event times or person identifiers leave this module.
    """
    if not isfinite(max_gap) or max_gap <= 0:
        raise ValueError("max_gap must be positive and finite")
    links = {
        tuple(sorted((a, b)))
        for a, b in confirmed
        if a != b and a in assignments.values() and b in assignments.values()
    }
    selected = sorted(
        {e for e in events if e.sensor in assignments and isfinite(e.at)},
        key=lambda e: e.at,
    )
    pairs, sensors = Counter(), Counter()
    prior = None
    for at, batch in groupby(selected, key=lambda e: e.at):
        rows = list(batch)
        starts = {e.sensor for e in rows if e.before == "off" and e.after == "on"}
        broken = any({e.before, e.after} - {"on", "off"} for e in rows)
        if broken or len(starts) > 1:
            prior = None
            continue
        if not starts:
            continue
        (sensor,) = starts
        if prior is not None:
            was_at, old = prior
            if old != sensor and 0 < at - was_at <= max_gap:
                a, b = assignments[old], assignments[sensor]
                sensors[old, sensor] += 1
                if a != b:
                    pairs[a, b] += 1
        prior = at, sensor

    def endpoint(p):
        return {"zone": p.zone, "room": p.room}

    edges = links | {tuple(sorted(pair)) for pair in pairs}
    zone_counts = Counter()
    for (a, b), count in pairs.items():
        if a.zone != b.zone:
            zone_counts[a.zone, b.zone] += count
    zone_links = {
        tuple(sorted((a.zone, b.zone))) for a, b in links if a.zone != b.zone
    }
    zone_edges = zone_links | {tuple(sorted(pair)) for pair in zone_counts}
    return {
        "schema": "pilotsuite-motion-routes/1",
        "max_gap_seconds": max_gap,
        "places": [
            {
                "a": endpoint(a), "b": endpoint(b),
                "confirmed": (a, b) in links,
                "a_to_b": pairs[a, b], "b_to_a": pairs[b, a],
            }
            for a, b in sorted(edges)
        ],
        "zones": [
            {
                "a": a, "b": b, "confirmed": (a, b) in zone_links,
                "a_to_b": zone_counts[a, b], "b_to_a": zone_counts[b, a],
            }
            for a, b in sorted(zone_edges)
        ],
        "sensor_sequences": [
            {"from": a, "to": b, "count": n}
            for (a, b), n in sorted(sensors.items())
        ],
    }

def recorded_motion_routes(history, assignments, start, end, topology=None):
    """Adapt full Recorder State rows, with independent coverage metadata."""
    rows = []
    observed = set()
    for sensor in assignments:
        for row in history.get(sensor, ()):
            if len(rows) >= 25_000:
                raise ValueError("Recorder result exceeded motion route limit")
            at = row.last_changed.timestamp()
            # Recorder's start snapshot can carry the actual prior change
            # time. It contributes a baseline, never a new arrival.
            if not isfinite(at) or at >= end:
                continue
            observed.add(sensor)
            attrs = row.attributes or {}
            state = "unknown" if attrs.get("restored") or attrs.get("assumed_state") else row.state
            rows.append((max(at, start), sensor, state if state in ("on", "off") else "unknown"))
    states = {}
    events = []
    usable = set()
    # Missing series don't certify empty rooms. Separately report coverage;
    # if any recorded input is currently unknown, no cross-sensor transition
    # crosses that interval (including its recovery event).
    for at, batch in groupby(sorted(set(rows)), key=lambda row: row[0]):
        update = {}
        for _, name, value in batch:
            if name in update and update[name] != value:
                update[name] = "unknown"
            else:
                update[name] = value
        usable.update(name for name, value in update.items() if value in ("on", "off"))
        reliable_before = all(states.get(k) in ("on", "off") for k in observed)
        reliable_after = all(update.get(k, states.get(k)) in ("on", "off") for k in observed)
        if at > start:
            if reliable_before and reliable_after:
                events.extend(Motion(at, k, states.get(k, "unknown"), v) for k, v in update.items())
            elif update:
                events.append(Motion(at, min(update), "unknown", "unknown"))
        states.update(update)
    report = motion_routes(events, assignments, topology.links if topology else ())
    zone_coverage = {}
    for sensor, place in assignments.items():
        row = zone_coverage.setdefault(place.zone, {"anchor": place.zone, "assigned": 0, "recorded": 0, "usable": 0})
        row["assigned"] += 1
        row["recorded"] += sensor in observed
        row["usable"] += sensor in usable
    report.update(recorded_inputs=len(observed), assigned_inputs=len(assignments),
                  zone_coverage=[zone_coverage[key] for key in sorted(zone_coverage)],
                  topology_configured=bool(topology and topology.links),
                  topology_status=topology.status if topology else "missing",
                  topology_revision=topology.revision if topology else None,
                  window_start=start,window_end=end,
                  window_hours=round((end-start)/3600, 1))
    return report
