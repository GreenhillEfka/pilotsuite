"""Exact Recorder proof for the native Undo preview, never general attribution.

HA Core public history removes contexts. Use its pinned Recorder schema to
verify only the bounded projection of rows already obtained through normal
scoped history. Run on the native Recorder executor with a read-only session.
"""
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
import re

from .native_undo_range import RecentSwitch


_LIGHT=re.compile(r"light\.[a-z0-9_]{1,128}")
_CONTEXT=re.compile(r"[0-9A-HJKMNP-TV-Z]{26}")
_CROCKFORD="0123456789ABCDEFGHJKMNPQRSTVWXYZ"


@dataclass(frozen=True,slots=True)
class RecorderProbe:
    entity: str
    at: datetime
    previous: datetime
    context: str


def _context_bin(value):
    if not isinstance(value,str) or not _CONTEXT.fullmatch(value):
        return None
    acc=0
    for ch in value:
        acc=(acc<<5)|_CROCKFORD.index(ch)
    return acc.to_bytes(16,"big") if acc.bit_length()<=128 else None


def exact_recorder_proofs(session,probes):
    """Match exact predecessor and command context, refuse duplicates and old formats."""
    from sqlalchemy import and_,select
    from homeassistant.components.recorder.db_schema import SCHEMA_VERSION,States,StatesMeta

    if SCHEMA_VERSION!=53 or not 1<=len(probes)<=5:
        return frozenset()
    states=States.__table__
    prior=states.alias("undo_prior")
    metadata=StatesMeta.__table__
    proven=set()
    for probe in probes:
        if (type(probe) is not RecorderProbe or not isinstance(probe.entity,str) or not _LIGHT.fullmatch(probe.entity)
            or not isinstance(probe.at,datetime) or probe.at.utcoffset() is None
            or not isinstance(probe.previous,datetime) or probe.previous.utcoffset() is None
            or not probe.previous<probe.at):
            continue
        binary=_context_bin(probe.context)
        if binary is None:
            continue
        at=probe.at.timestamp()
        # NULL last_changed_ts in Core means last_updated_ts, not unknown.
        statement=select(states.c.state,states.c.last_changed_ts,states.c.context_id_bin,
            prior.c.state,prior.c.last_updated_ts).select_from(states.join(
            metadata,metadata.c.metadata_id==states.c.metadata_id).outerjoin(prior,
            and_(states.c.old_state_id==prior.c.state_id,states.c.metadata_id==prior.c.metadata_id))
        ).where(metadata.c.entity_id==probe.entity,states.c.last_updated_ts==at).limit(2)
        candidates=session.execute(statement).all()
        if len(candidates)==1:
            state,changed,context,previous,when=candidates[0]
            if (state=="on" and changed in (None,at) and context==binary
                and previous=="off" and when==probe.previous.timestamp()):
                proven.add(probe)
    return frozenset(proven)


def bind_recent_undo(zone, report, candidates, resolve_live):
    """Return read-only rows and exact probes without trusting a client receipt.

    Pass tuples from NativeTurnOnUndo.server_candidates and a live scoped
    resolver to this function. Apply DB proofs using .materialize only after
    the Recorder executor result and fresh authorization checks.
    """
    if not isinstance(report,Mapping) or report.get("zone")!=zone:
        return None
    rows=report.get("actions")
    if not isinstance(rows,(list,tuple)) or not 1<=len(rows)<=5 or len(candidates)>128:
        return None
    prepared=[]
    for row in rows:
        try:
            if not isinstance(row,Mapping):
                return None
            key=row["id"]
            at=datetime.fromisoformat(row["at"])
            if not isinstance(key,str) or at.utcoffset() is None:
                return None
            entity, separator, suffix=key.partition("|")
            point, separator2, transition=suffix.rpartition("|")
            if not separator or not separator2 or datetime.fromisoformat(point)!=at or transition not in ("off>on","on>off"):
                return None
            recent=RecentSwitch(key,zone,entity,at,None)
            options=[]
            if transition=="off>on" and _LIGHT.fullmatch(entity):
                live=resolve_live(entity)
                if (live is not None and live.entity_id==entity and live.state=="on" and
                    live.last_changed==live.last_updated==at):
                    options=[(wkey,RecorderProbe(entity,at,w.before.last_updated,w.context))
                        for wkey,w in candidates if w.binding.zone_id==zone and
                        w.binding.member_id==entity and w.context==live.context.id and w.before.state=="off"]
            prepared.append((recent,options[0] if len(options)==1 else None))
        except (ValueError,TypeError,AttributeError,KeyError):
            return None
    return BoundRecent(tuple(prepared))


@dataclass(frozen=True,slots=True)
class BoundRecent:
    rows: tuple

    def probes(self):
        return tuple(pair[1] for _,pair in self.rows if pair is not None)

    def materialize(self,proven):
        return tuple(RecentSwitch(row.id,row.zone,row.entity,row.at,pair[0])
            if pair and pair[1] in proven else row for row,pair in self.rows)
