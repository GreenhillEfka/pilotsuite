"""Private, read-only arrival-cohort foundation; not registered with native WS.

The adapter must supply an ordered loss-signalling subscription, an independently
verified synchronous baseline and a scope/lease validator. State events without
verified origin cannot certify manual behaviour. Nothing is persisted or actuated.
"""
from collections.abc import Callable, Mapping
from dataclasses import dataclass
import math
import re


@dataclass(frozen=True)
class Scope:
    actor: str
    session: str
    revision: str
    anchor: str
    lights: tuple[str, ...]
    # None means configured direct rule coverage was not independently resolved.
    review_lights: tuple[str, ...] | None = None


@dataclass(frozen=True)
class Change:
    entity: str
    before: str
    after: str
    # Assigned by the trusted adapter, not by an event or websocket client.
    origin: str = "unknown"


@dataclass(frozen=True)
class Episode:
    # Not a timestamp, duration, raw event or person identifier.
    manual_targets: tuple[str, ...]


class ArrivalObservation:
    """One bounded run, all-or-none evidence; no partial products or retries."""

    def __init__(
        self, scope: Scope, *, opted_in: bool, clock: Callable[[], float],
        lease: Callable[[Scope], bool],
        subscribe: Callable[[tuple[str, ...], Callable[[Change | None], None]], Callable[[], None]],
        baseline: Callable[[tuple[str, ...]], Mapping[str, str]],
        seconds: float = 900, outcome_seconds: float = 30,
    ) -> None:
        self._scope, self._clock, self._lease = scope, clock, lease
        self._episodes: list[Episode] = []
        self._pending: tuple[float, set[str]] | None = None
        self._states: dict[str, str] = {}
        self._stop = None
        self._closed = False
        self._arming = True
        self._events = 0
        self._last = clock()
        self._end = self._last + seconds
        self._outcome_seconds = outcome_seconds
        keys = (scope.anchor, *scope.lights)
        if (
            opted_in is not True or not all((scope.actor, scope.session, scope.revision))
            or not math.isfinite(self._last) or not 1 <= outcome_seconds < seconds <= 900
            or not 1 <= len(scope.lights) <= 32 or len(set(keys)) != len(keys)
            or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,128}", scope.anchor)
            or not all(re.fullmatch(r"light\.[a-z0-9_]{1,128}", key) for key in scope.lights)
        ):
            self.cancel()
            return
        try:
            if not self._authorized():
                self.cancel()
                return
            self._stop = subscribe(keys, self._receive)
            # Even a synchronous callback during subscribe or baseline makes the
            # cut ambiguous; discard rather than manufacture an initial ordering.
            if self._closed:
                self._unsubscribe()
                return
            states = baseline(keys)
            if (self._closed or set(states) != set(keys) or not self._authorized()
                    or any(value not in ("on", "off") for value in states.values())):
                self.cancel()
                return
            self._states = dict(states)
            self._arming = False
        except Exception:
            self.cancel()

    def _authorized(self) -> bool:
        try:
            return self._lease(self._scope) is True
        except Exception:
            return False

    def _unsubscribe(self) -> bool:
        stop, self._stop = self._stop, None
        if stop is not None:
            try:
                stop()
            except Exception:
                return False
        return True

    def cancel(self) -> None:
        self._closed = True
        self._episodes.clear()
        self._pending = None
        self._states.clear()
        self._unsubscribe()

    def _time(self) -> float | None:
        now = self._clock()
        if not math.isfinite(now) or now < self._last:
            self.cancel()
            return None
        self._last = now
        return now

    def _close_episode(self, now: float) -> None:
        if self._pending is not None and now >= self._pending[0]:
            self._episodes.append(Episode(tuple(sorted(self._pending[1]))))
            self._pending = None

    def _receive(self, event: Change | None) -> None:
        if self._closed:
            return
        # A None is a producer coverage break, including disconnect/restart.
        if self._arming or event is None or not self._authorized():
            self.cancel()
            return
        now = self._time()
        if now is None or now > self._end:
            return
        self._events += 1
        self._close_episode(now)
        if (self._events > 2048 or event.entity not in self._states
                or event.before != self._states[event.entity] or event.after not in ("on", "off")
                or event.after == event.before):
            self.cancel()
            return
        self._states[event.entity] = event.after
        if event.entity == self._scope.anchor:
            # A truncated stay, or arrival into already-on targets, could be a
            # false negative. Withhold the run rather than quietly drop that case.
            if self._pending is not None:
                self.cancel()
            elif event.after == "on" and now + self._outcome_seconds <= self._end:
                if any(self._states[key] != "off" for key in self._scope.lights):
                    self.cancel()
                else:
                    self._pending = (now + self._outcome_seconds, set())
        elif self._pending is not None:
            if event.origin != "manual" or event.after != "on":
                self.cancel()
            else:
                self._pending[1].add(event.entity)

    def finish(self, *, coverage: Callable[[Scope, float], bool]) -> tuple[Episode, ...] | None:
        """Consume once; require independent producer coverage through endpoint."""
        if self._closed or self._arming:
            return None
        now = self._time()
        if now is None:
            return None
        if now < self._end:
            return None
        try:
            complete = self._authorized() and coverage(self._scope, self._end) is True
        except Exception:
            complete = False
        if not complete or self._closed:
            self.cancel()
            return None
        self._close_episode(self._end)
        proof = tuple(self._episodes)
        self._closed = True
        stopped = self._unsubscribe()
        self.cancel()
        return proof if stopped and self._authorized() else None
