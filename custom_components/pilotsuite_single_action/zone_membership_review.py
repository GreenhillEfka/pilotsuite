"""Bounded review of native registry entities; never apply suggestions."""
import re

_ENTITY = re.compile(r"[a-z_]+\.[a-z0-9_]{1,248}\Z")
_DOMAINS = {"light","switch","media_player","vacuum","climate","cover","fan","humidifier","sensor","binary_sensor","scene","script"}
_SERVICE = {"media_player","vacuum"}
_NOISY = {"battery","battery_charging","signal_strength","timestamp","duration","enum","connectivity","problem","update","running","restart","power","energy","current","voltage","frequency"}


def project_zone_membership_review(rows, *, anchor, area_id, tag, all_zone_tags,
                                   device_lookup, can_read, name_for, label_lookup=None, area_lookup=None):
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
        parent_area = getattr(device,"area_id",None)
        effective_area = row.area_id or parent_area
        conflict = bool(row.area_id and parent_area and row.area_id != parent_area)
        by_parent = device_tags=={tag} and (not effective_area or effective_area==area_id)
        if device_tags=={tag} and not row.area_id and parent_area and parent_area!=area_id:
            # A different HA area can share this zone or have no zone tags.
            # Only a resolved area without competing tags keeps the parent hint.
            area = area_lookup(parent_area) if area_lookup else None
            by_parent = area is not None and not ((area.labels & all_zone_tags) - {tag})
        by_area = effective_area==area_id and row.domain not in _SERVICE and not device_tags-{tag}
        recommendable = (row.domain in _DOMAINS and getattr(row,"entity_category",None) is None
            and (getattr(row,"device_class",None) or getattr(row,"original_device_class",None)) not in _NOISY)
        suggest = recommendable and not local_tags and not conflict and (by_parent or by_area)
        rank = 0 if tag in local_tags else 1 if suggest else 2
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


# Future read-only discovery review: no production route calls this projector.
# The current membership review above and its execution authority stay intact.
_DISCOVERY_MAX_ROWS = 20000
_DISCOVERY_MAX_AREAS = 512
_DISCOVERY_MAX_PAGE = 50
_DISCOVERY_MAX_REFS = 128
_DISCOVERY_ROLES = ("trigger", "condition", "target", "scene_member")
_DISCOVERY_RANK = {"suggested": 0, "review": 1, "assigned": 2, "excluded": 3, "unrelated": 4}


