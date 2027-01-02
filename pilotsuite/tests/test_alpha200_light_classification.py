"""Synthetic native lighting references. No HA requests or controller evaluation."""
import unittest
import json
from tests.test_alpha157_automation_hints import Fixture,add,TAG,RULE,MOTION,LIGHT
import ha_gateway as g

ZONE="ha-zone-"+f"{1:032x}"
COVER="sensor.coverage";GOAL="input_number.goal";RAW="sensor.inside";REF="input_number.reference"
WORKER="script.worker";EST="sensor.estimate";CAND="binary_sensor.candidate";OUTSIDE="sensor.outside"
def fixture():
    f=Fixture()
    for r in f.rows["entities"]:
        domain=r["entity_id"].partition(".")[0]
        r.update(platform="template" if domain=="binary_sensor" else domain,unique_id=r["entity_id"])
    f.rows["entities"][-1]["labels"]=[TAG]
    f.registry={r["entity_id"]:r for r in f.rows["entities"]}
    f.states={r["entity_id"]:r for r in f.rows["states"]}
    return f
def member(f,eid,unit=None,cls=None,platform=None,labels=None,state="10",**attrs):
    add(f.rows,eid,len(f.rows["entities"])+1,[TAG] if labels is None else labels,state=state,
        **({"unit_of_measurement":unit} if unit else {}),**({"device_class":cls} if cls else {}),**attrs)
    f.rows["entities"][-1].update(platform=platform or eid.partition(".")[0],unique_id=eid)
    f.registry[eid]=f.rows["entities"][-1];f.states[eid]=f.rows["states"][-1]
def request(f,worker="script.dispatch"):
    marker="pilotsuite_light_request_v1"
    f.rows["labels"].append(dict(label_id=marker))
    member(f,worker,labels=[marker],state="off")
    f.cfg["actions"]=[{"action":worker,"data":{"typ":"start","zone":TAG}}]
    return f

def direct(f,unit="%",goal_unit="%",cls=None):
    member(f,COVER,unit,cls,"template",state_class="measurement")
    member(f,GOAL,goal_unit,min=0,max=100,step=1)
    f.cfg=dict(id="rule-1",triggers=[dict(trigger="numeric_state",entity_id=COVER,below=GOAL,**{"for":"00:03:00"})],
               conditions=[dict(condition="state",entity_id=MOTION,state="on")],
               actions=[dict(action="light.turn_on",target=dict(entity_id=LIGHT))])
    return f
def feedback(f,missing=True):
    direct(f)
    member(f,RAW,"lx","illuminance","demo")
    member(f,REF,"lx",min=10,max=500,step=5)
    member(f,OUTSIDE,"lx","illuminance","demo",labels=[])
    member(f,EST,"lx","illuminance","template",labels=[] if missing else [TAG],state="unavailable")
    member(f,CAND,platform="template",labels=[] if missing else [TAG],state="unavailable")
    member(f,WORKER,labels=[],state="off")
    other="light.extra";member(f,other,state="on")
    cfg={"main":LIGHT,"raw":RAW,"outside":OUTSIDE,"estimate":EST,"candidate":CAND,
         "anchor":"binary_sensor.anchor","presence":MOTION,"ref":REF,"goal":GOAL,
         "others":[other],"fingerprint":"abcdef123456"}
    for role,domain in g._LIGHT_ROLES.items():
        if role not in cfg:
            eid=domain+"."+role;cfg[role]=eid
            # Private journals deliberately do not enter any DTO.
            if domain!="input_text":member(f,eid,state="on")
    template=g._LIGHT_PLAN_PREFIX+json.dumps(cfg,separators=(",",":"))+g._LIGHT_PLAN_SUFFIX
    f.cfg["actions"]=[{"variables":{"_proposal":template}},
         {"if":[{"condition":"template","value_template":g._LIGHT_PLAN_GUARD}],
          "then":[{"action":"script.turn_on","target":{"entity_id":WORKER},
                   "data":{"variables":{"_event":"daylight_step","_manual_data":"{{ _proposal }}"}}}]}]
    return f

