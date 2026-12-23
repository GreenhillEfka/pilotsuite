"""Independent, finite create-only desired-light intent. Never activates a scene."""
from dataclasses import dataclass
from copy import deepcopy
from hashlib import sha256
import json
from .managed_scene_save import Preview, SaveRefused, _valid


@dataclass(frozen=True)
class DraftCapability:
    modes: tuple[str, ...]
    turn_on: bool
    turn_off: bool


@dataclass(frozen=True)
class EditedDraft:
    desired: tuple[dict, ...]
    targets: dict
    digest: str


def build_edited_draft(current: Preview, capabilities, desired) -> EditedDraft:
    if not _valid(current) or not isinstance(desired, (list, tuple)) or not 1 <= len(desired) <= 128:
        raise SaveRefused('invalid_draft')
    seen, targets, normalized = set(), {}, []
    for row in desired:
        if type(row) is not dict or set(row) not in ({'entity','state'}, {'entity','state','brightness'}):
            raise SaveRefused('invalid_draft')
        entity, state = row['entity'], row['state']
        if type(entity) is not str or entity in seen or entity not in current.targets or state not in ('on','off'):
            raise SaveRefused('invalid_selection')
        seen.add(entity)
        capability = capabilities.get(entity)
        if not isinstance(capability, DraftCapability):
            raise SaveRefused('capability_not_confirmed')
        if state == 'off':
            if 'brightness' in row or not capability.turn_off:
                raise SaveRefused('invalid_off')
            target = {'state':'off'}
        elif not capability.turn_on:
            raise SaveRefused('unsupported_on')
        elif 'brightness' in row:
            brightness = row['brightness']
            if type(brightness) is not int or not 1 <= brightness <= 255 or 'brightness' not in capability.modes:
                # Other color modes require additional native color parameters.
                # Do not fake a mode or preserve an unreviewed color/effect.
                raise SaveRefused('unsupported_brightness_mode')
            target = {'state':'on','color_mode':'brightness','brightness':brightness}
        else:
            if capability.modes != ('onoff',):
                raise SaveRefused('unsupported_unspecified_brightness')
            target = {'state':'on','color_mode':'onoff'}
        normalized.append(deepcopy(row));targets[entity]=target
    # Include the exact authorization projection, full scoped registry IDs and
    # revisions, baseline selected states, desired states and current capabilities.
    data = [current.owner,current.session,current.zone,current.config_revision,
            sorted((entity,binding.registry_id,binding.revision) for entity,binding in current.bindings.items()),
            [(entity,current.targets[entity],targets[entity],capabilities[entity].modes,
              capabilities[entity].turn_on,capabilities[entity].turn_off) for entity in sorted(seen)]]
    digest = sha256(json.dumps(data,sort_keys=True,allow_nan=False,separators=(',',':')).encode()).hexdigest()
    return EditedDraft(tuple(normalized),targets,digest)


def save_confirmed_edited_scene(store, *, presented: EditedDraft, current: Preview, capabilities,
                                name, confirmed, currently_authorized):
    if confirmed is not True or currently_authorized is not True or not isinstance(presented,EditedDraft):
        raise SaveRefused('confirmation_required')
    fresh=build_edited_draft(current,capabilities,presented.desired)
    if fresh!=presented:
        raise SaveRefused('draft_or_scope_changed')
    return store.add(current.zone,name,deepcopy(fresh.targets),
                     {entity:current.bindings[entity].registry_id for entity in fresh.targets})
