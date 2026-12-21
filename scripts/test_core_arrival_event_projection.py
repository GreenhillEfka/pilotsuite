"""Use pinned HA Event/State/Context and the actual native witness buffer."""
from datetime import datetime, timedelta, timezone
from tempfile import TemporaryDirectory
import unittest
from homeassistant.core import Context, Event, HomeAssistant, State
from custom_components.pilotsuite_single_action.arrival_core_events import bind_arrival_event_source, core_arrival_subscriber
from custom_components.pilotsuite_single_action.arrival_observation import Change, Scope
from custom_components.pilotsuite_single_action.manual_light_witnesses import ManualLightWitnesses

SCOPE = Scope("actor", "session", "revision", "binary_sensor.occupancy", ("light.desk",))
START = datetime(2026, 12, 21, tzinfo=timezone.utc)
LIGHT = SCOPE.lights[0]


class Projection(unittest.TestCase):
    def setUp(self):
        self.witness = ManualLightWitnesses()
        self.manual = Context(id="fixture_command", user_id=SCOPE.actor)
        self.rows = []
        def track(keys, forward):
            self.assertEqual(keys, (SCOPE.anchor, LIGHT))
            self.forward = forward
            return lambda: None
        self.subscribe = core_arrival_subscriber(SCOPE, witnesses=self.witness, start=START,
            end=START+timedelta(seconds=30), track=track)
        self.subscribe((SCOPE.anchor, LIGHT), self.rows.append)

    def send(self, entity=LIGHT, before="off", after="on", attrs=None, context=None):
        at = START+timedelta(seconds=5)
        self.forward(Event("state_changed", dict(entity_id=entity, old_state=State(entity, before),
            new_state=State(entity, after, attrs, last_updated=at, context=context))))

    def test_exact_native_receipt_required(self):
        self.send(context=self.manual)
        self.assertEqual(self.rows.pop(), Change(LIGHT, "off", "on"))
        self.witness.record_submitted(actor=SCOPE.actor, zone=SCOPE.anchor, entity=LIGHT,
                                      context=self.manual, started=START)
        self.send(context=self.manual)
        self.assertEqual(self.rows.pop(), Change(LIGHT, "off", "on", "manual"))
        self.send(SCOPE.anchor, context=self.manual)
        self.assertEqual(self.rows.pop(), Change(SCOPE.anchor, "off", "on"))

    def test_missing_and_unavailable_or_outside_scope_are_gaps(self):
        self.send(after="unavailable")
        self.send(attrs={"restored": True})
        self.send("light.unassigned")
        self.forward(Event("state_changed", dict(entity_id=LIGHT, old_state=None, new_state=None)))
        self.assertEqual(self.rows, [None] * 4)
        self.send(before="on", attrs={"brightness": 55})
        self.assertEqual(self.rows, [None] * 4)
        with self.assertRaises(ValueError):
            self.subscribe((SCOPE.anchor, "light.unassigned"), self.rows.append)


class ActualCoreSubscription(unittest.IsolatedAsyncioTestCase):
    async def test_native_state_bus_delivers_only_scoped_changes_then_unsubscribes(self):
        with TemporaryDirectory() as directory:
            hass = HomeAssistant(directory)
            try:
                for entity in (SCOPE.anchor, LIGHT, 'light.foreign'):
                    hass.states.async_set(entity, 'off')
                await hass.async_block_till_done()
                now = datetime.now(timezone.utc)
                witnesses = ManualLightWitnesses()
                manual = Context(id="fixture_command", user_id=SCOPE.actor)
                witnesses.record_submitted(actor=SCOPE.actor, zone=SCOPE.anchor,
                                           entity=LIGHT, context=manual, started=now)
                rows = []
                bind = bind_arrival_event_source(hass, SCOPE, witnesses=witnesses,
                                                 start=now, end=now + timedelta(seconds=30))
                stop = bind((SCOPE.anchor, LIGHT), rows.append)
                try:
                    hass.states.async_set('light.foreign', 'on')
                    hass.states.async_set(SCOPE.anchor, 'on')
                    hass.states.async_set(LIGHT, 'on', context=manual)
                    await hass.async_block_till_done()
                    self.assertEqual(rows, [Change(SCOPE.anchor, 'off', 'on'),
                                            Change(LIGHT, 'off', 'on', 'manual')])
                    hass.states.async_remove(LIGHT)
                    await hass.async_block_till_done()
                    self.assertEqual(rows[-1], None)
                finally:
                    stop()
                hass.states.async_set(SCOPE.anchor, 'off')
                await hass.async_block_till_done()
                self.assertEqual(len(rows), 3)
            finally:
                await hass.async_stop(force=True)


if __name__ == "__main__":
    unittest.main()
