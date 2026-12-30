"""User-local Brain region preferences. No HA requests or house values."""
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import secrets
import stat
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
    """Missing means first use. Never replace an unreadable or ambiguous record."""
    def unique(items):
        obj = dict(items)
        if len(obj) != len(items):
            raise ValueError
        return obj

    try:
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_size > 4096:
            return None
        saved = json.loads(path.read_bytes(), object_pairs_hook=unique)
        if not isinstance(saved, dict) or not saved.keys() <= SHAPES | {"without_shape"}:
            return None
        skipped = saved.get("without_shape", [])
        if not isinstance(skipped, list):
            return None
        ids = [v for k, v in saved.items() if k in SHAPES] + skipped
        if (all(isinstance(v, str) and re.fullmatch(r"[a-f0-9]{64}", v) for v in ids)
                and len(set(ids)) == len(ids)):
            return saved
    except FileNotFoundError:
        return {}
    except (OSError, ValueError, RecursionError):
        pass
    return None


class Layout:
    """One current, short-lived selection per Ingress user. Caller holds that user's lock."""
    def __init__(self, path, rows, marker):
        self.path = path
        self.ref = secrets.token_urlsafe(18)
        self.until = time.monotonic() + 900
        self.allowed = valid_anchors(rows, marker)
        self.record = read_choices(path)
        self.saved = {s: k for s, k in (self.record or {}).items() if s in SHAPES}
        self.skipped = set((self.record or {}).get("without_shape", ()))
        self.automatic = False

    def options(self):
        names = {identity: shape for shape, identity in self.saved.items()}
        anchors = sorted(self.allowed.items()) if self.automatic else self.allowed.items()
        result = dict(layout_ref=self.ref,
                      slots=[dict(zone_id=z, label_id=t, shape_id=names[identity])
                             for (z, t), identity in anchors if identity in names])
        if self.automatic:
            result["layout_overflow"] = [
                dict(zone_id=z, label_id=t) for (z, t), identity in anchors
                if self.record is not None and identity not in names and identity not in self.skipped]
            if self.record is None:
                result["layout_unavailable"] = True
        return result

    def _fill(self, chosen, skipped):
        # Order by admitted HA identity, never display name, state or row order.
        used = set(chosen.values()) | skipped
        pending = (k for _, k in sorted(self.allowed.items()) if k not in used)
        return chosen | dict(zip(sorted(SHAPES - chosen.keys()), pending))

    def autofill(self):
        """Installed App only, after the existing authorized snapshot."""
        self.automatic = True
        if self.record is not None:
            filled = self._fill(self.saved, self.skipped)
            if filled != self.saved:
                try:
                    self._commit(filled, self.skipped)
                except (OSError, ValueError):
                    # Only publish confirmed positions. A fresh snapshot can retry.
                    self.record = None
        return self.options()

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
        active = set(self.allowed.values())
        reserved = {s: k for s, k in self.saved.items() if k not in active}
        if reserved.keys() & chosen.keys():
            raise ValueError
        chosen.update(reserved)
        skipped = self.skipped - set(chosen.values())
        if self.automatic:
            # Only removing a previously assigned zone means "Ohne Form".
            # Unchanged overflow is still eligible when a region becomes free.
            skipped.update(set(self.saved.values()) - set(chosen.values()))
            chosen = self._fill(chosen, skipped)
        self._commit(chosen, skipped)
        self.ref = secrets.token_urlsafe(18)
        return self.options()

    def _commit(self, chosen, skipped):
        if self.record is None or read_choices(self.path) != self.record:
            raise ValueError
        record = dict(chosen)
        if skipped:
            record["without_shape"] = sorted(skipped)
        if record != self.record:
            self._write(record)
            self.record, self.saved, self.skipped = record, chosen, skipped

    def _write(self, record):
        payload = json.dumps(record, sort_keys=True, separators=(",", ":")).encode()
        if len(payload) > 4096:
            raise ValueError
        # A writable parent alone permits replace() even on a read-only file.
        try:
            if not self.path.lstat().st_mode & stat.S_IWUSR:
                raise ValueError
        except FileNotFoundError:
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=self.path.parent)
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(payload)
                f.flush()
                os.fsync(f.fileno())
            os.replace(tmp, self.path)
        finally:
            Path(tmp).unlink(missing_ok=True)
