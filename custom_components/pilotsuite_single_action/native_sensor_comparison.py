"""Bind an explicit sensor pair to a revalidated native workspace snapshot.

No network/Recorder/State lookup. The native workspace supplies the exact
registry rows and States it already read, after authenticated refresh. Only
server-side read permission, current registry lookup, and effective registered
area are consulted. HMAC key is ephemeral per loaded adapter, never exported.
"""
from collections import Counter, OrderedDict
from collections.abc import Mapping
from datetime import datetime, timezone
from hashlib import sha256
from hmac import compare_digest, new
from secrets import token_hex
import json
import re

from .sensor_comparison import SensorIdentity, SensorRegistryFact, project_sensor_comparison
from .zone_activity_evidence import project_sensor_report_times

_TOKEN = re.compile(r"[0-9a-f]{64}\Z")
_REGISTRY_ID = re.compile(r"[0-9a-f]{32}\Z")
_UNITS = {"temperature": {"°C", "°F"}, "humidity": {"%"}, "illuminance": {"lx", "lux"}}


def _identity(row):
    if row is None:
        return None
    registry_id = getattr(row, "id", None)
    if not isinstance(registry_id, str) or not _REGISTRY_ID.fullmatch(registry_id):
        return None
    return SensorIdentity(getattr(row, "entity_id", None), registry_id,
                          getattr(row, "platform", None), getattr(row, "unique_id", None))


def _area(row, device_lookup, area_lookup):
    device_id = getattr(row, "device_id", None)
    device = device_lookup(device_id) if device_id else None
    if device_id and (device is None or getattr(device, "id", None) != device_id or getattr(device, "disabled_by", None)):
        return None
    area_id = getattr(row, "area_id", None) or getattr(device, "area_id", None)
    if not isinstance(area_id, str) or not area_id:
        return None
    area = area_lookup(area_id)
    return area_id if area is not None and getattr(area, "id", None) == area_id else None


def _token(key, actor, session, anchor, anchor_identity, labels, fact, live_unit):
    identity = fact.identity
    content = json.dumps(("sensor-comparison/1", actor, session, anchor, anchor_identity, labels,
                          identity.entity, identity.registry_id, identity.platform, identity.unique_id,
                          fact.effective_area_id, fact.device_class, fact.unit, live_unit), separators=(",", ":"), ensure_ascii=True)
    return new(key, content.encode(), sha256).hexdigest()


def _lease_proof(key, nonce, base_proof, witness):
    content = json.dumps(("sensor-comparison-choices-witness/1", nonce, base_proof,
                          witness["entity"], witness["last_changed"], witness["last_updated"]),
                         separators=(",", ":"), ensure_ascii=True)
    return new(key, content.encode(), sha256).hexdigest()


def _serialize(state):
    # Only current State fields the pure report projection actually needs.
    # Never use as_dict() wholesale for this comparison or forward attributes.
    if state is None:
        return None
    try:
        attrs = state.attributes
        if not isinstance(attrs, Mapping):
            return None
        allowed = {key: attrs[key] for key in ("device_class", "unit_of_measurement", "restored", "assumed_state") if key in attrs}
        return {"entity_id": state.entity_id, "state": state.state, "attributes": allowed,
                **{name: value.isoformat() for name in ("last_changed", "last_updated", "last_reported")
                   if (value := getattr(state, name, None)) is not None}}
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None



def _state_change_witness(entity, payload, scope, evaluated_at):
    times = project_sensor_report_times(entity, payload, scope, evaluated_at=evaluated_at)
    if (not times or times["state_status"] != "reported" or times["time_status"] != "observed"):
        return None
    try:
        changed, updated, reported = (datetime.fromisoformat(times[key]) for key in
                                      ("last_changed", "last_updated", "last_reported"))
        if not changed <= updated <= reported <= evaluated_at:
            return None
        return {"entity": entity,
                "last_changed": changed.astimezone(timezone.utc).isoformat(timespec="microseconds"),
                "last_updated": updated.astimezone(timezone.utc).isoformat(timespec="microseconds")}
    except (ValueError, TypeError, OverflowError):
        return None


