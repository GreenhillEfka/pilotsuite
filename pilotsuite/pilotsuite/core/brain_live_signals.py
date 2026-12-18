"""Ephemeral opt-in sensor pulses. No state values, recorder writes or causal claims."""
import asyncio
from datetime import datetime


class LiveSignals:
    def __init__(self):
        self.listeners = {}
        self.generation = 0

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
