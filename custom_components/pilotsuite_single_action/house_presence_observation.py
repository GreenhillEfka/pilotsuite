"""Count only current authorized workspace presence-anchor reports.

No other entity/state reads, people, physical occupancy inference, history,
whole-house completeness, confidence, mood, activity inference or scores.
"""
import re

_ANCHOR = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}\Z")
_VISUAL = re.compile(r"registry:[a-f0-9]{32}\Z")


def project_house_presence(zones):
    """Bounded view of explicit on/off/unknown for distinct visible anchors.

    An anchor is a configured HA occupancy/presence report, not a person
    count, proof of physical absence, or an attestation of all configured
    Habitus zones. Missing/invalid projection is different from explicitly
    reported unknown state or an empty authorized projection.
    """
    result = {"basis": "authorized_workspace_presence_anchors_only", "status": "unavailable"}
    if type(zones) is not list or len(zones) > 128:
        return result
    seen, visuals = set(), set()
    counts = {"present": 0, "absent": 0, "unknown": 0}
    labels = {"on": "present", "off": "absent", "unknown": "unknown"}
    for row in zones:
        if type(row) is not dict:
            return result
        anchor, state, visual = row.get("anchor"), row.get("state"), row.get("visual_id")
        if (type(anchor) is not str or _ANCHOR.fullmatch(anchor) is None or anchor in seen
                or type(state) is not str or state not in labels
                or visual is not None and (type(visual) is not str or _VISUAL.fullmatch(visual) is None or visual in visuals)):
            return result
        seen.add(anchor)
        if visual is not None:
            visuals.add(visual)
        counts[labels[state]] += 1
    total = len(seen)
    status = ("empty_visible_scope" if total == 0 else
              "unknown" if counts["unknown"] == total else
              "partial" if counts["unknown"] else "observed")
    return {**result, "status": status, "visible_anchors": total, **counts}
