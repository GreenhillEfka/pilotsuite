"""Synthetic-only contract for the qualified house-group preview and confirmation."""
import unittest
from copy import deepcopy
from tests.new_domain import test_app_access as stock

USER=stock.USER

ROOT="light.house_group"
A="light.leaf_a"
B="light.leaf_b"
C="light.leaf_c"
SUB="light.subgroup"
MID=lambda n:"registry:"+f"{n:032x}"
action={"action":"light.turn_off","target":{"entity_id":ROOT},"data":{}}

class Fixture:
 def __init__(self,test):
    self.c=stock.AppAccess()
    self.c.setUp()
    test.addCleanup(self.c.doCleanups)
    self.home=self.c.client.home
    self.request=self.c.request
    self.c.client.services["light"]={"turn_off":{"target":{},"fields":{}},
                                    "turn_on":{"target":{},"fields":{}}}
    # Include two admitted anchors so newly shared membership is observable.
    self.add("binary_sensor.anchor2",31,"binary_sensor",labels=["habitus_zone","unrelated"],
             attrs={"device_class":"occupancy"})
    self.add(ROOT,40,"group",attrs={"entity_id":[SUB,B]})
    self.add(SUB,41,"group",attrs={"entity_id":[A]})
    self.add(A,42,"test")
    self.add(B,43,"test")
    self.add(C,44,"test")
 def add(self,eid,n,platform,*,state="on",attrs=None,labels=None,hidden_by=None):
    self.home["entities"].append(dict(entity_id=eid,id=f"{n:032x}",labels=labels or ["Flur"],
         area_id="test",platform=platform,disabled_by=None,hidden_by=hidden_by,unique_id=f"fixture-{n}"))
    self.home["states"].append(dict(entity_id=eid,state=state,attributes=attrs or {},
         last_changed="2027-01-02T10:00:00Z",last_updated="2027-01-02T10:00:00Z"))
 def r(self,eid):
    return next(x for x in self.home["entities"] if x["entity_id"]==eid)
 def s(self,eid):
    return next(x for x in self.home["states"] if x["entity_id"]==eid)
 def root_members(self,*xs):
    self.s(ROOT)["attributes"]["entity_id"]=list(xs)
 def read(self):
    snap=self.request("/snapshot")
    assert snap["status"]=="supplied",snap
    z="ha-zone-"+"1"*32
    data={"ref":snap["layout_ref"],"zone_id":z,"label_id":"Flur","member_id":MID(40),"entity_id":ROOT}
    return data,snap
 def preview(self,sel,act=None,**kwargs):
    return self.request("/preview",{"house":deepcopy(sel),"action":deepcopy(action if act is None else act)},**kwargs)
 def ordinary(self,act=None):
    return self.request("/preview",deepcopy(action if act is None else act))
 def execute(self,ticket,act=None,**kwargs):
    return self.request("/execute",{"ticket":ticket,"action":deepcopy(action if act is None else act)},**kwargs)
 def no_writes(self):
    assert not self.c.client.writes, self.c.client.writes

def mutations():
 return {
   "larger root":lambda f:f.root_members(SUB,B,C),
   "same size replacement":lambda f:f.root_members(SUB,C),
   "nested same size replacement":lambda f:f.s(SUB)["attributes"].update(entity_id=[C]),
   "registry leaf replacement":lambda f:f.r(A).update(id="e"*32),
   "leaf identity changed":lambda f:f.r(A).update(platform="another-platform"),
   "hidden child":lambda f:f.r(A).update(hidden_by="user"),
   "unknown child":lambda f:f.s(A).update(state="unavailable"),
   "lost zone label":lambda f:f.r(A).update(labels=["unrelated"]),
   "new shared leaf":lambda f:f.r(A).update(labels=["Flur","unrelated"]),
   "new shared root":lambda f:f.r(ROOT).update(labels=["Flur","unrelated"]),
   "group went off":lambda f:f.s(ROOT).update(state="off"),
   "unprovable nested group":lambda f:f.s(SUB)["attributes"].update(entity_id=[]),
   "group replacement":lambda f:f.r(ROOT).update(id="d"*32),
   "anchor identity replacement":lambda f:f.r("binary_sensor.anchor").update(entity_id="binary_sensor.anchor_replaced"),
 }

class GenericRegression(unittest.TestCase):
 def test_generic_group_behavior_remains_unchanged(self):
    def too_large(f):
       leaves=[]
       for i in range(129):
          eid=f"light.ordinary_large_{i}"
          f.add(eid,300+i,"test")
          leaves.append(eid)
       f.root_members(*leaves)
    cases={
      "full":lambda f:None,
      "hidden but legitimate":lambda f:f.r(A).update(hidden_by="user"),
      "unavailable member":lambda f:f.s(A).update(state="unavailable"),
      "native integration subgroup":lambda f:f.r(SUB).update(platform="native_cluster"),
      "129 members":too_large,
    }
    for name,change in cases.items():
      for operation in ("turn_on","turn_off"):
       with self.subTest(case=name,operation=operation):
        f=Fixture(self)
        change(f)
        act={**action,"action":"light."+operation}
        reply=f.ordinary(act)
        self.assertEqual(set(reply),{"status","ticket","action"})
        self.assertEqual((reply["status"],reply["action"]),("preview",act))
        f.no_writes()
        self.assertEqual(f.execute(reply["ticket"],act)["status"],"completed")
        self.assertEqual(len(f.c.client.writes),1)
        self.assertEqual(f.c.client.writes[0]["target"],{"entity_id":ROOT})

