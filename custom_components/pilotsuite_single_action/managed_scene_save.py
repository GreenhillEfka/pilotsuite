"""Pure Companion scene-save preparation; no enrollment, listing, or dispatch.

The future server adapter must retain the presented Preview server-side,
authenticate a current HA principal/session, check explicit save intent, and
recompute a fresh Preview under its mutation gate. Neither snapshots nor
permissions supplied by a browser are acceptable inputs.
"""
from collections.abc import Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass
import re

from .managed_scene_store import ManagedScene, ManagedSceneStore

_LIGHT=re.compile(r"light\.[a-z0-9_]{1,128}")
_KEY=re.compile(r"[a-zA-Z0-9._:-]{1,160}")


@dataclass(frozen=True)
class ScopeBinding:
    registry_id: str
    revision: str


@dataclass(frozen=True)
class Preview:
    owner: str
    session: str
    zone: str
    config_revision: str
    bindings: Mapping[str,ScopeBinding]
    targets: Mapping[str,dict]


class SaveRefused(ValueError):
    """No scene was submitted by this helper."""


def _safe_key(key):
    return isinstance(key,str) and _KEY.fullmatch(key)


def _valid(view):
    if (not isinstance(view,Preview) or
        not all(_safe_key(value) for value in (view.owner,view.session,view.zone,view.config_revision))
        or not isinstance(view.bindings,Mapping) or not 1<=len(view.bindings)<=128
        or not isinstance(view.targets,Mapping) or not set(view.targets)<=set(view.bindings)):
        return False
    seen=set()
    for entity,binding in view.bindings.items():
        if (not isinstance(entity,str) or not _LIGHT.fullmatch(entity) or
            not isinstance(binding,ScopeBinding) or not _safe_key(binding.registry_id) or
            not _safe_key(binding.revision) or binding.registry_id in seen):
            return False
        seen.add(binding.registry_id)
    return True


def save_confirmed_scene(store: ManagedSceneStore, *, presented: Preview, current: Preview,
                         name: str, selected: Sequence[str], confirmed: bool,
                         currently_authorized: bool) -> ManagedScene:
    """Save only selected attached states from exact, freshly reconciled scope.

    This is a local metadata write and does not guarantee authorization remains
    valid after storage. Later activation always re-resolves current scope.
    """
    if confirmed is not True:
        raise SaveRefused("confirmation_required")
    if currently_authorized is not True:
        raise SaveRefused("unauthorized")
    if not _valid(presented) or not _valid(current):
        raise SaveRefused("invalid_scope")
    if ((presented.owner,presented.session,presented.zone)!=
        (current.owner,current.session,current.zone)):
        raise SaveRefused("identity_changed")
    if (presented.config_revision!=current.config_revision or
        dict(presented.bindings)!=dict(current.bindings)):
        raise SaveRefused("scope_changed")
    if (not isinstance(selected,(list,tuple)) or not 1<=len(selected)<=128 or
        any(not isinstance(entity,str) or not _LIGHT.fullmatch(entity) for entity in selected)
        or len(selected)!=len(set(selected))):
        raise SaveRefused("invalid_selection")
    if any(entity not in presented.targets or entity not in current.targets for entity in selected):
        raise SaveRefused("invalid_selection")
    if any(presented.targets[entity]!=current.targets[entity] for entity in selected):
        raise SaveRefused("preview_changed")
    targets={entity:deepcopy(current.targets[entity]) for entity in selected}
    bindings={entity:current.bindings[entity].registry_id for entity in selected}
    # The owned store independently validates the target shape and inserts
    # a newly allocated stable ID. Neither this helper nor Store updates a scene.
    return store.add(current.zone,name,targets,bindings)
