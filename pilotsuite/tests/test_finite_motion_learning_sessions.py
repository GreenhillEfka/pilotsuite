import asyncio
import copy
from datetime import datetime,timedelta,timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType,SimpleNamespace
import unittest

package=ModuleType("finite_motion_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action")]
sys.modules[package.__name__]=package
manager=importlib.import_module(package.__name__+".finite_learning_sessions")
route=importlib.import_module(package.__name__+".finite_motion_profile")
source=importlib.import_module(package.__name__+".native_reconciled_arrivals")
arrival=importlib.import_module(package.__name__+".arrival_observation")
A,B="binary_sensor.anchor_a","binary_sensor.anchor_b"
SCOPE=route.RouteScope("actor","session","a"*64,A,B,("binary_sensor.motion_a","binary_sensor.motion_b"))
LIGHT=arrival.Scope("actor","session","b"*64,A,("light.fixture",))
REPORT={'schema':'pilotsuite-motion-proposals/1','status':'reconciled_observation','observed_minutes':5,
        'max_gap_seconds':45,'proposals':[{'from':x,'to':y,'observed_follows':3,'counterexamples':2,'censored':1,
            'distinct_minute_bins':2,'next_analysis':'review_existing_zone_rules'} for x,y in [(A,B),(B,A)]]}

class Store:
    data=None
    async def async_load(self):return copy.deepcopy(self.data)
    async def async_save(self,data):self.data=copy.deepcopy(data)

class Tests(unittest.IsolatedAsyncioTestCase):
    def begin(self,store=None):
        self.scope=SCOPE;self.allowed=True;self.now=datetime(2026,12,22,tzinfo=timezone.utc)
        self.store=store or Store();self.conn=SimpleNamespace(subscriptions={})
        self.starts=0;self.result=REPORT
        async def resolve(conn,target):
            return self.scope if conn is self.conn and target==(self.scope.target if type(self.scope) is route.RouteScope else self.scope.anchor) and self.allowed else None
        def observer(scope,lease):
            self.starts+=1
            async def finish():return self.result if lease(scope) else None
            return source.ReconciledArrivalSource(finish,lambda:None,self.now,self.now+timedelta(seconds=300))
        def schedule(delay,finish):
            self.fire=finish;return lambda:None
        self.manager=manager.FiniteLearningSessions(store=self.store,resolve=resolve,
            allowed=lambda conn,scope:conn is self.conn and scope==self.scope and self.allowed,
            start_observer=observer,schedule=schedule,now=lambda:self.now,seconds=300)
    async def call(self,op,confirmed=False,revision=None):
        return await self.manager.command(self.conn,self.scope.target if type(self.scope) is route.RouteScope else self.scope.anchor,
            op,revision or self.scope.revision,confirmed)
    async def test_same_lifecycle_enroll_complete_reload_revoke(self):
        self.begin()
        self.assertIsNone(await self.call("start"))
        self.assertIsNone(await self.call("enroll"))
        self.assertEqual((await self.call("enroll",True))["status"],"enrolled")
        self.assertIsNone(await self.call("start",revision="c"*64))
        self.assertEqual((await self.call("start"))["status"],"observing")
        self.now+=timedelta(seconds=301);await self.fire()
        status=await self.call("status")
        self.assertEqual(status["summary"]["review"],REPORT)
        self.assertEqual(status["summary"]["windows"],1)
        self.assertNotIn("binary_sensor.motion_a",repr(self.store.data))
        self.assertNotIn("actor",repr(self.store.data))
        stored=self.store;self.begin(stored)
        self.assertEqual((await self.call("status"))["summary"]["review"],REPORT)
        revoked=await self.call("revoke",True)
        self.assertIsNone(revoked["summary"]["review"])
        self.assertIsNone(await self.call("start"))
    async def test_late_completion_and_previous_proposal_hidden(self):
        self.begin();await self.call("enroll",True);await self.call("start")
        self.now+=timedelta(seconds=301);await self.fire()
        self.assertEqual((await self.call("status"))["summary"]["review"],REPORT)
        pending=await self.call("start")
        self.assertIsNone(pending["summary"]["review"])
        future=asyncio.get_running_loop().create_future()
        async def finish():return await future
        self.manager.active.finish=finish
        completing=asyncio.create_task(self.fire())
        await asyncio.sleep(0)
        await self.call("stop")
        future.set_result(REPORT);await completing
        self.assertEqual((await self.call("status"))["summary"]["windows"],1)
        self.assertIsNone((await self.call("status"))["summary"]["review"])
    async def test_same_store_distinct_scope_no_cross_consent(self):
        self.begin();await self.call("enroll",True)
        self.scope=LIGHT
        self.assertEqual((await self.call("status"))["status"],"available")
        self.assertIsNone(await self.call("start"))
        await self.call("enroll",True)
        self.scope=SCOPE
        self.assertEqual((await self.call("status"))["status"],"enrolled")
        self.assertEqual(len(self.store.data["profiles"]),2)
    async def test_insufficient_or_forged_result(self):
        self.begin();await self.call("enroll",True);await self.call("start")
        self.now+=timedelta(seconds=301)
        self.result={'schema':'pilotsuite-motion-proposals/1','status':'repetition_insufficient','proposals':[]}
        await self.fire()
        self.assertEqual((await self.call("status"))["summary"]["review"],self.result)
        await self.call("start");self.result={**REPORT,'proposals':[REPORT['proposals'][0]]}
        await self.fire();self.assertIsNone((await self.call("status"))["summary"]["review"])
