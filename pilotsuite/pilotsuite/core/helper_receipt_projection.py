"""Private structural receipt projection of the existing helper JSONL.

No writer, HA request, permission/ownership grant, adoption, action, replay or
recovery. Local plaintext is not an authenticated transaction log. Even a
perfectly coherent forged chain can satisfy structural checks; matching a
fresh caller-supplied readback is a distinct, non-authoritative fact.
"""
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from math import isfinite
import re
from uuid import UUID

MAX_BYTES=256*1024
MAX_LINES=256
MAX_LINE_BYTES=16*1024
MAX_BEFORE=64
SCHEMA="pilotsuite/helper-receipt/1"
_ID=re.compile(r"[a-z0-9_]{1,128}\Z")
_ENTITY=re.compile(r"timer\.[a-z0-9_]{1,128}\Z")
_HEX=re.compile(r"[a-f0-9]{32}\Z")
_ZONE=re.compile(r"[a-z0-9_.-]{1,128}\Z")
_DURATION=re.compile(r"(?:0|[1-9][0-9]{0,3}):[0-5][0-9]:[0-5][0-9]\Z")
_EVENTS={"prepared","acknowledged","readback_verified","conflict","unknown"}
_REASONS={"preexisting","identity_mismatch","ack_missing","readback_mismatch","scope_changed","unavailable"}
_BASIS="local_plaintext_structural_consistency_only"


@dataclass(frozen=True)
class TimerTuple:
    storage_id: str
    name: str
    duration: str
    restore: bool


@dataclass(frozen=True)
class TimerIdentity:
    timer: TimerTuple
    entity_id: str
    registry_id: str


@dataclass(frozen=True)
class ReceiptScope:
    actor: str
    zone_id: str
    revision: int
    wanted: TimerTuple


@dataclass(frozen=True)
class SuppliedReadback:
    """Caller-supplied observation, not a permission attestation by this code."""
    scope: ReceiptScope
    identity: TimerIdentity
    observed_at: datetime
    authorized: bool


def _utc(value):
    try:
        if type(value) is str:value=datetime.fromisoformat(value)
        if type(value) is not datetime or value.utcoffset() is None:return None
        return value.astimezone(timezone.utc)
    except (ValueError,TypeError,OverflowError):return None


def _name(value):
    return (type(value) is str and 0<len(value)<=120 and value==value.strip()
            and all(ord(c)>=32 and ord(c)!=127 for c in value))


def _clean_timer(timer):
    return (type(timer) is TimerTuple and type(timer.storage_id) is str and _ID.fullmatch(timer.storage_id)
            and _name(timer.name) and type(timer.duration) is str and _DURATION.fullmatch(timer.duration)
            and type(timer.restore) is bool)


def _timer(value):
    if type(value) is not dict or set(value)!={"storage_id","name","duration","restore"}:return None
    item=TimerTuple(**value)
    return item if _clean_timer(item) else None


def _clean_identity(value):
    return (type(value) is TimerIdentity and _clean_timer(value.timer)
            and type(value.entity_id) is str and _ENTITY.fullmatch(value.entity_id)
            and type(value.registry_id) is str and _HEX.fullmatch(value.registry_id))


def _identity(value):
    if type(value) is not dict or set(value)!={"timer","entity_id","registry_id"}:return None
    item=TimerIdentity(_timer(value["timer"]),value["entity_id"],value["registry_id"])
    return item if _clean_identity(item) else None


def _valid_scope(scope):
    return (type(scope) is ReceiptScope and type(scope.actor) is str and _HEX.fullmatch(scope.actor)
            and type(scope.zone_id) is str and _ZONE.fullmatch(scope.zone_id)
            and type(scope.revision) is int and 0<=scope.revision<=2**53-1
            and _clean_timer(scope.wanted) and re.fullmatch(r"pilotsuite_[a-z0-9_]{1,80}",scope.wanted.storage_id)
            # This deliberately models only the internal-name create stage.
            # Display-name rename is a different, still unreviewed receipt.
            and scope.wanted.name==scope.wanted.storage_id
            and scope.wanted.duration=="0:05:00" and scope.wanted.restore is True)


