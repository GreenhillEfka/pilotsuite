"""Server-owned enrollment for the manual/hold/forgetting afterrun profile."""
from collections.abc import Mapping
from dataclasses import dataclass
import re

SCHEMA="pilotsuite/afterrun-observer/1"
_ROLES=frozenset(("manual_override","productive_hold","forgetting_safeguard"))
_DOMAINS=frozenset(("input_boolean","binary_sensor"))
_ENTITY=re.compile(r"[a-z_]+\.[a-z0-9_]{1,128}\Z")


@dataclass(frozen=True,slots=True)
class Guard:
    role: str
    entity: str
    clear_when: str


@dataclass(frozen=True,slots=True)
class ObserverEnrollment:
    binding: tuple[str,str,str,str,str]
    guards: tuple[Guard,...]


def resolve_enrollment(config,proof,*,allow_entity):
    """Match the exact native revision and require all configured guard authorities."""
    if (not isinstance(config,Mapping) or set(config)!={"schema","enabled","anchor","rule","helper","timer","guards"}
            or config["schema"]!=SCHEMA or config["enabled"] is not True or not isinstance(proof,Mapping)):
        return None
    binding=proof.get("binding")
    if type(binding) is not tuple or len(binding)!=5:
        return None
    anchor,rule,revision,helper,timer=binding
    if not isinstance(revision,str) or not re.fullmatch(r"[a-f0-9]{64}",revision):
        return None
    for role,entity,domain in (("anchor",anchor,"binary_sensor"),("rule",rule,"automation"),
                              ("helper",helper,"input_number"),("timer",timer,"timer")):
        if (entity!=config[role] or not isinstance(entity,str) or not _ENTITY.fullmatch(entity)
                or entity.partition(".")[0]!=domain or allow_entity(entity,role) is not True):
            return None
    rows=config["guards"]
    if not isinstance(rows,(list,tuple)) or len(rows)!=len(_ROLES):
        return None
    known,used={},set((anchor,rule,helper,timer))
    for row in rows:
        if not isinstance(row,Mapping) or set(row)!={"role","entity","clear_when"}:
            return None
        role,entity,clear=row["role"],row["entity"],row["clear_when"]
        if (not isinstance(role,str) or role not in _ROLES or role in known
                or not isinstance(entity,str) or not _ENTITY.fullmatch(entity) or entity in used
                or entity.partition(".")[0] not in _DOMAINS or clear not in ("on","off")
                or allow_entity(entity,role) is not True):
            return None
        known[role]=Guard(role,entity,clear)
        used.add(entity)
    return ObserverEnrollment(binding,tuple(known[key] for key in sorted(known)))


def clear_snapshot(enrolled,*,binding,states):
    """Current guard values only; never attests an observation interval."""
    if not isinstance(enrolled,ObserverEnrollment) or binding!=enrolled.binding or not isinstance(states,Mapping):
        return False
    if {guard.role for guard in enrolled.guards}!=_ROLES or len(enrolled.guards)!=len(_ROLES):
        return False
    for guard in enrolled.guards:
        state=states.get(guard.entity)
        if isinstance(state,Mapping):
            entity,value,attrs=(state.get(key) for key in ("entity_id","state","attributes"))
        else:
            entity,value,attrs=(getattr(state,key,None) for key in ("entity_id","state","attributes"))
        if (entity!=guard.entity or value!=guard.clear_when or not isinstance(attrs,Mapping)
                or attrs.get("restored") or attrs.get("assumed_state")):
            return False
    return True
