"""Synthetic read-only native adaptive configuration relations."""
import unittest
from copy import deepcopy
from tests.test_alpha157_automation_hints import Fixture, add, TAG, RULE, MOTION, LIGHT
import ha_gateway as g

BASE, MAX, TIMER = "input_number.base", "input_number.maximum", "timer.after"
ZONE = "ha-zone-" + f"{1:032x}"
PREFIX = "{% from 'pilotsuite_presence_v1.jinja' import nachlauf_sekunden with context %}"
EXPR = "{{ nachlauf_sekunden(states('input_number.base'), states('input_number.maximum'), 0, 0) }}"
WRAP = "{% from 'pilotsuite_light_request_v1.jinja' import frist %}{% set f=frist|as_function %}{{ f('input_text.private_book', _pilotsuite_presence_seconds_v1) }}"
def start(duration=PREFIX+EXPR,entity=TIMER):
    return {"action":"timer.start","target":{"entity_id":entity},"data":{"duration":duration}}

class AdaptiveAfterrun(unittest.TestCase):
    def fixture(self):
        f=Fixture()
        f.rows["entities"][-1].update(platform="automation",unique_id="rule-1",labels=[TAG])
        for number,eid,unit,value in ((5,BASE,"[m]","5"),(6,MAX,"min","15"),(7,TIMER,None,"idle")):
            attrs={} if unit is None else dict(unit_of_measurement=unit,min=0,max=60,step=1)
            add(f.rows,eid,number,[TAG],state=value,**attrs)
            f.rows["entities"][-1].update(platform=eid.partition(".")[0],unique_id=eid)
        f.cfg=dict(id="rule-1",description="private description",
            triggers=[dict(trigger="state",entity_id=MOTION,**{"from":"on","to":"off"})],
            actions=[start()])
        f.registry={r["entity_id"]:r for r in f.rows["entities"]}
        f.states={r["entity_id"]:r for r in f.rows["states"]}
        return f

    def test_exact_native_scope_and_revision_uses_same_read(self):
        f=self.fixture()
        view=f.read();p=view["programs"][RULE]
        d=p["adaptive_afterrun"]
        self.assertEqual(d["zone_id"],ZONE);self.assertEqual(d["label_id"],TAG)
        self.assertEqual(d["revision"],g.digest(f.cfg));self.assertEqual(d["revision"],p["revision"])
        self.assertEqual(d["timer"],dict(entity_id=TIMER,member_id="registry:"+f"{7:032x}"))
        self.assertEqual(d["parameters"],[
            dict(role="basisnachlauf",entity_id=BASE,member_id="registry:"+f"{5:032x}",unit="[m]"),
            dict(role="adaptives_maximum",entity_id=MAX,member_id="registry:"+f"{6:032x}",unit="min")])
        self.assertEqual(f.asked,[RULE]);self.assertEqual(view["helper_hints"],[])
        self.assertFalse({BASE,MAX} & {e for s in p["steps"] for e in s["references"]})
        self.assertNotIn("pilotsuite_presence_v1.jinja",str(view))
        self.assertNotIn("private description",str(view))

    def test_missing_label_suggests_only_id_and_revision_never_state(self):
        f=self.fixture();f.registry[MAX]["labels"]=[]
        f.states[MAX]["state"]="42"
        view=f.read();params=view["programs"][RULE]["adaptive_afterrun"]["parameters"]
        self.assertEqual([x["entity_id"] for x in params],[BASE])
        self.assertEqual(view["helper_hints"],[dict(zone=ZONE,automation=RULE,role="adaptives_maximum",
                                                    entity_id=MAX,revision=g.digest(f.cfg))])
        for key in ("entities","states"):
            self.assertNotIn(MAX,[row["entity_id"] for row in view[key]])
        self.assertNotIn("42",str(params))

    def test_foreign_or_rebound_parameter_never_becomes_a_hint_or_local_member(self):
        f=self.fixture();f.registry[MAX]["labels"]=["other"]
        view=f.read()
        params=view["programs"][RULE]["adaptive_afterrun"]["parameters"]
        self.assertEqual([x["entity_id"] for x in params],[BASE])
        self.assertEqual(view["helper_hints"],[])
        f=self.fixture()
        f.after=lambda raw:f.registry[MAX].update(id="e"*32)
        view=f.read()
        self.assertEqual([x["entity_id"] for x in view["programs"][RULE]["adaptive_afterrun"]["parameters"]],[BASE])
        self.assertEqual(view["helper_hints"],[])

    def test_changed_timer_unit_rule_scope_and_nonpresence_fail_closed(self):
        for tweak in (
            lambda f:f.registry[TIMER].update(labels=["other"]),
            lambda f:f.registry[RULE].update(labels=[]),
            lambda f:f.cfg["triggers"][0].update(entity_id=LIGHT),
            lambda f:f.cfg.update(variables={"states":"shadow"}),
        ):
            f=self.fixture();tweak(f);view=f.read()
            self.assertNotIn("adaptive_afterrun",view["programs"].get(RULE,{}));self.assertEqual(view["helper_hints"],[])
        f=self.fixture();f.after=lambda raw:f.registry[TIMER].update(id="f"*32)
        self.assertNotIn("adaptive_afterrun",f.read()["programs"][RULE])

    def test_unknown_value_retains_declaration_not_a_current_numeric_claim(self):
        f=self.fixture();f.states[BASE]["state"]="unavailable"
        data=f.read()["programs"][RULE]["adaptive_afterrun"]["parameters"][0]
        self.assertEqual(data["unit"],"[m]")
        self.assertNotIn("value",data);self.assertNotIn("state",data)

    def test_direct_and_variable_wrapper_same_branch(self):
        d=[dict(basis=BASE,ceiling=MAX,timer=TIMER)]
        self.assertEqual(g._adaptive_declaration({"actions":[start()]}),d)
        declaration={"variables":{"_pilotsuite_presence_seconds_v1":PREFIX+EXPR}}
        other={"if":[],"then":[{"action":"script.register_tail"}]}
        self.assertEqual(g._adaptive_declaration({"actions":[declaration,other,start(WRAP)]}),d)
        f=self.fixture();f.cfg["actions"]=[declaration,other,start(WRAP)]
        view=f.read()
        self.assertEqual(len(view["programs"][RULE]["adaptive_afterrun"]["parameters"]),2)
        self.assertNotIn("private_book",str(view))
        overwrite={"if":[],"then":[{"variables":{"_pilotsuite_presence_seconds_v1":"{{ unknown }}"}}]}
        self.assertEqual(g._adaptive_declaration({"actions":[declaration,overwrite,start(WRAP)]}),[])
        self.assertEqual(g._adaptive_declaration({"actions":[{"if":[],"then":[declaration],"else":[start(WRAP)]}]}),[])

    def test_ambiguous_pairs_comments_selectors_and_unrelated_lookalike(self):
        other=(PREFIX+EXPR).replace("input_number.maximum","input_number.other")
        action=start();action["target"]["area_id"]="another"
        conflict=start();conflict["service"]="timer.cancel"
        for seq in ([start(PREFIX+"{# "+EXPR+" #}")],
                    [start(PREFIX+"{{ \""+EXPR[2:-2]+"\" }}")],
                    [start(PREFIX.replace("pilotsuite_presence_v1","foreign")+EXPR)],
                    [start(PREFIX+"{% set states=x %}"+EXPR)],
                    [start(),start(other)],[action],[conflict]):
            self.assertEqual(g._adaptive_declaration({"actions":seq}),[])
        self.assertEqual(g._adaptive_declaration({"description":PREFIX+EXPR,"actions":[start("30")]}),[])

    def test_unused_or_overwritten_result_does_not_bind(self):
        value=EXPR[2:-2].strip()
        root=PREFIX+"{% set result="+value+" %}"
        for returned in ("{{ 90 }}","{{ 'result' }}","{% set result=90 %}{{ result }}",
                         "{{ result }}{{ result }}"):
            self.assertIsNone(g._adaptive_pair(root+returned))
        self.assertEqual(g._adaptive_pair(root+"{{ result|int }}"),(BASE,MAX))

    def test_duplicate_registry_identity_never_admits_reference(self):
        f=self.fixture()
        add(f.rows,"input_number.duplicate",8,[TAG],state="5",unit_of_measurement="min")
        f.rows["entities"][-1].update(platform="input_number",unique_id=MAX)
        p=f.read()["programs"][RULE]["adaptive_afterrun"]
        self.assertEqual([r["entity_id"] for r in p["parameters"]],[BASE])

    def test_full_return_and_unique_effective_timer_start(self):
        expr=EXPR[2:-2].strip()
        for duration in (
            PREFIX+"{{ "+expr+" if false else 90 }}",
            PREFIX+"{{ "+expr+" if trigger.id=='motion' else 90 }}",
            PREFIX+"{{ ("+expr+")*0+90 }}",
            PREFIX+"{{ "+expr+"|int +90 }}",
            PREFIX+"{% set result="+expr+" %}{{ result if false else 90 }}",
            PREFIX+"{{ nachlauf_sekunden(states('input_number.base'),states('input_number.maximum'),0) }}",
        ):
            f=self.fixture();f.cfg["actions"]=[start(duration)]
            self.assertNotIn("adaptive_afterrun",f.read()["programs"][RULE],duration)
        for mutation in (start("00:01:30"),
                         dict(action="timer.change",target=dict(entity_id=TIMER),data=dict(duration=60)),
                         dict(action="timer.cancel",target=dict(area_id="somewhere")),
                         dict(action="timer.start",target=dict(entity_id=TIMER),data=dict(duration=30)),
                         dict(action="timer.finish",target=dict(entity_id=TIMER))):
            f=self.fixture();f.cfg["actions"].append(mutation)
            self.assertNotIn("adaptive_afterrun",f.read()["programs"][RULE],mutation)
        f=self.fixture();f.cfg["actions"].append(dict(action="timer.cancel",target=dict(entity_id="timer.other")))
        self.assertIn("adaptive_afterrun",f.read()["programs"][RULE])

    def test_presence_trigger_provenance_and_branch_must_be_unambiguous(self):
        for wrapped in (False,True):
            f=self.fixture()
            f.cfg["triggers"][0]["id"]="motion"
            f.cfg["triggers"].append(dict(trigger="state",entity_id=LIGHT,to="on",id="light"))
            if wrapped:
                f.cfg["actions"]=[dict(choose=[dict(conditions=[dict(condition="trigger",id="light")],sequence=f.cfg["actions"])],
                                       default=[dict(stop="no timer")])]
            view=f.read()
            self.assertNotIn("adaptive_afterrun",view["programs"][RULE]);self.assertEqual(view["helper_hints"],[])
        f=self.fixture()
        f.cfg["actions"]=[dict(choose=[dict(conditions=[],sequence=f.cfg["actions"])])]
        self.assertNotIn("adaptive_afterrun",f.read()["programs"][RULE])
