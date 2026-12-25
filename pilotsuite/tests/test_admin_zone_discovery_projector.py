"""Pure admin discovery candidate review, never a native mutation/authority route."""
from pathlib import Path
import importlib.util
from types import SimpleNamespace
import unittest

SOURCE=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action/zone_membership_review.py"
SPEC=importlib.util.spec_from_file_location("zone_membership_review", SOURCE)
MODULE=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def row(entity, *, labels=(), area=None, device=None, hidden=False, disabled=False, category=None, classification=None, name=None):
    return SimpleNamespace(entity_id=entity,domain=entity.split(".")[0],labels=set(labels),
        area_id=area,device_id=device,hidden_by="user" if hidden else None,disabled=disabled,
        entity_category=category,device_class=classification,original_device_class=None,
        name=name or entity)


class AdminZoneDiscovery(unittest.TestCase):
    def setUp(self):
        # 13 actual-shaped anchors, 58 unique registered area tags. 5,554
        # registry rows model a large authorized search without a real HA.
        self.area_labels={f"area_{i}":{f"zone_{i%13}"} for i in range(58)}
        self.rows=[row(f"binary_sensor.anchor_{i}",labels={"habitus_zone",f"zone_{i}"},area=f"area_{i}") for i in range(13)]
        self.devices={
            "parent":SimpleNamespace(area_id="area_13",labels={"zone_0"},disabled_by=None),
            "foreign":SimpleNamespace(area_id="area_1",labels={"zone_1"},disabled_by=None),
            "disabled":SimpleNamespace(area_id="area_13",labels={"zone_0"},disabled_by="user"),
        }
        self.rows += [
            row("light.area_only",area="area_13"),row("switch.parent_only",device="parent"),
            row("sensor.direct",area="area_13",labels={"zone_0","energy"}),
            row("light.mistagged",area="area_13",labels={"zone_1"}),
            row("light.shared",area="area_13",labels={"zone_0","zone_1"}),
            row("light.conflict",area="area_13",device="foreign"),
            row("light.delete_marked",area="area_13",labels={"delete"}),
            row("sensor.battery",area="area_13",classification="battery"),
            row("sensor.diagnostic",area="area_13",category="diagnostic"),
            row("media_player.portable",area="area_13"),
            row("light.hidden",area="area_13",hidden=True),
            row("light.disabled",area="area_13",disabled=True),
            row("light.disabled_parent",device="disabled"),
            row("light.unreadable",area="area_13"),
            row("automation.unassigned",name="A rule"),
            row("automation.deleted_rule",labels={"delete"}),
            row("scene.unassigned"),
            row("light.no_scope"),
            row("light.cross_target",area="area_1",labels={"zone_1"}),
        ]
        for i in range(5554-len(self.rows)):
            self.rows.append(row(f"light.item_{i:04d}",area="area_13" if i<1100 else "area_1"))
        self.by_id={r.entity_id:r for r in self.rows}
        self.configured={
            "automation.unassigned":[("trigger","sensor.direct"),("target","light.area_only"),("target","light.cross_target"),("target","light.unreadable")],
            "automation.deleted_rule":[("target","light.area_only")],
            "scene.unassigned":[("scene_member","light.area_only")],
        }

    def project(self, **kw):
        args=dict(anchor="binary_sensor.anchor_0",area_labels=self.area_labels,is_admin=True,
                  device_lookup=self.devices.get,can_read=lambda entity:entity!="light.unreadable",
                  name_for=lambda r:r.name,label_exists=lambda key:key in {"habitus_zone",*[f"zone_{i}" for i in range(13)]},
                  zone_visible=lambda anchor:anchor=="binary_sensor.anchor_0",configured_refs=self.configured)
        args.update(kw)
        return MODULE.project_admin_zone_discovery(self.rows,**args)

    def one(self, entity):
        result=self.project(query=entity)
        self.assertEqual(result["status"],"available")
        return next(r for r in result["items"] if r["entity"]==entity)

    def test_denial_and_visible_anchor(self):
        for args in ({"is_admin":False},{"can_read":lambda _entity:False},{"zone_visible":lambda _anchor:False},{"anchor":"binary_sensor.anchor_99"}):
            result=self.project(**args)
            self.assertEqual(result["status"],"unavailable")
            self.assertEqual(result["items"],[])
            self.assertNotIn("total",result)

    def test_unique_area_device_and_existing_labels(self):
        area=self.one("light.area_only")
        self.assertEqual(area["disposition"],"suggested");self.assertIn("unique_area",area["reasons"])
        parent=self.one("switch.parent_only")
        self.assertEqual(parent["disposition"],"suggested");self.assertIn("device_zone_tag",parent["reasons"])
        direct=self.one("sensor.direct")
        self.assertEqual(direct["disposition"],"assigned");self.assertIn("direct_zone_tag",direct["reasons"])
        self.assertEqual(self.by_id["sensor.direct"].labels,{"zone_0","energy"})
        area_foreign=self.one("light.item_1200")
        self.assertEqual(area_foreign["disposition"],"unrelated")
        self.assertIn("other_zone_area",area_foreign["reasons"])
        self.assertNotIn("other_zone_tag",area_foreign["reasons"])

    def test_foreign_shared_and_conflicting_assignments_never_suggested(self):
        for entity,reason in (("light.mistagged","other_zone_tag"),("light.shared","multiple_zone_tags"),("light.conflict","area_conflict"),("media_player.portable","portable_service")):
            item=self.one(entity)
            self.assertEqual(item["disposition"],"review")
            self.assertIn(reason,item["reasons"])

    def test_exclusion_and_no_false_full_registry_exposure(self):
        for entity,reason in (("light.delete_marked","marked_for_review"),("automation.deleted_rule","marked_for_review"),("sensor.battery","diagnostic_class"),("sensor.diagnostic","diagnostic_class")):
            item=self.one(entity)
            self.assertEqual(item["disposition"],"excluded")
            self.assertIn(reason,item["reasons"])
        for entity in ("light.hidden","light.disabled","light.disabled_parent","light.unreadable"):
            self.assertFalse(any(r["entity"]==entity for r in self.project(query=entity)["items"]))

    def test_literal_evidence_positive_only_never_runtime_or_exclusive(self):
        rule=self.one("automation.unassigned")
        self.assertEqual(rule["disposition"],"review")
        self.assertIn("configured_cross_zone",rule["reasons"])
        self.assertEqual(rule["configured_evidence"],{
            "basis":"literal_configured_subset","zone_basis":"registry_assignment_or_unique_area_candidate","runtime_proven":False,"complete":False,"local":2,"other":1,"unresolved":True,
            "roles":["trigger","target"]})
        scene=self.one("scene.unassigned")
        self.assertEqual(scene["disposition"],"review")
        self.assertIn("configured_local_reference",scene["reasons"])
        self.assertEqual(scene["configured_evidence"]["local"],1)
        self.assertFalse(scene["configured_evidence"]["runtime_proven"])
        self.assertNotIn("configured_evidence",self.one("light.no_scope"))
        self.assertNotIn("light.unreadable",str(rule))

    def test_configured_shared_direct_hint_is_review_only(self):
        self.rows += [
            row("light.foreign_shared",labels={"zone_1","zone_2"},area="area_1"),
            row("light.shared_conflict",labels={"zone_0","zone_1"},area="area_2"),
            row("light.shared_hidden",labels={"zone_0","zone_1"},area="area_0",hidden=True),
            row("light.shared_delete",labels={"zone_0","zone_1","delete"},area="area_0"),
            row("light.shared_ambiguous",labels={"zone_0","zone_2"},area="area_0"),
            row("binary_sensor.competing_2",labels={"habitus_zone","zone_2"},area="area_2"),
        ]
        sources={
            "automation.shared_only":("target","light.shared"),
            "scene.shared_only":("scene_member","light.shared"),
            "automation.foreign_shared":("target","light.foreign_shared"),
            "automation.shared_conflict":("target","light.shared_conflict"),
            "automation.shared_hidden":("target","light.shared_hidden"),
            "automation.shared_delete":("target","light.shared_delete"),
            "automation.shared_ambiguous":("target","light.shared_ambiguous"),
            "automation.foreign_only":("target","light.cross_target"),
        }
        for entity,pair in sources.items():
            self.rows.append(row(entity));self.configured[entity]=[pair]
        before=set(self.by_id["light.shared"].labels)
        for entity,role in (("automation.shared_only","target"),("scene.shared_only","scene_member")):
            item=self.one(entity)
            self.assertEqual(item["disposition"],"review")
            self.assertEqual(item["reasons"],["configured_local_reference"])
            self.assertEqual(item["configured_evidence"],{
                "basis":"literal_configured_subset","zone_basis":"registry_assignment_or_unique_area_candidate",
                "runtime_proven":False,"complete":False,"local":1,"other":0,"unresolved":True,"roles":[role]})
            self.assertNotIn("light.shared",str(item))
        for entity in ("automation.foreign_shared","automation.shared_conflict","automation.shared_hidden","automation.shared_delete","automation.shared_ambiguous"):
            item=self.one(entity)
            self.assertEqual(item["disposition"],"unrelated")
            self.assertNotIn("configured_evidence",item)
        other=self.one("automation.foreign_only")
        self.assertEqual(other["disposition"],"unrelated")
        self.assertEqual(other["configured_evidence"]["local"],0)
        self.assertEqual(other["configured_evidence"]["other"],1)
        self.assertEqual(self.one("light.shared")["disposition"],"review")
        self.assertEqual(self.by_id["light.shared"].labels,before)

    def test_large_paginated_search_exact_and_bounded(self):
        first=self.project(domain="light",query="item_",limit=50)
        self.assertEqual(first["status"],"available");self.assertEqual(len(first["items"]),50)
        self.assertGreater(first["total"],512);self.assertEqual(first["next_offset"],50)
        ids=[r["entity"] for r in first["items"]];rev=first["revision"]
        offset=first["next_offset"]
        while offset is not None:
            page=self.project(domain="light",query="item_",limit=50,offset=offset,revision=rev)
            self.assertEqual(page["status"],"available")
            self.assertEqual(page["revision"],rev)
            self.assertLessEqual(len(page["items"]),50)
            ids.extend(r["entity"] for r in page["items"])
            offset=page["next_offset"]
        self.assertEqual(len(ids),first["total"]);self.assertEqual(len(ids),len(set(ids)))
        self.assertIn("light.item_1000",ids)

    def test_stale_page_invalid_and_different_query(self):
        first=self.project(query="item_",limit=50)
        for args in ({"offset":50},{"offset":50,"revision":first["revision"],"query":"different"},{"limit":51},{"offset":True}):
            self.assertNotEqual(self.project(**args)["status"],"available")
        self.by_id["light.item_0001"].labels.add("zone_1")
        stale=self.project(query="item_",limit=50,offset=50,revision=first["revision"])
        self.assertEqual(stale["status"],"changed");self.assertEqual(stale["items"],[])

    def test_ambiguous_area_and_hidden_owner_collision(self):
        self.area_labels["area_13"]={"zone_0","zone_1"}
        item=self.one("light.area_only")
        self.assertEqual(item["disposition"],"review")
        self.assertIn("ambiguous_area",item["reasons"])
        self.rows.append(row("binary_sensor.hidden_duplicate",labels={"habitus_zone","zone_0"},area="area_0",hidden=True))
        self.assertEqual(self.project()["status"],"unavailable")

    def test_exact_anchor_literal_and_duplicates_are_not_editable(self):
        self.rows.append(row("automation.anchor_rule"))
        self.configured["automation.anchor_rule"]=[("trigger","binary_sensor.anchor_0"),
            ("trigger","binary_sensor.anchor_0"),("target","binary_sensor.anchor_0"),
            ("condition","binary_sensor.anchor_1"),("scene_member","light.area_only")]
        item=self.one("automation.anchor_rule")
        self.assertEqual(item["disposition"],"review")
        self.assertEqual(item["configured_evidence"]["local"],1)
        self.assertEqual(item["configured_evidence"]["roles"],["trigger"])
        self.assertTrue(item["configured_evidence"]["unresolved"])
        self.assertEqual(self.project(query="binary_sensor.anchor_0")["items"],[])
        self.rows.append(row("light.area_only",area="area_13"))
        self.assertEqual(self.project(query="light.area_only")["items"],[])

    def test_unknown_explicit_area_not_overridden_by_device_tag(self):
        self.rows.append(row("light.unknown_area",area="unmapped_area",device="parent"))
        item=self.one("light.unknown_area")
        self.assertEqual(item["disposition"],"review")
        self.assertIn("area_conflict",item["reasons"])
        self.assertIn("area_unconfirmed",item["reasons"])

    def test_scan_cap_and_malformed_inputs_fail_closed(self):
        import itertools
        result=MODULE.project_admin_zone_discovery(itertools.repeat(self.rows[0],20001),
            anchor="binary_sensor.anchor_0",area_labels=self.area_labels,is_admin=True,
            device_lookup=self.devices.get,can_read=lambda _entity:True,name_for=lambda r:r.name,
            label_exists=lambda _key:True,zone_visible=lambda _anchor:True)
        self.assertEqual(result["status"],"unavailable")
        self.assertEqual(result["items"],[])
        # Corrupt unknown area IDs, query control characters and oversized
        # filters must not return a partial cached set.
        for args in ({"area_labels":{f"area_{i}":{"zone_0"} for i in range(513)}},
                     {"query":"x\n"}, {"query":"x"*161}, {"domain":"../light"},
                     {"anchor":"not-an-anchor"}, {"revision":"a"*63}):
            self.assertEqual(self.project(**args)["status"],"unavailable")


if __name__=="__main__":unittest.main()
