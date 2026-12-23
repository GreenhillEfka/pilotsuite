"""Dormant server-side presentation coordinator; never edits HA entities."""
import asyncio
from dataclasses import dataclass
from hashlib import sha256
import json
import re
from copy import deepcopy

MESH_REVISION = 'hra-exterior-v1.3-z13-quadric-v1'
MAPPING_SCHEMA = 'pilotsuite/anatomy-shared/1'
KEY = 'pilotsuite_single_action.brain_anatomy_slots'
# New persistence/authority path is NOT active until genuine Core .2/.3
# lifecycles have actually passed and the explicit native action is wired.
SHARED_ANATOMY_APPROVED_CORE = frozenset()
SLOT_COUNT = 13
_HEX = re.compile(r'[0-9a-f]{64}')
_VISUAL = re.compile(r'registry:[0-9a-f]{32}')


@dataclass(frozen=True)
class RosterProof:
    instance_key: str  # internal opaque per-installation digest, never returned
    actor_scope: str    # existing actor-bound visual_instance_id
    visible_ids: tuple
    complete: bool


def normalize_proof(proof):
    if (not isinstance(proof, RosterProof) or not isinstance(proof.instance_key, str)
            or not _HEX.fullmatch(proof.instance_key) or not isinstance(proof.actor_scope, str)
            or not _HEX.fullmatch(proof.actor_scope) or type(proof.complete) is not bool
            or type(proof.visible_ids) is not tuple or len(proof.visible_ids) > 100
            or any(not isinstance(value, str) or not _VISUAL.fullmatch(value) for value in proof.visible_ids)
            or len(set(proof.visible_ids)) != len(proof.visible_ids)):
        return None
    return RosterProof(proof.instance_key, proof.actor_scope,
                       tuple(sorted(proof.visible_ids)), proof.complete)


def stored_assignments(raw, instance_key):
    """Strictly validate the existing record. Missing is not corrupt."""
    if raw is None:
        return {}
    if (not isinstance(raw, dict) or set(raw) != {'schema', 'meshRevision', 'instanceKey', 'assignments'}
            or type(raw['schema']) is not int or raw['schema'] != 1
            or raw['meshRevision'] != MESH_REVISION or raw['instanceKey'] != instance_key
            or not isinstance(raw['assignments'], list) or len(raw['assignments']) > SLOT_COUNT):
        return None
    result, occupied = {}, set()
    for entry in raw['assignments']:
        if not isinstance(entry, list) or len(entry) != 2:
            return None
        visual, slot = entry
        if (not isinstance(visual, str) or not _VISUAL.fullmatch(visual) or type(slot) is not int
                or not 0 <= slot < SLOT_COUNT or visual in result or slot in occupied):
            return None
        result[visual] = slot
        occupied.add(slot)
    # Canonical representation is required: no silent rewrite of invalid data.
    if raw['assignments'] != [[visual, slot] for visual, slot in sorted(result.items())]:
        return None
    return result


def stored_record(instance_key, assignments):
    return {'schema': 1, 'meshRevision': MESH_REVISION, 'instanceKey': instance_key,
            'assignments': [[visual, slot] for visual, slot in sorted(assignments.items())]}


def revision(raw):
    return 'missing' if raw is None else sha256(json.dumps(raw, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def allocate_slots(prior, visible):
    """Retain tombstones and assign each new verified ID the next unused slot."""
    result = dict(prior)
    free = sorted(set(range(SLOT_COUNT)) - set(result.values()))
    for visual in sorted(visible):
        if visual not in result and free:
            result[visual] = free.pop(0)
    return result


def envelope(proof, status, raw=None):
    assignments = stored_assignments(raw, proof.instance_key)
    ready = status == 'ready' and assignments is not None and raw is not None
    visible = set(proof.visible_ids)
    return {'schema': MAPPING_SCHEMA, 'scope': proof.actor_scope, 'status': status,
            'revision': revision(raw) if status == 'missing' or ready else None,
            'record': {'schema': 1, 'meshRevision': MESH_REVISION,
                       'assignments': [[visual, slot] for visual, slot in sorted(assignments.items()) if visual in visible]}
                      if ready else None}


class SharedAnatomySlots:
    """One process lock, CAS and fresh authorization around private storage.

    The caller derives every ID from the native registry, never a client
    roster. Reads may project partial visible IDs, while writes require a
    positively complete roster and an explicit current expected revision.
    """
    def __init__(self, storage, *, read_persisted):
        self.storage = storage
        self.read_persisted = read_persisted
        self.lock = asyncio.Lock()

    @staticmethod
    async def _authorize(authorize):
        try:
            return normalize_proof(await authorize())
        except Exception:
            return None

    async def read(self, *, authorize):
        async with self.lock:
            proof = await self._authorize(authorize)
            if proof is None:
                return None
            try:
                raw = deepcopy(await self.read_persisted())
            except Exception:
                return envelope(proof, 'unavailable') if await self._authorize(authorize) == proof else None
            if await self._authorize(authorize) != proof:
                return None
            if stored_assignments(raw, proof.instance_key) is None:
                return envelope(proof, 'conflict')
            return envelope(proof, 'missing' if raw is None else 'ready', raw)

    async def reconcile(self, *, expected_revision, authorize, explicitly_requested=False):
        if (explicitly_requested is not True or not isinstance(expected_revision, str)
                or expected_revision != 'missing' and not _HEX.fullmatch(expected_revision)):
            return None
        async with self.lock:
            proof = await self._authorize(authorize)
            if proof is None:
                return None
            if not proof.complete or not proof.visible_ids:
                return envelope(proof, 'incomplete')
            try:
                raw = deepcopy(await self.read_persisted())
            except Exception:
                return envelope(proof, 'unavailable') if await self._authorize(authorize) == proof else None
            prior = stored_assignments(raw, proof.instance_key)
            if await self._authorize(authorize) != proof:
                return None
            if prior is None or revision(raw) != expected_revision:
                return envelope(proof, 'conflict')
            proposed = stored_record(proof.instance_key, allocate_slots(prior, proof.visible_ids))
            if raw == proposed:
                return envelope(proof, 'ready', raw)
            if await self._authorize(authorize) != proof:
                return None
            try:
                await self.storage.async_save(proposed)
                observed = await self.read_persisted()
            except Exception:
                return envelope(proof, 'uncertain') if await self._authorize(authorize) == proof else None
            # A role/scope change while the private Store save was in flight
            # cannot authorize a returned mapping. Never retry or roll back
            # a possibly committed presentation-only assignment.
            if await self._authorize(authorize) != proof:
                return None
            if observed != proposed:
                return envelope(proof, 'uncertain')
            return envelope(proof, 'ready', proposed)


def _private_store_coordinator(hass):
    """Real Core Store factory, testable independently of the closed gate."""
    from homeassistant.helpers.storage import Store
    async def read_persisted():
        return await Store(hass, 1, KEY, private=True, read_only=True).async_load()
    return SharedAnatomySlots(Store(hass, 1, KEY, private=True, atomic_writes=True),
                              read_persisted=read_persisted)


def create_native_shared_anatomy_store(hass, core_version):
    """No production Store access before the reviewed real-Core gate opens."""
    return _private_store_coordinator(hass) if core_version in SHARED_ANATOMY_APPROVED_CORE else None
