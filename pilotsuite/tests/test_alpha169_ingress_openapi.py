"""Static contract checks. Parses the installed handler without importing the app."""
import ast
import json
from pathlib import Path
import sys
import unittest

APP = Path(__file__).resolve().parents[1]
HANDLER = APP / "pilotsuite_runtime.py"
REFERENCE = APP / "pilotsuite" / "web" / "ingress-openapi.json"


def installed_operations():
    root = ast.parse(HANDLER.read_text(encoding="utf-8"))
    create = next(n for n in root.body if getattr(n, "name", "") == "create_handler")
    workspace = next(ast.literal_eval(n.value) for n in create.body if isinstance(n, ast.Assign)
                     and any(getattr(t, "id", "") == "workspace" for t in n.targets))
    cls = next(n for n in create.body if isinstance(n, ast.ClassDef) and n.name == "PilotSuiteHandler")
    methods = {n.name: n for n in cls.body if isinstance(n, ast.FunctionDef)}
    installed = next(n for n in ast.walk(methods["_handle_data"])
                     if isinstance(n, ast.If) and ast.unparse(n.test) == "installed"
                     and isinstance(n.body[0], ast.If) and isinstance(n.body[0].test, ast.Compare))
    excluded = set(ast.literal_eval(installed.body[0].test.comparators[0]))
    static = {ast.literal_eval(n.comparators[0]) for n in ast.walk(methods["_send_static"])
              if isinstance(n, ast.Compare) and ast.unparse(n.left) == "self.path"}
    operations = set()
    for name, function in methods.items():
        if not name.startswith("do_"):
            continue
        method = name[3:].lower()
        for node in ast.walk(function):
            if isinstance(node, ast.Call) and ast.unparse(node.func) == "self._send_static":
                operations.update((p, method) for p in static)
            if not isinstance(node, ast.Compare) or ast.unparse(node.left) not in ("path", "self.path"):
                continue
            right = node.comparators[0]
            for item in right.elts if isinstance(right, ast.Tuple) else [right]:
                if isinstance(item, ast.Starred) and ast.unparse(item.value) == "workspace":
                    operations.update((p, method) for p in workspace)
                else:
                    operations.add((ast.literal_eval(item), method))
    return {(p, method) for p, method in operations if p not in excluded}


