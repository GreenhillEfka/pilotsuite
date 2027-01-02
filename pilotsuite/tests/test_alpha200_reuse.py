"""Synthetic reuse census through the installed snapshot; no live HA."""
import unittest
from copy import deepcopy
from tests.new_domain import test_app_access as stock
from ha_user_data import narrow
from ha_zone_helpers import reuse_inventory
from ha_gateway import digest, _reuse_review


def add(raw,eid,n,platform,*,labels,area="test",cls=None,unit=None,state="on",attrs=None,**kw):
    row=dict(entity_id=eid,id=f"{n:032x}",labels=labels,area_id=area,platform=platform,
             disabled_by=None,hidden_by=None,unique_id=f"fixture-{n}",**kw)
    raw["entities"].append(row)
    data=dict(friendly_name="Gleicher Name")
    if cls is not None:data["device_class"]=cls
    if unit is not None:data["unit_of_measurement"]=unit
    if attrs:data.update(attrs)
    raw["states"].append(dict(entity_id=eid,state=state,attributes=data))
    return row


def fixture(raw):
    raw["areas"]=[dict(area_id="test",labels=["Flur"]),dict(area_id="elsewhere",labels=["unrelated"])]
    for n,r in enumerate(raw["entities"]):
        r.update(platform=r.get("platform","fixture"),unique_id="stock-"+str(n))
    raw["entities"][0]["platform"]="group"
    raw["states"][0]["attributes"]["entity_id"]=["binary_sensor.direct"]
    add(raw,"binary_sensor.other_anchor",11,"fixture",labels=["habitus_zone","unrelated"],area="elsewhere",cls="occupancy")
    add(raw,"binary_sensor.direct",12,"fixture",labels=["Flur"],cls="motion")
    add(raw,"binary_sensor.unassigned",13,"fixture",labels=[],cls="motion")
    add(raw,"binary_sensor.condition",14,"fixture",labels=[],cls="motion")
    add(raw,"binary_sensor.foreign",15,"fixture",labels=["unrelated"],area="elsewhere",cls="motion")
    add(raw,"input_boolean.presence",16,"input_boolean",labels=["Flur"])
    add(raw,"input_boolean.other",17,"input_boolean",labels=[])
    add(raw,"sensor.lux",18,"fixture",labels=["Flur"],cls="illuminance",state="0",unit="lx")
    add(raw,"sensor.wrong",19,"fixture",labels=["Flur"],cls="illuminance",state="0",unit="%")
    add(raw,"automation.presence",20,"automation",labels=["Flur"],attrs={"id":"p"})
    cfg=dict(id="p",triggers=[dict(trigger="state",entity_id="binary_sensor.unassigned",to="on")],
             conditions=[dict(condition="state",entity_id="binary_sensor.condition",state="on")],
             actions=[dict(action="input_boolean.turn_on",target=dict(entity_id="input_boolean.presence"))])
    return cfg


def get_first(rows):
    return next(r for r in rows["reuse_review"] if r["label_id"]=="Flur")


