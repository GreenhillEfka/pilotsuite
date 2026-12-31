"""User-local Brain region preferences. No HA requests or house values."""
from collections import Counter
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

MAX_ZONES = 1024
MAX_BYTES = 192 * 1024  # Bounded position hashes and retained opt-outs.
SLOTS = tuple(base + (f"~{level}" if level else "")
              for level in range(1 + (MAX_ZONES - 1) // len(SHAPES))
              for base in sorted(SHAPES))[:MAX_ZONES]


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
    except FileNotFoundError:
        return {}
    except OSError:
        return None
    try:
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX_BYTES:
            return None
        saved = json.loads(path.read_bytes(), object_pairs_hook=unique)
        if not isinstance(saved, dict) or not saved.keys() <= set(SLOTS) | {"without_shape"}:
            return None
        skipped = saved.get("without_shape", [])
        if not isinstance(skipped, list) or len(skipped) > MAX_ZONES:
            return None
        ids = [v for k, v in saved.items() if k != "without_shape"] + skipped
        if (all(isinstance(v, str) and re.fullmatch(r"[a-f0-9]{64}", v) for v in ids)
                and len(set(ids)) == len(ids)):
            return saved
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
        self.saved = {s: k for s, k in (self.record or {}).items() if s != "without_shape"}
        self.skipped = set((self.record or {}).get("without_shape", ()))
        self.automatic = False

    def options(self):
        names = {identity: shape for shape, identity in self.saved.items()
                 if self.automatic or shape in SHAPES}
        anchors = sorted(self.allowed.items()) if self.automatic else self.allowed.items()
        result = dict(layout_ref=self.ref,
                      slots=[dict(zone_id=z, label_id=t, shape_id=names[identity])
                             for (z, t), identity in anchors if identity in names])
        if self.automatic:
            result["layout_overflow"] = []  # Older readers expect this field.
            # Absent zones retain their positions. Expose only the shape keys.
            result["layout_reserved"] = sorted(self.saved.keys() - {row["shape_id"] for row in result["slots"]})
            if self.record is None:
                result["layout_unavailable"] = True
        return result

    def _fill(self):
        # Balance new claims by base. Existing positions, including temporarily
        # absent anchors, are reserved. A hole never renumbers its neighbours.
        chosen = dict(self.saved)
        used = set(chosen.values()) | self.skipped
        counts = Counter(shape.partition("~")[0] for shape in chosen)
        for _, identity in sorted(self.allowed.items()):
            if identity in used:
                continue
            if len(chosen) >= MAX_ZONES:
                raise ValueError
            base = min(SHAPES, key=lambda s: (counts[s], s))
            shape, index = base, 0
            while shape in chosen:
                index += 1
                shape = f"{base}~{index}"
            chosen[shape] = identity
            counts[base] += 1
        return chosen

    def autofill(self):
        """Installed App only, after the existing authorized snapshot."""
        self.automatic = True
        if len(self.allowed) > MAX_ZONES:
            self.record, self.saved = None, {}
        if self.record is not None:
            try:
                filled = self._fill()
                if filled != self.saved:
                    self._commit(filled, self.skipped)
            except (OSError, ValueError):
                # Only publish confirmed positions. A fresh snapshot can retry.
                self.record = None
        return self.options()

    def save(self, data):
        limit = MAX_ZONES if self.automatic else len(SHAPES)
        if (time.monotonic() >= self.until or not isinstance(data, dict)
                or data.keys() != {"ref", "slots"} or data["ref"] != self.ref
                or not isinstance(data["slots"], list) or len(data["slots"]) > limit):
            raise ValueError
        permitted = SHAPES
        if self.automatic:
            # Previously confirmed high-numbered positions survive shrinkage.
            permitted = set(SLOTS[:max(len(SHAPES), len(self.allowed))]) | self.saved.keys()
        elif self.saved.keys() - SHAPES:
            raise ValueError
        chosen = {}
        for row in data["slots"]:
            if (not isinstance(row, dict) or row.keys() != {"zone_id", "label_id", "shape_id"}
                    or not all(isinstance(x, str) for x in row.values())):
                raise ValueError
            identity = self.allowed.get((row["zone_id"], row["label_id"]))
            shape = row["shape_id"]
            if not identity or shape not in permitted or shape in chosen or identity in chosen.values():
                raise ValueError
            chosen[shape] = identity
        active = set(self.allowed.values())
        reserved = {s: k for s, k in self.saved.items() if k not in active}
        if reserved.keys() & chosen.keys():
            raise ValueError
        chosen.update(reserved)
        skipped = self.skipped - set(chosen.values())
        if self.automatic:
            # All current positions were offered. Omitting one means "Ohne Form".
            skipped.update(set(self.saved.values()) - set(chosen.values()))
        try:
            self._commit(chosen, skipped)
        except OSError as error:
            if not self.automatic:
                raise
            raise ValueError from error  # Local layout failure, not HA unavailability.
        self.ref = secrets.token_urlsafe(18)
        return self.options()

    def _commit(self, chosen, skipped):
        if (self.record is None or len(skipped) > MAX_ZONES or len(chosen) > MAX_ZONES
                or read_choices(self.path) != self.record):
            raise ValueError
        record = dict(chosen)
        if skipped:
            record["without_shape"] = sorted(skipped)
        if record != self.record:
            self._write(record)
            self.record, self.saved, self.skipped = record, chosen, skipped

    def _write(self, record):
        payload = json.dumps(record, sort_keys=True, separators=(",", ":")).encode()
        if len(payload) > MAX_BYTES:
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
