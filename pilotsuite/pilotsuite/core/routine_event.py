"""Conservative opportunity observer; raw HA identifiers never enter its receipts."""
from datetime import datetime
from zoneinfo import ZoneInfo
from .routine_discovery import Opportunity


class RoutineObserver:
    def __init__(self, scope, timezone, window_seconds=30, *, phases=None):
        if type(window_seconds) is not int or not 5 <= window_seconds <= 180:
            raise ValueError('Observation window out of range')
        self.scope, self.zone, self.window = scope, ZoneInfo(timezone), window_seconds
        self.phases = tuple(phases or ((0,'night'), (360,'morning'), (660,'midday'),
                                     (900,'afternoon'), (1080,'evening'), (1320,'night')))
        if (self.phases[0][0] != 0 or self.phases != tuple(sorted(self.phases))
                or len({minute for minute, _ in self.phases}) != len(self.phases)
                or any(not 0 <= minute < 1440 or period not in
                       ('morning','midday','afternoon','evening','night') for minute,period in self.phases)):
            raise ValueError('Invalid reviewed phases')
        self.active = None
        self.output = None
        self.calls = {}

    def seed_output(self, state):
        self.output = state if state in ('on','off') else None

    def _finish(self, status=None):
        if self.active is None:
            return []
        day, period, _, status_seen = self.active
        if self.calls and status_seen == 'observed_no_action':
            status_seen = 'unknown'
        self.active = None
        self.calls.clear()
        return [Opportunity(self.scope, day, period, status or status_seen)]

    def expire(self, now):
        return self._finish() if self.active and now >= self.active[2] else []

    def disconnect(self, now):
        self.output = None
        self.calls.clear()
        return self._finish('unknown')

    def service(self, event, now):
        out = self.expire(now)
        if not self.active or event.get('domain') != 'light' or event.get('service') != 'turn_on':
            return out
        context = event.get('context') or {}
        data = event.get('service_data') or {}
        if not isinstance(context, dict) or not isinstance(data, dict):
            return out
        if data.get('entity_id') not in (self.scope.output_id, [self.scope.output_id]):
            return out
        identity, actor = context.get('id'), context.get('user_id')
        if not isinstance(identity, str) or not identity or len(identity) > 128:
            return out
        if len(self.calls) >= 16 or identity in self.calls:
            self.active[3] = 'unknown'
            return out
        self.calls[identity] = actor if isinstance(actor,str) and 0 < len(actor) <= 128 and not context.get('parent_id') else None
        return out

    def native(self, now):
        """Only call with separately attested native competition for this exact output."""
        out = self.expire(now)
        if self.active:
            self.active[3] = 'native_action'
        return out

    def state(self, event, now):
        out = self.expire(now)
        entity = event.get('entity_id')
        if entity not in (self.scope.input_id, self.scope.output_id):
            return out
        old, new = event.get('old_state') or {}, event.get('new_state') or {}
        if not isinstance(old,dict) or not isinstance(new,dict):
            return out + self.disconnect(now)
        before, after = old.get('state'), new.get('state')
        try:
            stamp = datetime.fromisoformat(new['last_changed'])
            fresh = stamp.utcoffset() is not None and 0 <= now-stamp.timestamp() <= 5
        except (ValueError,TypeError,KeyError,OverflowError):
            fresh = False
        if entity == self.scope.input_id:
            if before == after:
                return out
            if (before,after) != ('off','on') or not fresh:
                return out + self._finish('unknown')
            if self.active:
                out.extend(self._finish('unknown'))
            if self.output == 'off':
                local = stamp.astimezone(self.zone)
                minute = local.hour*60 + local.minute
                period = next(p for m,p in reversed(self.phases) if m <= minute)
                self.active = [local.date(),period,now+self.window,'observed_no_action']
            return out
        prior = self.output
        self.seed_output(after if fresh or before == after == prior else None)
        if not self.active or before == after == prior:
            return out
        if self.active[3] == 'native_action':
            return out
        context = new.get('context') or {}
        actor = self.calls.pop(context.get('id'), None) if isinstance(context,dict) and isinstance(context.get('id'),str) else None
        if (self.active[3] == 'observed_no_action' and fresh and prior == before == 'off' and after == 'on'
                and actor is not None and actor == context.get('user_id') and not context.get('parent_id')):
            self.active[3] = 'manual_on'
        else:
            self.active[3] = 'unknown'
        return out
