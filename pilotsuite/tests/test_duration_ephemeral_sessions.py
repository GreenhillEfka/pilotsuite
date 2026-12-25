"""Private disabled duration manager seam; simulated time, no new Store or API."""
import asyncio
from datetime import datetime,timedelta,timezone
import importlib
from pathlib import Path
import sys
from types import ModuleType,SimpleNamespace
from unittest import IsolatedAsyncioTestCase,TestCase

ROOT=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action"
package=ModuleType("duration_ephemeral_fixture");package.__path__=[str(ROOT)];sys.modules[package.__name__]=package
manager=importlib.import_module(package.__name__+".finite_learning_sessions")
arrival=importlib.import_module(package.__name__+".arrival_observation")
source=importlib.import_module(package.__name__+".native_reconciled_arrivals")
civil=importlib.import_module(package.__name__+".presence_civil_hours")
A,L="binary_sensor.demo","light.demo"
S=arrival.Scope("actor","session","b"*64,A,(L,))
START=datetime(2026,10,25,0,55,tzinfo=timezone.utc)

def purpose(scope=S,zone="Europe/Berlin"):
    return civil.DurationPurpose(scope,"workspace","a"*32,zone)

def receipt(p,start,*,state="present"):
    end=start+timedelta(seconds=900)
    proof=civil.project_presence_civil_hours([{"start":start,"end":end,"state":state,"source":"s","authority":"a"}],
        source="s",authority="a",timezone_name=p.timezone_name)
    hours=tuple(civil.CivilHourDuration(row["date"],row["hour"],row["fold"],
        row["present_microseconds"],row["absent_microseconds"]) for row in proof["folds"])
    return civil.CompletedDurationWindow(p.aggregate_identity(),start,end,p.timezone_name,hours)


class AggregateTests(TestCase):
    def test_exact_folds_and_reject_duplicate_overlap_bad_budget(self):
        p=purpose();agg=civil.DurationAggregate(p);first=receipt(p,START)
        self.assertTrue(agg.append(first,start=first.start_utc,end=first.end_utc,now=first.end_utc))
        got=agg.snapshot(first.end_utc)
        self.assertEqual([(row.hour,row.fold,row.present_microseconds) for row in got["civil_hours"]],
                         [(2,0,300_000_000),(2,1,600_000_000)])
        self.assertEqual(got["observed_microseconds"],900_000_000)
        self.assertIsNone(got.get("score"))
        self.assertFalse(agg.append(first,start=first.start_utc,end=first.end_utc,now=first.end_utc))
        overlap=receipt(p,START+timedelta(seconds=100))
        self.assertFalse(agg.append(overlap,start=overlap.start_utc,end=overlap.end_utc,now=overlap.end_utc))
        nextrow=receipt(p,first.end_utc)
        for hours in ((),nextrow.civil_hours+nextrow.civil_hours,
                (civil.CivilHourDuration(nextrow.civil_hours[0].date,5,0,900_000_000,0),),
                (civil.CivilHourDuration(nextrow.civil_hours[0].date,2,1,899_999_999,0),),
                (civil.CivilHourDuration(nextrow.civil_hours[0].date,2,1,900_000_001,-1),)):
            bad=civil.CompletedDurationWindow(nextrow.binding,nextrow.start_utc,nextrow.end_utc,nextrow.timezone_name,hours)
            self.assertFalse(agg.append(bad,start=bad.start_utc,end=bad.end_utc,now=bad.end_utc))
        self.assertFalse(agg.append(nextrow,start=first.start_utc,end=first.end_utc,now=nextrow.end_utc))
        self.assertTrue(agg.append(nextrow,start=nextrow.start_utc,end=nextrow.end_utc,now=nextrow.end_utc))

    def test_malformed_huge_and_foreign_fold_receipts_fail_before_retention(self):
        p=purpose();agg=civil.DurationAggregate(p);valid=receipt(p,START)
        for hours in ((valid.civil_hours[0],)*10000,
                      (valid.civil_hours[0],civil.CivilHourDuration(valid.civil_hours[1].date,23,1,600_000_000,0))):
            bad=civil.CompletedDurationWindow(valid.binding,valid.start_utc,valid.end_utc,valid.timezone_name,hours)
            self.assertFalse(agg.append(bad,start=bad.start_utc,end=bad.end_utc,now=bad.end_utc))
            self.assertEqual(agg.windows,());self.assertIsNone(agg.last_end)
        self.assertTrue(agg.append(valid,start=valid.start_utc,end=valid.end_utc,now=valid.end_utc))

    def test_retention_and_highwater_no_zero_invention(self):
        p=purpose(zone="UTC");agg=civil.DurationAggregate(p)
        for i in range(65):
            row=receipt(p,START+timedelta(seconds=900*i),state="absent")
            self.assertTrue(agg.append(row,start=row.start_utc,end=row.end_utc,now=row.end_utc))
        last=agg.last_end
        summary=agg.snapshot(last)
        self.assertEqual(len(agg.windows),64)
        self.assertEqual(summary["observed_microseconds"],64*900_000_000)
        self.assertEqual(sum(r.absent_microseconds for r in summary["civil_hours"]),summary["observed_microseconds"])
        self.assertEqual(summary["continuous_coverage"],"unavailable")
        old=receipt(p,START+timedelta(seconds=900*63))
        after=last+timedelta(days=15)
        pruned=agg.snapshot(after)
        self.assertEqual(pruned["completed_windows"],0);self.assertEqual(pruned["civil_hours"],())
        self.assertEqual(agg.last_end,last)
        self.assertFalse(agg.append(old,start=old.start_utc,end=old.end_utc,now=after))
        self.assertIsNone(agg.snapshot(last-timedelta(seconds=1)))


