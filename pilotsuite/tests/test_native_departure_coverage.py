"""Synthetic native loaded scene/registry authority tests, no HA service calls."""
import ast
import asyncio
from copy import deepcopy
import importlib
import json
from pathlib import Path
import sys
import types
from types import SimpleNamespace as N
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action"
PACKAGE="ps_departure_fixture"
pkg=types.ModuleType(PACKAGE);pkg.__path__=[str(ROOT)]
pkg.Binding=lambda anchor,rid,revision,entity:N(zone_id=anchor,registry_id=rid,revision=revision,member_id=entity)
sys.modules[PACKAGE]=pkg
adapter=importlib.import_module(PACKAGE+".native_departure_coverage")
scope=importlib.import_module(PACKAGE+".scene_scope")
snapshot=importlib.import_module(PACKAGE+".zone_scene_snapshot")
KEY=b"k"*32
ANCHOR="binary_sensor.office"
SCENE="scene.leave_office"
LIGHT="light.inside"
SWITCH="switch.inside"
ACTIVE="switch.charger"
OFF="light.outside_off"
EXEMPT="switch.always_on"
UNKNOWN="switch.unavailable"
FOREIGN="light.foreign"


class Rows(dict):
    scans=0
    def values(self):
        self.scans+=1
        return super().values()


class HomeAssistantScene:
    def __init__(self,hass,entity,unique_id,states):
        self.hass=hass;self.entity_id=entity;self.unique_id=unique_id
        self.from_service=False;self.scene_config=N(states=states)


def row(entity,n,*,platform="fixture",area="office",labels=None,kind=None):
    return N(entity_id=entity,id=f"{n:032x}",domain=entity.split(".")[0],platform=platform,
             unique_id=f"unique-{n}",area_id=area,device_id=None,disabled=False,hidden_by=None,
             entity_category=None,device_class=kind,original_device_class=kind,
             labels=set(labels if labels is not None else ["office_tag"]))


def state(entity,power,**attrs):
    return N(entity_id=entity,state=power,attributes=attrs,name="PRIVATE NAME "+entity)


