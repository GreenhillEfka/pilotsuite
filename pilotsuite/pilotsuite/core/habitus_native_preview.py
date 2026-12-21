"""Convert qualified Habitus evidence into an unsaved native-shaped preview."""
from dataclasses import dataclass
import re

_BINARY = re.compile(r"(?:binary_sensor|input_boolean)\.[a-z0-9_]{1,128}")
_LIGHT = re.compile(r"light\.[a-z0-9_]{1,128}")


@dataclass(frozen=True)
class LiteralArrivalScope:
    context: str
    presence: str
    guards: tuple[tuple[str, str], ...]
    complete: bool


def preview_new_light_rule(pattern, scope, *, readable_zone_entities, controllable_zone_lights):
    """Use only fresh server-derived pattern and zone scope, never raw request data.

    Complete means no other cohort guards, revision drift, or confounders.
    """
    unavailable = {"status": "unavailable", "apply_supported": False}
    if (type(pattern) is not dict or type(scope) is not LiteralArrivalScope
            or pattern.get("status") != "proposal" or scope.complete is not True
            or not isinstance(scope.context,str) or not scope.context.strip()
            or pattern.get("context") != scope.context):
        return unavailable
    targets=pattern.get("targets")
    if not (isinstance(scope.presence,str) and _BINARY.fullmatch(scope.presence)
            and scope.presence in readable_zone_entities and isinstance(targets,list)
            and 2<=len(targets)<=16 and
            all(isinstance(t,str) and _LIGHT.fullmatch(t) and t in readable_zone_entities
                and t in controllable_zone_lights for t in targets)
            and len(set(targets))==len(targets)
            and isinstance(scope.guards,tuple) and len(scope.guards)<=8):
        return unavailable
    guards=[]
    seen={scope.presence}
    for row in scope.guards:
        if (not isinstance(row,tuple) or len(row)!=2 or not isinstance(row[0],str)
                or not _BINARY.fullmatch(row[0]) or row[0] not in readable_zone_entities
                or row[0] in seen or row[1] not in ("on","off")):
            return unavailable
        entity,state=row
        guards.append({"condition":"state","entity_id":entity,"state":state})
        seen.add(entity)
    return {"status":"preview","apply_supported":False,"definition":{
        "alias":"Habitus: Licht bei Anwesenheit",
        "triggers":[{"trigger":"state","entity_id":scope.presence,"from":"off","to":"on"}],
        "conditions":guards,
        "actions":[{"action":"light.turn_on","target":{"entity_id":sorted(targets)}}],
        "mode":"single",
    }}
