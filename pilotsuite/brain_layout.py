"""Only explicitly confirmed visual preferences. No HA requests or house values."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
import time

DESIGN = "ps-brain-13-v1:"
SHAPES = {DESIGN + side + "-" + part + "-" + height
          for side in ("L", "R") for part in ("front", "mid", "rear")
          for height in ("upper", "lower")} | {DESIGN + "C-crown"}


def valid_anchors(rows, marker):
    states = {s["entity_id"]: s for s in rows["states"]}
    known = {item["label_id"] for item in rows["labels"]}
    result = {}
    for item in rows["entities"]:
        eid = item["entity_id"]
        tags = item["labels"]
        registry_id = item.get("id")
        if (not eid.startswith("binary_sensor.") or marker not in tags or len(tags) != 2
                or not isinstance(registry_id, str) or not re.fullmatch(r"[a-f0-9]{32}", registry_id)):
            continue
        label = next((t for t in tags if t != marker), None)
        kind = states[eid].get("attributes", {}).get("device_class") or item.get("device_class") or item.get("original_device_class")
        if label not in known or kind not in ("occupancy", "presence"):
            continue
        key = ("ha-zone-" + registry_id, label)
        result[key] = sha256(json.dumps([marker, *key], separators=(",", ":")).encode()).hexdigest()
    return result


def read_choices(path):
    try:
        if path.stat().st_size > 4096:
            return {}
        saved = json.loads(path.read_bytes())
        if (isinstance(saved, dict) and saved.keys() <= SHAPES
                and all(isinstance(v, str) and re.fullmatch(r"[a-f0-9]{64}", v) for v in saved.values())
                and len(set(saved.values())) == len(saved)):
            return saved
    except (OSError, ValueError):
        pass
    return {}


class Layout:
    """One current, short-lived selection per Ingress user. Caller holds that user's lock."""
    def __init__(self, path, rows, marker):
        self.path = path
        self.ref = secrets.token_urlsafe(18)
        self.until = time.monotonic() + 900
        self.allowed = valid_anchors(rows, marker)
        self.saved = read_choices(path)

    def options(self):
        names = {identity: shape for shape, identity in self.saved.items()}
        return dict(layout_ref=self.ref,
                    slots=[dict(zone_id=z, label_id=t, shape_id=names[identity])
                           for (z, t), identity in self.allowed.items() if identity in names])

    def save(self, data):
        if (time.monotonic() >= self.until or not isinstance(data, dict)
                or data.keys() != {"ref", "slots"} or data["ref"] != self.ref
                or not isinstance(data["slots"], list) or len(data["slots"]) > len(SHAPES)):
            raise ValueError
        chosen = {}
        for row in data["slots"]:
            if (not isinstance(row, dict) or row.keys() != {"zone_id", "label_id", "shape_id"}
                    or not all(isinstance(x, str) for x in row.values())):
                raise ValueError
            identity = self.allowed.get((row["zone_id"], row["label_id"]))
            shape = row["shape_id"]
            if not identity or shape not in SHAPES or shape in chosen or identity in chosen.values():
                raise ValueError
            chosen[shape] = identity
        # Never erase another zone's hidden preference by simply opening the editor.
        active = set(self.allowed.values())
        chosen = {s: k for s, k in self.saved.items() if k not in active} | chosen
        fd, tmp = tempfile.mkstemp(dir=self.path.parent)
        try:
            with os.fdopen(fd, "w") as f:
                json.dump(chosen, f, sort_keys=True)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)
        finally:
            Path(tmp).unlink(missing_ok=True)
        self.saved = chosen
        self.ref = secrets.token_urlsafe(18)
        return self.options()
