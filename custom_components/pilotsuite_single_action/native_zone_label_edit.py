"""One exact native entity label mutation; no device operations or grants."""
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
import json
import re
from secrets import token_urlsafe
from time import monotonic

_ENTITY = re.compile(r"[a-z_]+\.[a-z0-9_]{1,248}\Z")


@dataclass(frozen=True)
class Membership:
    anchor: str
    entity: str
    label: str
    labels: frozenset
    revision: str

    def summary(self):
        return {"anchor":self.anchor,"entity":self.entity,"label":self.label,
                "present":self.label in self.labels,"revision":self.revision}


def bind_membership(anchor, entity, *, lookup, entries, area_for, label_exists, can_read, zone_visible):
    if (not _ENTITY.fullmatch(anchor) or not _ENTITY.fullmatch(entity) or anchor==entity or
            not can_read(anchor) or not can_read(entity) or not zone_visible(anchor)):
        return None
    owner,row=lookup(anchor),lookup(entity)
    if (not owner or not row or owner.domain!="binary_sensor" or
            "habitus_zone" not in owner.labels or owner.hidden_by or owner.disabled or
            row.hidden_by or row.disabled or "habitus_zone" in row.labels or
            not label_exists("habitus_zone")):
        return None

    def zone_tags(candidate):
        area=area_for(candidate)
        return {key for key in candidate.labels & area.labels
                if key!="habitus_zone" and label_exists(key)} if area else set()

    tags=zone_tags(owner)
    if len(tags)!=1:return None
    (tag,)=tags
    if any(other.entity_id!=anchor and other.domain=="binary_sensor" and
           "habitus_zone" in other.labels and tag in zone_tags(other) for other in entries()):
        return None
    labels=frozenset(row.labels)
    revision=sha256(json.dumps([owner.id,row.id,anchor,entity,tag,sorted(labels)],
                              separators=(",",":")).encode()).hexdigest()
    return Membership(anchor,entity,tag,labels,revision)


class LabelPreviews:
    def __init__(self, *, now=monotonic):
        self._now=now
        self._proofs={}

    def _expire(self):
        now=self._now()
        for token,(expires,*_) in tuple(self._proofs.items()):
            if expires<=now:self._proofs.pop(token)

    def issue(self, connection, refresh, actor, scope, desired):
        self._expire()
        for token,plan in tuple(self._proofs.items()):
            if plan[1] is connection:self._proofs.pop(token)
        if len(self._proofs)>=32:return None
        token=token_urlsafe(24)
        self._proofs[token]=(self._now()+60,connection,refresh,actor,scope,desired)
        return token

    def consume(self, token, connection, refresh, actor, scope, desired):
        self._expire()
        plan=self._proofs.get(token) if isinstance(token,str) and len(token)==32 else None
        if not plan or plan[1] is not connection:return False
        self._proofs.pop(token)
        return plan[2:]==(refresh,actor,scope,desired)


def changed_labels(scope, desired):
    """Preserve all other labels, including shared zone memberships."""
    return set(scope.labels | {scope.label} if desired else scope.labels - {scope.label})


# Metadata editing deliberately excludes the label name and ID. PilotSuite and
# external automations may interpret these names; generic editing must not
# silently rename canonical labels or alter any area/device/entity membership.
METADATA_FIELDS = ("description", "icon", "color")


def label_metadata_row(row):
    """Bounded full canonical HA row and exact revision, or no editable row."""
    if row is None:
        return None
    try:
        values = {key: getattr(row, key) for key in ("label_id", "name", *METADATA_FIELDS)}
        if (type(values["label_id"]) is not str or not re.fullmatch(r"[a-z0-9_]{1,256}", values["label_id"])
                or type(values["name"]) is not str or not values["name"].strip() or len(values["name"]) > 256):
            return None
        for key in METADATA_FIELDS:
            value = values[key]
            if value is not None and (type(value) is not str or len(value) > (512 if key == "description" else 128)):
                return None
        for key in ("created_at", "modified_at"):
            stamp = getattr(row, key)
            if not isinstance(stamp, datetime) or stamp.tzinfo is None or stamp.utcoffset() is None:
                return None
            values[key] = stamp.astimezone(timezone.utc).isoformat(timespec="microseconds")
        values["revision"] = sha256(json.dumps(values, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        return values
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None


def metadata_changes(current, requested):
    """Only exact changed metadata fields, never an identity/name or no-op."""
    if (type(requested) is not dict or not requested or not set(requested) <= set(METADATA_FIELDS)
            or any(current.get(key) == value for key, value in requested.items())):
        return None
    # The registered WS schema applies HA's icon/color validators. Reject
    # bounded control characters and oversized values before making a proof.
    for key, value in requested.items():
        if value is not None and (type(value) is not str or len(value) > (512 if key == "description" else 128)
                or any((ord(char) < 32 and (key != "description" or char not in "\n\t")) or ord(char) == 127 for char in value)):
            return None
    return dict(requested)