def project_admin_zone_discovery(rows, *, anchor, area_labels, is_admin, device_lookup,
                                 can_read, name_for, label_exists, zone_visible,
                                 configured_refs=None, configured_incomplete=None, query="", domain=None,
                                 limit=50, offset=0, revision=None):
    """Bounded, paged admin metadata review of the same native registry.

    Pure future projector. The caller must attest the current admin/session,
    readable original anchor and registry snapshot. Positive configured_refs
    are an optional trusted *internal* literal subset from a separately
    qualified stock adapter, never a request parameter or execution proof.
    No name-derived zone, raw configuration, action/permission or write.
    """
    import hashlib
    import itertools
    import json

    def empty(status="unavailable"):
        exact_anchor = anchor if isinstance(anchor, str) and _ENTITY.fullmatch(anchor) and anchor.startswith("binary_sensor.") else None
        return {"schema": "pilotsuite/admin-zone-discovery/1", "anchor": exact_anchor,
                "status": status, "items": []}

    if (is_admin is not True or not isinstance(anchor, str) or not _ENTITY.fullmatch(anchor)
            or not anchor.startswith("binary_sensor.")
            or type(area_labels) is not dict or len(area_labels) > _DISCOVERY_MAX_AREAS
            or type(query) is not str or len(query) > 160 or any(ord(ch) < 32 or ord(ch) == 127 for ch in query)
            or (domain is not None and (type(domain) is not str or not re.fullmatch(r"[a-z_]{1,64}", domain)))
            or type(limit) is not int or not 1 <= limit <= _DISCOVERY_MAX_PAGE
            or type(offset) is not int or not 0 <= offset < _DISCOVERY_MAX_ROWS
            or offset and revision is None
            or revision is not None and (type(revision) is not str or not re.fullmatch(r"[a-f0-9]{64}", revision))
            or configured_incomplete is not None and (type(configured_incomplete) not in (set,frozenset) or len(configured_incomplete)>_DISCOVERY_MAX_ROWS or any(type(entity) is not str or not _ENTITY.fullmatch(entity) for entity in configured_incomplete))
            or configured_refs is not None and (type(configured_refs) is not dict or len(configured_refs) > _DISCOVERY_MAX_ROWS)):
        return empty()
    try:
        if not can_read(anchor) or not zone_visible(anchor):
            return empty()
        # Never pass a silently truncated or ambiguously indexed registry.
        snapshot = list(itertools.islice(rows, _DISCOVERY_MAX_ROWS + 1))
        if len(snapshot) > _DISCOVERY_MAX_ROWS:
            return empty()
        areas = {}
        for area, labels in area_labels.items():
            if (not isinstance(area, str) or not re.fullmatch(r"[a-z0-9_]{1,128}", area)
                    or not isinstance(labels, (set, frozenset)) or len(labels) > 128
                    or any(not isinstance(key, str) for key in labels)):
                return empty()
            areas[area] = set(labels)

        def own_labels(row):
            labels = getattr(row, "labels", None)
            if not isinstance(labels, (set, frozenset)) or len(labels) > 128 or any(not isinstance(key, str) for key in labels):
                raise ValueError("unconfirmed registry labels")
            return set(labels)

        devices = {}
        def device_for(row):
            key = row.device_id
            if not key:
                return None
            if key not in devices:
                devices[key] = device_lookup(key)
            return devices[key]

        def area_for(row):
            return row.area_id or getattr(device_for(row), "area_id", None)

        # Match the existing membership owner semantics, including foreign,
        # disabled or hidden competing owner claims. Never choose a winner
        # based on presentation names or disclose competing private owners.
        owner_claims = {}
        counts = {}
        for row in snapshot:
            entity = row.entity_id
            if not isinstance(entity, str) or not _ENTITY.fullmatch(entity):
                continue
            counts[entity] = counts.get(entity, 0) + 1
            if row.domain != entity.split(".", 1)[0]:
                continue
            if row.domain == "binary_sensor" and "habitus_zone" in own_labels(row):
                for key in own_labels(row) & areas.get(area_for(row), set()) - {"habitus_zone"}:
                    if label_exists(key):
                        owner_claims.setdefault(key, set()).add(entity)
        if not label_exists("habitus_zone") or counts.get(anchor) != 1:
            return empty()
        owner = next(row for row in snapshot if row.entity_id == anchor)
        if owner.disabled or owner.hidden_by or owner.domain != "binary_sensor" or "habitus_zone" not in own_labels(owner):
            return empty()
        owner_device = device_for(owner)
        if owner.device_id and (owner_device is None or getattr(owner_device, "disabled_by", None)):
            return empty()
        exact = own_labels(owner) & areas.get(area_for(owner), set()) & set(owner_claims)
        if len(exact) != 1:
            return empty()
        tag, = exact
        if owner_claims[tag] != {anchor}:
            return empty()
        known = set(owner_claims)
        ambiguous_tags = {key for key, owners in owner_claims.items()
                          if len(owners) != 1 or any(counts.get(owner_id) != 1 for owner_id in owners)}
        # 58 distinct HA areas may legitimately relate to 13 zones. Only
        # recognized unique owner tags establish area evidence, not names.
        area_tags = {area: labels & known for area, labels in areas.items()}

        candidates = {}
        for row in snapshot:
            entity = row.entity_id
            if (not isinstance(entity, str) or not _ENTITY.fullmatch(entity) or counts.get(entity) != 1
                    or row.domain != entity.split(".", 1)[0] or entity == anchor or row.disabled or row.hidden_by
                    or "habitus_zone" in own_labels(row) or not can_read(entity)):
                continue
            device = device_for(row)
            if row.device_id and (device is None or getattr(device, "disabled_by", None)):
                continue
            labels = own_labels(row)
            parent_labels = own_labels(device) if device is not None else set()
            direct, inherited = labels & known, parent_labels & known
            location = area_tags.get(area_for(row), set())
            ambiguous_area = len(location) > 1 or bool(location & ambiguous_tags)
            conflicting_area = bool(row.area_id and getattr(device, "area_id", None)
                                    and row.area_id != device.area_id)
            related = tag in direct | inherited | location
            by_area = location == {tag} and not ambiguous_area
            by_parent = inherited == {tag} and not conflicting_area and (not row.area_id or by_area)
            area_unconfirmed = bool(row.area_id and not location)
            foreign = (direct | inherited | location) - {tag}
            multi = len(direct | inherited) > 1 or bool((direct | inherited) & ambiguous_tags)
            diagnostic = (getattr(row, "entity_category", None) is not None
                          or (getattr(row, "device_class", None) or getattr(row, "original_device_class", None)) in _NOISY)
            reasons = []
            if tag in direct: reasons.append("direct_zone_tag")
            if tag in inherited: reasons.append("device_zone_tag")
            if by_area: reasons.append("unique_area")
            if (direct | inherited) - {tag}: reasons.append("other_zone_tag")
            if location - {tag}: reasons.append("other_zone_area")
            if multi: reasons.append("multiple_zone_tags")
            if ambiguous_area: reasons.append("ambiguous_area")
            if conflicting_area: reasons.append("area_conflict")
            if area_unconfirmed: reasons.append("area_unconfirmed")
            if row.domain in _SERVICE and related: reasons.append("portable_service")
            if "delete" in labels | parent_labels:
                reasons.append("marked_for_review")
                disposition = "excluded"
            elif diagnostic:
                reasons.append("diagnostic_class")
                disposition = "excluded"
            elif related and (foreign or multi or ambiguous_area or conflicting_area):
                disposition = "review"
            elif tag in direct:
                disposition = "assigned"
            elif related and row.domain in {"automation", "scene", "script"}:
                reasons.append("configured_relationship_review")
                disposition = "review"
            elif row.domain in _DOMAINS and (by_parent or (by_area and row.domain not in _SERVICE)):
                disposition = "suggested"
            elif related:
                disposition = "review"
            else:
                disposition = "unrelated"
            name = name_for(row)
            name = (name.strip()[:120] if isinstance(name, str) else "") or entity
            name = "".join(ch for ch in name if ord(ch) >= 32 and ord(ch) != 127) or entity
            item = {"entity": entity, "name": name, "domain": row.domain,
                    "disposition": disposition, "reasons": reasons}
            # Internal exact membership evidence for positive literal refs;
            # never emit owner identifiers or infer exclusive composition.
            scope = ("local" if related and not (foreign or multi or ambiguous_area or conflicting_area)
                     and (tag in direct or by_area or by_parent) else
                     "other" if not related and not (multi or ambiguous_area or conflicting_area)
                     and bool(foreign) else None)
            # A direct shared label establishes a local hint, not exclusive
            # assignment or an independently resolved other-zone reference.
            if (scope is None and tag in direct and len(direct)>1
                    and not (direct & ambiguous_tags) and not ambiguous_area and not conflicting_area
                    and (inherited | location) <= direct):
                scope = "shared_local"
            candidates[entity] = (item, scope)

        for entity, refs in (configured_refs or {}).items():
            candidate = candidates.get(entity)
            if not candidate or candidate[0]["domain"] not in ("automation", "scene") or not isinstance(refs, (list, tuple)):
                continue
            item, _ = candidate
            local = other = 0
            unresolved = entity in (configured_incomplete or ()) or len(refs) > _DISCOVERY_MAX_REFS
            roles, seen = set(), set()
            for ref in refs[:_DISCOVERY_MAX_REFS]:
                if (not isinstance(ref, (list, tuple)) or len(ref) != 2 or not isinstance(ref[0], str)
                        or ref[0] not in _DISCOVERY_ROLES or not isinstance(ref[1], str)
                        or not _ENTITY.fullmatch(ref[1]) or ref[1] == entity
                        or (item["domain"] == "scene") != (ref[0] == "scene_member")):
                    unresolved = True
                    continue
                role, subject = ref
                if (role, subject) in seen:
                    continue
                seen.add((role, subject))
                # The exact selected presence anchor was already authorized
                # above, but is deliberately absent from the editable roster.
                if subject == anchor and role in ("trigger", "condition"):
                    roles.add(role)
                    local += 1
                    continue
                related = candidates.get(subject)
                if not related or related[1] is None or related[0]["disposition"] == "excluded":
                    unresolved = True
                    continue
                roles.add(role)
                if related[1] == "shared_local":
                    local += 1
                    unresolved = True
                elif related[1] == "local": local += 1
                else: other += 1
            if not (local or other):
                continue
            item["configured_evidence"] = {"basis": "literal_configured_subset",
                "zone_basis": "registry_assignment_or_unique_area_candidate",
                "runtime_proven": False, "complete": False, "local": local, "other": other, "unresolved": unresolved,
                "roles": [role for role in _DISCOVERY_ROLES if role in roles]}
            if local and other:
                item["reasons"].append("configured_cross_zone")
            elif local:
                item["reasons"].append("configured_local_reference")
            else:
                item["reasons"].append("configured_other_reference")
            if item["disposition"] != "excluded" and (local or item["disposition"] != "unrelated"):
                item["disposition"] = "review"

        needle = query.strip().casefold()
        items = [item for item, _ in candidates.values() if (domain is None or item["domain"] == domain)
                 and (not needle or needle in item["name"].casefold() or needle in item["entity"])]
        items.sort(key=lambda item: (_DISCOVERY_RANK[item["disposition"]], item["entity"]))
        digest = hashlib.sha256(json.dumps([anchor, tag, needle, domain, limit, items],
            sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()).hexdigest()
        if revision is not None and revision != digest:
            return empty("changed")
        if offset > len(items) or offset and offset % limit:
            return empty()
        return {**empty("available"), "items": items[offset:offset+limit], "total": len(items),
                "revision": digest, "next_offset": offset+limit if offset+limit<len(items) else None}
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError):
        return empty()