def _scope(details):
    item=ReceiptScope(details["actor"],details["zone_id"],details["revision"],_timer(details["wanted"]))
    return item if _valid_scope(item) else None


def _before(value):
    if type(value) is not list or len(value)>MAX_BEFORE:return None
    rows=tuple(_identity(row) for row in value)
    if any(row is None for row in rows):return None
    for keys in ([row.timer.storage_id for row in rows],[row.entity_id for row in rows],[row.registry_id for row in rows]):
        if len(set(keys))!=len(keys):return None
    return rows


def _absent(before,wanted):
    return all(row.timer.storage_id!=wanted.storage_id and row.timer.name!=wanted.name
               and row.entity_id!="timer."+wanted.storage_id for row in before)


def _uuid(value):
    try:return type(value) is str and str(UUID(value))==value
    except (TypeError,ValueError,AttributeError):return False


def _unique_pairs(pairs):
    result={}
    for key,value in pairs:
        if key in result:raise ValueError("duplicate JSON key")
        result[key]=value
    return result


def _reject_constant(_):raise ValueError("nonfinite JSON value")


def _finite_float(value):
    out=float(value)
    if not isfinite(out):raise ValueError("nonfinite JSON float")
    return out


@dataclass(frozen=True)
class _JournalReceipt:
    scope: ReceiptScope
    state: str
    identity: TimerIdentity | None
    verified_at: datetime | None


def _versioned(records):
    """Retain the terminal stage even without verified identity; malformed order raises."""
    first_scope=None;before=None;ack=None;identity=None;previous=None;state=None
    common={"schema","actor","zone_id","revision","wanted"}
    for at,event,details in records:
        if details.get("schema")!=SCHEMA or event not in _EVENTS or previous is not None and at<=previous:
            raise ValueError("version or ordering")
        fields={"prepared":{"before"},"acknowledged":{"ack"},"readback_verified":{"readback"},
                "conflict":{"reason"},"unknown":{"reason"}}[event]
        if set(details)!=common|fields:raise ValueError("event shape")
        scope=_scope(details)
        if scope is None or first_scope is not None and scope!=first_scope:raise ValueError("scope")
        previous=at
        if state is None and event=="prepared":
            first_scope=scope;before=_before(details["before"])
            if before is None:raise ValueError("before image")
        elif state=="prepared" and event=="acknowledged":
            ack=_timer(details["ack"])
            if not _absent(before,scope.wanted) or ack!=scope.wanted:raise ValueError("ack")
        elif state=="acknowledged" and event=="readback_verified":
            identity=_identity(details["readback"])
            if (identity is None or identity.timer!=ack
                    or any(row.registry_id==identity.registry_id or row.entity_id==identity.entity_id for row in before)):
                raise ValueError("readback")
        elif state in ("prepared","acknowledged") and event in ("conflict","unknown"):
            if type(details["reason"]) is not str or details["reason"] not in _REASONS:raise ValueError("reason")
        else:raise ValueError("replay, reorder or nonterminal extension")
        state=event
    return _JournalReceipt(first_scope,state,identity if state=="readback_verified" else None,
                           previous if state=="readback_verified" else None)


