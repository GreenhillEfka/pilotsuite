"""Bounded review of native registry entities; never apply suggestions."""
import re

_ENTITY = re.compile(r"[a-z_]+\.[a-z0-9_]{1,248}\Z")
_DOMAINS = {"light","switch","media_player","vacuum","climate","cover","fan","humidifier","sensor","binary_sensor","scene","script"}
_SERVICE = {"media_player","vacuum"}
_NOISY = {"battery","battery_charging","signal_strength","timestamp","duration","enum","connectivity","problem","update","running","restart","power","energy","current","voltage","frequency"}


def project_zone_membership_review(rows, *, anchor, area_id, tag, all_zone_tags,
                                   device_lookup, can_read, name_for, label_lookup=None):
    out = {"schema":"pilotsuite/zone-membership-review/1","anchor":anchor,
           "candidates":[],"suggestions":[],"truncated":False}
    if not area_id or tag not in all_zone_tags:
        return out
    seen, candidates, suggestions = set(), [], []
    for row in rows:
        entity = row.entity_id
        if (not isinstance(entity,str) or not _ENTITY.fullmatch(entity) or entity in seen or entity==anchor
                or row.disabled or row.hidden_by or "habitus_zone" in row.labels):
            continue
        device = device_lookup(row.device_id) if row.device_id else None
        if (row.device_id and (device is None or getattr(device,"disabled_by",None))) or not can_read(entity):
            continue
        seen.add(entity)
        resolved = name_for(row)
        name = (resolved.strip()[:120] if isinstance(resolved,str) else "") or entity
        item = {"entity":entity,"name":name}
        if label_lookup is not None:
            options=[]
            for key in sorted(value for value in row.labels if isinstance(value,str))[:32]:
                label=label_lookup(key)
                descriptor=getattr(label,'name',None)
                if (getattr(label,'label_id',None)==key and re.fullmatch(r'[a-z0-9_]{1,128}',key)
                    and isinstance(descriptor,str) and descriptor.strip() and len(descriptor)<=80
                    and not any(ord(ch)<32 or ord(ch)==127 for ch in descriptor)):
                    options.append({'id':key,'name':descriptor.strip()})
            if options:item['labels']=options
        local_tags = set(row.labels) & all_zone_tags
        device_tags = set(getattr(device,"labels",())) & all_zone_tags
        effective_area = row.area_id or getattr(device,"area_id",None)
        by_parent = device_tags=={tag} and (not row.area_id or row.area_id==area_id)
        by_area = effective_area==area_id and row.domain not in _SERVICE and not device_tags-{tag}
        recommendable = (row.domain in _DOMAINS and getattr(row,"entity_category",None) is None
            and (getattr(row,"device_class",None) or getattr(row,"original_device_class",None)) not in _NOISY)
        rank = 0 if tag in local_tags else 1 if recommendable and not local_tags and (by_parent or by_area) else 2
        candidates.append((rank,name.casefold(),entity,item))
        if rank==1:
            evidence=[]
            if by_parent:evidence.append("Gerät trägt das Zonen-Tag")
            if by_area:evidence.append("Entität ist diesem HA-Bereich zugeordnet")
            suggestions.append((0 if by_parent and by_area else 1 if by_parent else 2,name.casefold(),entity,
                                {**item,"reason":" · ".join(evidence)}))
    candidates.sort(key=lambda row:row[:3])
    suggestions.sort(key=lambda row:row[:3])
    out["candidates"]=[row[3] for row in candidates[:512]]
    out["suggestions"]=[row[3] for row in suggestions[:32]]
    out["truncated"]=len(candidates)>512 or len(suggestions)>32
    return out
