"""Owner-authorized synthetic macro aliases in a transient declaration comparison."""
import unittest
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import patch
import ha_macro_roles as m
import ha_gateway as g
from tests.test_alpha200_adaptive_afterrun import PREFIX,EXPR,WRAP,start
from tests.test_alpha200_light_classification import feedback,fixture

EID="automation.example"
PRESENCE="example_presence.jinja"
REQUEST="example_request.jinja"
DAY="example_daylight.jinja"
VAR="_example_duration"
SELECTION={"presence":PRESENCE,"request":REQUEST,"duration_variable":VAR}
def alias(text):
    return text.replace(m.FILES["presence"],PRESENCE).replace(m.FILES["request"],REQUEST).replace(m.VARIABLE,VAR)

def rule():
    return {"id":"example","actions":[{"variables":{VAR:alias(PREFIX+EXPR)}},start(alias(WRAP))]}

def compare(cfg,selection):
    return m.compare({EID:cfg},selection,g._adaptive_declaration,g._light_config)

class MacroReview(unittest.TestCase):
    def test_explicit_alias_only_in_copy(self):
        cfg=rule(); prior=deepcopy(cfg)
        cand,omitted,truncated=m.discover({EID:cfg})
        self.assertEqual(cand["presence"],[{"name":PRESENCE,"rule_count":1}])
        self.assertEqual(cand["request"],[{"name":REQUEST,"rule_count":1}])
        self.assertEqual(cand["duration_variable"],[{"name":VAR,"rule_count":1}])
        self.assertEqual((omitted,truncated),(0,False))
        self.assertEqual(g._adaptive_declaration(cfg),[])
        selected=m.choice(cand,SELECTION)
        self.assertEqual(compare(cfg,selected),[{"entity_id":EID,"kinds":["adaptive-declaration"]}])
        self.assertEqual(cfg,prior); self.assertEqual(g._adaptive_declaration(cfg),[])
        for selected in ({"presence":PRESENCE},{"presence":PRESENCE,"request":REQUEST},{"request":REQUEST,"duration_variable":VAR}):
            self.assertEqual(compare(cfg,selected),[])

    def test_no_claim_from_shadowing_comments_or_unrelated_paths(self):
        cfg=rule();cfg["actions"].insert(1,{"variables":{VAR:"anything"}})
        self.assertEqual(compare(cfg,SELECTION),[])
        cfg=rule();cfg["actions"].append({"variables":{m.VARIABLE:"other"}})
        self.assertEqual(compare(cfg,SELECTION),[])
        cfg={"description":alias(PREFIX),"actions":[start(PREFIX+EXPR),{"variables":{"_unused":"{# "+alias(PREFIX)+" #}"}}]}
        cand,_,_=m.discover({EID:cfg})
        self.assertFalse(any(row["name"]==PRESENCE for row in cand["presence"]))
        self.assertEqual(compare(cfg,{"presence":PRESENCE}),[])
        cfg={"actions":[start(PREFIX+EXPR),{"variables":{"_unused":alias(PREFIX+EXPR)}}]}
        self.assertEqual(compare(cfg,{"presence":PRESENCE}),[])

    def test_reject_arbitrary_and_cross_role_input(self):
        cfg=rule()
        cand,_,_=m.discover({EID:cfg})
        for bad in ({"presence":"../x.jinja"},{"presence":"https://example.invalid/x.jinja"},
                    {"presence":"unseen.jinja"},{"presence":REQUEST},
                    {"duration_variable":VAR},{"presence":PRESENCE,"request":PRESENCE}):
            with self.assertRaises(ValueError):m.choice(cand,bad)
        cfg["actions"][0]["variables"][VAR]="{% from some_path import nachlauf_sekunden %}{{ 1 }}"
        cand,_,_=m.discover({EID:cfg})
        self.assertEqual(cand["presence"],[])

    def test_daylight_contract_needs_both_observed_import_roles_and_strict_guard(self):
        cfg=feedback(fixture()).cfg
        cfg["actions"][0]["variables"]["_proposal"]=cfg["actions"][0]["variables"]["_proposal"].replace(
            m.FILES["daylight"],DAY).replace(m.FILES["request"],REQUEST)
        prior=deepcopy(cfg)
        cand,_,_=m.discover({EID:cfg})
        selected=m.choice(cand,{"daylight":DAY,"request":REQUEST})
        self.assertEqual(compare(cfg,selected),[{"entity_id":EID,"kinds":["daylight-declaration"]}])
        self.assertEqual(cfg,prior)
        self.assertEqual(compare(cfg,{"daylight":DAY}),[])
        cfg["actions"][1]["if"][0]["value_template"]="{{ _proposal.op }}"
        self.assertEqual(compare(cfg,selected),[])

    def test_blueprint_and_ambiguous_shape_are_omitted_not_missing_macro(self):
        cand,omitted,truncated=m.discover({EID:{"use_blueprint":{"path":"fixture.yaml"},"actions":rule()["actions"]},
                                          "automation.dual":{"action":[],"actions":rule()["actions"]}})
        self.assertEqual(omitted,2)
        self.assertFalse(truncated)
        self.assertTrue(all(not values for values in cand.values()))

    def test_owner_bound_current_revision_comparison(self):
        cfg=rule();pair=("ha-zone-"+"a"*32,"fixture");key=(*pair,"registry:"+"b"*32,EID)
        layout=SimpleNamespace(allowed={pair},members={key:"identity"},program_keys={EID:("example",g.digest(cfg))})
        calls=[]
        class Link:
            def human(self,user,owner=False):calls.append(("human",owner));assert owner
            def automation_revision_configs(self,ids,deadline):
                calls.append(("configs",tuple(ids)));return {e:{"config":deepcopy(cfg)} for e in ids}
        link=Link()
        gate=SimpleNamespace(_reader=lambda *args:layout,layouts={"owner":layout},marker="fixture")
        def body(selection=None,review=None):
            return {"mode":"macro-roles","zone_id":pair[0],"label_id":pair[1],"ref":"current","selection":selection,"review":review}
        with patch.object(g.ha,"read_view",return_value={}),patch.object(g.ha,"narrow",return_value={}),\
             patch.object(g,"valid_anchors",return_value={pair}),patch.object(g.member_view,"candidates",return_value={key:"identity"}),\
             patch.object(g,"_registry_definition_basis",return_value="same"):
            result=g.InstalledApp._macro_roles(gate,link,"owner","scope",body())
            self.assertEqual(result["matches"],[])
            result=g.InstalledApp._macro_roles(gate,link,"owner","scope",body(SELECTION,result["review"]))
            self.assertEqual(result["matches"],[{"entity_id":EID,"revision":g.digest(cfg),"kinds":["adaptive-declaration"]}])
            self.assertTrue(all(result[k] is False for k in ("write_supported","persistent","template_semantics_proven","all_consumers_proven")))
            with self.assertRaises(g.Problem):g.InstalledApp._macro_roles(gate,link,"owner","scope",body(SELECTION,"0"*64))
            cfg["alias"]="changed"
            with self.assertRaises(g.Problem):g.InstalledApp._macro_roles(gate,link,"owner","scope",body())
        self.assertTrue(all(k in ("human","configs") for k,_ in calls))

    def test_existing_ingress_transport_scope_owner_and_never_action(self):
        from tests.new_domain import test_app_access as stock
        from tests import test_alpha200_reuse as reuse
        case=stock.AppAccess();case.setUp();self.addCleanup(case.doCleanups)
        raw=case.client.home
        cfg=reuse.fixture(raw)
        cfg["actions"]=rule()["actions"]
        cfg["description"]="private-import-context-do-not-display"
        case.client.rules["automation.presence"]=cfg
        # A foreign, unadmitted definition must not contribute candidates.
        reuse.add(raw,"automation.unadmitted",180,"automation",labels=[],attrs={"id":"u"})
        case.client.rules["automation.unadmitted"]={"id":"u","actions":[start(PREFIX.replace(m.FILES["presence"],"unadmitted_fixture.jinja")+EXPR)]}
        snap=case.request("/snapshot")
        self.assertEqual(snap["status"],"supplied",snap)
        pair=next(p for p in case.app.layouts[stock.USER].allowed if p[1]=="Flur")
        req=dict(mode="macro-roles",ref=snap["layout_ref"],zone_id=pair[0],label_id=pair[1],selection=None,review=None)
        before=deepcopy(case.client.rules)
        discovery=case.request("/zone-services",req)
        self.assertEqual(discovery["status"],"macro-role-review",discovery)
        self.assertEqual(discovery["candidates"]["presence"],[{"name":PRESENCE,"rule_count":1}])
        self.assertNotIn("private-import-context",repr(discovery))
        result=case.request("/zone-services",dict(req,selection=SELECTION,review=discovery["review"]))
        self.assertEqual(result["matches"],[{"entity_id":"automation.presence","kinds":["adaptive-declaration"],"revision":g.digest(cfg)}])
        self.assertFalse(result["write_supported"])
        case.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        self.assertEqual(case.request("/zone-services",req)["status"],"owner_required")
        self.assertEqual(case.client.rules,before)
        self.assertEqual(case.client.writes,[])
