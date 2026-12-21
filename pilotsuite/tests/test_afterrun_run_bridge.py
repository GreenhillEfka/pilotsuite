import importlib
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import unittest

from test_afterrun_review import package

bridge=importlib.import_module(package.__name__+".afterrun_run_bridge")


class NativeRunBridgeTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.anchor="binary_sensor.demo"
        self.when=datetime(2026,1,1,tzinfo=timezone.utc)
        self.binding=(self.anchor,"automation.demo","ab"*32,"input_number.demo","timer.demo")
        self.proof={"binding":self.binding,"native_rule_id":"demo-native","config":{"fixture":True}}
        self.data={"entity_id":self.binding[1],"item_id":"demo-native","run_id":"a"*32}
        self.before=self.row("on","old_context")
        self.after=self.row("off","edge_context")
        self.context=SimpleNamespace(id="child_context",parent_id="edge_context",user_id=None)

    def row(self,state,context):
        return SimpleNamespace(entity_id=self.anchor,state=state,attributes={},
                               context=SimpleNamespace(id=context),last_updated=self.when)

    def candidate(self,**replace):
        args=dict(proof=self.proof,data=self.data,event_context=self.context,time_fired=self.when,
                  anchor_before=self.before,anchor_after=self.after)
        return bridge.candidate(**(args|replace))

    def test_requires_matching_native_child_and_recent_scoped_edge(self):
        self.assertIsNotNone(self.candidate())
        self.assertIsNone(self.candidate(time_fired=self.when+timedelta(seconds=6)))
        self.assertIsNone(self.candidate(data=self.data|{"entity_id":"automation.other"}))
        self.assertIsNone(self.candidate(event_context=SimpleNamespace(id="child_context",parent_id="other")))
        self.after.attributes["restored"]=True
        self.assertIsNone(self.candidate())

    async def test_exact_trace_and_fresh_binding_or_reject(self):
        scope=self.candidate()
        marker={"platform":"state","entity_id":self.anchor,"from_state":self.before,"to_state":self.after}
        trace={"domain":"automation","item_id":scope.native_rule_id,"run_id":scope.run_id,
            "context":self.context,"config":self.proof["config"],"state":"stopped","script_execution":"finished",
            "trace":{"trigger/0":[{"changed_variables":{"trigger":marker}}]}}
        proof=self.proof
        async def resolve():return proof
        async def read_trace(key,run):
            self.assertEqual((key,run),("automation.demo-native","a"*32))
            return trace
        self.assertIs(await bridge.finish_candidate(scope,resolve=resolve,read_trace=read_trace),trace)
        marker["to_state"]=self.row("off","wrong")
        self.assertIsNone(await bridge.finish_candidate(scope,resolve=resolve,read_trace=read_trace))
        marker["to_state"]=self.after
        async def changed(key,run):
            nonlocal proof
            proof=self.proof|{"config":{"fixture":False}}
            return trace
        self.assertIsNone(await bridge.finish_candidate(scope,resolve=resolve,read_trace=changed))
