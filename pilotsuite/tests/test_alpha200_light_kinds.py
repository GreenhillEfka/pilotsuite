"""Scoped native light type observations; no commands or HA access."""
from unittest import TestCase
from collections import Counter
import ha_user_data as ha

class LightKinds(TestCase):
    def test_native_examples(self):
        def row(eid,platform,idx):
            return dict(entity_id=eid,platform=platform,unique_id="u"+str(idx),id=f"{idx:032x}",
                        device_id="D",labels=["room"],hidden_by=None,disabled_by=None)
        cases=[
            ("light.native_group","group",{}, "group"),
            ("light.hue_group","hue",{"is_hue_group":True}, "group"),
            ("light.hue_leaf","hue",{"is_hue_group":False}, "leaf"),
            ("light.template","template",{},"virtual"),
            ("light.zwave","zwave_js",{},"leaf"),
            ("light.mqtt_unknown","mqtt",{},"unknown"),
            ("light.custom","custom",{},"unknown"),
            ("light.native_members","hue",{"entity_id":["light.other"]},"group"),
            ("light.untyped","hue",{"is_hue_group":"false"},"unknown")]
        rows=[row(e,p,i+1) for i,(e,p,_,_) in enumerate(cases)]
        by={r["entity_id"]:r for r in rows}
        counts=Counter(ha._color_identity(r) for r in rows)
        devices={"D":dict(id="D",hidden_by=None,disabled_by=None)}
        for eid,_,attrs,kind in cases:
            with self.subTest(entity=eid):
                self.assertEqual(ha._native_light_kind(by[eid],attrs,devices,counts),kind)
        self.assertEqual(ha._native_light_kind(by["light.zwave"],{}, {},counts),"unknown")
        key=ha._color_identity(by["light.zwave"]);counts[key]=2
        self.assertEqual(ha._native_light_kind(by["light.zwave"],{},devices,counts),"unknown")

    def test_snapshot_scope_type_only_no_member_roster_or_new_authority(self):
        from tests.new_domain import test_app_access as stock
        case=stock.AppAccess();case.setUp();self.addCleanup(case.doCleanups)
        raw=case.client.home
        from tests import test_alpha200_reuse as reuse
        for n,eid,p,attrs in ((91,"light.hue_group","hue",{"is_hue_group":True,"entity_id":["light.hidden"]}),
                                (92,"light.virtual","template",{}),(93,"light.leaf","hue",{"is_hue_group":False}),
                                (94,"light.unknown","custom",{})):
            reuse.add(raw,eid,n,p,labels=["Flur"],attrs=attrs)
        snap=case.request("/snapshot")
        by={r["entity_id"]:r for r in snap["rows"]["entities"]}
        self.assertEqual({eid:r["light_kind"] for eid,r in by.items() if eid.startswith("light.")},
                         {"light.hue_group":"group","light.virtual":"virtual","light.leaf":"leaf","light.unknown":"unknown"})
        self.assertNotIn("light.hidden",repr(snap))
        self.assertEqual(case.client.writes,[])
