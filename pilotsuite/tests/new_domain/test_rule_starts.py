"""Standard HA automation_triggered. A start is never a device report."""
import json
from datetime import datetime, timezone
from unittest import TestCase
from unittest.mock import patch
if __package__:
    from . import test_app_access as stock
else:
    import test_app_access as stock

gw = stock.gateway
ACT = "automation.entry"

class Starts(TestCase):
    def setUp(self):
        lab = self.lab = stock.AppAccess()
        lab.setUp()
        self.addCleanup(lab.doCleanups)
        self.request = lab.request
        lab.client.home["states"].append(dict(entity_id=ACT,state="on",attributes={"id":"job-a"}))
        lab.client.home["entities"].append(dict(entity_id=ACT,labels=["Flur"],id="b"*32,
                                                disabled_by=None,hidden_by=None))
        lab.client.rules[ACT] = {"id":"job-a","triggers":[{"trigger":"state","entity_id":"sensor.temp"}],
               "actions":[{"action":"scene.turn_on","target":{"entity_id":"scene.evening"}}]}
        self.events = lab.app.events
        with gw.channel("synthetic") as link:
            self.events.subscribe(link)
        self.view = self.request("/snapshot")
        self.ref = self.view["layout_ref"]
        self.revision = self.view["rows"]["programs"][ACT]["revision"]
        self.assertNotIn("job-a",json.dumps(self.view))

    def event(self,kind="automation_triggered",age=0,**data):
        payload=dict(entity_id=ACT,item_id="job-a",run_id="run-a",name="not published")
        payload.update(data)
        fired=datetime.fromtimestamp(gw.time()-age,timezone.utc).isoformat()
        self.events.accept(dict(type="event",id=self.events.subscription,
                                event=dict(event_type=kind,time_fired=fired,data=payload)))

    def read(self):
        reply=self.request("/events",{"ref":self.ref})
        self.assertEqual(reply["status"],"events")
        self.assertNotIn("job-a",str(reply))
        self.assertNotIn("run-a",str(reply))
        self.assertNotIn("not published",str(reply))
        self.assertFalse(self.lab.client.writes)
        return reply["starts"]

    def test_scoped_concrete_run_no_raw_payload(self):
        self.event()
        row,=self.read()
        self.assertEqual(set(row),{"entity_id","revision","started_ms","age_ms"})
        self.assertEqual((row["entity_id"],row["revision"]),(ACT,self.revision))
        self.assertTrue(0<=row["age_ms"]<10000)
        self.assertNotIn("starts",self.request("/events",{}))
        self.assertNotIn(ACT,json.dumps(self.events.summary()))

    def test_no_inferred_or_stale_start(self):
        self.event("state_changed",new_state={"state":"on"})
        self.event("call_service")
        self.event(entity_id="automation.elsewhere")
        self.event(item_id="prior")
        self.event(run_id=None)
        self.event(age=61)
        self.event(age=-20)
        self.assertEqual([],self.read())
        self.event()
        with patch.object(gw,"now",return_value=gw.now()+60):
            self.assertEqual([],self.read())

    def test_retire_on_change_of_definition_or_reconnect(self):
        self.event()
        self.lab.client.rules[ACT]["alias"]="changed"
        other=self.request("/snapshot")
        self.ref=other["layout_ref"]
        self.assertEqual([],self.read())
        self.event()
        self.assertEqual(len(self.read()),1)
        self.events.lost()
        with gw.channel("synthetic") as link:
            self.events.subscribe(link)
        self.ref=self.request("/snapshot")["layout_ref"]
        self.assertEqual([],self.read())

    def test_scoped_wait_wakes_on_start_and_catches_between_requests(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event
        watch = self.events.changed
        cursor = self.view["events"]["signal"]
        self.event(item_id="prior")
        self.event(age=61)
        self.assertEqual(self.events.summary()["signal"],cursor)
        waiting = Event()
        original = watch.wait
        def entered(timeout=None):
            waiting.set()
            return original(timeout)
        with patch.object(watch, "wait", side_effect=entered), ThreadPoolExecutor(1) as pool:
            result = pool.submit(self.request, "/events", dict(ref=self.ref,after=cursor))
            self.assertTrue(waiting.wait(2))
            self.event()
            delivered = result.result(timeout=2)
        self.assertEqual(ACT,delivered["starts"][0]["entity_id"])
        self.assertNotEqual(cursor,delivered["events"]["signal"])
        self.assertLess(delivered["waited_ms"],2000)
        with patch.object(watch,"wait",side_effect=AssertionError):
            again = self.request("/events",dict(ref=self.ref,after=cursor))
        self.assertEqual(again["starts"][0]["started_ms"],delivered["starts"][0]["started_ms"])
        self.assertFalse(self.lab.client.writes)

    def test_signal_is_not_a_state_or_a_lease(self):
        before = self.events.summary()["signal"]
        self.event("state_changed",new_state={"state":"on"})
        self.assertEqual(before,self.events.summary()["signal"])
        self.assertFalse(self.read())
        self.events.lost()
        self.assertNotEqual(before,self.events.summary()["signal"])
        with self.assertRaisesRegex(gw.Problem,"selection_expired"):
            self.lab.app.workspace(stock.USER,stock.PREFIX,"/events",dict(ref=self.ref,after=before))

    def test_registry_change_during_wait_expires_ref_even_when_connected(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Event
        waiting = Event()
        watch = self.events.changed
        original = watch.wait
        def entered(timeout=None):
            waiting.set()
            return original(timeout)
        before = self.events.summary()["signal"]
        with patch.object(watch, "wait", side_effect=entered), ThreadPoolExecutor(1) as pool:
            pending = pool.submit(self.request, "/events",
                                  dict(ref=self.ref, after=before))
            self.assertTrue(waiting.wait(2))
            self.event("entity_registry_updated", entity_id="sensor.other")
            self.assertEqual(pending.result(timeout=2), {"status":"selection_expired"})
        self.assertTrue(self.events.summary()["connected"])
        self.assertNotEqual(before, self.events.summary()["signal"])
        self.ref = self.request("/snapshot")["layout_ref"]
        self.assertEqual([], self.read())