class ReuseCensus(unittest.TestCase):
    def setUp(self):
        self.c=stock.AppAccess()
        self.c.setUp()
        self.addCleanup(self.c.doCleanups)
        self.raw=self.c.client.home
        self.cfg=fixture(self.raw)
        self.c.client.rules["automation.presence"]=self.cfg

    def snapshot(self):
        snap=self.c.request("/snapshot")
        self.assertEqual(snap["status"],"supplied",snap)
        self.assertFalse(self.c.client.writes)
        return snap["rows"]

    def test_exact_native_ids_roles_and_conditions(self):
        rows=self.snapshot()
        review=get_first(rows)
        items={r["entity_id"]:r for r in review["candidates"]}
        self.assertEqual(review["anchorSources"],[dict(entity_id="binary_sensor.direct",member_id="registry:"+f"{12:032x}")])
        self.assertEqual(items["binary_sensor.unassigned"]["basis"],"rule")
        self.assertEqual(items["binary_sensor.condition"]["basis"],"rule")
        self.assertEqual(items["binary_sensor.condition"]["rules"][0]["relation"],"reference")
        self.assertFalse(items["input_boolean.presence"]["roleCertain"])
        self.assertFalse(items["input_boolean.other"]["roleCertain"])
        self.assertNotIn("binary_sensor.foreign",items)
        self.assertFalse(items["sensor.wrong"]["roleCertain"])
        self.assertTrue(items["sensor.lux"]["reported"])  # real zero is available
        self.assertNotIn("binary_sensor.unassigned",{r["entity_id"] for r in rows["entities"]})
        self.assertFalse(any(k[-1]=="binary_sensor.unassigned" for k in self.c.app.layouts[stock.USER].members))
        self.assertEqual(review,self.c.app.layouts[stock.USER].reuse_review[(review["zone_id"],review["label_id"])])
        self.assertIsNone(items["binary_sensor.unassigned"]["suggestedName"])
        self.assertIsNone(items["input_boolean.presence"]["suggestedName"])
        self.assertTrue(items["binary_sensor.direct"]["roleCertain"])
        self.assertIsNone(items["input_boolean.other"]["suggestedName"])

    def test_multi_trigger_and_foreign_shared_never_name(self):
        self.cfg["triggers"][0]["entity_id"]=["binary_sensor.unassigned","binary_sensor.direct","binary_sensor.foreign"]
        items={r["entity_id"]:r for r in get_first(self.snapshot())["candidates"]}
        self.assertEqual(items["binary_sensor.direct"]["basis"],"member")
        for eid in ["binary_sensor.unassigned","binary_sensor.foreign"]:
            self.assertEqual(items[eid]["basis"],"rule")
        self.assertTrue(items["binary_sensor.foreign"]["shared"])
        self.assertIsNone(items["binary_sensor.foreign"]["suggestedName"])

    def test_motion_toggle_is_not_anchor_binding_even_with_a_label_and_exact_trigger(self):
        eid="input_boolean.music_armed"
        add(self.raw,eid,98,"input_boolean",labels=["Flur"],attrs={"friendly_name":"Musikfreigabe"})
        self.cfg["actions"][0]["target"]["entity_id"]=eid
        result=get_first(self.snapshot())
        items={r["entity_id"]:r for r in result["candidates"]}
        self.assertFalse(items[eid]["roleCertain"])
        self.assertIsNone(items[eid]["suggestedName"])
        self.assertEqual(items["binary_sensor.unassigned"]["basis"],"rule")
        self.assertEqual(result["anchorSources"],[dict(entity_id="binary_sensor.direct",member_id="registry:"+f"{12:032x}")])

    def test_hidden_source_is_not_published_or_absence_proof(self):
        next(r for r in self.raw["entities"] if r["entity_id"]=="input_boolean.other")["hidden_by"]="user"
        review=get_first(self.snapshot())
        self.assertFalse(review["complete"])
        self.assertNotIn("input_boolean.other",{r["entity_id"] for r in review["candidates"]})

    def test_membership_changed_same_entity_id_does_not_prove_absence(self):
        raw=deepcopy(self.raw)
        view=narrow(raw,"habitus_zone")
        initial=reuse_inventory(raw,view,"habitus_zone")
        row=next(r for r in self.raw["entities"] if r["entity_id"]=="binary_sensor.unassigned")
        row["id"]="a1"*16
        view=narrow(self.raw,"habitus_zone")
        view["hints_incomplete"]=False
        review=next(r for r in _reuse_review(raw,initial,self.raw,view,"habitus_zone",
            {"automation.presence":self.cfg},{"automation.presence":{"revision":digest(self.cfg)}},
            {"automation.presence":("ignored","p",["Flur"])}) if r["label_id"]=="Flur")
        self.assertFalse(review["complete"])
        self.assertFalse(any(r["basis"]=="trigger" for r in review["candidates"] if r["entity_id"]=="binary_sensor.unassigned"))

    def test_nonowner_keeps_original_snapshot_and_members(self):
        self.c.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        rows=self.snapshot()
        self.assertNotIn("reuse_review",rows)
        self.assertEqual(self.c.app.layouts[stock.USER].reuse_review,{})


if __name__=="__main__":
    unittest.main()
