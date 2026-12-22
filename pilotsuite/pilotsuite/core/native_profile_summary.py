"""Read-only projection of an existing App profile onto one confirmed HA zone."""
import re

ANCHOR = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}")


def project_native_profile(anchor, inventory, saved):
    """Use only the existing inventory binding and its matching saved revision.

    Both sources must come from the same authorized read. This function is not
    an authorization check or a route; no source is loaded or mutated here.
    """
    unavailable = {"status": "unavailable"}
    if (not isinstance(anchor, str) or not ANCHOR.fullmatch(anchor)
            or not isinstance(inventory, dict) or inventory.get("source_status") != "current"
            or inventory.get("native_objects_status") == "limit_exceeded"
            or not isinstance(inventory.get("items"), list)):
        return unavailable
    matches = [row for row in inventory["items"]
               if isinstance(row, dict) and row.get("anchor_id") == anchor]
    if len(matches) > 1:
        return {"status": "ambiguous"}
    if not matches:
        return unavailable
    row, = matches
    if row.get("status") == "ambiguous":
        return {"status": "ambiguous"}
    if row.get("native_anchor_valid") is not True:
        return unavailable
    tags = row.get("area_labels")
    if not isinstance(tags, list):
        return unavailable
    label_ids = {tag["label_id"] for tag in tags if isinstance(tag, dict)
                 and tag.get("status") == "confirmed" and isinstance(tag.get("label_id"), str)}
    if len(label_ids) != 1 or any(isinstance(tag, dict) and tag.get("status") == "ambiguous" for tag in tags):
        return {"status": "ambiguous"}
    label, = label_ids
    if not isinstance(saved, (tuple, list)):
        return unavailable
    if any(not isinstance(pair, (tuple, list)) or len(pair) != 2 or
           not isinstance(pair[0], dict) or not isinstance(pair[1], dict) for pair in saved):
        return unavailable
    claims = [(zone, profile) for zone, profile in saved if profile.get("label_id") == label]
    if len(claims) > 1:
        return {"status": "ambiguous"}
    if not claims:
        if row.get("status") == "open" and row.get("reason") == "saved_zone_label_not_confirmed":
            # Never mistake an orphaned/mismatched saved anchor for verified absence.
            area = row.get("area_id")
            if not isinstance(area, str) or not area:
                return unavailable
            for zone, profile in saved:
                members, areas = profile.get("members"), zone.get("area_ids")
                if not isinstance(members, dict) or not isinstance(areas, list):
                    return unavailable
                if anchor in members or area in areas:
                    return {"status": "ambiguous"}
            return {"status": "empty"}
        return unavailable
    zone, _ = claims[0]
    name = zone.get("name")
    revision = zone.get("revision")
    if (row.get("status") != "bound" or row.get("reason") != "saved_label_and_anchor_confirmed"
            or not isinstance(zone.get("zone_id"), str) or not zone["zone_id"]
            or row.get("zone_id") != zone["zone_id"] or type(revision) is not int
            or revision < 0 or type(row.get("revision")) is not int or row["revision"] != revision):
        return {"status": "ambiguous"}
    area = row.get("area_id")
    if (not isinstance(area, str) or not area or not isinstance(zone.get("area_ids"), list)
            or area not in zone["area_ids"] or type(zone.get("enabled")) is not bool
            or not isinstance(name, str) or not name.strip() or len(name) > 80):
        return unavailable
    return {"status": "matched", "name": name, "evaluation_active": zone["enabled"]}