class IngressReference(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.doc = json.loads(REFERENCE.read_text(encoding="utf-8"))
        cls.paths = cls.doc["paths"]

    def test_macro_role_review_is_read_only_closed_and_explicit(self):
        op=self.paths["/zone-services"]["post"]
        self.assertEqual(op["x-pilotsuite-kind"],"read")
        req=[r for r in op["requestBody"]["content"]["application/json"]["schema"]["oneOf"]
             if r["properties"]["mode"].get("const")=="macro-roles"]
        self.assertEqual(len(req),1)
        self.assertFalse(req[0]["additionalProperties"])
        self.assertEqual(set(req[0]["required"]),{"mode","zone_id","label_id","ref","selection","review"})
        res=[r for r in op["responses"]["200"]["content"]["application/json"]["schema"]["oneOf"]
             if r["properties"].get("status",{}).get("const")=="macro-role-review"][0]
        self.assertFalse(res["additionalProperties"])
        for flag in ("persistent","write_supported","template_semantics_proven","all_consumers_proven"):
            self.assertEqual(res["properties"][flag],{"const":False})
        self.assertNotIn("ticket",res["properties"])

    def test_zone_climate_history_request_is_separate_and_closed(self):
        history=self.paths["/history"]["post"]
        ordinary,zone,house=history["requestBody"]["content"]["application/json"]["schema"]["oneOf"]
        self.assertEqual(ordinary,{"$ref":"#/components/schemas/Member"})
        self.assertEqual(set(zone["required"]),{"ref","zone_comparison"})
        self.assertFalse(zone["additionalProperties"])
        selection=zone["properties"]["zone_comparison"]
        self.assertFalse(selection["additionalProperties"])
        self.assertEqual(set(selection["required"]),{"zone_id","label_id","area_id","entity_id","member_id","revision","role"})
        self.assertEqual(selection["properties"]["role"],{"enum":["temperature","humidity"]})
        self.assertEqual(set(house["required"]),{"ref","comparison"})
        reply=next(v for v in history["responses"]["200"]["content"]["application/json"]["schema"]["oneOf"]
                   if v["properties"]["status"]=={"const":"history_comparison"})
        self.assertEqual(set(reply["properties"]["unit"]["enum"]),{"lx","°C","°F","%"})
        self.assertEqual(history["x-pilotsuite-kind"],"read")

    def test_presence_review_shared_zone_evidence_is_read_only(self):
        op=self.paths["/zone-services"]["post"]
        self.assertEqual(op["x-pilotsuite-kind"],"read")
        reply=next(r for r in op["responses"]["200"]["content"]["application/json"]["schema"]["oneOf"]
                   if r["properties"].get("status",{}).get("const")=="presence_source_review")
        for field in ("anchor","selection","existing","added","omitted"):
            row=reply["properties"][field]
            if field!="anchor":row=row["items"]
            self.assertEqual(row,{"$ref":"#/components/schemas/PresenceReviewRow"})
        schema=self.doc["components"]["schemas"]["PresenceReviewRow"]
        self.assertFalse(schema["additionalProperties"])
        self.assertIn("shared",schema["required"])
        self.assertIn("other_zones",schema["required"])
        self.assertEqual(schema["properties"]["other_zones"]["maxItems"],128)
        self.assertEqual(reply["properties"]["write_supported"],{"const":False})
        self.assertEqual(reply["properties"]["all_consumers_proven"],{"const":False})

    def test_timing_phase_draft_is_owner_read_only_and_historically_unproven(self):
        op=self.paths["/insights"]["post"]
        self.assertEqual(op["x-pilotsuite-kind"],"read")
        req=op["requestBody"]["content"]["application/json"]["schema"]
        self.assertFalse(req["additionalProperties"])
        self.assertEqual(set(req["required"]),{"ref","mode"})
        self.assertEqual(req["allOf"][-1]["else"]["required"],["members"])
        self.assertEqual(req["properties"]["adaptive_example"],{"const":True})
        self.assertEqual(req["properties"]["timer_details"],{"const":True})
        phase=req["properties"]["phase_draft"]
        self.assertFalse(phase["additionalProperties"])
        self.assertEqual(set(phase["required"]),{"phases","module"})
        self.assertNotIn("sample_date",phase["properties"])
        self.assertEqual(req["allOf"][0]["then"]["properties"]["mode"],{"const":"timing"})
        comparison=op["responses"]["200"]["content"]["application/json"]["schema"]["properties"]["phase_comparison"]
        self.assertFalse(comparison["additionalProperties"])
        self.assertEqual(comparison["properties"]["basis"],{"const":"current_phase_draft"})
        self.assertEqual(comparison["properties"]["historical_phase_evidence"],{"const":"not_read"})
        self.assertEqual(comparison["properties"]["write_supported"],{"const":False})
        self.assertNotIn("ticket",comparison["properties"])

    def test_light_target_replacement_is_explicit_and_closed(self):
        schemas=self.doc["components"]["schemas"]
        ref={"$ref":"#/components/schemas/LightTargetReplacement"}
        replacement=schemas["LightTargetReplacement"]
        self.assertFalse(replacement["additionalProperties"])
        self.assertEqual(set(replacement["required"]),{"entity_id","member_id","light_targets"})
        self.assertFalse(replacement["properties"]["light_targets"]["items"]["additionalProperties"])
        draft=schemas["RuleDraft"]
        self.assertEqual(draft["properties"]["replace_light_target"],ref)
        branch=next(item["then"] for item in draft["allOf"]
                    if item.get("if",{}).get("required")==["replace_light_target"])
        self.assertEqual(set(branch["required"]),{"edit","light_targets"})
        self.assertEqual({item["required"][0] for item in branch["not"]["anyOf"]},
                         {"presence_source","recipe_version","color_temperature","freeze_time_helpers"})
        self.assertEqual({(item["properties"]["when"]["const"],item["properties"]["action"]["const"])
                          for item in branch["oneOf"]},{("entered","light.turn_on"),("left","light.turn_off")})
        reply=self.paths["/rule-preview"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]
        self.assertEqual(reply["properties"]["replace_light_target"],ref)

    def test_health_is_optional_passive_owner_snapshot_response_only(self):
        snap=self.paths["/snapshot"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]
        rows=snap["properties"]["rows"]
        self.assertEqual(rows["properties"]["health"],{"$ref":"#/components/schemas/HealthProjection"})
        self.assertNotIn("health",rows.get("required",()))
        self.assertNotIn("/health",self.paths)
        schemas=self.doc["components"]["schemas"]
        health=schemas["HealthProjection"]
        self.assertFalse(health["additionalProperties"])
        self.assertEqual(health["properties"]["incidents"]["maxItems"],64)
        self.assertEqual(health["properties"]["zones"]["maxItems"],128)
        self.assertEqual(health["properties"]["schema"],{"const":1})
        self.assertEqual(health["allOf"][0]["then"]["properties"]["summary"],{"type":"null"})
        self.assertEqual(health["allOf"][0]["then"]["properties"]["incidents"],{"maxItems":0})
        incident=schemas["HealthIncident"]
        self.assertFalse(incident["additionalProperties"])
        self.assertEqual(incident["properties"]["relevance"]["enum"],["configured_reference","configured_path","inventory_only"])
        self.assertEqual(incident["properties"]["zone_relevance"]["additionalProperties"],incident["properties"]["relevance"])
        for key in ("HealthSummary","HealthZone"):
            self.assertTrue({"functional_notice_count","inventory_notice_count","detail_count","detail_truncated"}<=set(schemas[key]["required"]))
        for sensitive in ("entity_id","device_id","state","raw","log","value","action","ticket"):
            self.assertNotIn(sensitive,incident["properties"])
        self.assertEqual(schemas["HealthIncidentStage"]["properties"]["coverage"]["enum"],["qualified","partial","unknown"])

    def test_climate_alternative_is_a_response_only_nonwriting_draft(self):
        snap=self.paths["/snapshot"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]
        rows=snap["properties"]["rows"]
        self.assertEqual(rows["properties"]["zone_climate_alternatives"]["items"],
                         {"$ref":"#/components/schemas/ClimateAlternativeReview"})
        self.assertNotIn("zone_climate_alternatives",rows.get("required",()))
        review=self.doc["components"]["schemas"]["ClimateAlternativeReview"]
        self.assertFalse(review["additionalProperties"])
        self.assertEqual(review["properties"]["write_supported"],{"const":False})
        self.assertEqual(review["properties"]["consumer_status"],{"const":"unknown"})
        self.assertEqual(review["properties"]["effect"],{"const":"draft-only"})
        self.assertNotIn("ticket",review["properties"])
        leaf=review["properties"]["candidates"]["items"]["allOf"][1]["properties"]
        self.assertEqual(leaf,{"kind":{"const":"sensor"},"source_ids":{"maxItems":0}})

    def test_matter_offer_is_passive_optional_snapshot_response_only(self):
        snap=self.paths["/snapshot"]["post"]["responses"]["200"]["content"]["application/json"]["schema"]
        rows=snap["properties"]["rows"]
        self.assertEqual(rows["properties"]["matter_map"],{"$ref":"#/components/schemas/MatterMapProjection"})
        self.assertNotIn("matter_map",rows.get("required",()))
        self.assertFalse(any("matter" in path for path in self.paths))
        projection=self.doc["components"]["schemas"]["MatterMapProjection"]
        self.assertFalse(projection["additionalProperties"])
        props=projection["properties"]
        self.assertEqual(props["source"],{"const":"admitted_native_matter_registry"})
        self.assertEqual(props["scope_valid"],{"const":True})
        self.assertEqual(props["zones"]["maxItems"],128)
        native=props["map"]
        self.assertFalse(native["additionalProperties"])
        self.assertEqual(native["properties"]["route_kind"],{"enum":["matter_network_map",None]})
        self.assertEqual(native["properties"]["topology_status"],{"const":"not_loaded"})
        self.assertEqual(native["properties"]["collected_at"],{"type":"null"})
        self.assertEqual(native["properties"]["server_support"],{"const":"unknown"})

    def test_handler_parity(self):
        actual = {(p, method) for p, methods in self.paths.items() for method in methods}
        self.assertEqual(installed_operations(), actual)
        self.assertGreaterEqual(sum(m == "post" for _, m in actual), 18)
        for probe in ("/healthz", "/readyz"):
            self.assertEqual({"head", "get"}, set(self.paths[probe]))
            self.assertNotIn("content", self.paths[probe]["head"]["responses"]["200"])
        self.assertTrue({"/snapshot", "/layout", "/events", "/original", "/history", "/styx",
                         "/insights", "/zone-services", "/records", "/catalog"} <= self.paths.keys())

    def test_reference_only(self):
        self.assertEqual("3.1.0", self.doc["openapi"])
        self.assertEqual([{"url": "./"}], self.doc["servers"])
        ids = set()
        for path, methods in self.paths.items():
            for method, op in methods.items():
                self.assertIs(False, op["x-pilotsuite-try"])
                self.assertNotIn(op["operationId"], ids)
                ids.add(op["operationId"])
                self.assertIn("200", op["responses"])
                self.assertNotIn("servers", op)
                expected = "confirmed-message" if path == "/styx" else "read"
                if path in ("/layout", "/execute", "/helper-create", "/rule-create"):
                    expected = "confirmed-write"
                elif path in ("/preview", "/rule-preview", "/helper-preview"):
                    expected = "draft"
                self.assertEqual(expected, op["x-pilotsuite-kind"], (path, method))

        def walk(value):
            if isinstance(value, dict):
                if "$ref" in value:
                    self.assertTrue(value["$ref"].startswith("#/components/"))
                    target = self.doc
                    for part in value["$ref"][2:].split("/"):
                        target = target[part]
                for child in value.values():
                    walk(child)
            elif isinstance(value, list):
                for child in value:
                    walk(child)
        walk(self.doc)

    def test_qualified_house_preview_no_broad_action_or_countless_reply(self):
        preview=self.paths["/preview"]["post"]
        ordinary, climate_reference, reference, house, helper, climate=preview["requestBody"]["content"]["application/json"]["schema"]["oneOf"]
        self.assertFalse(reference["additionalProperties"])
        self.assertEqual(set(reference["required"]), {"house_reference","action"})
        action=reference["properties"]["action"]
        self.assertEqual(action["properties"]["action"], {"const":"reference.bind_house_lux"})
        self.assertFalse(action["properties"]["target"]["additionalProperties"])
        self.assertFalse(action["properties"]["data"]["additionalProperties"])
        ref=self.doc["components"]["schemas"]["HouseReferenceSelection"]
        self.assertFalse(ref["additionalProperties"])
        self.assertEqual(set(ref["required"]), {"ref","zone_id","label_id","selection"})
        self.assertFalse(climate["additionalProperties"])
        self.assertEqual(set(climate["required"]), {"module_climate","action"})
        self.assertEqual(climate["properties"]["module_climate"], {"$ref":"#/components/schemas/Member"})
        control=climate["properties"]["action"]
        self.assertFalse(control["additionalProperties"])
        self.assertEqual(set(control["required"]), {"action","target","data"})
        self.assertEqual(control["properties"]["action"], {"const":"climate.set_temperature"})
        self.assertFalse(control["properties"]["target"]["additionalProperties"])
        self.assertEqual(control["properties"]["target"]["required"], ["entity_id"])
        self.assertEqual(control["properties"]["target"]["properties"]["entity_id"]["pattern"], r"^climate\.[a-z0-9_]+$")
        self.assertFalse(control["properties"]["data"]["additionalProperties"])
        self.assertEqual(control["properties"]["data"]["required"], ["temperature"])
        self.assertEqual(set(helper["required"]),{"module_helper","action"})
        self.assertFalse(helper["additionalProperties"])
        selection=self.doc["components"]["schemas"]["ModuleHelperSelection"]
        self.assertEqual(set(selection["required"]),{"ref","zone_id","label_id","member_id","entity_id","rule_id","revision"})
        self.assertFalse(selection["additionalProperties"])
        self.assertEqual(ordinary,{"$ref":"#/components/schemas/Action"})
        self.assertFalse(house["additionalProperties"])
        self.assertEqual(set(house["required"]),{"house","action"})
        qualification=house["properties"]["house"]
        self.assertEqual(qualification["allOf"][0],{"$ref":"#/components/schemas/Member"})
        self.assertEqual(qualification["allOf"][1]["properties"]["entity_id"]["pattern"],r"^light\.[a-z0-9_]+$")
        self.assertEqual(house["properties"]["action"],{"$ref":"#/components/schemas/HouseLightOff"})
        action=self.doc["components"]["schemas"]["HouseLightOff"]
        self.assertFalse(action["additionalProperties"])
        self.assertEqual(set(action["required"]),{"action","target","data"})
        self.assertEqual(action["properties"]["action"],{"const":"light.turn_off"})
        target=action["properties"]["target"]
        self.assertEqual(target["required"],["entity_id"])
        self.assertFalse(target["additionalProperties"])
        self.assertFalse(action["properties"]["data"]["additionalProperties"])
        selection=climate_reference["properties"]["climate_reference"]
        self.assertEqual(selection,{"$ref":"#/components/schemas/ClimateReferenceSelection"})
        self.assertFalse(climate_reference["additionalProperties"])
        self.assertEqual(climate_reference["properties"]["action"]["properties"]["action"],
                         {"const":"reference.bind_zone_climate"})
        schema=self.doc["components"]["schemas"]["ClimateReferenceSelection"]
        self.assertEqual(set(schema["required"]),{"ref","zone_id","label_id","area_id","role","selection"})
        self.assertEqual(schema["properties"]["role"],{"enum":["temperature","humidity"]})
        ordinary_reply, house_reply=preview["responses"]["200"]["content"]["application/json"]["schema"]["oneOf"]
        self.assertEqual(ordinary_reply["properties"]["module_climate"], climate["properties"]["module_climate"])
        self.assertEqual(set(ordinary_reply["properties"]["thermostat"]["required"]),
                         {"mode", "target", "unit", "min", "max", "step"})
        self.assertNotIn("house_light_count",ordinary_reply["properties"])
        self.assertEqual(ordinary_reply["not"],{"required":["house_light_count"]})
        self.assertNotIn("additionalProperties",ordinary_reply)
        self.assertIn("house_light_count",house_reply["required"])
        count=house_reply["properties"]["house_light_count"]
        self.assertEqual((count["type"],count["minimum"],count["maximum"]),("integer",1,255))
        self.assertEqual(house_reply["properties"]["action"],house["properties"]["action"])
        ticket=self.paths["/execute"]["post"]["requestBody"]["content"]["application/json"]["schema"]["oneOf"][0]
        self.assertFalse(ticket["additionalProperties"])
        self.assertEqual(set(ticket["required"]),{"ticket","action"})

    def test_music_room_candidate_is_optional_closed_read_only_response(self):
        op=self.paths["/zone-services"]["post"]
        req=op["requestBody"]["content"]["application/json"]["schema"]
        self.assertNotIn("room_candidate",str(req))
        self.assertNotIn("player_household_binding",str(req))
        reply=op["responses"]["200"]["content"]["application/json"]["schema"]
        def walk(v):
            if isinstance(v,dict):
                if v.get("properties",{}).get("status",{}).get("const")=="music_helpers":yield v
                for item in v.values():yield from walk(item)
            elif isinstance(v,list):
                for item in v:yield from walk(item)
        rows=list(walk(reply));self.assertEqual(len(rows),1)
        def choices(v):
            if isinstance(v,dict):
                if v.get("properties",{}).get("status",{}).get("const")=="music_choice":yield v
                for item in v.values():yield from choices(item)
            elif isinstance(v,list):
                for item in v:yield from choices(item)
        music_choice,=choices(reply)
        self.assertIn("player_household_binding",music_choice["required"])
        self.assertEqual(music_choice["properties"]["player_household_binding"]["const"],"unresolved")
        fields=rows[0]["properties"]
        self.assertEqual(fields["mapping"],{"const":"unresolved"})
        self.assertEqual(fields["write_supported"],{"const":False})
        self.assertEqual(fields["native_user_required"],{"const":True})
        self.assertNotIn("room_candidate",rows[0]["required"])
        empty,candidate=fields["room_candidate"]["oneOf"]
        self.assertEqual(empty,{"type":"null"});self.assertFalse(candidate["additionalProperties"])
        self.assertEqual(set(candidate["required"]),{"member_id","reason"})
        self.assertEqual(candidate["properties"]["reason"],{"const":"native_saver_key_matches_controller_room"})

    def test_post_transport(self):
        for path, methods in self.paths.items():
            if "post" not in methods:
                continue
            op = methods["post"]
            self.assertIn("409", op["responses"])
            self.assertIn("application/json", op["responses"]["200"]["content"])
            maximum = {"/snapshot": 0, "/layout": 524288}.get(path, 16384)
            self.assertEqual(maximum, op["x-pilotsuite-max-request-bytes"], path)
            if not maximum:
                self.assertNotIn("requestBody", op)
                continue
            kinds = {"application/json"}
            if path == "/original":
                kinds.add("application/x-www-form-urlencoded")
            self.assertEqual(kinds, set(op["requestBody"]["content"]))
        original = self.paths["/original"]["post"]
        content=original["requestBody"]["content"]
        self.assertEqual({"$ref":"#/components/schemas/Member"},content["application/x-www-form-urlencoded"]["schema"])
        member,music=content["application/json"]["schema"]["oneOf"]
        self.assertEqual({"$ref":"#/components/schemas/Member"},member)
        self.assertEqual(set(music["required"]),{"ref","member_id","entity_id","music_helper"})
        self.assertEqual(music["properties"]["music_helper"]["properties"]["mode"],{"const":"music-helpers"})
        self.assertFalse(music["additionalProperties"])
        self.assertFalse(music["properties"]["music_helper"]["additionalProperties"])
        self.assertEqual({"ref", "zone_id", "label_id", "member_id", "entity_id"},
                         set(self.doc["components"]["schemas"]["Member"]["required"]))
        self.assertIn("Location", original["responses"]["303"]["headers"])
        self.assertNotIn("content", original["responses"]["303"])


if __name__ == "__main__":
    if sys.argv[1:2] == ["--handler"]:
        HANDLER = Path(sys.argv[2])
        del sys.argv[1:3]
    unittest.main()
