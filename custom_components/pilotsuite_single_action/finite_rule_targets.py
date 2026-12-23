"""Conservative proof of direct configured zone-light coverage for review."""
from hashlib import sha256
import json
import re

from .brain_topology import literal_ids

_LIGHT=re.compile(r"light\.[a-z0-9_]{1,128}")
_DIRECT={
    "light":{"turn_on","turn_off","toggle"},
    "timer":{"start","cancel","pause","finish"},
    "input_boolean":{"turn_on","turn_off","toggle"},
    "input_number":{"set_value","increment","decrement"},
}
_BRANCHES={"then","else","sequence","parallel","default"}
_METADATA={"alias","enabled","continue_on_error"}


def reviewed_targets(configs,eligible,resolve_light):
    """Return exact uncovered candidates and a config/closure revision, or None.

    Only explicitly assigned readable rules supplied by the Core adapter count.
    Unknown/device/area/templated/scene/script/event actions are not treated as
    evidence that a lamp is uncovered. Conditions need not be evaluated.
    """
    if not configs or len(configs)>64:return None
    covered=set();proof=[];budget=4096
    try:
        for identity,config in configs:
            if type(config) is not dict or "use_blueprint" in config:return None
            rows=config.get("actions",config.get("action"))
            if not isinstance(rows,(list,tuple)) or not rows:return None
            encoded=json.dumps(config,sort_keys=True,ensure_ascii=False,separators=(",",":"))
            if len(encoded)>128*1024:return None
            proof.append((identity,sha256(encoded.encode()).hexdigest()))
            stack=[(row,0) for row in rows]
            while stack:
                row,depth=stack.pop();budget-=1
                if budget<0 or depth>12 or type(row) is not dict:return None
                keys=set(row)-_METADATA
                service=row.get("action",row.get("service"))
                if service is not None:
                    if keys-{"action","service","target","data","data_template"} or "data_template" in row:return None
                    if type(service)is not str or "." not in service:return None
                    domain,action=service.split(".",1)
                    if domain not in _DIRECT or action not in _DIRECT[domain]:return None
                    # Older native rules may put the same literal entity in data.
                    target=row.get("target",{})
                    data=row.get("data",{})
                    if not isinstance(target,dict) or not isinstance(data,dict) or set(target)-{"entity_id"}:return None
                    if "entity_id" in target and "entity_id" in data:return None
                    if any(key in data for key in ("area_id","device_id","label_id","floor_id")):return None
                    ids=literal_ids(target.get("entity_id",data.get("entity_id")),re.compile(domain+r"\.[a-z0-9_]{1,128}"))
                    if not ids:return None
                    if domain=="light":
                        for entity in ids:
                            resolved=resolve_light(entity)
                            if not resolved:return None
                            leaves,revision=resolved
                            if not leaves or not set(leaves)<=eligible or not revision:return None
                            covered.update(leaves);proof.append((entity,revision,tuple(sorted(leaves))))
                    continue
                if keys<=_BRANCHES|{"condition","conditions","if","choose","repeat","delay","wait_template","wait_for_trigger","timeout","continue_on_timeout","variables","stop","error"}:
                    for key in _BRANCHES & keys:
                        children=row[key]
                        if not isinstance(children,(list,tuple)) or len(children)>128:return None
                        stack.extend((child,depth+1) for child in children)
                    for key in ("choose","repeat"):
                        if key not in row:continue
                        branches=row[key] if key=="choose" else [row[key]]
                        if not isinstance(branches,(list,tuple)) or len(branches)>64:return None
                        for branch in branches:
                            if not isinstance(branch,dict) or set(branch)-{"conditions","sequence","alias","count","while","until","for_each"}:return None
                            children=branch.get("sequence")
                            if not isinstance(children,(list,tuple)) or len(children)>128:return None
                            stack.extend((child,depth+1) for child in children)
                else:return None
        if not covered:return None
        fingerprint=sha256(repr(sorted(proof,key=repr)).encode()).hexdigest()
        return tuple(sorted(eligible-covered)),fingerprint
    except (TypeError,AttributeError,ValueError,KeyError,RecursionError):return None
