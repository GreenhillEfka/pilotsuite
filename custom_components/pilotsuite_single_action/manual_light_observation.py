"""Short-lived positive observations for opted-in native lamp commands."""
from collections.abc import Mapping
from contextlib import suppress
from datetime import datetime, timedelta
import re

_LIGHT=re.compile(r'light\.[a-z0-9_]{1,128}\Z')
_CONTEXT=re.compile(r'[A-Za-z0-9_-]{1,128}\Z')


def start_manual_light_observation(*, actor, zone, lights, start, end, now,
                                   still_authorized, witnesses, subscribe, expire):
    """Server-owned scope only. Never attest complete history or missing actions."""
    if (type(actor) is not str or not actor or type(zone) is not str or not zone
        or type(lights) is not frozenset or not 1<=len(lights)<=64
        or any(type(entity) is not str or not _LIGHT.fullmatch(entity) for entity in lights)
        or any(not isinstance(when,datetime) or when.utcoffset() is None for when in (start,end))
        or not timedelta(0)<end-start<=timedelta(minutes=30)):
        return None
    rows={}
    cleanup=[]
    closed=False

    def close(*_):
        nonlocal closed
        if closed:return
        closed=True
        rows.clear()
        for remove in cleanup:
            with suppress(Exception):
                remove()
        cleanup.clear()

    def current():
        try:return not closed and start<=now()<end and still_authorized() is True
        except Exception:return False

    def observe(event):
        if not current():close();return
        data=getattr(event,'data',None)
        if not isinstance(data,Mapping):return
        entity=data.get('entity_id')
        before,after=data.get('old_state'),data.get('new_state')
        if (not isinstance(entity,str) or entity not in lights or not before or not after
            or before.entity_id!=entity or after.entity_id!=entity or (before.state,after.state)!=('off','on')
            or any(state.attributes.get('restored') or state.attributes.get('assumed_state') for state in (before,after))):
            return
        context=after.context
        at=after.last_updated
        cid=context.id
        if (context.user_id!=actor or context.parent_id is not None or not isinstance(cid,str)
            or not _CONTEXT.fullmatch(cid) or not isinstance(at,datetime) or at.utcoffset() is None
            or not start<=at<end):
            return
        hits=[row for row in witnesses.scoped_rows(actor=actor,zone=zone,allowed_lights=frozenset({entity}),start=start,end=end)
              if row['context_id']==cid and datetime.fromisoformat(row['at'])<=at]
        if len(hits)!=1:return
        key=(entity,cid)
        row={'at':at.isoformat(),'entity':entity,'before':'off','after':'on','context_id':cid}
        if (key in rows and rows[key]!=row) or (len(rows)>=256 and key not in rows):
            close();return
        rows[key]=row

    def positive_edges():
        if not current():close();return ()
        return tuple(dict(rows[key]) for key in sorted(rows))

    if not current():
        return None
    try:
        # A synchronous notification may already have closed the session.
        for register in (lambda:subscribe(tuple(sorted(lights)),observe),
                         lambda:expire((end-now()).total_seconds(),close)):
            remove=register()
            if closed:
                with suppress(Exception):
                    remove()
                return None
            cleanup.append(remove)
        if not current():close();return None
    except Exception:
        close();return None
    return positive_edges,close
