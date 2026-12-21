"""Pure parity cases. No HTTP, HA server, credential or device dispatch."""
from pathlib import Path
import runpy
import types
import unittest

run=runpy.run_path(str(Path(__file__).resolve().parents[2] /
                        "custom_components/pilotsuite_single_action/decision_revalidation.py"))["revalidate_decision"]
Data=types.SimpleNamespace


class RevalidationTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.events=[]
        self.live=True
        self.epoch=5
        self.binding_ok=True
        self.source_ok=True
        self.permissions={("binary_sensor.zone","read"),("light.desk","read"),("light.desk","control")}
        self.binding=Data(zone_id="binary_sensor.zone",registry_id="registry")
        self.entry=Data(entity_id="light.desk")
        self.actor=Data(id="operator",permissions=Data(check_entity=lambda entity,action:
                                            (entity,action) in self.permissions))
        self.actors=[self.actor,self.actor]
        async def ledger(fn,key):
            self.events.append("ledger")
            return fn(key)
        async def binding(scope):
            self.events.append("binding")
            return self.binding_ok and scope is self.binding
        self.source=Data(_active=lambda:self.live,_hass=Data(async_add_executor_job=ledger),
                         _ledger=Data(decision=lambda key:self.epoch),_binding_matches=binding,
                         _registry_entry=lambda key:self.entry if key=="registry" else None,
                         peer=Data(domains={"light"},allows=lambda *_:True))

    async def check(self,*,action="turn_on",stamp=None):
        async def principal():
            self.events.append("principal")
            return self.actors.pop(0)
        return await run(self.source,key=("operator","binary_sensor.zone","registry",action,"rev"),
                         binding=self.binding,action=action,stamp=stamp,read_principal=principal,
                         allow_parameter_source=lambda *_:self.source_ok,
                         policy_read="read",policy_control="control")

    async def test_exact_existing_order_and_current_acl(self):
        self.assertEqual(await self.check(),(5,self.entry))
        self.assertEqual(self.events,["ledger","principal","binding","principal"])

    async def test_primary_actor_may_be_revoked_while_binding_read_in_flight(self):
        self.actors[-1]=None
        self.assertIsNone(await self.check())
        self.assertEqual(self.events,["ledger","principal","binding","principal"])

    async def test_stale_epoch_does_not_read_actor_or_submit(self):
        stamp=Data(epoch=4,key=("operator","binary_sensor.zone","registry","turn_on","rev"))
        self.assertIsNone(await self.check(stamp=stamp))
        self.assertEqual(self.events,["ledger"])

    async def test_no_scope_and_target_control_are_not_interchangeable(self):
        self.permissions.remove(("binary_sensor.zone","read"))
        self.assertIsNone(await self.check())
        self.permissions.add(("binary_sensor.zone","read"))
        self.permissions.remove(("light.desk","control"))
        self.actors=[self.actor,self.actor]
        self.assertIsNone(await self.check())

    async def test_special_parameter_source_and_peer_are_independent_gates(self):
        self.source_ok=False
        self.assertIsNone(await self.check(action="set_lux"))
        self.actors=[self.actor,self.actor]
        self.source.peer.allows=lambda *_:False
        self.assertIsNone(await self.check())
