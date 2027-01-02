"""Refusal-only room pilot guard, using stock in-memory InstalledApp transport.

The internal begin hook is exercised under the same authenticated user lock.
The exact dashboard route will be tested after the separately reviewed parser
and transport are combined. No actual HA calls or product writes.
"""
import unittest
from time import monotonic
from unittest.mock import patch
import ha_gateway as gateway
from new_domain import test_app_access as stock


class RoomPilotGuard(unittest.TestCase):
    def setUp(self):
        self.f=stock.RuleTests()
        self.f.setUp()
        self.addCleanup(self.f.doCleanups)
        self.app=self.f.access.app
        self.call=self.f.call
        self.client=self.f.client
        self.user=stock.USER
        self.pair=self.f.spec["zone_id"],self.f.spec["label_id"]
        self.spec=dict(self.f.spec)

    def fresh(self,win="a",scope=stock.PREFIX,user=stock.USER):
        res=self.call("/snapshot",scope=scope,user=user,extra={"X-PilotSuite-Window":win*32})
        self.assertEqual(res["status"],"supplied",res)
        return res

    def begin(self,snap=None,scope=stock.PREFIX,user=stock.USER,pair=None):
        # The real dashboard service will invoke this same internal method
        # only after the current native owner/Reader check.
        ref=(snap or self.fresh())["layout_ref"]
        with self.app._lock(user), gateway.channel(self.app.key) as link:
            self.assertIs(link.human(user,owner=True),True)
            server_scope=gateway.digest([user,scope])
            layout=self.app._reader(user,server_scope,ref)
            self.app._room_pilot_begin(user,server_scope,layout,pair or self.pair)
        return ref

    def exit(self,ref,scope=stock.PREFIX,user=stock.USER,pair=None,**extra):
        zone,tag=pair or self.pair
        return self.call("/zone-services",dict(mode="room-pilot-exit",ref=ref,zone_id=zone,label_id=tag,**extra),
                         scope=scope,user=user)

    def request_spec(self,snap=None,**changes):
        return {**self.spec,"ref":(snap or self.fresh())["layout_ref"],**changes}

    def assert_no_config_writes(self):
        self.assertEqual(self.f.posts,[])
        self.assertEqual(self.f.labels,[])
        self.assertEqual(self.client.writes,[])

    def test_existing_rule_ticket_consumed_then_explicit_exit_requires_new_review(self):
        snap=self.fresh()
        spec=self.request_spec(snap)
        old=self.call("/rule-preview",spec)
        self.assertEqual(old["status"],"rule_preview",old)
        self.begin(snap)
        self.assertEqual(self.call("/rule-create",dict(ticket=old["ticket"]))["status"],"expired")
        self.assertEqual(self.call("/rule-preview",spec)["status"],"room_pilot_read_only")
        released=self.exit(snap["layout_ref"])
        self.assertEqual(released,dict(status="room-pilot-exited",mode="room-pilot-exit",
                            ref=snap["layout_ref"],zone_id=self.pair[0],label_id=self.pair[1],room_pilot_active=False))
        self.assertEqual(self.call("/rule-create",dict(ticket=old["ticket"]))["status"],"expired")
        new=self.call("/rule-preview",spec)
        self.assertEqual(new["status"],"rule_preview",new)
        self.assertNotEqual(new["ticket"],old["ticket"])
        self.assert_no_config_writes()

    def test_pending_helper_ticket_consumed_and_direct_helper_preview_blocked(self):
        snap=self.fresh()
        body=dict(ref=snap["layout_ref"],zone_id=self.pair[0],label_id=self.pair[1],
                  kind="duration",sources=[],method=None,value=5)
        # Represents an already issued helper ticket with the stock pending
        # structure; the unrelated native storage flow is tested separately.
        self.app.helpers.pending[self.user]=("fixture-ticket",gateway.digest([self.user,stock.PREFIX]),monotonic()+120,body,"proof")
        self.begin(snap)
        self.assertNotIn(self.user,self.app.helpers.pending)
        self.assertEqual(self.call("/helper-create",dict(ticket="fixture-ticket"))["status"],"expired")
        self.assertEqual(self.call("/helper-preview",body)["status"],"room_pilot_read_only")
        self.exit(snap["layout_ref"])
        self.assertEqual(self.call("/helper-create",dict(ticket="fixture-ticket"))["status"],"expired")
        self.assert_no_config_writes()

    def test_rule_bound_helper_and_zone_climate_plan_invalidated(self):
        for kind in ("module_helper","climate_reference"):
            with self.subTest(kind=kind):
                snap=self.fresh()
                body=dict(ref=snap["layout_ref"],zone_id=self.pair[0],label_id=self.pair[1])
                self.app.plans[self.user]=("fixture-plan",monotonic()+60,gateway.digest([self.user,stock.PREFIX]),"digest","proof",(body,kind))
                self.begin(snap)
                self.assertNotIn(self.user,self.app.plans)
                self.assertEqual(self.call("/execute",dict(ticket="fixture-plan",action={}))["status"],"expired")
                if kind=="module_helper":
                    selection=dict(body,member_id="registry:"+"a"*32,entity_id="input_number.delay",
                                   rule_id="automation.evening",revision="b"*64)
                    action=dict(action="input_number.set_value",target={"entity_id":"input_number.delay"},data={"value":5})
                else:
                    selection=dict(body,area_id="z00",role="temperature",
                                   selection=dict(entity_id="sensor.t0",member_id="registry:"+"a"*32,revision="b"*64))
                    action=dict(action="reference.bind_zone_climate",target={"entity_id":"sensor.t0"},data={})
                self.assertEqual(self.call("/preview",{kind:selection,"action":action})["status"],"room_pilot_read_only")
                self.assertEqual(self.exit(snap["layout_ref"])["status"],"room-pilot-exited")
        self.assert_no_config_writes()

    def test_same_user_other_window_and_scope_cannot_recreate_old_editor(self):
        a=self.fresh("a")
        self.begin(a)
        scope="/api/hassio_ingress/other"
        b=self.fresh("b",scope=scope)
        self.assertEqual(b["rows"]["room_pilot_zones"],[dict(zone_id=self.pair[0],label_id=self.pair[1])])
        for snap,sc in ((a,stock.PREFIX),(b,scope)):
            self.assertEqual(self.call("/rule-preview",self.request_spec(snap),scope=sc)["status"],"room_pilot_read_only")
        self.assertEqual(self.exit(a["layout_ref"])["status"],"selection_expired")
        self.assertEqual(self.exit(b["layout_ref"],scope=scope)["status"],"room-pilot-exited")
        self.assertNotIn("room_pilot_zones",self.fresh("b",scope)["rows"])
        self.assert_no_config_writes()

    def test_other_zone_and_other_native_user_are_not_blocked(self):
        # Same immutable test inventory, truly disjoint direct light.
        home=self.client.home
        home["entities"].append(dict(entity_id="light.separate",id="de"*16,unique_id="other-light",
                         platform="fixture",labels=["z01"],area_id="z01",disabled_by=None,hidden_by=None))
        home["states"].append(dict(entity_id="light.separate",state="off",attributes={}))
        a=self.fresh()
        self.begin(a)
        pair=next((x["zone_id"],x["label_id"]) for x in a["slots"] if x["label_id"]=="z01")
        other=self.request_spec(a,zone_id=pair[0],label_id=pair[1],target="light.separate",action="light.turn_on")
        p=self.call("/rule-preview",other)
        self.assertEqual(p["status"],"rule_preview",p)
        self.assertEqual(self.app.rules.pending[self.user][3],other)
        # Reopening/closing the pilot never consumes a different zone's plan.
        self.begin(a)
        self.assertEqual(self.app.rules.pending[self.user][0],p["ticket"])
        self.assertEqual(self.exit(a["layout_ref"])["status"],"room-pilot-exited")
        self.assertEqual(self.app.rules.pending[self.user][0],p["ticket"])
        self.begin(a)
        second="2"*32
        self.client.users.append(dict(id=second,is_active=True,is_owner=True,system_generated=False,group_ids=[]))
        b=self.fresh("b",user=second)
        self.assertNotIn("room_pilot_zones",b["rows"])
        new=self.call("/rule-preview",self.request_spec(b),user=second)
        self.assertEqual(new["status"],"rule_preview",new)
        self.assert_no_config_writes()

    def test_manual_native_action_not_a_room_configuration_plan(self):
        a=self.fresh()
        original=self.f.access.action
        p=self.call("/preview",original)
        self.assertEqual(p["status"],"preview",p)
        self.begin(a)
        got=self.call("/execute",dict(ticket=p["ticket"],action=original))
        self.assertEqual(got["status"],"completed",got)
        self.assertEqual(len(self.client.writes),1)  # stock synthetic call_service only
        self.assertEqual(self.f.posts+self.f.labels,[])

    def test_marker_survives_renewal_and_no_implicit_dashboard_read(self):
        a=self.fresh()
        self.begin(a)
        self.client.commands.clear()
        b=self.fresh("b")
        self.assertEqual(b["rows"]["room_pilot_zones"],[dict(zone_id=self.pair[0],label_id=self.pair[1])])
        self.assertFalse(any(m["type"].startswith("lovelace/") for m in self.client.commands))
        self.assertEqual(self.exit(b["layout_ref"])["status"],"room-pilot-exited")
        self.assert_no_config_writes()

    def test_stale_ref_on_entry_never_creates_marker(self):
        a=self.fresh("a")
        self.fresh("b")
        with self.app._lock(self.user),gateway.channel(self.app.key) as link:
            self.assertIs(link.human(self.user,owner=True),True)
            server_scope=gateway.digest([self.user,stock.PREFIX])
            old=self.app._reader(self.user,server_scope,a["layout_ref"])
            with self.assertRaisesRegex(gateway.Problem,"selection_expired"):
                self.app._room_pilot_begin(self.user,server_scope,old,self.pair)
        self.assertNotIn(self.user,self.app._room_pilots)
        self.assert_no_config_writes()

    def test_observed_authority_loss_does_not_restore_marker_or_old_ticket(self):
        a=self.fresh()
        old=self.call("/rule-preview",self.request_spec(a))
        self.assertEqual(old["status"],"rule_preview",old)
        self.begin(a)
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        b=self.fresh("b")
        self.assertNotIn("room_pilot_zones",b["rows"])
        self.assertEqual(self.exit(b["layout_ref"])["status"],"owner_required")
        self.assertEqual(self.call("/rule-preview",self.request_spec(b))["status"],"owner_required")
        self.client.users[0].update(is_owner=True,group_ids=[])
        c=self.fresh("c")
        self.assertEqual(c["rows"]["room_pilot_zones"][0]["zone_id"],self.pair[0])
        self.assertEqual(self.exit(c["layout_ref"])["status"],"room-pilot-exited")
        self.assertEqual(self.call("/rule-create",dict(ticket=old["ticket"]))["status"],"expired")
        self.assert_no_config_writes()

    def test_structure_epoch_and_exit_never_revive_old_configuration(self):
        a=self.fresh()
        old=self.call("/rule-preview",self.request_spec(a))
        self.assertEqual(old["status"],"rule_preview",old)
        self.begin(a)
        self.app.events._invalidate()
        self.assertEqual(self.exit(a["layout_ref"])["status"],"selection_expired")
        b=self.fresh("b")
        self.assertEqual(b["rows"]["room_pilot_zones"][0]["zone_id"],self.pair[0])
        self.assertEqual(self.call("/rule-preview",self.request_spec(b))["status"],"room_pilot_read_only")
        self.assertEqual(self.exit(b["layout_ref"])["status"],"room-pilot-exited")
        self.assertEqual(self.call("/rule-create",dict(ticket=old["ticket"]))["status"],"expired")
        self.assert_no_config_writes()

    def test_removed_native_anchor_explicit_exit_without_new_scope_authority(self):
        a=self.fresh()
        self.begin(a)
        for row in self.client.home["entities"]:
            if row["entity_id"]=="binary_sensor.p0":
                row["labels"].remove("habitus_zone")
        self.app.events._invalidate()
        b=self.fresh("b")
        self.assertNotIn("room_pilot_zones",b["rows"])
        self.assertEqual(self.exit(b["layout_ref"])["status"],"room-pilot-exited")
        self.assertEqual(self.call("/rule-preview",self.request_spec(b))["status"],"selection_expired")
        self.assert_no_config_writes()

    def test_another_pilot_or_forged_exit_cannot_switch_single_active_anchor(self):
        a=self.fresh()
        self.begin(a)
        other=next((x["zone_id"],x["label_id"]) for x in a["slots"] if x["label_id"]=="z01")
        with self.assertRaisesRegex(gateway.Problem,"room_pilot_read_only"):
            self.begin(a,pair=other)
        self.assertEqual(self.exit(a["layout_ref"],pair=other)["status"],"selection_expired")
        self.assertEqual(self.exit(a["layout_ref"],unexpected=True)["status"],"invalid_request")
        self.assertEqual(self.app._room_pilots[self.user],self.pair)
        self.assertEqual(self.exit(a["layout_ref"])["status"],"room-pilot-exited")
        self.assert_no_config_writes()


if __name__=="__main__":
    unittest.main()
