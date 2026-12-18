"""Private structural proof for explicit, possibly nested native light groups.

The Core adapter must supply fresh authoritative registry/state snapshots and
native policy checks. This module never discovers by name or submits anything.
A proof is not a grant. Re-evaluate the exact closure within the native fence
before any future admission, and submit its verified leaf set, not the group.
"""
from dataclasses import dataclass
from hashlib import sha256
import json
from typing import Callable, Literal

MAX_DEPTH = 8
MAX_NODES = 128
MAX_EDGES = 256


@dataclass(frozen=True, slots=True)
class LightNode:
    entity_id: str
    registry_id: str
    revision: str
    kind: Literal['group', 'light', 'segment']
    zone_ids: frozenset[str]
    state: Literal['on', 'off']
    members: tuple[str, ...] = ()
    # Set only from native registry/hardware topology, never a display name.
    device_id: str | None = None


@dataclass(frozen=True, slots=True)
class LightClosure:
    revision: str
    observation: str
    leaves: tuple[str, ...]
    segments: tuple[str, ...]
    device_count: int
    unidentified_leaves: tuple[str, ...]


def verify_light_closure(
    root: str,
    zone_scope: frozenset[str],
    resolve: Callable[[str], LightNode | None],
    may_read: Callable[[LightNode], bool],
    may_control: Callable[[LightNode], bool],
) -> LightClosure | None:
    """Return a bounded private proof; any ambiguity or failed check returns None."""
    if not isinstance(zone_scope, frozenset) or not zone_scope or len(zone_scope) > MAX_NODES:
        return None
    if any(not isinstance(zone, str) or not zone for zone in zone_scope):
        return None
    seen: dict[str, LightNode] = {}
    registry_entities: dict[str, str] = {}
    active: set[str] = set()
    heights: dict[str, int] = {}
    edge_count = 0

    def visit(entity: str, depth: int) -> int:
        nonlocal edge_count
        if not isinstance(entity, str) or not entity.startswith('light.') or depth > MAX_DEPTH or entity in active:
            raise ValueError('invalid edge')
        if entity in heights:
            height = heights[entity]
            if depth + height > MAX_DEPTH:
                raise ValueError('edge exceeds depth')
            return height
        if len(seen) >= MAX_NODES:
            raise ValueError('too many nodes')
        node = resolve(entity)
        if (type(node) is not LightNode or node.entity_id != entity or not node.registry_id
                or not node.revision or not node.zone_ids or not node.zone_ids <= zone_scope
                or node.state not in ('on', 'off') or node.kind not in ('group', 'light', 'segment')
                or may_read(node) is not True):
            raise ValueError('unconfirmed member')
        if registry_entities.setdefault(node.registry_id, entity) != entity:
            raise ValueError('conflicting identity')
        seen[entity] = node
        active.add(entity)
        if node.kind == 'group':
            if (not isinstance(node.members, tuple) or not node.members
                    or len(node.members) > MAX_NODES or len(set(node.members)) != len(node.members)):
                raise ValueError('unconfirmed group list')
            edge_count += len(node.members)
            if edge_count > MAX_EDGES:
                raise ValueError('too many edges')
            height = 1 + max(visit(member, depth + 1) for member in node.members)
        else:
            if node.members or may_control(node) is not True or (node.kind == 'segment' and not node.device_id):
                raise ValueError('unconfirmed leaf')
            height = 0
        active.remove(entity)
        heights[entity] = height
        return height

    try:
        visit(root, 0)
        if seen[root].kind != 'group':
            return None
        # A conflicting adapter or changing state across reads is not a proof.
        if any(resolve(entity) != node for entity, node in seen.items()):
            return None
        leaves = [node for node in seen.values() if node.kind != 'group']
        topology = [
            [node.entity_id, node.registry_id, node.revision, node.kind, sorted(node.zone_ids),
             sorted(node.members), node.device_id]
            for node in sorted(seen.values(), key=lambda node: node.entity_id)
        ]
        revision = sha256(json.dumps([root, sorted(zone_scope), topology], separators=(',', ':')).encode()).hexdigest()
        states = sorted((node.entity_id,node.state) for node in seen.values())
        observation = sha256(json.dumps([revision,states], separators=(',', ':')).encode()).hexdigest()
        return LightClosure(revision, observation, tuple(sorted(node.entity_id for node in leaves)),
                            tuple(sorted(node.entity_id for node in leaves if node.kind == 'segment')),
                            len({node.device_id for node in leaves if node.device_id}),
                            tuple(sorted(node.entity_id for node in leaves if not node.device_id)))
    except Exception:  # Fail closed on malformed snapshots or unavailable native authority.
        return None