def _parse(raw):
    if (type(raw) is not bytes or not raw or len(raw)>MAX_BYTES or not raw.endswith(b"\n")):
        raise ValueError("missing, oversized or partial file")
    lines=raw.split(b"\n")[:-1]
    if len(lines)>MAX_LINES:raise ValueError("line cap")
    groups={};positions={};seen=set();previous=None
    for ordinal,line in enumerate(lines):
        if not line or len(line)>MAX_LINE_BYTES or line in seen:raise ValueError("empty, oversized or replayed line")
        seen.add(line)
        obj=json.loads(line.decode("utf-8",errors="strict"),object_pairs_hook=_unique_pairs,parse_constant=_reject_constant,parse_float=_finite_float)
        if type(obj) is not dict or set(obj)!={"type","event","transaction_id","release","at","details"}:
            raise ValueError("envelope")
        if (obj["type"]!="helper_transaction" or not _uuid(obj["transaction_id"])
                or type(obj["event"]) is not str or not re.fullmatch(r"[a-z_]{1,48}",obj["event"])
                or not _name(obj["release"]) or type(obj["details"]) is not dict
                or type(obj["at"]) is not str or _utc(obj["at"]) is None):
            raise ValueError("envelope values")
        at=_utc(obj["at"])
        if previous is not None and at<previous:raise ValueError("journal reordered")
        previous=at
        details=obj["details"]
        key=obj["transaction_id"]
        groups.setdefault(key,[]).append((at,obj["event"],details))
        positions[key]=(positions.get(key,(ordinal,ordinal))[0],ordinal)
    result={};verified_registries=set();uncertain_names=set();prior_end={};accepted={}
    for key,records in groups.items():
        modes={"schema" in details for _,_,details in records}
        if len(modes)!=1:raise ValueError("mixed legacy and versioned transaction")
        if True in modes:
            receipt=_versioned(records)
            identity=receipt.identity
            if identity is not None:
                # The same immutable registry UUID cannot be proof that two
                # distinct transactions each created a new original entity.
                # A reused storage name with a different UUID is not itself
                # the same identity; neither chain establishes ownership.
                if identity.registry_id in verified_registries:
                    raise ValueError("registry UUID claimed by distinct creation receipts")
                verified_registries.add(identity.registry_id)
            # New transactions cannot silently stand in for an uncertain
            # creation of the same intended internal storage/name. The scope
            # validator requires those two names to be identical; compare by
            # name regardless of actor, zone or requested revision. File order
            # also distinguishes interleaving with equal envelope timestamps.
            name=receipt.scope.wanted.storage_id
            start,end=positions[key]
            overlap=prior_end.get(name,-1)>=start
            if receipt.state!="readback_verified" or overlap:
                uncertain_names.add(name)
            if overlap:
                # Earlier first-event order does not make an overlapping
                # verified claim independent. Revoke that structural result
                # too, but keep completed-before-new-start historical chains.
                for prior_key,prior_verified_end in accepted.get(name,{}).copy().items():
                    if prior_verified_end>=start:
                        result.pop(prior_key,None);accepted[name].pop(prior_key)
            prior_end[name]=max(prior_end.get(name,-1),end)
            # There is no supported reconciliation event in this schema; an
            # otherwise coherent later chain cannot clear this ambiguity.
            if name not in uncertain_names and identity is not None:
                result[key]=(receipt.scope,identity,receipt.verified_at)
                accepted.setdefault(name,{})[key]=end
        # Exact old envelopes are history only. Their arbitrary old details
        # are never promoted to the new structural transaction contract.
    return result


def project_helper_receipt(raw, *, transaction_id, expected, current=None, now=None):
    """Strictly bounded pure projection; no privilege or authenticated proof."""
    result={"basis":_BASIS,"status":"unresolved","historical_receipt_verified":False,
            "current_identity_matches":False,"ownership_verified":False,"permissions_verified":False}
    if not _uuid(transaction_id) or not _valid_scope(expected):return result
    try:
        scope,identity,verified_at=_parse(raw).get(transaction_id,(None,None,None))
    except (ValueError,TypeError,UnicodeError,OverflowError,RecursionError,KeyError):return result
    now=_utc(now) if type(now) is datetime else None
    if scope!=expected or identity is None or now is not None and verified_at>now:return result
    result["historical_receipt_verified"]=True
    if (type(current) is SuppliedReadback and current.authorized is True and current.scope==expected
            and _clean_identity(current.identity) and current.identity==identity
            and type(current.observed_at) is datetime and now is not None):
        at=_utc(current.observed_at)
        if at is not None and verified_at<=at and 0<=(now-at).total_seconds()<=30:
            result["current_identity_matches"]=True
            result["status"]="structurally_consistent"
    # Regardless of coherence, this plaintext is not authority, ownership or
    # a reason to create, link, rename, delete, retry or recover any helper.
    return result