def _change_witness(result, ref, peer, evaluated_at):
    """State-change stream correlation only, not a physical freshness claim."""
    scope = {ref[0].identity.entity, peer[0].identity.entity}
    proof = {"schema": "pilotsuite/sensor-comparison-witness/1",
             "basis": "ha_state_machine_change_timestamps_only"}
    for role, item in (("reference", ref), ("peer", peer)):
        entity = item[0].identity.entity
        witness = _state_change_witness(entity, item[1], scope, evaluated_at)
        # Report projection used the identical captured payload and scope.
        if (witness is None or result[role]["entity"] != entity
                or result[role]["last_reported"] != datetime.fromisoformat(item[1]["last_reported"]).isoformat()):
            return None
        proof[role] = witness
    return proof


class SensorComparisonLeases:
    """Bounded, process-local one-use choices witnesses; no HA subscriptions."""
    MAX_LEASES = 8
    MAX_ITEMS = 128
    TTL = 60

    def __init__(self, loop):
        self._loop = loop
        self._leases = OrderedDict()
        self._timer = None

    def _arm(self):
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None
        if self._leases:
            self._timer = self._loop.call_at(min(row[0] for row in self._leases.values()), self._expire)

    def _expire(self):
        # The scheduled callback also releases the final references when no
        # further requests arrive. Monotonic time is independent of HA wall time.
        now = self._loop.time()
        for token, row in tuple(self._leases.items()):
            if row[0] <= now:
                self._leases.pop(token, None)
        self._arm()

    @staticmethod
    def _same_scope(previous, current):
        # ActiveConnection is not weak-referenceable in pinned stock Core.
        # Strong references are retained for at most the bounded lease TTL.
        return previous[0] is current[0] and previous[1:] == current[1:]

    def issue(self, scope, entries):
        self._expire()
        for token, row in tuple(self._leases.items()):
            if self._same_scope(row[1], scope):
                self._leases.pop(token)
        if not entries or len(entries) > self.MAX_ITEMS:
            self._arm()
            return None
        while len(self._leases) >= self.MAX_LEASES:
            self._leases.popitem(last=False)
        token = token_hex(32)
        # Refuse even a hypothetical random collision, rather than replacing
        # a lease for a different connection/actor.
        if token in self._leases:
            self._arm()
            return None
        self._leases[token] = (self._loop.time() + self.TTL, scope, entries)
        self._arm()
        return token

    def take(self, scope, token):
        self._expire()
        if not isinstance(token, str) or not _TOKEN.fullmatch(token):
            return None
        row = self._leases.get(token)
        if row is None or not self._same_scope(row[1], scope):
            return None
        self._leases.pop(token)
        self._arm()
        return row[2]

