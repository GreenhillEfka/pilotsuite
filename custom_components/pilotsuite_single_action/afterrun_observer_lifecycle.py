"""Finite private observer boundary, independent of evidence and device effects."""
from collections.abc import Mapping
from contextlib import suppress
from dataclasses import dataclass

from .afterrun_enrollment import ObserverEnrollment, clear_snapshot
from .afterrun_witness import number

MAX_WINDOW_SECONDS=4*60*60


@dataclass(frozen=True,slots=True)
class Boundary:
    binding: tuple
    generation: int
    starts_wall: float
    starts_mono: float


class ObserverLifecycle:
    def __init__(self):
        self._generation=0
        self._detach=self._boundary=self._last=self._enrolled=None

    def close(self):
        self._generation+=1
        self._boundary=self._last=self._enrolled=None
        detach,self._detach=self._detach,None
        if detach is not None:
            with suppress(Exception):
                detach()

    async def open(self,enrolled,*,explicit,subscribe,resolve,snapshot,clock,consume):
        self.close()
        if explicit is not True or not isinstance(enrolled,ObserverEnrollment):
            return None
        generation=self._generation
        anchor,_,_,helper,timer=enrolled.binding
        watched=frozenset((anchor,helper,timer,*(guard.entity for guard in enrolled.guards)))

        def dispatch(event):
            if generation!=self._generation:
                return
            if self._boundary is None or not isinstance(event,Mapping):
                self.close()
                return
            try:
                wall,mono=clock()
                if not self.heartbeat(binding=enrolled.binding,wall=wall,mono=mono):
                    return
                accepted=consume(event,self._boundary) is True
            except Exception:
                accepted=False
            if not accepted:
                self.close()

        try:
            detach=subscribe(watched,dispatch)
            if not callable(detach):
                self.close()
                return None
            if generation!=self._generation:
                with suppress(Exception):
                    detach()
                return None
            self._detach=detach
            proof=await resolve()
            states=await snapshot(watched)
            confirmed=await resolve()
            if generation!=self._generation:
                return None
            if (proof!=enrolled or confirmed!=enrolled or not isinstance(states,Mapping)
                    or set(states)!=watched or not clear_snapshot(enrolled,binding=enrolled.binding,states=states)):
                self.close()
                return None
            for entity,value in ((anchor,"on"),(timer,"idle"),(helper,None)):
                row=states.get(entity)
                attrs=row.get("attributes") if isinstance(row,Mapping) else None
                if (not isinstance(attrs,Mapping) or row.get("entity_id")!=entity
                        or attrs.get("restored") or attrs.get("assumed_state")):
                    self.close()
                    return None
                actual=row.get("state")
                if value is not None and actual!=value:
                    self.close()
                    return None
                if entity==helper:
                    current=float(actual)
                    if not number(current) or not current.is_integer() or not 5<=current<=30:
                        self.close()
                        return None
            wall,mono=clock()
            if not number(wall) or not number(mono):
                self.close()
                return None
            self._boundary=Boundary(enrolled.binding,generation,wall,mono)
            self._last=wall,mono
            self._enrolled=enrolled
            return self._boundary
        except Exception:
            if generation==self._generation:
                self.close()
            return None
        except BaseException:
            if generation==self._generation:
                self.close()
            raise

    def heartbeat(self,*,binding,wall,mono):
        if self._boundary is None:
            return False
        if binding!=self._boundary.binding or not number(wall) or not number(mono):
            self.close()
            return False
        prior_wall,prior_mono=self._last
        elapsed=mono-prior_mono
        if (not 0<=elapsed<=5 or abs((wall-prior_wall)-elapsed)>1
                or mono-self._boundary.starts_mono>=MAX_WINDOW_SECONDS):
            self.close()
            return False
        self._last=wall,mono
        return True

    async def confirm(self,resolve):
        old,enrollment=self._boundary,self._enrolled
        if old is None:
            return False
        try:
            confirmed=await resolve()
        except Exception:
            confirmed=None
        if old is not self._boundary:
            return False
        if confirmed!=enrollment:
            self.close()
            return False
        return True