class LightClassification(unittest.TestCase):
    def report(self,f):
        return f.read()["programs"][RULE].get("light_context")
    def test_percent_comparison_does_not_turn_into_lux_or_dim(self):
        f=direct(fixture());p=self.report(f)
        self.assertEqual(p["zone_id"],ZONE);self.assertEqual(p["revision"],g.digest(f.cfg))
        c,=p["comparisons"];self.assertEqual((c["kind"],c["source"]["unit"],c["goal"]["unit"],c["origin"],c["direction"]),
                                           ("percent_gate","%","%","trigger","below"))
        self.assertIsNone(p["plan"]);self.assertNotIn("value",c["source"])
    def test_lux_and_legacy_units_are_distinct(self):
        for unit,goal,cls,kind,matched in (("lx","lx","illuminance","lux_gate",True),
                                         ("lx","[lux]","illuminance","lux_gate",False),
                                         ("%","lx",None,"percent_gate",False)):
            c,=self.report(direct(fixture(),unit,goal,cls))["comparisons"]
            self.assertEqual(c["kind"],kind);self.assertEqual(c["same_unit"],matched)
        self.assertIsNone(self.report(direct(fixture(),"%","%","humidity")))
    def test_lighting_intent_must_be_actual_literal_binding(self):
        f=direct(fixture());f.cfg["actions"]=[{"action":"script.other","data":{"description":"Licht"}}]
        self.assertIsNone(self.report(f))
        request(f)
        self.assertEqual(self.report(f)["comparisons"][0]["kind"],"percent_gate")
        f.cfg["actions"][0]["data"]["zone"]="other"
        self.assertIsNone(self.report(f))
    def test_dispatch_requires_one_stable_explicit_role_not_a_name(self):
        def changed(f,mutation):
            f.after=lambda rows:mutation(rows["entities"][-1])
        for mutation in (lambda f:f.registry["script.dispatch"].update(labels=[]),
                         lambda f:f.registry["script.dispatch"].update(platform="template"),
                         lambda f:f.states["script.dispatch"].update(state="unavailable"),
                         lambda f:changed(f,lambda r:r.update(unique_id="other")),
                         lambda f:changed(f,lambda r:r.update(labels=[])),
                         lambda f:changed(f,lambda r:r.update(disabled_by="user")),
                         lambda f:member(f,"script.second",labels=["pilotsuite_light_request_v1"]),
                         lambda f:f.cfg["actions"][0].update(target={}),
                         lambda f:f.cfg["actions"][0]["data"].update(unknown=True)):
            f=request(direct(fixture()));mutation(f)
            self.assertIsNone(self.report(f))
        for service in ("script.turn_on","script.turn_off","script.reload","script.toggle"):
            self.assertIsNone(self.report(request(direct(fixture()),service)))
        f=request(direct(fixture()),"script.alternate")
        report=self.report(f)
        self.assertEqual(report["comparisons"][0]["effect"],"request")
        self.assertNotIn("script.alternate",str(report))
    def test_feedback_declaration_and_missing_estimate_label(self):
        f=feedback(fixture());view=f.read()
        p=view["programs"][RULE]["light_context"];plan=p["plan"]
        self.assertEqual(plan["kind"],"declared_feedback")
        self.assertEqual(plan["roles"]["raw"]["unit"],"lx")
        self.assertEqual(plan["roles"]["goal"]["unit"],"%")
        self.assertIsNone(plan["roles"]["estimate"]);self.assertIsNone(plan["roles"]["candidate"]);self.assertIsNone(plan["roles"]["outside"])
        self.assertEqual(len(plan["others"]),1);self.assertEqual(plan["other_total"],1)
        self.assertEqual({(h["role"],h["entity_id"],h["revision"]) for h in view["helper_hints"]},{
            ("tageslicht_schaetzer",EST,g.digest(f.cfg)),("tageslicht_kandidat",CAND,g.digest(f.cfg))})
        self.assertNotIn("input_text.",str(p));self.assertNotIn("input_text.",str(view["helper_hints"]))
        for key in ("entities","states"):
            self.assertFalse({EST,CAND,OUTSIDE} & {r["entity_id"] for r in view[key]})
    def test_labeled_but_unavailable_estimate_remains_reference_not_zero(self):
        p=self.report(feedback(fixture(),False))["plan"]
        self.assertEqual(p["roles"]["estimate"]["unit"],"lx")
        self.assertNotIn("state",p["roles"]["estimate"]);self.assertNotIn("value",p["roles"]["estimate"])
    def test_malformed_plan_or_wrong_script_never_classified(self):
        for tweak in (lambda f:f.cfg["actions"][1]["then"][0]["data"]["variables"].update(_event="other"),
                      lambda f:f.cfg["actions"][1]["then"][0]["target"].update(area_id="foreign"),
                      lambda f:f.registry[WORKER].update(platform="foreign"),
                      lambda f:f.registry[RAW].update(labels=["other"])):
            f=feedback(fixture());tweak(f);view=f.read()
            self.assertNotIn("light_context",view["programs"][RULE])
            self.assertEqual(view["helper_hints"],[])
    def test_registry_identity_change_withdraws_previously_admitted_binding(self):
        f=direct(fixture());f.after=lambda raw:f.registry[GOAL].update(id="e"*32)
        self.assertIsNone(self.report(f))
    def test_unrelated_or_ambiguous_template_is_not_a_controller(self):
        f=feedback(fixture());f.cfg["actions"][0]["variables"]["_proposal"]+=" "
        self.assertIsNone(self.report(f))
        f=feedback(fixture());f.cfg["actions"][1]["if"][0]["value_template"]="{{ true }}"
        self.assertIsNone(self.report(f))

    def test_native_deep_sibling_structure_does_not_hide_shallow_feedback_declaration(self):
        f=feedback(fixture())
        sibling=[{"condition":"state","entity_id":MOTION,"state":"on"}]
        for _ in range(6):
            sibling=[{"condition":"and","conditions":sibling}]
        f.cfg["actions"].append({"if":sibling,"then":[]})
        self.assertIsNotNone(self.report(f)["plan"])
        for _ in range(16):
            sibling=[{"condition":"and","conditions":sibling}]
        f.cfg["actions"].append({"if":sibling,"then":[]})
        self.assertIsNone(self.report(f))

    def test_synthetic_reference_math_distinguishes_quantities_without_controller(self):
        # Offline expectations transcribed from the documented native formula.
        # Deliberately not a product method, controller, simulation or HA test.
        samples=((20,40,100,100,25,50),(20,40,100,200,25,44),
                 (20,40,200,100,25,56),(20,40,100,-1,25,50),
                 (20,40,49,100,25,50),(0,40,100,100,25,0),
                 (100,40,100,100,25,100),(20,40,100,200,0,50))
        for inside,ref,mean,current,weight,expected in samples:
            factor=1+weight/100*(max(.5,min(1.5,mean/current))-1) if min(mean,current)>=50 else 1
            self.assertEqual(max(0,min(100,round(100*inside/ref*factor))),expected)
        # A 180-lx desired target and 50% actuation are different concepts.
        self.assertEqual(300*60/100,180)
        self.assertEqual(round(128*100/255),50)
        self.assertEqual(max(0,20-25),0)

    def test_polarity_and_guard_must_reach_direct_action(self):
        for action,direction,effect in (( "light.turn_on","below","light.turn_on"),
                                         ("light.turn_off","above","light.turn_off")):
            f=direct(fixture(),"lx","lx","illuminance")
            f.cfg["triggers"]=[dict(trigger="state",entity_id=MOTION,to="on")]
            f.cfg["conditions"]=[dict(condition="numeric_state",entity_id=COVER,**{direction:GOAL})]
            f.cfg["actions"][0]["action"]=action
            c,=self.report(f)["comparisons"]
            self.assertEqual((c["effect"],c["direction"],c["origin"]),(effect,direction,"condition"))
        for mode in ("not","stopped","other-branch","multi-trigger","disabled-branch"):
            f=direct(fixture(),"lx","lx","illuminance")
            lit=f.cfg["actions"]
            numeric=dict(condition="numeric_state",entity_id=COVER,below=GOAL)
            if mode=="multi-trigger":
                f.cfg["triggers"].append(dict(trigger="state",entity_id=MOTION,to="on"))
            else:
                f.cfg["triggers"]=[dict(trigger="state",entity_id=MOTION,to="on")]
                f.cfg["conditions"]=[]
                if mode=="not":
                    f.cfg["conditions"]=[dict(condition="not",conditions=[numeric])]
                elif mode=="stopped":
                    f.cfg["conditions"]=[numeric];f.cfg["actions"]=[dict(stop="stop")]+lit
                elif mode=="other-branch":
                    f.cfg["actions"]=[dict(choose=[dict(conditions=[numeric],sequence=[dict(stop="stop")])],default=lit)]
                elif mode=="disabled-branch":
                    f.cfg["actions"]=[dict(if_=[numeric],then=lit,enabled=False)]
                    f.cfg["actions"][0]["if"]=f.cfg["actions"][0].pop("if_")
            program=f.read()["programs"][RULE]
            self.assertNotIn("light_context",program,mode)
            if mode=="other-branch":
                self.assertTrue(any(step.get("original_only") for step in program["steps"]))
                self.assertFalse(any(step.get("declared",{}).get("helper")==GOAL for step in program["steps"]))

    def test_branch_local_positive_condition_and_explicit_request(self):
        f=direct(fixture(),"lx","lx","illuminance")
        f.cfg["triggers"]=[dict(trigger="state",entity_id=MOTION,to="on")]
        lit=f.cfg["actions"];f.cfg["conditions"]=[]
        f.cfg["actions"]=[{"if":[dict(condition="numeric_state",entity_id=COVER,above=GOAL)],"then":lit}]
        c,=self.report(f)["comparisons"]
        self.assertEqual((c["effect"],c["direction"]),("light.turn_on","above"))
        f=direct(fixture(),"lx","lx","illuminance")
        request(f)
        c,=self.report(f)["comparisons"]
        self.assertEqual(c["effect"],"request")
