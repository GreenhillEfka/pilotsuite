"""Exercise the real handler with inert HA boundaries; genuine Core is separate."""
import asyncio
from datetime import datetime,timedelta,timezone
from copy import deepcopy
import importlib.util
from pathlib import Path
from types import ModuleType, SimpleNamespace as NS
from unittest import TestCase
from unittest.mock import patch
import sys
import runpy

ROOT = Path(__file__).resolve().parents[2]
DIR = ROOT / "custom_components" / "pilotsuite_single_action"


class ServiceValidationError(Exception):
    def __init__(self, *, translation_domain, translation_key):
        super().__init__(translation_key)
        self.key = translation_key


class Invalid(Exception):
    pass


class Registry:
    def __init__(self):
        self.registered = {}
    def has_service(self, domain, name):
        return (domain, name) in self.registered
    def async_register(self, domain, name, handler, **options):
        assert (domain, name) not in self.registered
        self.registered[domain, name] = (handler, options)


class ZoneContext(TestCase):
    def test_handler_scope_and_response(self):
        package = ModuleType("fixture_ps_zone_context")
        package.__path__ = [str(DIR)]
        native = ModuleType(package.__name__ + ".native")
        response_only = object()
        loaded = object()
        registry = object()
        readings = [{"kind": "temperature", "unit": "°C", "value": 21.5, "entity": "sensor.private", "name": "Private name"}]
        listing = {"zone": "Fixture", "presence": "on", "readings": readings, "members": ["private"], "raw_config": "private"}
        requests = []
        native.workspace_listing = lambda hass, reg, user, anchor: (requests.append((reg, user.id, anchor)), listing)[1]
        services = Registry()
        active = NS(native_workspace_active=True, workspace_entry_id=None, _active=lambda: True)
        user = NS(id="actor", is_active=True, system_generated=False, is_admin=True,
                  permissions=NS(check_entity=lambda entity, policy: entity == "binary_sensor.fixture" and policy == "read"))
        async def auth(actor):
            return user if actor == user.id else None
        def module(name, **values):
            m = ModuleType(name)
            m.__dict__.update(values)
            return m
        mocks = {package.__name__: package, native.__name__: native,
                 "probatio": module("probatio", Schema=lambda spec: spec, Required=lambda key: key, Invalid=Invalid),
                 "homeassistant.auth.permissions.const": module("homeassistant.auth.permissions.const", POLICY_READ="read"),
                 "homeassistant.config_entries": module("homeassistant.config_entries", ConfigEntryState=NS(LOADED=loaded)),
                 "homeassistant.core": module("homeassistant.core", SupportsResponse=NS(ONLY=response_only), callback=lambda fn: fn),
                 "homeassistant.exceptions": module("homeassistant.exceptions", ServiceValidationError=ServiceValidationError),
                 "homeassistant.helpers": module("homeassistant.helpers", entity_registry=NS(async_get=lambda hass: registry),
                    area_registry=NS(async_get=lambda hass: NS(async_get_area=lambda area: NS(labels={area}))))}
        with patch.dict(sys.modules, mocks):
            spec = importlib.util.spec_from_file_location(package.__name__ + ".services", DIR / "services.py")
            code = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(code)
            domain = code.DOMAIN
            yaml_owner = code.workspace_entry.YAML_OWNER
            entry = NS(domain=domain, unique_id=code.workspace_entry.UNIQUE_ID, version=1,
                       data=code.workspace_entry.workspace_payload(), options={}, disabled_by=None, state=loaded)
            hass = NS(data={domain: active, yaml_owner: True}, services=services, auth=NS(async_get_user=auth),
                      config_entries=NS(async_get_entry=lambda key: entry if key == "fixture" else None))
            code.async_setup_services(hass)
            code.async_setup_services(hass)  # catalog registers only once
            handler, options = services.registered[domain, code.SERVICE_GET_ZONE_CONTEXT]
            self.assertIs(options["supports_response"], response_only)
            def call(actor="actor", anchor="binary_sensor.fixture"):
                return asyncio.run(handler(NS(context=NS(user_id=actor), data={"anchor": anchor})))
            self.assertEqual(call(), {"zone": "Fixture", "presence": "on", "readings": [{"kind": "temperature", "unit": "°C", "value": 21.5}]})
            self.assertEqual(requests, [(registry, "actor", "binary_sensor.fixture")])
            def deny(key, **kwargs):
                before = list(requests)
                with self.assertRaises(ServiceValidationError) as caught:
                    call(**kwargs)
                self.assertEqual(caught.exception.key, key)
                self.assertEqual(requests, before)
            for actor in (None, "other", ""):
                deny("zone_context_authorization", actor=actor)
            for field, rejected in (("is_active", False), ("system_generated", True), ("is_admin", False)):
                old = getattr(user, field)
                setattr(user, field, rejected)
                deny("zone_context_authorization")
                setattr(user, field, old)
            deny("zone_context_unavailable", anchor="binary_sensor.other")
            for value in (None, "light.fixture", "binary_sensor.a,b", ["binary_sensor.fixture"]):
                with self.assertRaises(Invalid):
                    code._anchor(value)
            active.native_workspace_active = False
            deny("zone_context_workspace")
            active.native_workspace_active = True
            active.workspace_entry_id = "fixture"
            hass.data[yaml_owner] = False
            self.assertEqual(call()["presence"], "on")
            entry.state = object()
            deny("zone_context_workspace")
            entry.state = loaded
            entry.disabled_by = "user"
            deny("zone_context_workspace")
            entry.disabled_by = None
            active._active = lambda: False
            deny("zone_context_workspace")
            active._active = lambda: True
            listing["presence"] = "unknown"
            self.assertEqual(call(), {"zone": "Fixture", "presence": "unknown", "readings": [{"kind": "temperature", "unit": "°C", "value": 21.5}]})
            listing["readings"] = readings + readings
            with self.assertRaises(ServiceValidationError):
                call()
            listing["readings"] = [{"kind": "illuminance", "value": 0, "unit": "lx"}]
            self.assertEqual(call()["readings"], listing["readings"])
            listing["readings"][0]["value"] = -0.5
            with self.assertRaises(ServiceValidationError):
                call()
            listing["presence"] = "on"
            listing["readings"] = readings + readings
            with self.assertRaises(ServiceValidationError):
                call()
            self.assertIsNone(code._project_context(None))
            self.assertIsNone(code._project_context({"zone": "Z", "presence": "on", "readings": [{"kind": "temperature", "value": float("inf"), "unit": "°C"}]}))
            for unit in ("lx", "lux"):
                listing["readings"] = [{"kind": "illuminance", "value": 0, "unit": unit}]
                self.assertEqual(call()["readings"], listing["readings"])
                listing["readings"][0]["value"] = -0.5
                with self.assertRaises(ServiceValidationError):
                    call()
            # Existing real scope projection with one authorized light;
            # only aggregate observed data can leave the response handler.
            activity,activity_options=services.registered[domain,code.SERVICE_GET_ZONE_ACTIVITY]
            self.assertIs(activity_options["supports_response"],response_only)
            listing.update(presence="on",visual_id="registry:fixture",members=[{"entity":"light.fixture"},{"entity":"switch.ignored"}])
            user.permissions.check_entity=lambda entity,policy: entity in ("binary_sensor.fixture","light.fixture") and policy=="read"
            proof=NS(member_id="light.fixture",registry_id="registry-fixture",revision="revision-a")
            native.current=lambda h,a,e,**kw:(proof,object())
            scope_reads=[]
            summary={"schema":"pilotsuite/habitus-observed-recorder/1","coverage_confirmed":False,"origin":"unknown",
                     "light_entities":1,"series_with_known_gaps":0,"presence_starts":2,"light_ons":3,
                     "starts_with_near_light_on":1,"near_light_ons":1,"private":"never returned"}
            async def read_summary(h,anchor,entities):
                scope_reads.append((anchor,set(entities)))
                return summary
            code._read_activity_summary=read_summary
            def activity_call(actor="actor"):
                return asyncio.run(activity(NS(context=NS(user_id=actor),data={"anchor":"binary_sensor.fixture"})))
            result=activity_call()
            self.assertEqual(result,{"status":"observed","observation_hours":2,"coverage_confirmed":False,"origin":"unknown",
                    "light_entities":1,"series_with_known_gaps":0,"presence_starts":2,"light_ons":3,
                    "starts_with_near_light_on":1,"near_light_ons":1})
            self.assertEqual(scope_reads,[("binary_sensor.fixture",{"binary_sensor.fixture","light.fixture"})])
            with self.assertRaises(ServiceValidationError):activity_call(None)
            self.assertEqual(len(scope_reads),1)
            async def changed(*args):
                proof.revision="revision-b";return summary
            code._read_activity_summary=changed
            with self.assertRaises(ServiceValidationError) as caught:activity_call()
            self.assertEqual(caught.exception.key,"zone_activity_changed")
            async def revoked(*args):
                user.is_admin=False;return summary
            code._read_activity_summary=revoked
            with self.assertRaises(ServiceValidationError) as caught:activity_call()
            self.assertEqual(caught.exception.key,"zone_context_authorization")
            user.is_admin=True
            code._read_activity_summary=read_summary
            summary["series_with_known_gaps"]=2;summary["presence_starts"]=0;summary["light_ons"]=0
            summary["starts_with_near_light_on"]=0;summary["near_light_ons"]=0
            self.assertEqual(activity_call(),{"status":"unavailable","observation_hours":2})
            listing["members"]=[]
            self.assertEqual(activity_call(),{"status":"unavailable","observation_hours":2})


            from importlib import import_module
            Place=import_module(package.__name__+".brain_motion_routes").Place
            anchors=["binary_sensor.fixture","binary_sensor.other","binary_sensor.third"]
            sensors=["binary_sensor.motion_a","binary_sensor.motion_b","binary_sensor.motion_c"]
            assignments={sensor:Place(zone) for sensor,zone in zip(sensors,anchors)}
            rows={key:NS(entity_id=key,disabled=False,hidden_by=None,id=key,unique_id=key,platform="fixture",
                         device_id=None,area_id="fixture",labels={"fixture"}) for key in anchors+sensors}
            registry=NS(async_get=rows.get)
            user.permissions.check_entity=lambda entity,policy: entity in rows and policy=="read"
            async def assign(*args):return dict(assignments)
            native.route_assignments=assign
            action,action_options=services.registered[domain,code.SERVICE_GET_ZONE_ROUTES]
            self.assertIs(action_options["supports_response"],response_only)
            async def topology(*args):return "topology-revision"
            code._read_route_topology=topology
            report={"schema":"pilotsuite-motion-routes/1","window_hours":6,"assigned_inputs":3,"recorded_inputs":2,
                    "topology_status":"scoped","sensor_sequences":[{"from":sensors[0],"to":sensors[1]}],
                    "zones":[{"a":anchors[0],"b":anchors[1],"a_to_b":4,"b_to_a":2,"confirmed":True},
                             {"a":anchors[1],"b":anchors[2],"a_to_b":6,"b_to_a":3,"confirmed":False}]}
            route_reads=[]
            async def history_read(h,scope,topology):
                route_reads.append(scope);return report
            code._read_route_history=history_read
            def route_call(actor="actor",anchor=anchors[0]):
                return asyncio.run(action(NS(context=NS(user_id=actor),data={"anchor":anchor})))
            observed=route_call()
            self.assertEqual(observed,{"status":"observed","observation_hours":6,"coverage_confirmed":False,"origin":"unknown",
                    "assigned_inputs":3,"recorded_inputs":2,"inputs_without_records":1,"topology_status":"scoped",
                    "directions":[{"other_zone":anchors[1],"outbound":4,"inbound":2,"confirmed_topology":True}]})
            self.assertEqual(set(dict(route_reads[0][0])),set(sensors))
            self.assertEqual(route_call(anchor=anchors[1])["directions"][0]["outbound"],2)
            with self.assertRaises(ServiceValidationError):route_call(None)
            self.assertEqual(len(route_reads),2)
            async def changed_route(*args):
                rows[sensors[0]].id="replaced";return report
            code._read_route_history=changed_route
            with self.assertRaises(ServiceValidationError) as caught:route_call()
            self.assertEqual(caught.exception.key,"zone_activity_changed")
            async def revoked_route(*args):
                user.is_admin=False;return report
            code._read_route_history=revoked_route
            with self.assertRaises(ServiceValidationError):route_call()
            user.is_admin=True


            # Real scene-difference helper, inert exact scene admission and
            # loaded scene class. No apply/prepare/service path is supplied.
            scene_id="scene.fixture";light_id="light.fixture"
            platform_key="fixture-scene-platform"
            class LoadedScene:
                pass
            loaded_scene=LoadedScene()
            loaded_scene.scene_config=NS(states={light_id:NS(entity_id=light_id,state="off",attributes={"private":"hidden"})})
            hass.states={light_id:NS(entity_id=light_id,state="on",attributes={"color_mode":"onoff","private":"hidden"})}
            hass.data[platform_key]=NS(entities={scene_id:loaded_scene})
            scene_module=module("homeassistant.components.homeassistant.scene",DATA_PLATFORM=platform_key,HomeAssistantScene=LoadedScene)
            scope_module=module(package.__name__+".scene_scope")
            exact=NS(revision="scene-revision")
            comparisons=[]
            def exact_scene(h,anchor,entity,actor):
                comparisons.append((anchor,entity,actor.id))
                return (exact,object(),(light_id,)) if anchor=="binary_sensor.fixture" and entity==scene_id else None
            scope_module.native_scene=exact_scene
            user.permissions.check_entity=lambda entity,policy: entity in ("binary_sensor.fixture",scene_id,light_id)
            preview,preview_options=services.registered[domain,code.SERVICE_PREVIEW_ZONE_SCENE]
            self.assertIs(preview_options["supports_response"],response_only)
            def preview_call(actor="actor",scene=scene_id):
                return asyncio.run(preview(NS(context=NS(user_id=actor),data={"anchor":"binary_sensor.fixture","scene":scene})))
            with patch.dict(sys.modules,{scene_module.__name__:scene_module,scope_module.__name__:scope_module}):
                self.assertEqual(preview_call(),{"status":"preview","scene":scene_id,"target_count":1,"changed":1,
                    "unchanged":0,"unknown":0,"rows":[{"entity":light_id,"status":"changed",
                    "current":{"state":"on","color_mode":"onoff"},"target":{"state":"off"}}]})
                self.assertEqual(len(comparisons),2)
                with self.assertRaises(ServiceValidationError):preview_call(None)
                with self.assertRaises(ServiceValidationError):preview_call(scene="scene.other")
                self.assertEqual(len(comparisons),2)
                hass.states[light_id].state="unavailable"
                self.assertEqual(preview_call()["unknown"],1)
                # Changed exact revision during a synchronous comparison is refused.
                calls=0
                def unstable(*args):
                    nonlocal calls
                    calls+=1
                    return (NS(revision=str(calls)),object(),(light_id,))
                scope_module.native_scene=unstable
                with self.assertRaises(ServiceValidationError) as caught:preview_call()
                self.assertEqual(caught.exception.key,"zone_scene_unavailable")
            for bad in (None,"light.fixture","scene.a,b",["scene.fixture"]):
                with self.assertRaises(Invalid):code._scene(bad)

            # Fifth action reuses the actual observed projection and shared
            # read path. Only the native loaded rule resolver is inert here.
            anchor,rule,helper,timer="binary_sensor.fixture","automation.fixture","input_number.fixture","timer.fixture"
            path="action/0/choose/0/sequence/0"
            user.permissions.check_entity=lambda entity,policy:entity in (anchor,rule,helper,timer)
            afterrun,afterrun_options=services.registered[domain,code.SERVICE_COMPARE_AFTERRUN]
            self.assertIs(afterrun_options["supports_response"],response_only)
            request=dict(anchor=anchor,rule=rule,helper=helper,path=path,candidate=11)
            proof=dict(binding=(anchor,rule,"revision",helper,timer),baseline=10,grid=(5,30,1),
                config={"id":"synthetic-private-rule"},native_rule_id="fixture",path=path,helper_reported="stamp")
            def current_afterrun(h,u,a,r,hp,p):
                if (a,r,hp,p)==(anchor,rule,helper,path) and u.permissions.check_entity(hp,"read"):return deepcopy(proof)
                return None
            native.current_afterrun=current_afterrun
            start=datetime(2026,1,1,tzinfo=timezone.utc);end=start+timedelta(hours=2)
            def row(minute,value):
                dt=start+timedelta(minutes=minute);return NS(entity_id=anchor,state=value,last_updated=dt,last_changed=dt,attributes={"device_class":"presence"})
            synthetic={anchor:[row(-1,"on"),row(1,"off"),row(9,"on"),row(12,"off"),row(23,"on"),row(25,"off"),row(38,"on")]}
            recorder_reads=[];mutation=None
            async def read_afterrun(h,entities,*,hours):
                recorder_reads.append((entities,hours))
                if mutation=="helper":proof["helper_reported"]="changed"
                if mutation=="role":user.is_admin=False
                if mutation=="missing":raise RuntimeError("no recorder")
                return synthetic,start,end
            recorder_module=module(package.__name__+".zone_recorder_window",read_significant_zone_window=read_afterrun)
            def compare_call(actor="actor",**overrides):
                return asyncio.run(afterrun(NS(context=NS(user_id=actor),data={**request,**overrides})))
            with patch.dict(sys.modules,{recorder_module.__name__:recorder_module}):
                report=compare_call()
                self.assertEqual(report["status"],"observed");self.assertEqual(report["observed_return_gaps"],3)
                self.assertEqual([v["covered"] for v in report["variants"]],[1,1,1,2,2])
                self.assertEqual(report["selected"],{"minutes":11,"eligible":True,"covered":2})
                self.assertFalse(report["coverage_confirmed"]);self.assertNotIn("replay",report);self.assertNotIn("score",report)
                self.assertNotIn("synthetic-private-rule",str(report))
                self.assertEqual(recorder_reads,[({anchor},2)])
                for actor,overrides in ((None,{}),("other",{}),("actor",{"helper":"input_number.foreign"})):
                    with self.assertRaises(ServiceValidationError):compare_call(actor,**overrides)
                for overrides in ({"candidate":True},{"candidate":31},{"path":"fake"},{"rule":"light.fixture"}):
                    with self.assertRaises(Invalid):compare_call(**overrides)
                self.assertEqual(len(recorder_reads),1)
                mutation="helper"
                with self.assertRaises(ServiceValidationError):compare_call()
                mutation="role"
                with self.assertRaises(ServiceValidationError):compare_call()
                user.is_admin=True;mutation="missing"
                self.assertEqual(compare_call(),{"status":"unavailable","observation_hours":2})

            rule_action,rule_options=services.registered[domain,code.SERVICE_GET_ZONE_RULE_CONTEXT]
            self.assertIs(rule_options["supports_response"],response_only)
            user.is_admin=True
            facts={"status":"configured","coverage":"reviewed_parameters_only","rule":"automation.rule","enabled":True,
                   "parameters":[{"helper":"input_number.minutes","kind":"afterrun_minutes","value":10,"unit":"min"}]}
            rule_calls=[]
            rule_mutation=None
            def snapshot(h,reader,anchor,rule):
                rule_calls.append((reader.id,anchor,rule))
                if rule!="automation.rule":return None
                if rule_mutation=="revision" and len(rule_calls)%2==0:return deepcopy(facts),("changed",)
                if rule_mutation=="value" and len(rule_calls)%2==0:
                    reply=deepcopy(facts);reply["parameters"][0]["value"]=12;return reply,("revision",)
                if rule_mutation=="role":reader.is_admin=False
                return deepcopy(facts),("revision",)
            native.native_rule_context_snapshot=snapshot
            def rule_call(actor="actor",rule="automation.rule",parent=None):
                return asyncio.run(rule_action(NS(context=NS(user_id=actor,parent_id=parent),data={"anchor":anchor,"rule":rule})))
            baseline=len(rule_calls)
            self.assertEqual(rule_call(),facts)
            self.assertEqual(len(rule_calls),baseline+2)
            self.assertNotIn("revision",str(rule_call()))
            for actor in (None,"other"):
                before=len(rule_calls)
                with self.assertRaises(ServiceValidationError):rule_call(actor)
                self.assertEqual(len(rule_calls),before)
            before=len(rule_calls)
            with self.assertRaises(ServiceValidationError):rule_call(parent="inherited-human")
            self.assertEqual(len(rule_calls),before)
            with self.assertRaises(ServiceValidationError):rule_call(rule="automation.foreign")
            rule_calls.clear();rule_mutation="revision"
            with self.assertRaises(ServiceValidationError):rule_call()
            rule_calls.clear();rule_mutation="value"
            with self.assertRaises(ServiceValidationError):rule_call()
            rule_calls.clear();rule_mutation="role"
            with self.assertRaises(ServiceValidationError):rule_call()
            user.is_admin=True
            with self.assertRaises(Invalid):rule_call(rule="light.fixture")



    def test_native_zip_allows_only_service_yaml(self):
        build = runpy.run_path(str(ROOT / "scripts" / "build_native_marketplace_zip.py"))
        self.assertIn("services.py", build["REQUIRED"])
        self.assertIn("services.yaml", build["REQUIRED"])
        self.assertEqual(build["member_name"](build["PREFIX"] + "services.yaml"), "services.yaml")
        for name in ("other.yaml", "services.yml", "sub/services.yaml"):
            with self.assertRaises(ValueError):
                build["member_name"](build["PREFIX"] + name)