class ForbiddenStore:
    def __init__(self):self.loads=self.saves=0
    async def async_load(self):self.loads+=1;return None
    async def async_save(self,value):self.saves+=1


class ManagerTests(IsolatedAsyncioTestCase):
    def begin(self,*,enabled=True):
        self.now=START;self.connection=SimpleNamespace(subscriptions={});self.p=purpose()
        self.store=ForbiddenStore();self.scope=S;self.allowed=True;self.authorized=True
        self.result=None;self.fire=None;self.cancelled=0;self.resolve_hook=None;self.started=0
        async def resolve(connection,anchor):
            if self.resolve_hook is not None:await self.resolve_hook()
            return self.scope if connection is self.connection and anchor==A and self.allowed else None
        def allowed(connection,scope):return self.allowed and connection is self.connection and scope==self.scope
        def observer(p,lease):
            self.assertIs(p,self.p);self.assertTrue(lease(p));self.started+=1
            async def finish():return self.result if lease(p) else None
            def cancel():self.cancelled+=1
            return source.ReconciledArrivalSource(finish,cancel,self.now,self.now+timedelta(seconds=900))
        def manual(scope,lease):
            async def finish():return ()
            return source.ReconciledArrivalSource(finish,lambda:None,self.now,self.now+timedelta(seconds=900))
        def schedule(delay,fire):self.assertEqual(delay,900.25);self.fire=fire;return lambda:None
        self.manager=manager.FiniteLearningSessions(store=self.store,resolve=resolve,allowed=allowed,start_observer=manual,
            schedule=schedule,now=lambda:self.now,**({"duration_authority":lambda c,p:self.authorized and c is self.connection and p is self.p,
            "start_duration_observer":observer} if enabled else {}))
    async def call(self,op,confirmed=False,p=None,c=None):
        return await self.manager.duration_command(c or self.connection,p or self.p,op,confirmed=confirmed)
    async def grant(self):
        self.assertEqual((await self.call("enroll",True))["status"],"enrolled")
        return self.manager.duration_grant
    async def complete(self):
        a=self.manager.active
        self.result=civil.CompletedArrivalWindow((arrival.Episode((L,)),),receipt(self.p,a.started))
        self.now=a.ended+timedelta(milliseconds=500)
        await self.fire()
    async def test_disabled_default_no_implicit_consent(self):
        self.begin(enabled=False)
        self.assertIsNone(await self.call("enroll",True))
        self.assertIsNone(await self.call("start"))
        self.assertEqual((self.store.loads,self.store.saves),(0,0))
        self.begin();self.assertIsNone(await self.call("enroll"));self.assertIsNone(await self.call("start"))
        self.assertEqual((self.store.loads,self.store.saves),(0,0))
    async def test_complete_exact_no_store_or_manual_and_current_session_only(self):
        self.begin();grant=await self.grant()
        self.assertEqual((await self.call("start"))["status"],"observing")
        self.assertEqual((self.store.loads,self.store.saves),(0,0))
        await self.complete()
        status=await self.call("status")
        self.assertEqual(status["summary"]["completed_windows"],1)
        self.assertEqual(status["summary"]["observed_microseconds"],900_000_000)
        self.assertNotIn(L,repr(status));self.assertNotIn("episodes",repr(status))
        self.assertEqual((self.store.loads,self.store.saves),(0,0))
        self.assertIsNone(await self.call("status",c=SimpleNamespace(subscriptions={})))
        self.assertIsNone(await self.call("status",p=purpose()))
        self.assertEqual((await self.call("revoke",True))["status"],"revoked")
        self.assertEqual(grant.aggregate.windows,())
        self.assertIsNone(await self.call("status"))
        self.assertIsNone(await self.call("start"))
        self.assertEqual((await self.call("enroll",True))["summary"]["completed_windows"],0)
    async def test_observed_event_and_authority_loss_permanently_withdraw_idle_or_active(self):
        for fault in ("consent","role","acl","registry","workspace","timezone","recorder","socket"):
            self.begin();old=await self.grant()
            if fault!="role":await self.call("start")
            # Trusted lifecycle owner supplies observed loss even if scope
            # restores before any next command; no listener is registered here.
            if fault=="socket":old.disconnected()
            else:self.manager.invalidate_duration(grant=old)
            self.authorized=True;self.allowed=True
            self.assertIsNone(await self.call("status"),fault)
            self.assertIsNone(self.manager.active)
            self.assertEqual(old.aggregate.windows,())
        self.begin();old=await self.grant()
        self.authorized=False;self.assertIsNone(await self.call("status"))
        self.authorized=True;self.assertIsNone(await self.call("status"))
        self.assertIsNone(self.manager.duration_grant)
    async def test_held_enrollment_loss_restore_doesnt_create_grant(self):
        self.begin();entered=asyncio.Event();release=asyncio.Event()
        async def hold():
            entered.set();await release.wait()
        self.resolve_hook=hold
        task=asyncio.create_task(self.call("enroll",True))
        await entered.wait();self.manager.invalidate_duration();release.set()
        self.assertIsNone(await task);self.assertIsNone(self.manager.duration_grant)
        self.resolve_hook=None
        self.assertEqual((await self.call("enroll",True))["status"],"enrolled")
    async def test_explicit_revoke_held_enrollment(self):
        self.begin();entered=asyncio.Event();release=asyncio.Event()
        async def hold():entered.set();await release.wait()
        self.resolve_hook=hold
        task=asyncio.create_task(self.call("enroll",True))
        await entered.wait();self.assertEqual((await self.call("revoke",True))["status"],"revoked")
        release.set();self.assertIsNone(await task);self.assertIsNone(self.manager.duration_grant)
    async def test_held_finish_revoke_restore_and_new_grant_never_retains_old(self):
        self.begin();old=await self.grant();await self.call("start")
        active=self.manager.active;entered=asyncio.Event();release=asyncio.Event()
        async def held():
            entered.set();await release.wait()
            return civil.CompletedArrivalWindow((arrival.Episode((L,)),),receipt(self.p,active.started))
        active.finish=held;self.now=active.ended
        task=asyncio.create_task(self.fire())
        await entered.wait();await self.call("revoke",True)
        newer=await self.grant();release.set();await task
        self.assertIsNot(old,newer);self.assertEqual(old.aggregate.windows,())
        self.assertEqual((await self.call("status"))["summary"]["completed_windows"],0)
        self.assertEqual((self.store.loads,self.store.saves),(0,0))
    async def test_held_completion_resolution_no_revival(self):
        self.begin();old=await self.grant();await self.call("start");a=self.manager.active
        self.result=civil.CompletedArrivalWindow((),receipt(self.p,a.started));self.now=a.ended
        entered=asyncio.Event();release=asyncio.Event()
        async def hold():entered.set();await release.wait()
        self.resolve_hook=hold;task=asyncio.create_task(self.fire())
        await entered.wait();self.manager.invalidate_duration(grant=old);release.set()
        await task;self.assertEqual(old.aggregate.windows,())
        self.assertIsNone(self.manager.duration_grant)
    async def test_pending_socket_callback_alone_withdraws_existing_grant(self):
        self.begin();old=await self.grant();await self.call("start")
        entered=asyncio.Event();release=asyncio.Event()
        async def hold():entered.set();await release.wait()
        self.resolve_hook=hold;task=asyncio.create_task(self.call("status"))
        await entered.wait()
        key=self.manager.subscription_key+("duration-pending",)
        self.connection.subscriptions[key]()  # first callback of actual unsubscribe sequence
        self.assertIsNone(self.manager.duration_grant);self.assertIsNone(self.manager.active)
        self.assertEqual(old.aggregate.windows,())
        old.disconnected()  # second callback must not revive or remove a newer grant
        release.set();self.assertIsNone(await task)

    async def test_held_read_revocation_restore_never_releases_old_summary(self):
        self.begin();old=await self.grant();await self.call("start");await self.complete()
        entered=asyncio.Event();release=asyncio.Event()
        async def hold():entered.set();await release.wait()
        self.resolve_hook=hold;task=asyncio.create_task(self.call("status"))
        await entered.wait();self.manager.invalidate_duration(grant=old);release.set()
        self.assertIsNone(await task);self.assertEqual(old.aggregate.windows,())
        self.resolve_hook=None
        self.assertEqual((await self.call("enroll",True))["summary"]["completed_windows"],0)

    async def test_early_late_and_stale_timer_never_publish_receipt(self):
        for fault in ("early","late","wrong-type","stale-timer"):
            self.begin();await self.grant();await self.call("start");a=self.manager.active;fire=self.fire
            self.result=civil.CompletedArrivalWindow((),receipt(self.p,a.started))
            if fault=="early":self.now=a.ended-timedelta(seconds=1)
            elif fault=="late":self.now=a.ended+timedelta(seconds=11)
            elif fault=="wrong-type":self.now=a.ended;self.result=self.result.duration
            else:
                await self.call("stop");await self.call("start");self.assertIsNot(self.manager.active,a)
                self.now=a.ended
            await fire()
            self.assertEqual((await self.call("status"))["summary"]["completed_windows"],0,fault)
            if fault=="stale-timer":self.assertIsNotNone(self.manager.active)
            self.assertEqual((self.store.loads,self.store.saves),(0,0))

    async def test_single_active_slot_old_status_not_duration_and_stop_keeps_aggregate(self):
        self.begin();await self.grant();await self.call("start")
        old=await self.manager.command(self.connection,A,"status")
        self.assertEqual(old["status"],"available");self.assertNotIn("summary",old)
        await self.manager.command(self.connection,A,"enroll",S.revision,True)
        self.assertIsNone(await self.manager.command(self.connection,A,"start",S.revision))
        await self.call("stop")
        self.assertEqual((await self.manager.command(self.connection,A,"start",S.revision))["status"],"observing")
        self.assertIsNone(await self.call("start"))
        await self.manager.command(self.connection,A,"stop",S.revision)
        self.assertEqual((await self.call("start"))["status"],"observing")
        await self.complete();await self.call("start");await self.call("stop")
        self.assertEqual((await self.call("status"))["summary"]["completed_windows"],1)
