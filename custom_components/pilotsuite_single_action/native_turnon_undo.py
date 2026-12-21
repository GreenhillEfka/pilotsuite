"""Private in-session witnesses for one direct light restoration; not Recorder evidence."""
from dataclasses import dataclass
from secrets import token_urlsafe
from time import monotonic


@dataclass(frozen=True, slots=True)
class Witness:
    connection: object
    session: str
    actor: str
    binding: object
    before: object
    context: str
    expiry: float


class NativeTurnOnUndo:
    def __init__(self, *, clock=monotonic):
        self._clock=clock
        self._rows={}

    def record(self,connection,binding,before,context):
        now=self._clock()
        for key,row in tuple(self._rows.items()):
            if row.expiry<=now:self._rows.pop(key)
        actor=connection.user.id
        session=connection.refresh_token_id
        if not session or before.state!='off' or len(self._rows)>=128:return None
        key=token_urlsafe(24)
        self._rows[key]=Witness(connection,session,actor,binding,before,context,now+120)
        return key

    def matches(self,key,connection,binding,state):
        """Check exact witness without spending it; for preview only."""
        row=self._rows.get(key)
        if (row is None or row.expiry<=self._clock() or row.connection is not connection
            or row.session!=connection.refresh_token_id or row.actor!=connection.user.id
            or row.binding!=binding or state is None or state.state!='on'
            or state.context.id!=row.context or state.last_updated<=row.before.last_updated
            or state.attributes.get('assumed_state') or state.attributes.get('restored')):
            return False
        return True

    def server_candidates(self,connection,zone):
        """Short-lived server-side evidence only; never serialize tokens or contexts."""
        session=getattr(connection,'refresh_token_id',None)
        actor=getattr(getattr(connection,'user',None),'id',None)
        if not session or not actor:
            return ()
        now=self._clock()
        return tuple((key,row) for key,row in self._rows.items()
            if row.expiry>now and row.connection is connection and row.session==session
            and row.actor==actor and row.binding.zone_id==zone)

    def consume(self,key,connection,binding,state):
        if not self.matches(key,connection,binding,state):
            return False
        del self._rows[key]
        return True
