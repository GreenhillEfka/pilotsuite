"""Prove the exact loaded timer and source for the native read-only review."""
import re

PATHS = ("action/0/choose/0/sequence/0","action/1/then/0")


def resolve_native_afterrun(user, anchor, rule, helper, path, *, entity_read, current,
                            lookup, state_for, linked_rule, minutes_source, limits, whole):
    if (path not in PATHS or not all(entity_read(user,e) for e in (anchor,rule,helper))):
        return None
    found=current(anchor,helper)
    if not found:
        return None
    bound,state=found
    grid,baseline=limits(state),whole(state.state)
    if not grid or baseline is None or linked_rule(user,bound)!=rule:
        return None
    entry=lookup(helper)
    if not entry or len(entry.labels)!=1:
        return None
    source=minutes_source(next(iter(entry.labels)),anchor,helper)
    if not source:
        return None
    doc,links=source
    ids=tuple(item[0] for item in links)
    native_id=doc.get("id")
    if (len(ids)!=4 or (ids[0],ids[3])!=(rule,helper) or
            not all(entity_read(user,e) for e in ids)
            or not isinstance(native_id,str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",native_id)):
        return None
    row,reported=lookup(rule),state_for(rule)
    if not row or row.unique_id!=native_id or not reported or reported.attributes.get("id")!=native_id:
        return None
    return dict(binding=(anchor,rule,bound.revision,helper,ids[2]),baseline=baseline,grid=tuple(grid),
                config=doc,native_rule_id=native_id,path=path,helper_reported=state.last_updated.isoformat())