def admin_discovery_page(*, rows, anchor, area_labels, is_admin, device_lookup,
                         can_read, name_for, label_exists, zone_visible, leases,
                         connection, actor, session, request, watch_witness=None, configured_reference_reader=None):
    """Staged read-time registry discovery; caller supplies current native authority.

    The per-registration lease cache retains only opaque page witnesses, not a
    registry snapshot. Current rights and exact identity facts are recomputed
    synchronously for each page. This is not a continuous revocation watch.
    """
    import hashlib
    import itertools
    import json

    def unavailable(status='unavailable'):
        return {'schema':'pilotsuite/admin-zone-discovery/1',
                'anchor':anchor if isinstance(anchor,str) and _ENTITY.fullmatch(anchor) else None,
                'status':status,'items':[]}

    def scalar(value, maximum=4096):
        if value is None or type(value) is bool:return value
        if not isinstance(value,str) or len(value)>maximum:raise ValueError('invalid registry identity field')
        return str(value)

    def labels_of(labels):
        if not isinstance(labels,(set,frozenset)) or len(labels)>128:raise ValueError('invalid labels')
        if any(not isinstance(value,str) or len(value)>128 for value in labels):raise ValueError('invalid label identity')
        return sorted(labels)

    if (connection is None or not isinstance(actor,str) or not actor
            or not isinstance(session,str) or not session or not isinstance(anchor,str)
            or not _ENTITY.fullmatch(anchor) or not anchor.startswith('binary_sensor.')
            or type(request) is not dict or set(request)-{'query','domain','limit','offset','revision'}
            or type(area_labels) is not dict or len(area_labels)>_DISCOVERY_MAX_AREAS):return unavailable()
    query=request.get('query','');domain=request.get('domain');limit=request.get('limit',50);offset=request.get('offset',0)
    token=request.get('revision')
    if (type(query) is not str or len(query)>160 or any(ord(ch)<32 or ord(ch)==127 for ch in query)
            or domain is not None and (type(domain) is not str or not re.fullmatch(r'[a-z_]{1,64}',domain))
            or type(limit) is not int or not 1<=limit<=_DISCOVERY_MAX_PAGE
            or type(offset) is not int or not 0<=offset<_DISCOVERY_MAX_ROWS or offset%limit
            or (offset==0 and 'revision' in request)
            or (offset!=0 and (type(token) is not str or not re.fullmatch(r'[a-f0-9]{64}',token)))):return unavailable()
    # The cache belongs to one native register() source instance. Its first
    # scope element is matched by object identity, not a client/session flag.
    lease_scope=(connection,actor,session,anchor,watch_witness)
    try:
        # A same physical session's attempted continuation consumes its
        # witness even when current role/READ/anchor admission has been lost.
        # Foreign actors or sockets cannot consume someone else's witness.
        prior=leases.take(lease_scope,token) if offset else None
        if is_admin is not True or not can_read(anchor) or not zone_visible(anchor):return unavailable()
        if offset and (prior is None or prior[:4]!=(query,domain,limit,offset)):return unavailable('changed')
        # A new deliberate first-page selection supersedes its older pending
        # continuation, even if the new query is terminal or unavailable.
        if not offset:leases.issue(lease_scope,())
        snapshot=list(itertools.islice(rows,_DISCOVERY_MAX_ROWS+1))
        if (len(snapshot)>_DISCOVERY_MAX_ROWS or
                sum(row.domain=='binary_sensor' and 'habitus_zone' in row.labels for row in snapshot)>128):return unavailable()
        permissions={};devices={};labels={};names={}
        def readable(entity):
            if entity not in permissions:permissions[entity]=bool(can_read(entity))
            return permissions[entity]
        def device(key):
            if key not in devices:devices[key]=device_lookup(key)
            return devices[key]
        def exists(key):
            if key not in labels:
                if len(labels)>=8192:raise ValueError('label evidence bound')
                labels[key]=bool(label_exists(key))
            return labels[key]
        def name(row):
            entity=row.entity_id
            if entity not in names:names[entity]=scalar(name_for(row))
            return names[entity]
        digest=hashlib.sha256()
        def update(value):
            digest.update(json.dumps(value,ensure_ascii=True,separators=(',',':'),sort_keys=True).encode()+b'\n')
        # Collision-relevant invisible owner records are used only inside the
        # private revision. Ordinary unreadable entities are not exported or
        # included in a candidate count. Fresh READ changes alter the witness.
        area_facts=[]
        for area,keys in sorted(area_labels.items()):
            if not isinstance(area,str) or not re.fullmatch(r'[a-z0-9_]{1,128}',area):return unavailable()
            area_facts.append([area,[(key,exists(key)) for key in labels_of(keys)]])
        update([anchor,area_facts,exists('habitus_zone')])
        readable_ids=set();anchor_labels=None
        for row in sorted(snapshot,key=lambda r:r.entity_id):
            entity=row.entity_id
            if not isinstance(entity,str) or not _ENTITY.fullmatch(entity):continue
            row_labels=labels_of(row.labels)
            allowed=readable(entity)
            marker='habitus_zone' in row_labels
            if not allowed and not marker:continue
            registry_id=getattr(row,'id',None)
            if not isinstance(registry_id,str) or not re.fullmatch(r'[a-f0-9]{32}',registry_id):return unavailable()
            if allowed:
                if registry_id in readable_ids:return unavailable()
                readable_ids.add(registry_id)
            if entity==anchor:anchor_labels=set(row_labels)
            parent=device(row.device_id) if row.device_id else None
            parent_fact=None
            if parent is not None:
                if getattr(parent,'id',None)!=row.device_id:return unavailable()
                parent_fact=[scalar(parent.id),scalar(parent.area_id),scalar(getattr(parent,'disabled_by',None)),
                             [(key,exists(key)) for key in labels_of(parent.labels)]]
            update([entity,registry_id,scalar(row.domain),scalar(row.unique_id),scalar(row.platform),scalar(row.area_id),
                    scalar(row.device_id),scalar(row.disabled),scalar(getattr(row,'disabled_by',None)),scalar(row.hidden_by),
                    scalar(row.entity_category),scalar(row.device_class),scalar(row.original_device_class),
                    [(key,exists(key)) for key in row_labels],parent_fact,allowed,name(row) if allowed else None])
        if anchor_labels is None:return unavailable()
        if any(row.domain!='binary_sensor' and 'habitus_zone' in row.labels and
               (set(row.labels)&anchor_labels)-{'habitus_zone'} for row in snapshot):return unavailable()
        registry_fingerprint=digest.hexdigest()
        if prior is not None and (len(prior)!=7 or prior[6]!=registry_fingerprint):return unavailable('changed')
        configured_refs=None;configured_incomplete=None
        if configured_reference_reader is not None:
            # Even an optimistic visibility witness cannot admit a duplicate,
            # hidden or ambiguously owned registry anchor to the reader.
            owners=[row for row in snapshot if row.entity_id==anchor]
            if len(owners)!=1:return unavailable()
            owner=owners[0]
            if (owner.domain!='binary_sensor' or owner.disabled or owner.hidden_by
                    or 'habitus_zone' not in owner.labels or not exists('habitus_zone')):return unavailable()
            parent=device(owner.device_id) if owner.device_id else None
            if owner.device_id and (parent is None or parent.disabled_by):return unavailable()
            owner_area=owner.area_id or getattr(parent,'area_id',None)
            tags={tag for tag in owner.labels & area_labels.get(owner_area,set()) if tag!='habitus_zone' and exists(tag)}
            if len(tags)!=1:return unavailable()
            tag,=tags
            if any(row is not owner and row.domain=='binary_sensor' and 'habitus_zone' in row.labels and tag in row.labels for row in snapshot):return unavailable()
            # This callback is internal only; request fields cannot choose it.
            # The same bounded registry snapshot and memoized READ/device
            # access feed it after actor, anchor and page admission.
            try:
                offered=configured_reference_reader(tuple(snapshot),readable,device)
                if type(offered) is not dict or len(offered)>512:raise ValueError('configured subset unavailable')
                index={};duplicates=set()
                for row in snapshot:
                    entity=row.entity_id
                    if type(entity) is not str or not _ENTITY.fullmatch(entity):continue
                    if entity in index:duplicates.add(entity)
                    index[entity]=row
                def admitted(entity):
                    row=index.get(entity)
                    if (row is None or entity in duplicates or row.domain!=entity.split('.',1)[0]
                            or row.disabled or row.hidden_by or not readable(entity)):return False
                    parent=device(row.device_id) if row.device_id else None
                    return not row.device_id or (parent is not None and not parent.disabled_by)
                refs={};incomplete=set();pair_budget=4096
                for entity,fact in offered.items():
                    if (type(entity) is not str or not _ENTITY.fullmatch(entity) or not admitted(entity)
                            or index[entity].domain not in ('automation','scene') or 'habitus_zone' in index[entity].labels
                            or type(fact) is not dict or len(fact)!=2 or set(fact)!={'refs','incomplete'}
                            or type(fact['incomplete']) is not bool or type(fact['refs']) not in (list,tuple)
                            or len(fact['refs'])>_DISCOVERY_MAX_REFS):raise ValueError('invalid configured subset')
                    if len(fact['refs'])>pair_budget:raise ValueError('configured pair budget')
                    pair_budget-=len(fact['refs'])
                    if fact['incomplete']:incomplete.add(entity)
                    pairs=set()
                    for pair in fact['refs']:
                        if (type(pair) not in (list,tuple) or len(pair)!=2 or type(pair[0]) is not str
                                or pair[0] not in _DISCOVERY_ROLES or type(pair[1]) is not str or not _ENTITY.fullmatch(pair[1])
                                or pair[1]==entity or (index[entity].domain=='scene')!=(pair[0]=='scene_member')):
                            incomplete.add(entity);continue
                        role,subject=pair
                        if (not admitted(subject) or 'habitus_zone' in index[subject].labels and not (subject==anchor and role in ('trigger','condition'))):
                            incomplete.add(entity);continue
                        pairs.add((role,subject))
                    refs[entity]=tuple(sorted(pairs))
                configured_refs=refs;configured_incomplete=incomplete
                update(['configured_subset','available',[(entity,refs[entity],entity in incomplete) for entity in sorted(refs)]])
            except (AttributeError,KeyError,TypeError,ValueError,OverflowError,RecursionError):
                configured_refs=None;configured_incomplete=None
                update(['configured_subset','unavailable'])
        fingerprint=digest.hexdigest()
        if prior is not None and prior[4]!=fingerprint:return unavailable('changed')
        result=project_admin_zone_discovery(snapshot,anchor=anchor,area_labels=area_labels,is_admin=True,
            device_lookup=device,can_read=readable,name_for=name,label_exists=exists,zone_visible=lambda selected:selected==anchor,
            configured_refs=configured_refs,configured_incomplete=configured_incomplete,
            query=query,domain=domain,limit=limit,offset=offset,revision=prior[5] if prior is not None else None)
        if result.get('status')!='available':return result
        pure_revision=result.pop('revision');next_offset=result['next_offset']
        # Expose only an opaque one-use next-page witness, never the snapshot
        # digest or a token when the page is already terminal.
        result['revision']=leases.issue(lease_scope,(query,domain,limit,next_offset,fingerprint,pure_revision,registry_fingerprint)) if next_offset is not None else None
        if next_offset is not None and result['revision'] is None:return unavailable()
        return result
    except (AttributeError,KeyError,TypeError,ValueError,OverflowError):
        return unavailable()
