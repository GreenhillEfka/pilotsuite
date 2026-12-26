"""Read-only memberships from native HA registry labels, not physical location."""
import re

_ENTITY = re.compile(r"[a-z_]+\.[a-z0-9_]{1,248}\Z")
_SERVICE = {"media_player", "vacuum"}
_MAX_ITEMS = 512


def project_zone_label_membership(rows, *, anchor, tag_owners, readable_anchors, can_read):
    if anchor not in readable_anchors:
        return {"items": [], "truncated": False}
    resolved = {}
    for tag, owners in tag_owners.items():
        choices = frozenset(owners)
        if tag != "habitus_zone" and len(choices) == 1:
            matched, = choices
            if matched in readable_anchors:
                resolved[tag] = matched
    current_tags = {tag for tag, owner in resolved.items() if owner == anchor}
    projected = {}
    for row in rows:
        entity = row.entity_id
        if (row.disabled or row.hidden_by or not isinstance(entity, str)
                or not _ENTITY.fullmatch(entity) or "habitus_zone" in row.labels):
            continue
        tags = sorted(current_tags.intersection(row.labels))
        if not tags or not can_read(entity):
            continue
        shared = len({resolved[tag] for tag in row.labels if tag in resolved}) > 1
        service = entity.partition(".")[0] in _SERVICE
        relation = "service_zone" if service else "assignment"
        if shared:
            relation = "shared_service" if service else "shared_assignment"
        item = {"entity": entity, "label_ids": tags, "relation": relation}
        if entity in projected and projected[entity] != item:
            return {"items": [], "truncated": True}
        projected[entity] = item
    ordered = sorted(projected)
    return {"items": [projected[key] for key in ordered[:_MAX_ITEMS]],
            "truncated": len(ordered) > _MAX_ITEMS}


def project_workspace_originals(membership, *, anchor, registry_get, state_get, device_lookup, can_read, entity_counts, registry_counts):
    """Passive typed originals from the existing direct-label read; never a Binding."""
    def result(items=(),truncated=False):
        return {'schema':'pilotsuite/workspace-originals/1','anchor':anchor,'items':list(items),'truncated':truncated}
    if (type(membership) is not dict or membership.get('truncated') is not False
            or type(membership.get('items')) is not list or len(membership['items'])>_MAX_ITEMS):
        return result(truncated=True)
    originals=[];seen=set()
    for item in membership['items']:
        entity=item.get('entity') if type(item) is dict else None
        if type(entity) is not str or not re.fullmatch(r'(?:light|media_player|switch|vacuum)\.[a-z0-9_]{1,128}',entity):
            continue
        if entity in seen:return result(truncated=True)
        seen.add(entity)
        domain=entity.split('.',1)[0];relation=item.get('relation');tags=item.get('label_ids')
        if (relation not in (('assignment','shared_assignment') if domain=='light' else ('assignment','shared_assignment') if domain=='switch' else ('service_zone','shared_service'))
                or type(tags) is not list or len(tags)!=1 or type(tags[0]) is not str):
            continue
        row=registry_get(entity)
        if (row is None or row.entity_id!=entity or row.domain!=domain or row.disabled or row.hidden_by
                or type(row.id) is not str or not re.fullmatch(r'[0-9a-f]{32}',row.id)
                or entity_counts.get(entity)!=1 or registry_counts.get(row.id)!=1
                or tags[0] not in row.labels or not can_read(entity)):
            continue
        parent=device_lookup(row.device_id) if row.device_id else None
        if row.device_id and (parent is None or getattr(parent,'id',None)!=row.device_id or parent.disabled_by):continue
        state=state_get(entity)
        if state is None or state.entity_id!=entity or type(state.state) is not str:continue
        name=state.name
        name=(name.strip() or entity) if type(name) is str else entity
        if domain=='vacuum':
            # One invalid name rejects the entire JS inventory. Its limit counts UTF-16 units.
            if (len(name)>160 or re.search(r'[\x00-\x1f\x7f\ud800-\udfff]',name)
                    or not name.replace('\ufeff','').strip() or len(name.encode('utf-16-le'))>320):
                name=entity
        else:
            name=name[:160]
        originals.append({'entity':entity,'registry_id':row.id,'name':name,'relation':relation})
    return result(sorted(originals,key=lambda row:row['entity']))


