"""Resolve only explicitly labeled, readable native afterrun guard candidates."""
from collections.abc import Mapping
from dataclasses import dataclass

from .afterrun_enrollment import SCHEMA

ROLES={"manual_override":"pilotsuite_afterrun_manual_override",
       "productive_hold":"pilotsuite_afterrun_productive_hold",
       "forgetting_safeguard":"pilotsuite_afterrun_forgetting_safeguard"}
_DOMAINS={"input_boolean","binary_sensor"}


@dataclass(frozen=True,slots=True)
class GuardChoice:
    role: str
    entity: str
    registry_id: str
    unique_id: str


def native_choices(*,anchor,entries,area_get,label_get,readable,state_get):
    entries=tuple(entries)
    anchors=[row for row in entries if row.domain=="binary_sensor" and "habitus_zone" in row.labels]
    zone=next((row for row in anchors if row.entity_id==anchor),None)
    area=area_get(zone.area_id) if zone and zone.area_id else None
    if not area or zone.disabled or zone.hidden_by or not readable(anchor):
        return None
    tags=(zone.labels & area.labels)-{"habitus_zone",*ROLES.values()}
    tags={tag for tag in tags if label_get(tag)}
    if len(tags)!=1:
        return None
    tag=next(iter(tags))
    if any(row.entity_id!=anchor and tag in row.labels for row in anchors):
        return None
    foreign=set().union(*(row.labels for row in anchors if row.entity_id!=anchor))-{"habitus_zone",*ROLES.values()}
    choices=[]
    for row in entries:
        if (row.entity_id==anchor or row.domain not in _DOMAINS or row.disabled or row.hidden_by
                or not row.unique_id or row.area_id!=area.id or tag not in row.labels
                or row.labels & foreign or not readable(row.entity_id)):
            continue
        roles=[role for role,label in ROLES.items() if label in row.labels and label_get(label)]
        if len(roles)!=1:
            continue
        state=state_get(row.entity_id)
        if (not state or state.entity_id!=row.entity_id or state.state not in ("on","off")
                or state.attributes.get("restored") or state.attributes.get("assumed_state")):
            continue
        choices.append(GuardChoice(roles[0],row.entity_id,row.id,row.unique_id))
        if len(choices)>48:
            return None
    return tuple(sorted(choices,key=lambda item:(item.role,item.entity)))


def guard_configuration(proof,selection,choices):
    if not isinstance(proof,Mapping) or not isinstance(selection,Mapping) or set(selection)!=set(ROLES):
        return None
    binding=proof.get("binding")
    if type(binding) is not tuple or len(binding)!=5 or choices is None:
        return None
    anchor,rule,_,helper,timer=binding
    used=set(binding)
    rows,identities=[],[]
    for role in sorted(ROLES):
        item=selection.get(role)
        if not isinstance(item,Mapping) or set(item)!={"entity","clear_when"}:
            return None
        entity,clear=item["entity"],item["clear_when"]
        if not isinstance(entity,str) or entity in used or clear not in ("on","off"):
            return None
        exact=[row for row in choices if row.role==role and row.entity==entity]
        if len(exact)!=1:
            return None
        used.add(entity)
        rows.append(dict(role=role,entity=entity,clear_when=clear))
        identities.append(exact[0])
    return dict(schema=SCHEMA,enabled=False,anchor=anchor,rule=rule,helper=helper,timer=timer,guards=rows),tuple(identities)
