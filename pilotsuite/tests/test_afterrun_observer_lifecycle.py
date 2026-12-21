import importlib
import unittest

from test_afterrun_review import package

lifecycle=importlib.import_module(package.__name__+".afterrun_observer_lifecycle")
enrollment=importlib.import_module(package.__name__+".afterrun_enrollment")


class LifecycleTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.watch=lifecycle.ObserverLifecycle()
        self.bound=("binary_sensor.demo","automation.demo","ab"*32,"input_number.demo","timer.demo")
        self.guards=tuple(enrollment.Guard(k,"input_boolean.g"+str(i),"off") for i,k in
                          enumerate(("manual_override","productive_hold","forgetting_safeguard")))
        self.current=enrollment.ObserverEnrollment(self.bound,self.guards)
        self.states={entity:{"entity_id":entity,"state":state,"attributes":{}}
            for entity,state in [(self.bound[0],"on"),(self.bound[3],"10"),(self.bound[4],"idle"),
                                 *((g.entity,"off") for g in self.guards)]}
        self.detached=0
        self.received=[]
        self.cb=None
        self.clock=(100.0,20.0)
        self.during_read=False
        self.addCleanup(self.watch.close)

    async def resolve(self):return self.current

    async def snapshot(self,watched):
        self.assertEqual(watched,frozenset(self.states))
        if self.during_read:self.cb({"kind":"change"})
        return self.states

    def subscribe(self,watched,cb):
        self.assertEqual(watched,frozenset(self.states))
        self.cb=cb
        def detached():self.detached+=1
        return detached

    def consume(self,event,boundary):
        if event.get("kind")!="scoped":return False
        self.received.append(boundary)
        return True

    async def open(self,explicit=True):
        return await self.watch.open(self.current,explicit=explicit,subscribe=self.subscribe,
            resolve=self.resolve,snapshot=self.snapshot,clock=lambda:self.clock,consume=self.consume)

    async def test_no_opt_in_never_subscribes(self):
        self.assertIsNone(await self.open(False))
        self.assertIsNone(self.cb)

    async def test_change_during_snapshot_invalidates(self):
        self.during_read=True
        self.assertIsNone(await self.open())
        self.assertEqual(self.detached,1)

    async def test_unclear_timer_or_guard_refuses(self):
        self.states[self.bound[4]]["state"]="active"
        self.assertIsNone(await self.open())
        self.states[self.bound[4]]["state"]="idle"
        self.states[self.guards[0].entity]["state"]="unknown"
        self.assertIsNone(await self.open())
        self.assertEqual(self.detached,2)

    async def test_scoped_event_gap_and_revocation(self):
        item=await self.open()
        self.cb({"kind":"scoped"})
        self.assertEqual(self.received,[item])
        self.clock=(106.0,26.0)
        self.cb({"kind":"scoped"})
        self.assertEqual(self.received,[item])
        self.assertEqual(self.detached,1)
        self.assertIsNotNone(await self.open())
        self.current=None
        self.assertFalse(await self.watch.confirm(self.resolve))
        self.assertEqual(self.detached,2)

    async def test_ambiguous_dispatch_and_bad_helper_refuse(self):
        self.assertIsNotNone(await self.open())
        self.cb({"kind":"ambiguous"})
        self.assertEqual(self.received,[])
        self.assertEqual(self.detached,1)
        self.states[self.bound[3]]["state"]="NaN"
        self.assertIsNone(await self.open())
        self.assertEqual(self.detached,2)

    async def test_observation_window_expires_even_after_regular_heartbeats(self):
        self.assertIsNotNone(await self.open())
        for elapsed in range(5,lifecycle.MAX_WINDOW_SECONDS,5):
            self.assertTrue(self.watch.heartbeat(binding=self.bound,wall=100+elapsed,mono=20+elapsed))
        elapsed=lifecycle.MAX_WINDOW_SECONDS
        self.assertFalse(self.watch.heartbeat(binding=self.bound,wall=100+elapsed,mono=20+elapsed))
        self.assertEqual(self.detached,1)
