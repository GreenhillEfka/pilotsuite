"""Rule confirmation binds foreign native definitions; synthetic state, no HA calls."""
import unittest
from copy import deepcopy
from tests.new_domain.test_rule_revision import Edit
from tests.test_alpha159_schedule import Schedule, MUSIC, NIGHT


class Census(unittest.TestCase):
    def edit_fixture(self):
        case=Edit()
        case.setUp()
        self.addCleanup(case.doCleanups)
        return case

    def change_native(self, case, eid):
        cfg=case.client.rules[eid]
        cfg["triggers"]=[{"trigger":"state","entity_id":"binary_sensor.p0","to":"on"}]
        cfg["actions"]=[{"action":"scene.turn_on","target":{"entity_id":"scene.evening"}}]

    def test_other_loaded_rule_revision_change_expires_before_save(self):
        case=self.edit_fixture()
        request=case.plan()
        self.change_native(case,"automation.evening")
        changed=deepcopy(case.client.rules["automation.evening"])
        self.assertEqual(case.call("/rule-create",request)["status"],"expired")
        self.assertEqual(case.client.rules["automation.evening"],changed)
        self.assertEqual(case.edits,[])
        self.assertEqual(case.client.writes,[])
        self.assertEqual(case.call("/rule-create",request)["status"],"expired")

    def test_unassigned_foreign_rule_revision_change_expires(self):
        case=self.edit_fixture()
        eid="automation.foreign_rule"
        case.client.home["entities"].append(dict(id="9"*32,entity_id=eid,platform="automation",labels=[],
            disabled_by=None,hidden_by=None,unique_id="foreign"))
        case.client.home["states"].append(dict(entity_id=eid,state="on",attributes={"id":"foreign"}))
        case.client.rules[eid]=dict(id="foreign",triggers=[],actions=[])
        case.data["ref"]=case.call("/snapshot")["layout_ref"]
        request=case.plan()
        self.change_native(case,eid)
        self.assertEqual(case.call("/rule-create",request)["status"],"expired")
        self.assertEqual(case.edits,[])

    def test_unreadable_other_rule_cannot_authorize_creation_or_edit(self):
        case=self.edit_fixture()
        request=case.plan()
        del case.client.rules["automation.evening"]
        self.assertEqual(case.call("/rule-create",request)["status"],"rule_unavailable")
        self.assertEqual(case.call("/rule-preview",case.data)["status"],"rule_unavailable")
        self.assertEqual(case.edits,[])

    def test_legacy_parallel_gates_stay_native_and_direct_script_is_separate(self):
        case=Schedule();case.setUp();self.addCleanup(case.doCleanups)
        coupled=case.preview(music_script=MUSIC,time_window=NIGHT)["definition"]
        self.assertEqual([x["condition"] for x in coupled["conditions"]],["numeric_state","time"])
        self.assertEqual(coupled["actions"][0]["parallel"][1]["sequence"][0]["target"]["entity_id"],MUSIC)
        own=case.preview(action="script.turn_on",target=MUSIC,lux=None,below=None,minutes=0,
            helpers={"duration":case.fields["helpers"]["duration"]})["definition"]
        self.assertEqual(own["conditions"],[])
        self.assertEqual(own["actions"],[{"action":"script.turn_on","target":{"entity_id":MUSIC}}])
        self.assertEqual(case.sim.posts,[])


class ReadDeadlineSeparation(unittest.TestCase):
    def test_inventory_drains_admitted_replies_but_census_expires(self):
        from unittest.mock import patch
        from ha_gateway import Link, Problem
        from tests.test_alpha163_tag_coverage import Wire
        eid="automation.a_000"
        inventory=Wire(extra=1,latency=3)
        ordinary=Link(inventory)
        with patch("ha_gateway.now",side_effect=lambda: inventory.clock):
            results=ordinary.automation_configs([eid],deadline=1)
        self.assertIn(eid,results)
        self.assertFalse(inventory.pending)
        census=Wire(extra=1,latency=3)
        strict=Link(census)
        # The strict reader must cap its receive timeout and abort the
        # confirmation once that budget has passed, not return partial data.
        def expire(timeout):
            self.assertLessEqual(timeout,1)
            census.clock+=timeout
            raise TimeoutError("synthetic strict deadline")
        census.recv=expire
        with patch("ha_gateway.now",side_effect=lambda:census.clock):
            with self.assertRaises((TimeoutError,Problem)):
                strict.automation_revision_configs([eid],deadline=1)
        self.assertEqual(len(census.requests),1)

