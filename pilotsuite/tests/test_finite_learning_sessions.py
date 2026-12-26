"""Finite enrollment and only derived durable summaries (isolated storage)."""
import asyncio
import ast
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

    async def test_recorder_control_loss_retires_active_light_window_even_after_scope_restoration(self):
        # Actual manager and exact extracted production Registry/Recorder
        # lifecycle callbacks; no HA boot, service action or Recorder read.
        for interim_read in (False,True):
            with self.subTest(interim_read=interim_read):
                self.begin()
                self.scope=arrival.Scope("actor","session",REV,ANCHOR,(LIGHT,),(LIGHT,))
                await self.call("enroll",True);await self.call("start")
                self.now+=timedelta(seconds=31);await self.fire()
                before=await self.call("status")
                self.assertEqual((before["summary"]["windows"],before["summary"]["episodes"]),(1,2))
                self.now+=timedelta(seconds=1)
                self.assertEqual((await self.call("start"))["status"],"observing")
                active=self.manager.active;late=self.fire;timer_cancels=[]
                active.stop_timer=lambda:timer_cancels.append(True)
                durable=copy.deepcopy(self.store.data);saves,loads=self.store.saves,self.store.loads
                self.assertTrue(durable["profiles"][manager.profile_key(self.scope)]["review"]["blocked"])
                tree=ast.parse((ROOT/"native_finite_learning.py").read_text())
                nodes=[node for node in ast.walk(tree) if isinstance(node,ast.FunctionDef)
                       and node.name in ("stopped","route_recorder_changed")]
                self.assertEqual({node.name for node in nodes},{"stopped","route_recorder_changed"})
                ns={"callback":lambda fn:fn,"manager":self.manager,"profile_key":manager.profile_key,
                    "Scope":arrival.Scope,"RouteScope":manager.route.RouteScope}
                exec(compile(ast.Module(body=nodes,type_ignores=[]),str(ROOT/"native_finite_learning.py"),"exec"),ns)
                changed=ns["route_recorder_changed"]
                # The exact existing protected scope is unavailable while Recorder
                # is stopped, then resolves again; absence must remain sticky.
                self.allowed=False;changed(SimpleNamespace(data={"domain":"recorder","service":"disable"}))
                if interim_read:self.assertIsNone(await self.call("status"))
                self.allowed=True;changed(SimpleNamespace(data={"domain":"recorder","service":"enable"}))
                report=await self.call("status")
                self.assertEqual(report["status"],"incomplete","closed Recorder source must not look observing after re-enable")
                self.assertEqual((report["summary"]["windows"],report["summary"]["episodes"]),(1,2))
                self.assertEqual(report["summary"]["review"]["status"],"awaiting_complete_holdout")
                self.assertIsNone(self.manager.active);self.assertNotIn(self.manager.subscription_key,self.connection.subscriptions)
                self.assertEqual(self.cancels,2) # first completed window + one interrupted
                self.assertEqual(timer_cancels,[True])
                self.assertEqual(self.starts,2);self.assertEqual(self.store.data,durable)
                self.assertEqual((self.store.saves,self.store.loads),(saves,loads))
                # A late scheduled completion and repeated Recorder notification
                # cannot resurrect this cut or increase the recorded denominator.
                self.now+=timedelta(seconds=31);await late()
                changed(SimpleNamespace(data={"domain":"recorder","service":"enable"}))
                self.assertEqual(self.cancels,2);self.assertEqual(timer_cancels,[True]);self.assertEqual(self.store.data,durable);self.assertEqual(self.store.saves,saves)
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

    async def test_completed_empty_windows_exhaust_existing_bound_without_another_observer_or_save(self):
        self.begin()
        self.scope=arrival.Scope("actor","session",REV,ANCHOR,(LIGHT,),(LIGHT,))
        profile=manager.empty_profile(self.scope)
        # 63 genuinely accepted synthetic windows, no qualified arrival. The
        # actual manager must still permit one final deliberate observation.
        for minute in range(63):
            start=self.now+timedelta(minutes=minute)
            profile=manager.add_window(profile,self.scope,(),start,start+timedelta(seconds=30))
            self.assertIsNotNone(profile)
        self.now+=timedelta(minutes=63)
        self.store.data={"schema":1,"profiles":{manager.profile_key(self.scope):profile}}
        self.result=()
        self.assertEqual((await self.call("status"))["summary"]["windows"],63)
        self.assertEqual((await self.call("start"))["status"],"observing")
        self.now+=timedelta(seconds=31);await self.fire()
        status=await self.call("status")
        self.assertEqual(status["summary"]["windows"],64)
        self.assertEqual(status["summary"]["episodes"],0)
        self.assertEqual(status["summary"]["review"]["status"],"awaiting_complete_holdout")
        saves,loads=self.store.saves,self.store.loads
        self.assertIsNone(await self.call("start"))
        self.assertEqual((self.starts,self.store.saves,self.store.loads),(1,saves,loads))
        self.assertEqual((await self.call("status"))["summary"]["windows"],64)
        self.assertEqual((await self.call("revoke",True))["status"],"available")
        self.assertEqual((await self.call("enroll",True))["summary"]["windows"],64)
        self.assertIsNone(await self.call("start"))
        self.scope=arrival.Scope("actor","session","b"*64,ANCHOR,(LIGHT,),(LIGHT,))
        self.assertEqual((await self.call("status",revision="b"*64))["status"],"available")
        self.assertEqual((await self.call("enroll",True,revision="b"*64))["summary"]["windows"],0)
        self.assertEqual((await self.call("start",revision="b"*64))["status"],"observing")
        self.assertEqual(self.starts,2)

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
