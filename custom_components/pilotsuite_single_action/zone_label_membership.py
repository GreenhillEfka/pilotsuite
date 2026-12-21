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
