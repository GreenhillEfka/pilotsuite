"""Ephemeral opt-in sensor pulses and references to separately attested recordings."""
import asyncio
from datetime import datetime


class LiveSignals:
    def __init__(self):
        self.listeners = {}
        self.generation = 0
        self.recent_traces = []

    def open(self, members):
        if not members or len(members) > 1024 or len(self.listeners) >= 4:
            return None
        ticket = asyncio.get_running_loop().create_future()
        self.listeners[ticket] = members
        return ticket

    def close(self, ticket):
        self.listeners.pop(ticket, None)
        if not ticket.done():
            ticket.cancel()

    def disconnect(self):
        self.generation += 1
        self.recent_traces.clear()
        for ticket in self.listeners:
            if not ticket.done():
                ticket.set_result(None)

    def publish(self, event, now):
        entity = event.get('entity_id')
        old, new = event.get('old_state'), event.get('new_state')
        if not self.listeners or not isinstance(old, dict) or not isinstance(new, dict):
            return
        before, after = old.get('state'), new.get('state')
        if (not isinstance(before, str) or not isinstance(after, str)
                or before == after or before in ('unknown', 'unavailable')
                or after in ('unknown', 'unavailable')):
            return
        try:
            stamp = datetime.fromisoformat(new['last_changed'])
            if stamp.tzinfo is None or not 0 <= now - stamp.timestamp() <= 5:
                return
        except (KeyError, ValueError, TypeError, OverflowError):
            return
        for ticket, members in self.listeners.items():
            if not ticket.done() and entity in members:
                ticket.set_result((entity, members[entity], stamp.timestamp()))

    def recorded(self, scope, now):
        """Called only after admission to and successful commit of the private archive."""
        if scope['mode'] != 'recording':
            return
        from .brain_reviewed_playback import _key
        self.recent_traces.append((_key(scope), dict(scope), now))
        self.recent_traces = self.recent_traces[-16:]
        for ticket, members in self.listeners.items():
            if not ticket.done() and scope['signal'] in members:
                ticket.set_result(('trace_ready',))

    def last_trace(self, binding, now, exclude=None):
        zone, revision, areas, members = binding
        for key, scope, received in reversed(self.recent_traces):
            if (0 <= now-received <= 20
                    and (zone, revision) == (scope['zone_id'], scope['zone_revision'])
                    and scope['area_id'] in areas and scope['signal'] in members):
                return key if key != exclude else None
        return None
