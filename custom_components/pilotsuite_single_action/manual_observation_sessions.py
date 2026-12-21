"""Private, connection-bound lifecycle for positive manual-light observations."""
import asyncio
from contextlib import suppress
from dataclasses import dataclass
from datetime import timedelta

from .manual_light_observation import start_manual_light_observation


@dataclass(frozen=True, slots=True)
class LightObservationScope:
    actor: str
    zone: str
    revision: str
    lights: frozenset[str]


class ManualObservationSessions:
    def __init__(self, *, witnesses, now, resolve_scope, still_allowed, subscribe, expire, start_arrivals=None):
        self._witnesses = witnesses
        self._now = now
        self._resolve_scope = resolve_scope
        self._still_allowed = still_allowed
        self._subscribe = subscribe
        self._expire = expire
        self._start_arrivals = start_arrivals
        self._lock = asyncio.Lock()
        self._sessions = {}
        self._key = ('pilotsuite', 'manual-light-observation', id(self))

    @staticmethod
    def _identity(connection):
        actor = getattr(getattr(connection, 'user', None), 'id', None)
        token = getattr(connection, 'refresh_token_id', None)
        if isinstance(actor, str) and actor and isinstance(token, str) and token:
            return actor, token
        return None

    def close(self, connection):
        entry = self._sessions.pop(connection, None)
        if entry is not None:
            connection.subscriptions.pop(self._key, None)
            entry[3]()

    def close_all(self):
        for connection in tuple(self._sessions):
            self.close(connection)

    async def open(self, connection, zone, *, duration_minutes=15):
        if (self._witnesses is None or type(zone) is not str or not zone
                or type(duration_minutes) is not int or not 1 <= duration_minutes <= 30):
            return False
        identity = self._identity(connection)
        subscriptions = getattr(connection, 'subscriptions', None)
        if identity is None or not isinstance(subscriptions, dict):
            return False
        pending = self._key + ('opening',)
        if pending in subscriptions:
            return False
        live = True

        def opening_closed():
            nonlocal live
            live = False

        # Fence the entire async open, including the wait for the capacity lock.
        subscriptions[pending] = opening_closed
        try:
            async with self._lock:
                if not live or (connection not in self._sessions and len(self._sessions) >= 8):
                    return False
                try:
                    scope = await self._resolve_scope(connection, zone)
                except Exception:
                    return False
                if (not live or self._identity(connection) != identity
                        or not isinstance(scope, LightObservationScope)
                        or (scope.actor, scope.zone) != (identity[0], zone) or not scope.revision):
                    return False
                self.close(connection)
                if self._key in subscriptions:
                    return False
                lease = None

                def allowed():
                    return self._identity(connection) == identity and self._still_allowed(connection, scope) is True

                def timed(delay, fn):
                    def finish(*args):
                        fn(*args)
                        if lease is not None and self._sessions.get(connection) is lease:
                            self.close(connection)
                    return self._expire(delay, finish)

                start = self._now()
                observer = start_manual_light_observation(
                    actor=scope.actor, zone=scope.zone, lights=scope.lights,
                    start=start, end=start + timedelta(minutes=duration_minutes), now=self._now,
                    still_authorized=allowed, witnesses=self._witnesses,
                    subscribe=self._subscribe, expire=timed,
                )
                if observer is None:
                    return False
                read, stop_lights = observer
                arrivals = None
                if duration_minutes == 15 and self._start_arrivals is not None:
                    # Same explicit Start and exact native permission/connection guard.
                    # Diagnostic capability failure never upgrades positive lamp history.
                    with suppress(Exception):
                        arrivals = self._start_arrivals(scope, identity[1], allowed)

                def stop():
                    try:
                        stop_lights()
                    finally:
                        if arrivals is not None:
                            arrivals[1]()

                lease = identity, scope, read, stop, arrivals
                self._sessions[connection] = lease

                def disconnected():
                    # Core removes the subscription key after executing this callback.
                    if self._sessions.get(connection) is lease:
                        del self._sessions[connection]
                        stop()

                subscriptions[self._key] = disconnected
                return True
        finally:
            if subscriptions.get(pending) is opening_closed:
                del subscriptions[pending]

    async def positives(self, connection, zone, *, include_arrivals=False):
        entry = self._sessions.get(connection)
        if entry is None or entry[1].zone != zone:
            return None
        identity, scope, read, _, arrivals = entry
        if self._identity(connection) != identity:
            self.close(connection)
            return None
        try:
            fresh = await self._resolve_scope(connection, zone)
        except Exception:
            fresh = None
        if self._sessions.get(connection) is not entry:
            return None
        if fresh != scope or self._identity(connection) != identity:
            self.close(connection)
            return None
        try:
            acceptable = self._still_allowed(connection, scope) is True
        except Exception:
            acceptable = False
        if not acceptable:
            self.close(connection)
            return None
        rows = read()
        if not include_arrivals:
            return rows
        payload = {"status": "observing", "positive_count": len(rows), "complete_coverage": False}
        if arrivals is not None:
            with suppress(Exception):
                result = arrivals[0]()
                count = result.get("attested_arrival_count") if isinstance(result, dict) else None
                if type(count) is int and 0 <= count <= 2048:
                    payload["attested_arrival_count"] = count
                    readiness = result.get("arrival_draft_readiness")
                    if isinstance(readiness, dict):
                        threshold = readiness.get("minimum_distinct_completed_arrivals")
                        targets = readiness.get("targets")
                        if type(threshold) is int and 2 <= threshold <= 2048 and isinstance(targets, list):
                            bounded = {}
                            for row in targets[:len(scope.lights)]:
                                if not isinstance(row, dict):
                                    continue
                                entity, n = row.get("entity"), row.get("attested_completed_arrivals")
                                if isinstance(entity, str) and entity in scope.lights and type(n) is int and 1 <= n <= count:
                                    bounded[entity] = {"entity": entity, "attested_completed_arrivals": n,
                                                       "ready_for_review": n >= threshold}
                            if bounded:
                                payload["arrival_draft_readiness"] = {
                                    "minimum_distinct_completed_arrivals": threshold,
                                    "targets": [bounded[key] for key in sorted(bounded)],
                                }
        return payload
