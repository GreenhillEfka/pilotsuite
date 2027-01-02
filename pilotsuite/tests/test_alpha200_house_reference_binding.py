
"""First actual native house Lux role binding, mocked HA transport only."""
import json
from datetime import datetime, timezone
from copy import deepcopy
from unittest import TestCase
from tests import test_alpha200_reference_roles as role_tests
from tests.new_domain import test_app_access as stock

MARKER="pilotsuite_aussenhelligkeit"

class HouseLuxBinding(TestCase):
    def setUp(self):
        c=self.c=role_tests.Roles()
        c.setUp()
        self.addCleanup(c.doCleanups)
        self.raw=c.raw
        c.row("sensor.day")["labels"]=[]
        self.row=c.row("sensor.left")
        self.before_labels=["haushalt","wetter"]
        self.row.update(labels=self.before_labels.copy(),device_id="outside-fixture",area_id="test")
        self.raw["devices"].append(dict(id="outside-fixture",identifiers=[["fixture","station1"]],labels=[]))
        now=datetime.now(timezone.utc).isoformat()
        c.state("sensor.left").update(last_updated=now,last_reported=now)
        self.writes=[]
        self.effect=lambda:None
        self.lost=False
        prior=c.c.client.send
        def send(raw):
            m=json.loads(raw)
            kind=m["type"]
            if kind not in ("config/entity_registry/get","config/entity_registry/update"):
                return prior(raw)
            c.c.client.commands.append(dict(m))
            row=c.row(m["entity_id"])
            if kind.endswith("/update"):
                self.writes.append(dict(m))
                row["labels"]=list(m["labels"])
                self.effect()
                result={"entity_entry":deepcopy(row)}
                if self.lost:
                    c.c.client.pending=None
                    return
            else:
                result=deepcopy(row)
            c.c.client.pending=dict(type="result",success=True,id=m["id"],result=result)
        c.c.client.send=send
        self.open()

    def open(self):
        self.c.read()
        row=self.c.lux("sensor.left")
        self.request=dict(ref=self.c.snapshot["layout_ref"],**self.c.pair,
                          selection={k:row[k] for k in ("entity_id","member_id","revision")})
        self.action=dict(action="reference.bind_house_lux",target={"entity_id":row["entity_id"]},data={})

    def call(self,path,data,**kwargs):
        return self.c.c.request(path,data,**kwargs)

    def preview(self):
        return self.call("/preview",dict(house_reference=self.request,action=self.action))

    def ticket(self):
        r=self.preview()
        self.assertEqual(r.get("status"),"preview",r)
        self.assertEqual(r["house_reference"],self.request)
        self.assertTrue(r["other_consumers_unknown"])
        self.assertEqual(r["added_label"],MARKER)
        self.assertFalse(self.writes)
        return dict(ticket=r["ticket"],action=self.action)

    def execute(self,ticket):
        return self.call("/execute",ticket)

    def test_explicit_native_first_label_one_write_visible_after_new_open(self):
        ticket=self.ticket()
        result=self.execute(ticket)
        self.assertEqual(result["status"],"completed",result)
        self.assertFalse(result["rule_definition_changed"])
        self.assertEqual(self.row["labels"],self.before_labels+[MARKER])
        self.assertEqual(len(self.writes),1)
        self.assertEqual(self.writes[0]["entity_id"],"sensor.left")
        self.assertEqual(self.execute(ticket)["status"],"expired")
        self.open()
        self.assertEqual(self.c.house["sources"]["lux"]["entity_id"],"sensor.left")
        self.assertEqual(self.c.lux("sensor.left")["role"],"lux")
        self.assertEqual(self.c.lux("sensor.left")["revision"],result["reference_saved"]["revision"])
        self.assertNotEqual(self.preview()["status"],"preview")
        # A new App has no role persistence other than the native HA registry.
        prior=self.c.c.app
        self.c.c.app=stock.gateway.InstalledApp({},prior.folder,"synthetic")
        self.open()
        self.assertEqual(self.c.house["sources"]["lux"]["entity_id"],"sensor.left")
        self.assertEqual(len(self.writes),1)

    def test_never_replace_existing_or_claim_ambiguous_group(self):
        self.c.row("sensor.day")["labels"]=[MARKER]
        self.open()
        self.assertNotEqual(self.preview()["status"],"preview")
        self.assertFalse(self.writes)

    def test_mutated_source_or_other_claim_discard_confirmation(self):
        for row,change in ((self.row,dict(unique_id="other-sensor")),
                           (self.row,dict(labels=["wetter","haushalt","Flur"])),
                           (self.row,dict(disabled_by="user")),
                           (self.c.row("sensor.right"),dict(labels=[MARKER])),
                           (self.raw["devices"][-1],dict(identifiers=[["fixture","replacement"]])),
                           (self.raw["devices"][-1],dict(labels=[MARKER])),
                           (self.c.state("sensor.left"),dict(state="unavailable"))):
            with self.subTest(change=change):
                ticket=self.ticket()
                baseline=deepcopy(row)
                row.update(change)
                self.assertNotEqual(self.execute(ticket)["status"],"completed")
                self.assertFalse(self.writes)
                row.clear();row.update(baseline)
                self.open()

    def test_still_displayable_unclassified_raw_sensor_not_write_candidate(self):
        self.row["labels"]=[]
        self.open()
        self.assertNotEqual(self.preview()["status"],"preview")
        self.assertFalse(self.writes)

    def test_automation_selector_would_be_affected(self):
        cfg=self.c.c.client.rules["automation.presence"]
        prior=deepcopy(cfg)
        # Exact native marker use in the loaded definition is not independent.
        cfg["description"]=MARKER
        self.assertNotEqual(self.preview()["status"],"preview")
        self.assertFalse(self.writes)
        cfg.clear();cfg.update(prior)
        ticket=self.ticket()
        cfg["description"]=MARKER
        self.assertNotEqual(self.execute(ticket)["status"],"completed")
        self.assertFalse(self.writes)

    def test_uncertain_reply_no_repeated_update_or_fake_receipt(self):
        ticket=self.ticket()
        self.lost=True
        self.assertEqual(self.execute(ticket),{"status":"uncertain"})
        self.assertEqual(self.execute(ticket)["status"],"expired")
        self.assertEqual(len(self.writes),1)
        self.open()
        self.assertEqual(self.c.house["sources"]["lux"]["entity_id"],"sensor.left")
        self.assertNotEqual(self.preview()["status"],"preview")

    def test_competing_role_during_label_write_does_not_claim_success(self):
        ticket=self.ticket()
        self.effect=lambda:self.c.row("sensor.right").update(labels=[MARKER])
        self.assertEqual(self.execute(ticket),{"status":"uncertain"})
        self.assertEqual(len(self.writes),1)

    def test_owner_lost_before_commit(self):
        ticket=self.ticket()
        self.c.c.client.users[0]["is_owner"]=False
        self.c.c.client.users[0]["group_ids"]=["system-admin"]
        self.assertNotEqual(self.execute(ticket)["status"],"completed")
        self.assertFalse(self.writes)


    def test_device_changed_after_open_before_preview_does_not_offer_write(self):
        self.raw["devices"][-1]["identifiers"]=[["fixture","replaced-before-preview"]]
        self.assertNotEqual(self.preview()["status"],"preview")
        self.assertFalse(self.writes)

    def test_second_nonentity_claim_during_native_update_not_success(self):
        p=self.ticket()
        self.effect=lambda:self.raw["devices"][-1].update(labels=[MARKER])
        self.assertEqual(self.execute(p),{"status":"uncertain"})
        self.assertEqual(len(self.writes),1)

    def test_lost_registry_role_replies_never_retry_on_edit_conflict(self):
        p=self.ticket()
        self.effect=lambda:self.row.update(labels=[MARKER,"haushalt","Flur"])
        self.assertEqual(self.execute(p),{"status":"uncertain"})
        self.assertEqual(self.execute(p)["status"],"expired")
        self.assertEqual(len(self.writes),1)

    def test_device_alias_discovered_before_preview_is_not_eligible(self):
        self.raw["devices"].append(dict(id="duplicate",identifiers=[["fixture","station1"]],labels=[]))
        self.open()
        self.assertNotEqual(self.preview()["status"],"preview")
        self.assertFalse(self.writes)

    def test_explicit_group_hints_do_not_offer_scalar_reference(self):
        attrs=self.c.state("sensor.left")["attributes"]
        for flag,value in (("group_members",["sensor.right"]),("is_hue_group",True),("is_group",True)):
            with self.subTest(flag=flag):
                attrs[flag]=value
                self.open()
                self.assertNotEqual(self.preview().get("status"),"preview")
                del attrs[flag]
        self.assertFalse(self.writes)

    def test_same_id_but_no_longer_scalar_during_binding_is_not_a_valid_receipt(self):
        p=self.ticket()
        self.effect=lambda:self.c.state("sensor.left")["attributes"].update(group_entities=["sensor.right"])
        self.assertEqual(self.execute(p),{"status":"uncertain"})
        self.assertEqual(self.execute(p)["status"],"expired")
        self.assertEqual(len(self.writes),1)

    def test_incomplete_measurement_is_not_an_operational_reference(self):
        p=self.ticket()
        self.effect=lambda:self.c.state("sensor.left").update(state="unavailable")
        self.assertEqual(self.execute(p),{"status":"uncertain"})
        self.assertEqual(self.execute(p)["status"],"expired")
        self.assertEqual(len(self.writes),1)

    def test_changed_automation_role_during_last_review_blocks_write(self):
        ticket=self.ticket()
        client=self.c.c.client
        send=client.send
        changes=[]
        def change(raw):
            send(raw)
            if json.loads(raw)["type"]=="automation/config" and not changes:
                row=self.c.state("automation.presence")
                row["state"]="off" if row["state"]=="on" else "on"
                changes.append(row["state"])
        client.send=change
        status=self.execute(ticket)["status"]
        self.assertEqual(len(changes),1)
        self.assertEqual((status,self.writes),("target_changed",[]))
        self.assertEqual(self.execute(ticket)["status"],"expired")

    def test_role_receipt_uncertain_on_concurrent_automation_replacement(self):
        ticket=self.ticket()
        self.effect=lambda:self.c.row("automation.presence").update(unique_id="other-controller")
        self.assertEqual(self.execute(ticket),{"status":"uncertain"})
        self.assertEqual(len(self.writes),1)
        self.assertEqual(self.execute(ticket)["status"],"expired")
