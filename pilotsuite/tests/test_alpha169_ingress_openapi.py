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
        ordinary, reference, house, helper, climate=preview["requestBody"]["content"]["application/json"]["schema"]["oneOf"]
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
