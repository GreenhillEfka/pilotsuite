"""Disposable Core state bus; no external or household calls."""
from datetime import datetime, timedelta, timezone
import unittest

from homeassistant.core import Context, HomeAssistant
from custom_components.pilotsuite_single_action.arrival_observation import Scope
from custom_components.pilotsuite_single_action.manual_light_witnesses import ManualLightWitnesses
from custom_components.pilotsuite_single_action.native_arrival_diagnostic import start_arrival_diagnostic

SCOPE = Scope("actor", "connection", "scope-rev", "binary_sensor.lab", ("light.desk", "light.spare"))


class NativeDiagnosticTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.hass = HomeAssistant("/tmp")
        self.allowed = True
        self.clock = 1
        self.witness = ManualLightWitnesses()
        for entity in (SCOPE.anchor, *SCOPE.lights):
            self.hass.states.async_set(entity, "off")
        await self.hass.async_block_till_done()

    def open(self, opt=True):
        return start_arrival_diagnostic(self.hass, SCOPE, opted_in=opt,
            still_authorized=lambda scope: self.allowed and scope == SCOPE,
            witnesses=self.witness, clock=lambda: self.clock)

    async def state(self, entity, state, *, receipt=False):
        self.clock += 1
        context = Context(user_id=SCOPE.actor)
        if receipt:
            self.witness.record_submitted(actor=SCOPE.actor, zone=SCOPE.anchor,
                entity=entity, context=context, started=datetime.now(timezone.utc))
        self.hass.states.async_set(entity, state, context=context)
        await self.hass.async_block_till_done()

    async def test_native_receipt_once_per_arrival_and_no_denominator(self):
        self.assertIsNone(self.open(opt=False))
        read, close = self.open()
        self.addCleanup(close)
        await self.state("light.desk", "on", receipt=True)
        self.assertEqual(read()["attested_arrival_count"], 0)
        await self.state("light.desk", "off")
        await self.state(SCOPE.anchor, "on")
        await self.state("light.desk", "on")  # user context alone
        self.assertEqual(read()["attested_arrival_count"], 0)
        await self.state("light.spare", "on", receipt=True)
        await self.state("light.desk", "off")
        await self.state("light.desk", "on", receipt=True)
        self.assertEqual(read(), {"attested_arrival_count": 1, "complete_coverage": False,
                                  "proposal_supported": False})
        self.allowed = False
        self.assertIsNone(read())

    async def test_distinct_closed_groups_and_per_target_threshold(self):
        read, close = self.open()
        self.addCleanup(close)
        for group in range(3):
            await self.state(SCOPE.anchor, "on")
            await self.state("light.desk", "on", receipt=True)
            await self.state("light.desk", "off")
            await self.state("light.desk", "on", receipt=True)
            if group == 0:
                await self.state("light.spare", "on", receipt=True)
            rows = read().get("arrival_draft_readiness", {}).get("targets", [])
            self.assertFalse(any(row["ready_for_review"] for row in rows))
            await self.state(SCOPE.anchor, "off")
            await self.state("light.desk", "off")
        self.assertEqual(read()["arrival_draft_readiness"], {
            "minimum_distinct_completed_arrivals": 3,
            "targets": [
                {"entity":"light.desk","attested_completed_arrivals":3,"ready_for_review":True},
                {"entity":"light.spare","attested_completed_arrivals":1,"ready_for_review":False},
            ],
        })
        await self.state(SCOPE.anchor, "unavailable")
        self.assertIsNone(read())

    async def test_unavailable_discards_and_stops_observation(self):
        read, close = self.open()
        self.addCleanup(close)
        await self.state(SCOPE.anchor, "on")
        await self.state("light.desk", "on", receipt=True)
        self.assertEqual(read()["attested_arrival_count"], 1)
        await self.state(SCOPE.anchor, "unavailable")
        self.assertIsNone(read())
        await self.state(SCOPE.anchor, "off")
        self.assertIsNone(read())


if __name__ == "__main__":
    unittest.main()