def workspace_sensor_comparison(*, key, actor, session, anchor, listing, sources, lookup,
                                device_lookup, area_lookup, can_read, evaluated_at, selected=None, witness_out=None, lease_cache=None, connection=None,
                                choices_witness=False, lease_token=None):
    """Choices or one pair result. None is uniformly unavailable, no fallback.

    ``sources`` is the optional final workspace collector, not client data.
    ``selected`` carries only two entity IDs and their HMAC choice proofs.
    A proof cannot enable read scope or replace exact registry/current State.
    Registered area equality is required; no unimplemented co-location override.
    The optional trusted output collector receives only a complete pair witness
    for the same report. It never changes pair admission or the report schema.
    """
    if witness_out is not None:
        witness_out.clear()
    lease_scope = (connection, actor, session, anchor)
    leased = None
    if choices_witness or lease_token is not None:
        if (lease_cache is None or connection is None or witness_out is None
                or choices_witness and (selected is not None or lease_token is not None)
                or not choices_witness and (selected is None or lease_token is None)):
            return None
        if lease_token is not None:
            leased = lease_cache.take(lease_scope, lease_token)
            if leased is None:
                return None
    if (type(key) is not bytes or len(key) < 32 or not all(isinstance(value, str) and value for value in (actor, session, anchor))
            or not isinstance(listing, Mapping) or not isinstance(sources, Mapping) or not can_read(anchor)):
        return None
    anchor_row = lookup(anchor)
    anchor_id = getattr(anchor_row, "id", None)
    if (not isinstance(anchor_id, str) or not _REGISTRY_ID.fullmatch(anchor_id)
            or getattr(anchor_row, "entity_id", None) != anchor or getattr(anchor_row, "domain", None) != "binary_sensor"
            or getattr(anchor_row, "disabled", True) or getattr(anchor_row, "hidden_by", True)
            or "habitus_zone" not in getattr(anchor_row, "labels", ()) or not getattr(anchor_row, "unique_id", None)
            or listing.get("visual_id") != "registry:" + anchor_id
            or _area(anchor_row, device_lookup, area_lookup) is None):
        return None
    anchor_identity=(anchor_id, getattr(anchor_row,"unique_id",None), getattr(anchor_row,"platform",None), _area(anchor_row, device_lookup, area_lookup))
    if not all(isinstance(value,str) and value for value in anchor_identity):
        return None
    sensors, membership = listing.get("sensors"), listing.get("label_membership")
    if (not isinstance(sensors, Mapping) or sensors.get("truncated") is not False
            or not isinstance(membership, Mapping) or membership.get("truncated") is not False):
        return None
    rows, members = sensors.get("items"), membership.get("items")
    captured = sources.get("rows")
    ids, entities = sources.get("ids"), sources.get("entities")
    if (type(rows) is not list or type(members) is not list or type(captured) is not list
            or not isinstance(ids, Mapping) or not isinstance(entities, Mapping)
            or any(len(value) > 512 for value in (rows, members, captured))):
        return None
    if any(not isinstance(row, Mapping) or not isinstance(row.get("entity"), str) for row in rows + members):
        return None
    roster_counts = Counter(row["entity"] for row in rows)
    member_counts = Counter(row["entity"] for row in members)
    roster = {row["entity"]: row for row in rows}
    member_by_id = {row["entity"]: row for row in members}
    candidates = {}
    duplicates = set()
    for row, state in captured:
        entity = getattr(row, "entity_id", None)
        if (not isinstance(entity, str) or entity not in roster or member_counts[entity] != 1 or roster_counts[entity] != 1
                or not can_read(entity)):
            continue
        # All captured rows were already admitted by the same workspace scan.
        # Never use data from an unauthorized or duplicate row even for choices.
        identity = _identity(row)
        if (identity is None or not identity.valid() or ids.get(identity.registry_id) != 1 or entities.get(entity) != 1
                or lookup(entity) is not row or getattr(row, "disabled", True) or getattr(row, "hidden_by", True)):
            continue
        member = member_by_id[entity]
        tags = member.get("label_ids")
        if (member.get("relation") not in ("assignment", "shared_assignment") or type(tags) is not list
                or len(tags) != 1 or not isinstance(tags[0], str) or tags[0] not in row.labels):
            continue
        area = _area(row, device_lookup, area_lookup)
        kind = getattr(row, "device_class", None) or getattr(row, "original_device_class", None)
        unit = getattr(row, "unit_of_measurement", None)
        payload = _serialize(state)
        attrs = payload["attributes"] if payload else {}
        live_unit = attrs.get("unit_of_measurement")
        if (area is None or not isinstance(kind, str) or kind not in _UNITS or not isinstance(unit, str)
                or unit not in _UNITS[kind] or payload is None or payload["entity_id"] != entity
                or attrs.get("device_class") != kind or not isinstance(live_unit, str) or live_unit not in _UNITS[kind]
                or roster[entity].get("unit") != live_unit):
            continue
        fact = SensorRegistryFact(identity, area, kind, unit, False, False)
        proof = _token(key, actor, session, anchor, anchor_identity, tags, fact, live_unit)
        if entity in candidates:
            duplicates.add(entity)
        candidates[entity] = (fact, payload, proof, state)
    for entity in duplicates:
        candidates.pop(entity, None)
    if selected is None:
        groups = Counter((item[0].device_class, item[0].effective_area_id) for item in candidates.values())
        # This is not a new reference selection or a claim that two sensors
        # have valid current readings; the explicit later comparison decides.
        if choices_witness:
            # First validate complete exact change witnesses, then bound the
            # roster and remove groups that no longer have a comparison peer.
            entries = {}
            covered = []
            readable = set(candidates)
            for entity, item in sorted(candidates.items()):
                if groups[item[0].device_class, item[0].effective_area_id] < 2:
                    continue
                witness = _state_change_witness(entity, item[1], readable, evaluated_at)
                if witness is not None:
                    covered.append((entity, item, witness))
            before = len(covered)
            covered = covered[:lease_cache.MAX_ITEMS]
            eligible = Counter((item[0].device_class, item[0].effective_area_id) for _, item, _ in covered)
            covered = [(entity,item,witness) for entity,item,witness in covered
                       if eligible[item[0].device_class,item[0].effective_area_id] >= 2]
            for entity, item, witness in covered:
                # The existing HMAC binds actor/session/anchor/registry and
                # scope; the opaque lease additionally binds exact State and
                # change timestamps to this observation and connection.
                entries[entity] = (item[3], item[2], witness)
            token = lease_cache.issue(lease_scope, entries)
            if entries and token is None:
                return None
            if token is not None:
                witness_out["sensor_comparison_choices_witness"] = {
                    "schema":"pilotsuite/sensor-comparison-choices-witness/1",
                    "basis":"ha_state_machine_change_timestamps_only",
                    "lease":token,"expires_in_seconds":lease_cache.TTL,
                    "truncated":before > lease_cache.MAX_ITEMS,
                    "items":[entry[2] for entry in entries.values()]}
            return {"choices":[{"entity":entity,"kind":item[0].device_class,
                                "unit":item[1]["attributes"]["unit_of_measurement"],
                                "proof":_lease_proof(key,token,item[2],witness)}
                               for entity,item,witness in covered]}
        return {"choices": [{"entity": entity, "kind": fact.device_class, "unit": payload["attributes"]["unit_of_measurement"], "proof": proof}
                            for entity,(fact,payload,proof,_) in sorted(candidates.items())
                            if groups[fact.device_class, fact.effective_area_id] >= 2]}
    if not isinstance(selected, Mapping) or set(selected) != {"reference", "peer"}:
        return None
    pair=[]
    for role in ("reference", "peer"):
        choice=selected[role]
        if (not isinstance(choice, Mapping) or set(choice) != {"entity", "proof"}
                or not isinstance(choice["entity"], str) or not isinstance(choice["proof"], str) or not _TOKEN.fullmatch(choice["proof"])):
            return None
        item=candidates.get(choice["entity"])
        if item is None:
            return None
        if leased is not None:
            stored = leased.get(choice["entity"])
            if (stored is None or stored[0] is not item[3] or not compare_digest(stored[1], item[2])
                    or stored[2] != _state_change_witness(choice["entity"],item[1],set(leased),evaluated_at)
                    or not compare_digest(_lease_proof(key,lease_token,item[2],stored[2]),choice["proof"])):
                return None
        elif not compare_digest(item[2], choice["proof"]):
            return None
        pair.append(item)
    ref, peer = pair
    result = project_sensor_comparison(selected_reference=ref[0].identity, selected_peer=peer[0].identity,
        current_registry={ref[0].identity.entity:ref[0], peer[0].identity.entity:peer[0]},
        current_states={ref[0].identity.entity:ref[1], peer[0].identity.entity:peer[1]},
        readable_entities={ref[0].identity.entity, peer[0].identity.entity}, evaluated_at=evaluated_at)
    if result is not None and witness_out is not None:
        witness = _change_witness(result, ref, peer, evaluated_at)
        if witness is not None:
            witness_out["sensor_comparison_witness"] = witness
    return result
