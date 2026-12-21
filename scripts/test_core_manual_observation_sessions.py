"""Exercise the private lifecycle with controlled Core-like subscriptions."""
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
import unittest

from custom_components.pilotsuite_single_action.manual_light_witnesses import ManualLightWitnesses
from custom_components.pilotsuite_single_action.manual_observation_sessions import LightObservationScope, ManualObservationSessions


class Connection:
    def __init__(self):
        self.user = SimpleNamespace(id='test-actor')
        self.refresh_token_id = 'fake-token'
        self.subscriptions = {}

    def disconnect(self):
        for key, drop in list(self.subscriptions.items()):
            drop()
            del self.subscriptions[key]


class SessionsTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.conn = Connection()
        self.callbacks = []
        self.stops = []
        self.wait = None
        self.entered = asyncio.Event()
        self.scope = LightObservationScope('test-actor', 'binary_sensor.test', 'rev1', frozenset({'light.lab'}))
        self.manager = ManualObservationSessions(witnesses=ManualLightWitnesses(),
            now=lambda: datetime.now(timezone.utc), resolve_scope=self.resolve,
            still_allowed=lambda connection, scope: self.scope == scope,
            subscribe=self.subscribe, expire=self.expire)
        self.addCleanup(self.manager.close_all)

    async def resolve(self, conn, zone):
        self.entered.set()
        if self.wait:
            await self.wait.wait()
        return self.scope

    def subscribe(self, entities, cb):
        self.assertEqual(entities, ('light.lab',))
        return lambda: self.stops.append('subscription')

    def expire(self, delay, cb):
        self.callbacks.append(cb)
        return lambda: self.stops.append('timer')

    async def test_disconnect_while_fresh_scope_is_pending(self):
        self.wait = asyncio.Event()
        task = asyncio.create_task(self.manager.open(self.conn, self.scope.zone))
        await self.entered.wait()
        self.conn.disconnect()
        self.wait.set()
        self.assertFalse(await task)
        self.assertEqual(self.callbacks, [])
        self.assertEqual(self.conn.subscriptions, {})

    async def test_old_timer_cannot_close_replacement(self):
        self.assertTrue(await self.manager.open(self.conn, self.scope.zone))
        first = self.callbacks[-1]
        self.assertTrue(await self.manager.open(self.conn, self.scope.zone))
        first()
        self.assertEqual(await self.manager.positives(self.conn, self.scope.zone), ())
        self.callbacks[-1]()
        self.assertIsNone(await self.manager.positives(self.conn, self.scope.zone))

    async def test_changed_scope_and_empty_lights(self):
        self.assertTrue(await self.manager.open(self.conn, self.scope.zone))
        self.scope = LightObservationScope('test-actor', self.scope.zone, 'rev2', frozenset())
        self.assertIsNone(await self.manager.positives(self.conn, self.scope.zone))
        self.assertFalse(await self.manager.open(self.conn, self.scope.zone))
        self.assertEqual(self.conn.subscriptions, {})

    async def test_disconnected_active_session_cannot_be_read(self):
        self.assertTrue(await self.manager.open(self.conn, self.scope.zone))
        self.conn.disconnect()
        self.assertIsNone(await self.manager.positives(self.conn, self.scope.zone))
        self.assertEqual(self.stops, ['subscription', 'timer'])


