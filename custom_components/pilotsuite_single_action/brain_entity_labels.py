"""Read-only display names for direct labels on already admitted Brain entities."""
import re

_ENTITY = re.compile(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,248}")


def project_entity_labels(entities, *, get_entity, get_label, can_read):
    """Do not enlarge membership or infer a device/area label as direct."""
    result = {}
    for entity in sorted({value for value in entities
                          if isinstance(value,str) and _ENTITY.fullmatch(value)})[:512]:
        if not can_read(entity):
            continue
        row = get_entity(entity)
        if (row is None or row.entity_id != entity or row.disabled or row.hidden_by
                or not isinstance(row.labels,(set,frozenset,list,tuple))):
            continue
        names = set()
        for key in sorted({key for key in row.labels if isinstance(key,str)})[:32]:
            label = get_label(key)
            name = getattr(label,"name",None)
            if (getattr(label,"label_id",None)!=key or not isinstance(name,str) or not name.strip()
                    or len(name)>80 or any(ord(char)<32 or ord(char)==127 for char in name)):
                continue
            names.add(name.strip())
        if names:
            result[entity] = sorted(names,key=lambda name:(name.casefold(),name))[:16]
    return result