def project_brain_search(rows, *, anchors, area_lookup, device_lookup, valid_label, can_read):
    """One direct registry projection; no state values, rules or control rights.

    Search rows are hints, not a zone/control grant. Shared assignments retain
    their separate scope identities. Unsupported hints fail on scoped drill.
    """
    owners, eligible = {}, set()
    if len(rows) > 20000:
        return {'scopes': [], 'partial': True}
    if not valid_label('habitus_zone'):
        return {'scopes': [], 'partial': False}
    for row in rows:
        if row.domain != 'binary_sensor' or 'habitus_zone' not in row.labels:
            continue
        device = device_lookup(row.device_id) if row.device_id else None
        area_id = row.area_id or getattr(device, 'area_id', None)
        area = area_lookup(area_id) if area_id else None
        tags = {key for key in row.labels & area.labels if key != 'habitus_zone' and valid_label(key)} if area else set()
        for key in tags:
            owners.setdefault(key, set()).add(row.entity_id)
        if len(tags) == 1 and row.entity_id in anchors and not getattr(device, 'disabled_by', None):
            eligible.add(row.entity_id)
    resolved = {tag: next(iter(ids)) for tag, ids in owners.items() if len(ids) == 1 and ids <= eligible}
    scopes, identities = {}, set()
    total = 0
    partial = False
    def text(value, fallback):
        if type(value) is not str or not value.strip() or any(ord(char) < 32 or ord(char) == 127 for char in value):
            return fallback
        return value.strip()[:160]
    for row in sorted(rows, key=lambda row: row.entity_id):
        entity = row.entity_id
        if (row.disabled or row.hidden_by or not _ENTITY.fullmatch(entity) or len(entity.split('.',1)[1]) > 160
                or 'habitus_zone' in row.labels or not can_read(entity)):
            continue
        targets = {resolved[tag] for tag in row.labels if tag in resolved}
        if not targets:
            continue
        device = device_lookup(row.device_id) if row.device_id else None
        if getattr(device, 'disabled_by', None):
            continue
        name = text(getattr(row, 'name', None) or getattr(row, 'original_name', None), entity)
        for anchor in sorted(targets):
            identity = (anchor, entity)
            if identity in identities:
                # Ambiguous registry identities cannot nominate a winner.
                return {'scopes': [], 'partial': True}
            identities.add(identity)
            if total >= 1024:
                partial = True
                continue
            scope = scopes.setdefault(anchor, {'anchor': anchor, 'members': [], 'rules': [], 'devices': {}})
            scope['rules' if row.domain == 'automation' else 'members'].append({'entity': entity, 'name': name})
            total += 1
            if device and device.id == row.device_id and re.fullmatch(r'[A-Za-z0-9_.:-]{1,225}', device.id):
                device_name = text(getattr(device, 'name_by_user', None) or getattr(device, 'name', None), device.id)
                if device.id not in scope['devices'] and len(scope['devices']) >= 128:
                    partial = True
                    continue
                group = scope['devices'].setdefault(device.id, {'id': device.id, 'name': device_name, 'entities': []})
                if len(group['entities']) >= 128:
                    partial = True
                else:
                    group['entities'].append(entity)
    result = []
    for scope in scopes.values():
        if len(scope['rules']) > 256:
            scope['rules'] = scope['rules'][:256]
            partial = True
        scope['devices'] = list(scope['devices'].values())
        result.append(scope)
    return {'scopes': result, 'partial': partial}
