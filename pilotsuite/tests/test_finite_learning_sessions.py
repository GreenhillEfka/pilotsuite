"""Finite enrollment and only derived durable summaries (isolated storage)."""
import asyncio
import copy
from datetime import datetime,timedelta,timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType,SimpleNamespace
from unittest import IsolatedAsyncioTestCase

ROOT=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action"
package=ModuleType("finite_learning_fixture");package.__path__=[str(ROOT)];sys.modules[package.__name__]=package
manager=importlib.import_module(package.__name__+".finite_learning_sessions")
arrival=importlib.import_module(package.__name__+".arrival_observation")
source=importlib.import_module(package.__name__+".native_reconciled_arrivals")
ANCHOR="binary_sensor.demo"
LIGHT="light.demo"
REV="a"*64
SCOPE=arrival.Scope("actor","session",REV,ANCHOR,(LIGHT,))


class Store:
    def __init__(self):self.data=None;self.saves=0;self.loads=0
    async def async_load(self):self.loads+=1;return copy.deepcopy(self.data)
    async def async_save(self,value):self.saves+=1;self.data=copy.deepcopy(value)


class EnrollmentTests(IsolatedAsyncioTestCase):
    def begin(self,store=None):
        self.now=datetime(2026,1,1,tzinfo=timezone.utc)
        self.store=store or Store();self.connection=SimpleNamespace(subscriptions={})
        self.scope=SCOPE;self.allowed=True;self.starts=self.cancels=0;self.fire=None
        self.result=(arrival.Episode((LIGHT,)),arrival.Episode(()))
        async def resolve(connection,anchor):
            return self.scope if connection is self.connection and anchor==ANCHOR and self.allowed else None
        def allowed(connection,scope):return self.allowed and connection is self.connection and scope==self.scope
        def observer(scope,lease):
            self.starts+=1
            self.assertTrue(lease(scope))
            async def finish():return self.result if lease(scope) else None
            def cancel():self.cancels+=1
            return source.ReconciledArrivalSource(finish,cancel,self.now,self.now+timedelta(seconds=30))
        def schedule(delay,fire):self.assertEqual(delay,30.25);self.fire=fire;return lambda:None
        self.manager=manager.FiniteLearningSessions(store=self.store,resolve=resolve,allowed=allowed,start_observer=observer,
            schedule=schedule,now=lambda:self.now,seconds=30)
    async def call(self,op,confirmed=False,revision=REV):
        return await self.manager.command(self.connection,ANCHOR,op,revision,confirmed)

    async def test_explicit_enrollment_start_complete_and_reload(self):
        self.begin()
        self.assertEqual((await self.call("status"))["status"],"available")
        self.assertIsNone(await self.call("start"));self.assertIsNone(await self.call("enroll"))
        self.assertEqual(self.starts,0);self.assertEqual(self.store.saves,0)
        self.assertEqual((await self.call("enroll",True))["status"],"enrolled")
        self.assertIsNone(await self.call("start",revision="b"*64))
        self.assertEqual((await self.call("start"))["status"],"observing")
        self.assertEqual(self.starts,1)
        self.now+=timedelta(seconds=31);await self.fire()
        status=await self.call("status")
        self.assertEqual(status["summary"]["windows"],1)
        self.assertEqual(status["summary"]["episodes"],2)
        self.assertEqual(status["summary"]["per_light"],[{"entity":LIGHT,"attested_manual_arrivals":1}])
        self.assertEqual(self.store.saves,2)
        self.assertNotIn("actor",str(self.store.data));self.assertNotIn("session",str(self.store.data))
        await self.fire();self.assertEqual(self.store.saves,2)
        store=self.store;self.begin(store)
        self.assertEqual((await self.call("status"))["summary"]["episodes"],2)
        self.assertIsNone(await self.call("start")) # overlapping old window
        self.assertEqual((await self.call("revoke",True))["status"],"available")
        self.assertIsNone(await self.call("start"))
        self.assertEqual((await self.call("status"))["summary"]["episodes"],2)

    async def test_accounting_only_on_authorized_status_uses_same_profile(self):
        self.begin()
        empty=await self.call("status")
        self.assertNotIn("summary",empty)
        enrolled=await self.call("enroll",True)
        self.assertNotIn("observation_accounting",enrolled["summary"])
        reads,self_saves=self.store.loads,self.store.saves
        summary=(await self.call("status"))["summary"]
        accounting=summary["observation_accounting"]
        self.assertEqual(accounting["enrolled_lights"],1)
        self.assertIsNone(accounting["review_eligible_lights"])
        self.assertEqual(accounting["accepted_arrival_episodes"],0)
        self.assertEqual((self.store.loads,self.store.saves),(reads,self_saves))
        self.assertEqual(self.starts,0)
        started=await self.call("start")
        self.assertNotIn("observation_accounting",started["summary"])
        during=(await self.call("status"))["summary"]["observation_accounting"]
        self.assertEqual(during["completed_windows"],0)
        self.now+=timedelta(seconds=31);await self.fire()
        reads,self_saves=self.store.loads,self.store.saves
        complete=(await self.call("status"))["summary"]["observation_accounting"]
        self.assertEqual((complete["completed_windows"],complete["accepted_arrival_episodes"]), (1,2))
        self.assertEqual(complete["continuous_coverage"],"unavailable")
        self.assertEqual(complete["performance_quality"],"unavailable")
        self.assertEqual((self.store.loads,self.store.saves),(reads,self_saves))
        self.assertEqual(self.starts,1)
        self.scope=arrival.Scope("another","session",REV,ANCHOR,(LIGHT,))
        self.assertNotIn("summary",await self.call("status"))
        self.scope=SCOPE;self.allowed=False
        self.assertIsNone(await self.call("status"))
        self.allowed=True;await self.call("revoke",True)
        self.assertNotIn("observation_accounting",(await self.call("status"))["summary"])

    async def test_stop_disconnect_revocation_and_incomplete_never_save(self):
        for fault in ("stop","disconnect","scope","none"):
            self.begin();await self.call("enroll",True);await self.call("start")
            if fault=="stop":await self.call("stop")
            elif fault=="disconnect":self.connection.subscriptions[self.manager.subscription_key]()
            elif fault=="scope":self.allowed=False
            else:self.result=None
            self.now+=timedelta(seconds=31);await self.fire()
            self.assertEqual(self.store.saves,1)
            self.assertEqual(self.starts,1)
            self.assertEqual(self.cancels,1)
            self.assertIsNone(self.manager.active)
        self.assertEqual((await self.call("status"))["status"],"incomplete")

    async def test_disconnect_during_pending_completion_discards_result(self):
        self.begin();await self.call("enroll",True);await self.call("start")
        active=self.manager.active
        release=asyncio.get_running_loop().create_future()
        async def late():return await release
        active.finish=late
        completing=asyncio.create_task(self.fire())
        await asyncio.sleep(0)
        self.connection.subscriptions[self.manager.subscription_key]()
        release.set_result(self.result)
        await completing
        self.assertEqual(self.store.saves,1)
        self.assertIsNone(self.manager.active)
        self.assertEqual((await self.call("status"))["summary"]["windows"],0)

    async def test_opening_disconnect_during_pending_marker_never_starts(self):
        self.begin()
        self.scope=arrival.Scope("actor","session",REV,ANCHOR,(LIGHT,),(LIGHT,))
        profile=manager.empty_profile(self.scope)
        for day in (1,2,3):
            start=self.now+timedelta(days=day)
            profile=manager.add_window(profile,self.scope,(arrival.Episode((LIGHT,)),),start,start+timedelta(seconds=30))
        self.now+=timedelta(days=4)
        self.store.data={"schema":1,"profiles":{manager.profile_key(self.scope):profile}}
        self.assertTrue((await self.call("status"))["summary"]["review"]["lights"][0]["recommend"])
        release=asyncio.get_running_loop().create_future()
        saving=asyncio.Event()
        async def hold(value):
            saving.set();await release;self.store.data=copy.deepcopy(value)
        self.store.async_save=hold
        starting=asyncio.create_task(self.call("start"))
        await saving.wait()
        pending=self.manager.subscription_key+("pending",)
        self.connection.subscriptions[pending]()
        release.set_result(None)
        self.assertIsNone(await starting)
        self.assertEqual(self.starts,0)
        self.assertFalse((await self.call("status"))["summary"]["review"]["lights"][0]["recommend"])
        self.assertTrue(self.store.data["profiles"][manager.profile_key(self.scope)]["review"]["blocked"])

    async def test_malformed_storage_never_enrolls(self):
        self.begin()
        self.store.data={"schema":True,"profiles":{}}
        self.assertIsNone(await self.call("enroll",True))
        self.assertEqual(self.store.saves,0)
        self.assertEqual(self.starts,0)

    async def test_enrollment_bound_to_actor_zone_revision(self):
        self.begin();await self.call("enroll",True)
        self.scope=arrival.Scope("actor","session","b"*64,ANCHOR,(LIGHT,))
        self.assertEqual((await self.call("status",revision="b"*64))["status"],"available")
        self.assertIsNone(await self.call("start",revision="b"*64))
        self.assertEqual(self.starts,0)