class House(unittest.TestCase):
 def house(self):
    f=Fixture(self)
    sel,snap=f.read()
    candidates=[x for x in snap["rows"]["light_sets"] if sel["member_id"] in x["groups"]]
    self.assertEqual(len(candidates),1)
    self.assertEqual(candidates[0]["members"],[MID(42),MID(43)])
    return f,sel
 def ticket(self,f,sel,count=2):
    reply=f.preview(sel)
    f.no_writes()
    self.assertEqual(set(reply),{"status","ticket","action","house_light_count"})
    self.assertEqual((reply["status"],reply["action"],reply["house_light_count"]),("preview",action,count))
    return reply["ticket"]
 def test_current_bound_native_target_and_single_use(self):
    f,sel=self.house()
    ticket=self.ticket(f,sel)
    self.assertEqual(f.execute(ticket)["status"],"completed")
    self.assertEqual(f.execute(ticket)["status"],"expired")
    self.assertEqual(len(f.c.client.writes),1)
    self.assertEqual(f.c.client.writes[0]["target"],{"entity_id":ROOT})
    self.assertEqual(f.c.client.writes[0]["service_data"],{})
 def test_original_set_must_still_hold_before_first_preview(self):
    for name,mutate in mutations().items():
      with self.subTest(case=name):
       f,sel=self.house()
       mutate(f)
       self.assertIn(f.preview(sel)["status"],("target_changed","selection_expired","inconsistent_data"))
       self.assertNotIn(USER,f.c.app.plans)
       f.no_writes()
 def test_original_set_must_still_hold_at_confirmation(self):
    for name,mutate in mutations().items():
      with self.subTest(case=name):
       f,sel=self.house()
       ticket=self.ticket(f,sel)
       mutate(f)
       self.assertIn(f.execute(ticket)["status"],("target_changed","selection_expired","inconsistent_data"))
       self.assertEqual(f.execute(ticket)["status"],"expired")
       f.no_writes()
 def test_reread_enables_correct_new_count_not_old_reader(self):
    f,sel=self.house()
    f.root_members(SUB,B,C)
    self.assertEqual(f.preview(sel)["status"],"target_changed")
    new,snap=f.read()
    self.assertEqual(f.preview(sel)["status"],"selection_expired")
    reply=f.preview(new)
    self.assertEqual(reply["house_light_count"],3)
    f.no_writes()
 def test_reorder_same_leaf_set_preserves_native_action(self):
    f,sel=self.house()
    f.root_members(B,SUB)
    ticket=self.ticket(f,sel)
    f.s(SUB)["attributes"]["entity_id"]=[A,B] # repeated leaf via two valid paths, same scoped set
    self.assertEqual(f.execute(ticket)["status"],"completed")
    self.assertEqual(len(f.c.client.writes),1)
 def test_ordinary_owner_scope_data_authority_unchanged_for_house(self):
    f,sel=self.house()
    f.c.client.users[0].update(is_owner=False,group_ids=["system-admin"])
    self.assertEqual(f.preview(sel)["status"],"owner_required")
    f.c.client.users[0].update(is_owner=True,group_ids=[])
    valid=self.ticket(f,sel)
    altered={**action,"target":{"entity_id":A}}
    self.assertEqual(f.execute(valid,altered)["status"],"expired")
    valid=self.ticket(f,sel)
    f.c.client.users[0].update(is_owner=False,group_ids=["system-admin"])
    self.assertEqual(f.execute(valid)["status"],"owner_required")
    f.no_writes()
 def test_malformed_or_foreign_house_selection_is_not_a_generic_preview(self):
    f,sel=self.house()
    for payload in [
        {**sel,"label_id":"unrelated"},
        {**sel,"member_id":MID(42)},
        {**sel,"zone_id":"ha-zone-"+"f"*32},
        {**sel,"ref":"A"*24},
        {**sel,"x":1},
    ]:
       self.assertNotEqual(f.preview(payload)["status"],"preview")
    for act in [{**action,"action":"light.turn_on"},{**action,"data":{"transition":10}},
                {**action,"target":{"entity_id":A}}]:
       self.assertEqual(f.preview(sel,act)["status"],"invalid_request")
    f.no_writes()
 def test_existing_shared_membership_can_be_explained_but_not_silently_change(self):
    f=Fixture(self)
    f.r(A).update(labels=["Flur","unrelated"])
    sel,_=f.read()
    ticket=self.ticket(f,sel)
    f.r(A).update(labels=["Flur"])
    self.assertEqual(f.execute(ticket)["status"],"target_changed")
    f.no_writes()
 def test_new_reader_retires_confirm_context(self):
    f,sel=self.house()
    ticket=self.ticket(f,sel)
    new,_=f.read()
    self.assertNotEqual(sel["ref"],new["ref"])
    self.assertEqual(f.execute(ticket)["status"],"selection_expired")
    f.no_writes()