class NativeGatewayTest(unittest.IsolatedAsyncioTestCase):
    async def test_native_gateway_is_opt_in_and_actor_bound(self):
        from unittest.mock import AsyncMock, Mock, patch
        from time import time
        from custom_components.pilotsuite_single_action import native_manual_observations as native
        conn, other = Connection(), Connection()
        allowed = {"binary_sensor.test", "light.lab"}
        for connection in (conn, other):
            connection.user.is_active, connection.user.system_generated = True, False
            connection.user.permissions = SimpleNamespace(check_entity=lambda entity, _mode: entity in allowed)
            connection.send_result = Mock()
            connection.send_error = Mock()
        other.user.id = "different-user"
        auth = SimpleNamespace(async_get_refresh_token=lambda _: SimpleNamespace(user=conn.user,expire_at=time()+60))
        hass = SimpleNamespace(auth=auth,bus=SimpleNamespace(async_listen_once=Mock()))
        source = SimpleNamespace(_active=lambda:True, _principal=AsyncMock(side_effect=lambda client:client.user))
        registry = SimpleNamespace(async_get=lambda entity:SimpleNamespace(platform="fixture"))
        with patch.object(native.ws,"async_register_command") as register, \
             patch.object(native,"async_track_state_change_event",return_value=lambda:None) as track, \
             patch.object(native,"async_call_later",return_value=lambda:None):
            kwargs = dict(registry=registry,workspace_listing=lambda *args:{"members":
                               [{"entity":"light.lab"},{"entity":"light.outside"}]},
                          current=lambda *args:(SimpleNamespace(revision="revision"),None),
                          policy_read="read",policy_control="control")
            native.register_manual_observations(hass,source,None,**kwargs)
            register.assert_not_called()
            native.register_manual_observations(hass,source,ManualLightWitnesses(),**kwargs)
            handler = register.call_args.args[1].__wrapped__

            async def invoke(client, operation, anchor="binary_sensor.test"):
                await handler(hass,client,{"id":1,"operation":operation,"anchor":anchor})

            await invoke(conn,"start",anchor="binary_sensor.other")
            track.assert_not_called()
            await invoke(conn,"start")
            self.assertEqual(track.call_args.args[1],("light.lab",))
            await invoke(other,"read")
            other.send_result.assert_not_called()
            await invoke(conn,"read")
            payload = conn.send_result.call_args.args[1]
            self.assertEqual(payload,{"status":"observing","positive_count":0,"complete_coverage":False})
            allowed.remove("light.lab")
            await invoke(conn,"read")
            conn.send_error.assert_called_with(1,"unavailable","Observation is unavailable")
            self.assertEqual(conn.subscriptions,{})


    async def test_native_arrival_count_uses_existing_opt_in_and_core_state_bus(self):
        from datetime import datetime, timezone
        from time import time
        from unittest.mock import AsyncMock, Mock, patch
        from homeassistant.core import Context, HomeAssistant
        from custom_components.pilotsuite_single_action import native_manual_observations as native

        hass = HomeAssistant("/tmp")
        conn = Connection()
        allowed = {"binary_sensor.test", "light.lab"}
        conn.user.is_active, conn.user.system_generated = True, False
        conn.user.permissions = SimpleNamespace(check_entity=lambda entity, _mode: entity in allowed)
        conn.send_result, conn.send_error = Mock(), Mock()
        hass.auth = SimpleNamespace(async_get_refresh_token=lambda _: SimpleNamespace(user=conn.user, expire_at=time()+60))
        source = SimpleNamespace(_active=lambda:True, _principal=AsyncMock(side_effect=lambda client:client.user))
        registry = SimpleNamespace(async_get=lambda entity:SimpleNamespace(platform="fixture"))
        witnesses = ManualLightWitnesses()
        for entity in allowed:
            hass.states.async_set(entity, "off")
        await hass.async_block_till_done()

        with patch.object(native.ws, "async_register_command") as register:
            native.register_manual_observations(hass, source, witnesses, registry=registry,
                workspace_listing=lambda *args:{"members":[{"entity":"light.lab"},{"entity":"light.outside"}]},
                current=lambda *args:(SimpleNamespace(revision="revision"), None),
                policy_read="read",policy_control="control")
            handler = register.call_args.args[1].__wrapped__

        async def invoke(operation):
            await handler(hass, conn, {"id":1,"operation":operation,"anchor":"binary_sensor.test"})

        await invoke("read")
        conn.send_result.assert_not_called()
        await invoke("start")
        self.addAsyncCleanup(invoke, "stop")
        self.assertNotIn("attested_arrival_count", conn.send_result.call_args.args[1])
        hass.states.async_set("binary_sensor.test", "on")
        await hass.async_block_till_done()
        ctx = Context(user_id=conn.user.id)
        self.assertTrue(witnesses.record_submitted(actor=conn.user.id,zone="binary_sensor.test",
            entity="light.lab",context=ctx,started=datetime.now(timezone.utc)))
        hass.states.async_set("light.outside", "on", context=ctx)
        hass.states.async_set("light.lab", "on", context=ctx)
        await hass.async_block_till_done()
        await invoke("read")
        self.assertEqual(conn.send_result.call_args.args[1], {
            "status":"observing", "positive_count":1,"complete_coverage":False,"attested_arrival_count":1,
        })
        hass.states.async_set("binary_sensor.test", "off")
        await hass.async_block_till_done()
        await invoke("read")
        self.assertEqual(conn.send_result.call_args.args[1]["arrival_draft_readiness"], {
            "minimum_distinct_completed_arrivals":3,
            "targets":[{"entity":"light.lab", "attested_completed_arrivals":1,"ready_for_review":False}],
        })
        for _ in range(2):
            hass.states.async_set("light.lab", "off")
            hass.states.async_set("binary_sensor.test", "on")
            await hass.async_block_till_done()
            ctx = Context(user_id=conn.user.id)
            self.assertTrue(witnesses.record_submitted(actor=conn.user.id,zone="binary_sensor.test",
                entity="light.lab",context=ctx,started=datetime.now(timezone.utc)))
            hass.states.async_set("light.lab", "on", context=ctx)
            await hass.async_block_till_done()
            hass.states.async_set("binary_sensor.test", "off")
            await hass.async_block_till_done()
        await invoke("read")
        ready_payload = conn.send_result.call_args.args[1]
        self.assertEqual(ready_payload["arrival_draft_readiness"], {
            "minimum_distinct_completed_arrivals":3,
            "targets":[{"entity":"light.lab", "attested_completed_arrivals":3,"ready_for_review":True}],
        })
        from os import environ
        if fixture_path := environ.get("PILOTSUITE_ARRIVAL_RESPONSE"):
            from pathlib import Path
            import json
            Path(fixture_path).write_text(json.dumps(ready_payload), encoding="utf-8")
        hass.states.async_set("binary_sensor.test", "unavailable")
        await hass.async_block_till_done()
        await invoke("read")
        self.assertEqual(conn.send_result.call_args.args[1], {
            "status":"observing", "positive_count":3,"complete_coverage":False,
        })
        conn.disconnect()
        await invoke("read")
        conn.send_error.assert_called_with(1,"unavailable","Observation is unavailable")


if __name__ == '__main__':
    unittest.main()