class NativeDeparture(unittest.TestCase):
    def setUp(self):
        self.rows=Rows({ANCHOR:row(ANCHOR,1,labels=["office_tag","habitus_zone"],kind="presence"),
            SCENE:row(SCENE,2,platform="homeassistant",labels=["office_tag",scope.SCENE_LABEL,"pilotsuite_control"]),
            LIGHT:row(LIGHT,3),SWITCH:row(SWITCH,4,kind="outlet"),ACTIVE:row(ACTIVE,5,kind="outlet"),
            OFF:row(OFF,6),EXEMPT:row(EXEMPT,7,kind="outlet"),UNKNOWN:row(UNKNOWN,8,kind="outlet"),
            FOREIGN:row(FOREIGN,9,area="hall",labels=["hall_tag"]),
            "binary_sensor.hall":row("binary_sensor.hall",10,area="hall",labels=["hall_tag","habitus_zone"])})
        self.registry=N(entities=self.rows,async_get=self.rows.get)
        self.devices={}
        self.areas={"office":N(id="office",labels={"office_tag"}),"hall":N(id="hall",labels={"hall_tag"})}
        self.labels={"office_tag","hall_tag","habitus_zone",scope.SCENE_LABEL,"pilotsuite_control"}
        self.states={ANCHOR:state(ANCHOR,"off",device_class="presence")}
        self.objects={}
        self.hass=N(states=self.states,data={},services=N(has_service=lambda d,s:(d,s)==("scene","turn_on")))
        self.hass.data["native-scenes"]=N(entities={})
        for e,r in self.rows.items():
            if r.domain in ("light","switch"):
                self.states[e]=state(e,"off",**({"device_class":"outlet"} if r.domain=="switch" else {}))
                self.objects[e]=N(hass=self.hass,entity_id=e,unique_id=r.unique_id)
        self.states[ACTIVE]=state(ACTIVE,"on",device_class="outlet",private="not disclosed")
        self.states[EXEMPT]=state(EXEMPT,"on",device_class="outlet")
        self.states[UNKNOWN]=state(UNKNOWN,"unavailable",device_class="outlet")
        self.install_scene(False)
        self.allowed=set(self.rows);self.controls=set(self.rows);self.current_calls=[];self.reads=[]
        self.user=N(id="owner",is_admin=True,permissions=N(check_entity=self.permitted))
        helpers=N(area_registry=N(async_get=lambda _:N(areas=self.areas,async_get_area=self.areas.get)),
                  device_registry=N(async_get=lambda _:N(async_get=self.devices.get)),
                  entity_registry=N(async_get=lambda _:self.registry),
                  label_registry=N(async_get=lambda _:N(async_get_label=lambda k:k in self.labels)))
        stubs={"homeassistant.auth.permissions.const":N(POLICY_CONTROL="control",POLICY_READ="read"),
            "homeassistant.helpers":helpers,
            "homeassistant.components.homeassistant.scene":N(DATA_PLATFORM="native-scenes",
                HomeAssistantScene=HomeAssistantScene,entities_in_scene=lambda _h,e:list(self.obj.scene_config.states) if e==SCENE else []),
            PACKAGE+".native":N(CONTROL_LABEL="pilotsuite_control",current=self.current),
            PACKAGE+".parameters":N(native_component=lambda _h,domain:N(get_entity=self.objects.get))}
        self.stub=patch.dict(sys.modules,stubs);self.stub.start();self.addCleanup(self.stub.stop)
        self.normal_revision=self.ordinary_revision(False)
        self.rows.scans=0;self.current_calls.clear()

    def install_scene(self,mixed):
        saved={LIGHT:state(LIGHT,"off",private_target="not disclosed")}
        if mixed:saved[SWITCH]=state(SWITCH,"off")
        self.obj=HomeAssistantScene(self.hass,SCENE,self.rows[SCENE].unique_id,saved)
        self.hass.data["native-scenes"].entities[SCENE]=self.obj
        self.states[SCENE]=state(SCENE,"unknown",entity_id=list(saved),id=self.rows[SCENE].unique_id)

    def permitted(self,entity,kind):
        self.reads.append((entity,kind))
        return entity in (self.allowed if kind=="read" else self.controls)

    def current(self,hass,anchor,e,**kw):
        # This synthetic hook represents current()'s existing scope, not the
        # new additional checks. Real pinned Core remains an integration test.
        self.current_calls.append((e,kw))
        r=self.rows.get(e);s=self.states.get(e)
        if (r is None or s is None or r.disabled or r.hidden_by or r.entity_category is not None
                or r.platform in ("group","template","switch_as_x") or "office_tag" not in r.labels
                or s.attributes.get("restored") or s.attributes.get("assumed_state")):
            return None
        if r.domain=="switch" and s.attributes.get("device_class")!="outlet":
            return None
        if s.state=="unavailable" and kw.get("_inventory") is True:return None,s
        if s.state not in ("on","off"):return None
        return N(registry_id=r.id,revision="r:"+r.id),s

    def ordinary_revision(self,mixed):
        if mixed:return scope.mixed_scene_dry(self.hass,ANCHOR,SCENE,self.user)[0]["revision"]
        return scope.native_scene(self.hass,ANCHOR,SCENE,self.user)[0].revision

    def call(self,**updates):
        params=dict(hass=self.hass,user=self.user,session="refresh-session",anchor=ANCHOR,
                    entity=SCENE,revision=self.normal_revision,key=KEY,now=100,mixed=False)
        return adapter.review_departure_coverage(**(params|updates))

    def choices(self,entities=None,**updates):
        return self.call(choices={"candidates":entities or [LIGHT,ACTIVE,OFF,EXEMPT,UNKNOWN,FOREIGN]},**updates)

    def selection(self,choices,roles=None):
        rows={r["entity"]:r["proof"] for r in choices["choices"]}
        roles=roles or {LIGHT:"check",ACTIVE:"check",OFF:"check",EXEMPT:"exempt",UNKNOWN:"check"}
        return {"scene_proof":choices["scene_proof"],"selected":[
            {"entity":e,"proof":rows[e],"role":role} for e,role in roles.items()]}

    def test_exact_choice_and_coverage_no_unselected_disclosure_one_scan(self):
        choices=self.choices()
        self.assertEqual(self.rows.scans,1)
        self.assertEqual(set(choices),{"schema","scene_proof","expires_in_seconds","choices"})
        self.assertEqual({r["entity"] for r in choices["choices"]},{LIGHT,ACTIVE,OFF,EXEMPT,UNKNOWN})
        self.assertTrue(all(set(r)=={"entity","proof"} for r in choices["choices"]))
        self.assertNotIn("PRIVATE NAME",json.dumps(choices));self.assertNotIn("not disclosed",json.dumps(choices))
        self.assertNotIn(FOREIGN,json.dumps(choices))
        self.assertTrue(all(kw.get("_anchor_index",(None,))[0] is self.registry for _,kw in self.current_calls))
        self.rows.scans=0
        result=self.call(coverage=self.selection(choices))
        self.assertEqual(self.rows.scans,1)
        self.assertEqual(result["basis"],"explicit_selected_zone_leaves_only")
        self.assertEqual({r["entity"]:(r["status"],r["current_state"],r["scene_target"]) for r in result["rows"]},{
            LIGHT:("covered","off","off"),ACTIVE:("outside-on","on",None),OFF:("outside-off","off",None),
            EXEMPT:("exempt","on",None),UNKNOWN:("unknown",None,None)})
        self.assertEqual(set(result),{"schema","basis","rows"})
        self.assertNotIn("not disclosed",json.dumps(result));self.assertNotIn(FOREIGN,json.dumps(result))

    def test_choices_are_only_requested_and_mixed_existing_mode_unchanged(self):
        self.install_scene(True);rev=self.ordinary_revision(True);self.rows.scans=0
        ordinary=scope.mixed_scene_dry(self.hass,ANCHOR,SCENE,self.user)
        self.assertEqual(set(ordinary[0]),{"entity","name","revision","targets","dry_only"})
        self.assertEqual(ordinary[0]["revision"],rev)
        result=self.choices([ACTIVE],revision=rev,mixed=True)
        self.assertEqual([r["entity"] for r in result["choices"]],[ACTIVE])
        returned=self.call(revision=rev,mixed=True,coverage=self.selection(result,{ACTIVE:"check"}))
        self.assertEqual(returned["rows"],[{"entity":ACTIVE,"status":"outside-on","current_state":"on","scene_target":None}])
        self.assertIsNone(self.call(revision=rev,mixed=False,coverage=self.selection(result,{ACTIVE:"check"})))

    def test_state_changes_are_not_target_content_or_identity(self):
        request=self.selection(self.choices(),{ACTIVE:"check"})
        for value,attrs in (("off",{"device_class":"outlet"}),("on",{"device_class":"outlet","restored":True}),
                            ("unknown",{"device_class":"outlet"}),("on",{"device_class":"outlet","assumed_state":True})):
            self.states[ACTIVE]=state(ACTIVE,value,**attrs)
            result=self.call(coverage=request)
            expected=("outside-off","off") if value=="off" else ("unknown",None)
            self.assertEqual((result["rows"][0]["status"],result["rows"][0]["current_state"]),expected)
        del self.states[ACTIVE]
        self.assertIsNone(self.call(coverage=request),"missing actual leaf State cannot prove group identity")

    def test_scope_and_loaded_target_drift_reject_even_same_ordinary_revision(self):
        request=self.selection(self.choices(),{ACTIVE:"check"})
        self.obj.scene_config.states[LIGHT]=state(LIGHT,"off",new_saved_attr="changed")
        self.assertEqual(self.ordinary_revision(False),self.normal_revision)
        self.assertIsNone(self.call(coverage=request))
        self.obj.scene_config.states[LIGHT]=state(LIGHT,"off",private_target="not disclosed")
        self.assertIsNotNone(self.call(coverage=request))
        self.obj.scene_config.states[LIGHT]=state(LIGHT,"on",private_target="not disclosed")
        self.assertIsNone(self.call(coverage=request))
        self.install_scene(False)
        self.assertIsNone(self.call(coverage=request),"same recorded scene ID but replacement runtime object")

    def test_registry_identity_acl_and_session_binding(self):
        request=self.selection(self.choices(),{ACTIVE:"check"})
        for params in ({"session":"different"},{"key":b"z"*32},{"user":N(id="other",is_admin=True,permissions=self.user.permissions)},
                       {"user":N(id=self.user.id,is_admin=False,permissions=self.user.permissions)},{"now":220}):
            self.assertIsNone(self.call(coverage=request,**params))
        self.allowed.remove(ACTIVE)
        self.assertIsNone(self.call(coverage=request));self.assertNotIn(ACTIVE,json.dumps(self.choices()))
        self.allowed.add(ACTIVE)
        original=self.rows[ACTIVE]
        self.rows[ACTIVE]=row(ACTIVE,50,kind="outlet")
        self.assertIsNone(self.call(coverage=request))
        self.rows[ACTIVE]=original
        self.rows["switch.duplicate"]=row("switch.duplicate",5,kind="outlet")
        self.assertIsNone(self.call(coverage=request))
        del self.rows["switch.duplicate"]
        self.rows[ACTIVE].area_id="hall"
        self.assertIsNone(self.call(coverage=request))
        self.rows[ACTIVE].area_id="office";self.rows[ACTIVE].labels.add("hall_tag")
        self.assertIsNone(self.call(coverage=request))

    def test_denied_group_hidden_disabled_non_outlet_and_ambiguous_owner(self):
        original=self.rows[ACTIVE]
        mutations=(("platform","group"),("platform","template"),("platform","switch_as_x"),
            ("hidden_by","user"),("disabled",True),("entity_category","diagnostic"))
        for attr,value in mutations:
            with self.subTest(attr=attr,value=value):
                before=getattr(original,attr);setattr(original,attr,value)
                self.assertEqual(self.choices([ACTIVE])["choices"],[])
                setattr(original,attr,before)
        self.states[ACTIVE]=state(ACTIVE,"on",device_class="switch")
        self.assertEqual(self.choices([ACTIVE])["choices"],[])
        self.states[ACTIVE]=state(ACTIVE,"on",device_class="outlet",entity_id=["switch.other"])
        self.assertEqual(self.choices([ACTIVE])["choices"],[])
        self.states[ACTIVE]=state(ACTIVE,"on",device_class="outlet")
        self.areas["other"]=N(id="other",labels={"office_tag"})
        self.assertIsNone(self.choices([ACTIVE]));del self.areas["other"]
        self.rows["binary_sensor.ambiguous"]=row("binary_sensor.ambiguous",30,labels=["office_tag","habitus_zone"])
        self.assertIsNone(self.choices([ACTIVE]))

    def test_proof_tampering_invalid_modes_conflicting_exemption(self):
        choices=self.choices()
        selected=self.selection(choices,{LIGHT:"exempt"})
        self.assertIsNone(self.call(coverage=selected),"exempt is actually a scene target")
        request=self.selection(choices,{ACTIVE:"check"})
        forged=deepcopy(request);forged["selected"][0]["proof"]="0"*64
        self.assertIsNone(self.call(coverage=forged))
        forged=deepcopy(request);forged["scene_proof"]=forged["scene_proof"][:-64]+"0"*64
        self.assertIsNone(self.call(coverage=forged))
        forged=deepcopy(request);forged["selected"][0]["entity"]=FOREIGN
        self.assertIsNone(self.call(coverage=forged))
        self.assertIsNone(self.call(coverage=request,choices={"candidates":[ACTIVE]}))
        self.assertIsNone(self.call(choices={"candidates":[ACTIVE,ACTIVE]}))
        self.assertIsNone(self.call(choices={"candidates":["light.x"+str(i) for i in range(33)]}))
        self.assertIsNone(self.call(choices={"candidates":[ACTIVE],"power":"on"}))
        self.obj.from_service=True
        self.assertIsNone(self.choices())

    def test_handler_modes_reauth_final_only_and_ordinary_unchanged(self):
        tree=ast.parse((ROOT/"native.py").read_text())
        node=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=="scene_difference")
        node.decorator_list=[]
        namespace={"__package__":PACKAGE,"hass":self.hass,"CORE_VERSION":"2026.12.3",
            "departure_coverage_key":KEY,"native_scene":scope.native_scene,"mixed_scene_dry":scope.mixed_scene_dry,
            "compare_loaded_light_scene":snapshot.compare_loaded_light_scene,"scene_live_test":None}
        class Source:
            def __init__(self,u):self.u=u;self.calls=0;self.revoke=False
            async def _principal(self,connection):
                self.calls+=1
                return None if self.revoke and self.calls==2 else self.u
            def _active(self):return True
        source=Source(self.user);namespace["source"]=source
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(ROOT/"native.py"),"exec"),namespace)
        handler=namespace["scene_difference"]
        responses=[]
        connection=N(refresh_token_id="refresh-session",send_result=lambda *args:responses.append(("ok",args[-1])),
                     send_error=lambda *args:responses.append(("error",args[-1])))
        base={"id":1,"anchor":ANCHOR,"entity":SCENE,"revision":self.normal_revision}
        def ask(**extra):
            responses.clear();source.calls=0
            asyncio.run(handler(self.hass,connection,base|extra))
            self.assertEqual(len(responses),1);return responses[0]
        normal=ask()
        self.assertEqual(normal[0],"ok");self.assertEqual(set(normal[1]),{"entity","revision","rows"})
        for extra in ({"include_scene_aftercheck":True},{"aftercheck_id":"0"*32},{"include_overlap_review":True},
                      {"overlap_revision":"0"*64},{"draft_overlap":[]},{"mixed_dry_only":False}):
            denied=ask(departure_choices={"candidates":[ACTIVE]},**extra)
            self.assertEqual(denied[0],"error")
        source.revoke=True
        self.assertEqual(ask(departure_choices={"candidates":[ACTIVE]})[0],"error")
        self.assertEqual(source.calls,2);source.revoke=False
        result=ask(departure_choices={"candidates":[ACTIVE]})
        self.assertEqual(result[0],"ok");self.assertEqual(source.calls,2)
        self.assertEqual(set(result[1]),{"entity","revision","departure_choices"})
        coverage=self.selection(result[1]["departure_choices"],{ACTIVE:"check"})
        self.assertEqual(ask(departure_coverage=coverage)[0],"ok")