class MetadataEquivalence(unittest.TestCase):
    def setUp(self):
        from tests.new_domain import test_app_access as stock
        self.case=stock.RuleTests();self.case.setUp();self.addCleanup(self.case.doCleanups)
        self.raw=self.case.client.home
        for eid,platform,n,tag in (("binary_sensor.p0","fixture",None,"z00"),
                                    ("light.wall","fixture",None,"z00"),
                                    ("binary_sensor.remote","fixture",221,"z01"),
                                    ("light.remote","fixture",222,"z01")):
            if n is None:
                row=next(r for r in self.raw["entities"] if r["entity_id"]==eid)
                row.update(platform=platform,unique_id="test-"+eid)
            else:
                self.raw["entities"].append(dict(id=f"{n:032x}",entity_id=eid,platform=platform,
                   unique_id="test-"+eid,labels=[tag],area_id=tag,hidden_by=None,disabled_by=None))
                self.raw["states"].append(dict(entity_id=eid,state="off",attributes={}))
        self.foreign=self.case.client.rules["automation.evening"]
        self.foreign.clear()
        self.foreign.update(id="a1",alias="Alter Titel",
            triggers=[{"trigger":"state","entity_id":"binary_sensor.remote","to":"on"}],
            actions=[{"action":"light.turn_on","target":{"entity_id":"light.remote"}}])
        snap=self.case.call("/snapshot")
        self.request=dict(self.case.spec,ref=snap["layout_ref"],target="light.wall",action="light.turn_on")
    def preview(self):
        draft=self.case.call("/rule-preview",self.request)
        self.assertEqual(draft["status"],"rule_preview",draft)
        return {"ticket":draft["ticket"]}
    def test_literal_disjoint_title_only_does_not_discard_draft(self):
        ticket=self.preview()
        self.foreign["alias"]="Anderer Anzeigename"
        result=self.case.call("/rule-create",ticket)
        self.assertEqual(result["status"],"rule_created")
        self.assertEqual(len(self.case.posts),1)
        self.assertEqual(self.foreign["alias"],"Anderer Anzeigename")
        self.assertEqual(self.case.client.writes,[])
    def test_competing_title_edit_and_disjoint_functional_edit_expire(self):
        # Can't carry a proof when an originally disjoint rule starts writing
        # the same light, even if its title is the only other changed field.
        ticket=self.preview()
        self.foreign["actions"][0]["target"]["entity_id"]="light.wall"
        self.assertEqual(self.case.call("/rule-create",ticket)["status"],"expired")
        ticket=self.preview()
        self.foreign["alias"]="Geänderter konkurrierender Titel"
        self.assertEqual(self.case.call("/rule-create",ticket)["status"],"expired")
        self.assertEqual(self.case.posts,[])
    def test_opaque_dependency_title_edit_remains_exact(self):
        self.foreign["actions"]=[{"action":"script.turn_on","target":{"entity_id":"script.finish"}}]
        ticket=self.preview()
        self.foreign["alias"]="Unklare indirekte Abhängigkeit"
        self.assertEqual(self.case.call("/rule-create",ticket)["status"],"expired")
        self.assertEqual(self.case.posts,[])
    def test_same_target_scene_is_not_unrelated(self):
        case=Edit();case.setUp();self.addCleanup(case.doCleanups)
        ticket=case.plan()
        case.client.rules["automation.evening"]["alias"]="Originaler gemeinsamer Szenenpfad"
        self.assertEqual(case.call("/rule-create",ticket)["status"],"expired")
        self.assertEqual(case.edits,[])

    def test_title_and_foreign_endpoint_native_replacement_expires(self):
        row=next(r for r in self.raw["entities"] if r["entity_id"]=="light.remote")
        for field,changed in (("unique_id","new-registry-source"),("id","ab"*16),("platform","other_native"),("device_id","new-device")):
            with self.subTest(field=field):
                ticket=self.preview()
                old=row.get(field)
                row[field]=changed
                self.foreign["alias"]="Title and native source changed"
                self.assertEqual(self.case.call("/rule-create",ticket)["status"],"expired")
                row[field]=old
        self.assertEqual(self.case.posts,[])
