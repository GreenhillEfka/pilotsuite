import importlib
from copy import deepcopy
import unittest

from test_afterrun_review import package

mod=importlib.import_module(package.__name__+".afterrun_cap_scope")
nearby=importlib.import_module(package.__name__+".afterrun_nearby")
recorder=importlib.import_module(package.__name__+".afterrun_recorder_projection")


class ProgressiveProjectionTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        scope=("binary_sensor.demo_zone","automation.demo","input_number.demo_cap","action/0/choose/6/sequence/0")
        anchor,rule,cap,_=scope
        source,latch,usage,timer=("binary_sensor.demo_source","input_boolean.demo_latch","timer.usage","timer.demo")
        def condition(entity,state):return {"condition":"state","entity_id":entity,"state":state}
        settings={"duration":"reviewed synthetic template"}
        branch={"conditions":[{"condition":"trigger","id":["ruhe","neustart","nutzung_ende","manuell_gesetzt"]},
            condition(source,"off"),condition(latch,"on"),condition(usage,["idle","paused"]),condition(timer,"idle")],
            "sequence":[{"action":"timer.start","target":{"entity_id":timer},"data":settings}]}
        config={"id":"demo","triggers":[{"trigger":"state","entity_id":source,"to":"off","id":"ruhe"}],
                "actions":[{"choose":[{} for _ in range(6)]+[branch]}]}
        axes={"baseline":"input_number.base","maximum":cap,"occupied_step_minutes":"input_number.step",
              "extra_per_step":"input_number.extra"}
        self.scope=scope
        self.review=dict(model=mod.MODEL,scope=scope,source=source,latch=latch,usage_timer=usage,
                         timer=timer,native_rule_id="demo",config=deepcopy(config),duration_data=deepcopy(settings),
                         macro_sha256="ab"*32,helpers=axes)
        records={key:dict(entity=axes[key],value=value,revision=key,available=True,
                          authority=("reviewed_global_macro" if key=="extra_per_step" else "native_zone"))
                 for key,value in dict(baseline=5,maximum=11,occupied_step_minutes=3,extra_per_step=2).items()}
        records["maximum"]["grid"]=(5,25,1)
        self.current=dict(scope=scope,timer=timer,native_rule_id="demo",config=config,revision="live",
                          verified_macro=dict(profile="fp2_occupancy_steps_v1",revision="ab"*32,axis_helpers=axes),
                          helpers=records,scoped_entities=frozenset((anchor,rule,timer,source,latch,usage,*axes.values())))

    def test_exact_rule_and_all_helper_authorities_required(self):
        good=mod.project_cap_scope(self.scope,self.review,self.current,readable=lambda _:True)
        self.assertEqual(good["values"]["maximum"],11)
        self.assertIsNone(mod.project_cap_scope(self.scope,self.review,self.current,readable=lambda e:e!="timer.usage"))
        self.current["verified_macro"]["revision"]="cd"*32
        self.assertIsNone(mod.project_cap_scope(self.scope,self.review,self.current,readable=lambda _:True))
        self.current["verified_macro"]["revision"]="ab"*32
        self.current["helpers"]["maximum"]["grid"]=(5,25,2)
        self.assertIsNone(mod.project_cap_scope(self.scope,self.review,self.current,readable=lambda _:True))

    async def test_result_is_fenced_to_same_exact_projected_scope(self):
        async def resolve(scope):return mod.project_cap_scope(scope,self.review,self.current,readable=lambda _:True)
        async def eligible(_proof):return [nearby.EligibleInterval(900,660,None,900)]
        async def none(_proof):return None
        result=await mod.read_cap_comparison(self.scope,resolve=resolve,read_eligible=eligible)
        self.assertEqual([row["minutes"] for row in result["comparison"]["variants"]],[9,10,11,12,13])
        self.assertFalse(result["execution_available"])
        unavailable=await mod.read_cap_comparison(self.scope,resolve=resolve,read_eligible=none)
        self.assertEqual(unavailable["status"],"insufficient_evidence")
        async def changed(proof):
            self.current["revision"]="changed"
            return await eligible(proof)
        self.assertIsNone(await mod.read_cap_comparison(self.scope,resolve=resolve,read_eligible=changed))

    async def test_recorder_is_distinct_and_never_promoted_to_recommendation(self):
        async def resolve(scope):return mod.project_cap_scope(scope,self.review,self.current,readable=lambda _:True)
        async def none(_proof):return None
        async def raw(_proof):
            P=recorder.RecorderPoint
            return dict(start=0,end=2000,discontinuities=[],guard=[P(0,"clear")],
                source=[P(0,"off"),P(100,"on"),P(1000,"off"),P(1690,"on")],
                timer=[P(0,"idle"),P(1001,"active",660),P(1661,"idle")])
        result=await mod.read_cap_comparison(self.scope,resolve=resolve,read_eligible=none,read_recorder_inputs=raw)
        self.assertEqual(result["status"],"indicative_preview")
        self.assertEqual(result["comparison"]["basis"],"recorder_indicative")
        self.assertIsNone(result["comparison"]["suggested_minutes"])
        self.assertFalse(result["execution_available"])
