"""Private in-process evidence for direct, confirmed native lamp submissions."""
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timedelta
import re

_LIGHT = re.compile(r'light\.[a-z0-9_]{1,128}\Z')
_CONTEXT = re.compile(r'[A-Za-z0-9_-]{1,128}\Z')


@dataclass(frozen=True, slots=True)
class _Record:
    actor: str
    zone: str
    entity: str
    context: str
    started: datetime


class ManualLightWitnesses:
    def __init__(self):
        self._rows = deque(maxlen=4096)

    def record_submitted(self, *, actor, zone, entity, context, started, connection=None):
        if (not isinstance(actor,str) or not actor or not isinstance(zone,str) or not zone
                or not isinstance(entity,str) or not _LIGHT.fullmatch(entity)
                or getattr(context,'user_id',None)!=actor or getattr(context,'parent_id',False) is not None
                or not isinstance(getattr(context,'id',None),str) or not _CONTEXT.fullmatch(context.id)
                or not isinstance(started,datetime) or started.utcoffset() is None):
            return False
        self._rows.append(_Record(actor,zone,entity,context.id,started))
        return True

    def scoped_rows(self, *, actor, zone, allowed_lights, start, end):
        """Caller supplies an already authorized target set; results are not effects."""
        if (not isinstance(start,datetime) or not isinstance(end,datetime)
                or start.utcoffset() is None or end.utcoffset() is None
                or not timedelta(0)<end-start<=timedelta(minutes=30)
                or not isinstance(allowed_lights,frozenset) or len(allowed_lights)>128):
            return ()
        return tuple({'at': row.started.isoformat(),'entity':row.entity,
                      'context_id':row.context,'origin':'manual'} for row in self._rows
                     if row.actor==actor and row.zone==zone and row.entity in allowed_lights and start<=row.started<end)
