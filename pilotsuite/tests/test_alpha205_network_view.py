"""Synthetic H02 original-route contract; no native API or actual network."""
import json
import unittest
from network_view import project_matter_map

KEY=b"synthetic-owner-health-scope"*2
AT="2030-01-03T11:00:00Z"


def zone(i):
    return f"ha-zone-{i:032x}",f"fixture_zone_{i}"


def member(i,z,platform="matter",device="fictional_device",eid=None):
    eid=eid or f"sensor.fixture_{i}"
    return (*z,f"registry:{i:032x}",eid),(device,platform,None)


def state(i,value="off",**extra):
    return dict(entity_id=f"sensor.fixture_{i}",state=value,attributes={},**extra)


def view(m,states,*,zones=(zone(1),),owner_verified=True,scope_valid=True,stream_valid=True,
         core_version="2026.12.3",as_of=AT,incident_key=KEY):
    return project_matter_map(m,states,zones=zones,owner_verified=owner_verified,scope_valid=scope_valid,
                              stream_valid=stream_valid,core_version=core_version,as_of=as_of,incident_key=incident_key)


class MatterMap(unittest.TestCase):
    def assert_map(self,v,kind,reason):
        self.assertEqual(v["map"],dict(route_kind=kind,reason=reason,topology_status="not_loaded",
                                       collected_at=None,server_support="unknown"))

    def test_exact_native_scope_and_dedup_without_topology_inference(self):
        a,b=zone(1),zone(2)
        m=dict([member(10,a),member(10,b),member(11,a),
                member(12,a,platform="zha",device="other_fixture"),
                member(13,b,platform="template",device="fake_matter",eid="sensor.fixture_matter"),
                member(14,b,device=None)])
        v=view(m,[state(10,"unavailable"),state(11,"on"),state(12,"unavailable"),
                  dict(entity_id="sensor.fixture_matter",state="on",attributes={}),state(14,"unknown")],zones=(a,b))
        self.assertEqual(v["inventory"],dict(counts=dict(total=3,reported=1,unavailable=1,unknown=1,conflict=0),device_count=1))
        self.assertEqual([x["counts"]["total"] for x in v["zones"]],[2,2])
        self.assertEqual([x["device_count"] for x in v["zones"]],[1,1])
        self.assert_map(v,"matter_network_map","verified_core_route")
        self.assertEqual(v["source"],"admitted_native_matter_registry")
        self.assertEqual(v["as_of"],AT)
        self.assertNotIn("nodes",v);self.assertNotIn("edges",v)

    def test_role_scope_clock_key_fail_closed(self):
        m=dict([member(10,zone(1))]);rows=[state(10)]
        for args in (dict(owner_verified=False),dict(owner_verified=1),dict(scope_valid=False),dict(scope_valid=1),
                     dict(as_of="2030-01-03T11:00:00"),dict(incident_key=b"x")):
            with self.subTest(args=args):self.assertIsNone(view(m,rows,**args))

    def test_whole_roster_conflict_cannot_be_removed_by_filter(self):
        z,b=zone(1),zone(2)
        m=dict([member(10,z),member(10,b,platform="template")])
        self.assertIsNone(view(m,[state(10)],zones=(z,b)))

    def test_stream_gap_unknown_counts_and_no_route(self):
        z=zone(1);m=dict([member(10,z),member(11,z,device=None)])
        for rows,args in (([state(10,"on"),state(11,"off")],dict(stream_valid=False)),(None,{})):
            v=view(m,rows,**args)
            self.assertFalse(v["stream_valid"])
            self.assertEqual(v["inventory"]["counts"],dict(total=2,reported=0,unavailable=0,unknown=2,conflict=0))
            self.assert_map(v,None,"stream_unverified")

    def test_only_exact_verified_core_gets_route_never_caller_supplied_url(self):
        m=dict([member(10,zone(1))])
        for version in (None,2026123,"2026.12.3.dev0","2026.12.4","2026.9.0","2026.12.3 ",
                        "https://foreign.invalid/config/matter/visualization","/config/matter/visualization"):
            with self.subTest(version=version):
                self.assert_map(view(m,[state(10)],core_version=version),None,"version_unverified")
        self.assert_map(view(m,[state(10)]),"matter_network_map","verified_core_route")

    def test_no_admitted_matter_device_counts_only_inventory_no_native_offer(self):
        z=zone(1)
        m=dict([member(10,z,platform="template",eid="sensor.matter_like"),
                member(11,z,platform="matter_bridge"),member(12,z,device=None)])
        v=view(m,[state(10),state(11),state(12)])
        self.assertEqual(v["inventory"]["counts"]["total"],1)
        self.assertEqual(v["inventory"]["device_count"],0)
        self.assert_map(v,None,"no_admitted_device")
        self.assert_map(view({},[]),None,"no_admitted_device")

    def test_unavailable_reports_not_reason_to_automatically_probe_or_claim_no_map(self):
        m=dict([member(10,zone(1))]);v=view(m,[state(10,"unavailable")])
        self.assertEqual(v["inventory"]["counts"]["unavailable"],1)
        self.assert_map(v,"matter_network_map","verified_core_route")
        self.assertEqual(v["map"]["server_support"],"unknown")

    def test_conflict_restored_missing_are_h01_quality_not_network_status(self):
        m=dict(member(i,zone(1)) for i in range(10,13))
        bad=state(11,"on");bad["attributes"]={"restored":True}
        v=view(m,[state(10),state(10),bad])
        self.assertEqual(v["inventory"]["counts"],dict(total=3,reported=0,unavailable=0,unknown=2,conflict=1))
        self.assert_map(v,"matter_network_map","verified_core_route")

    def test_no_identity_address_device_name_raw_attribute_or_url_output(self):
        z=zone(1);m=dict([member(10,z,device="PRIVATE_DEVICE",eid="sensor.private_name")])
        rows=[dict(entity_id="sensor.private_name",state="unavailable",attributes={"network_name":"PRIVATE_NETWORK",
              "ip_address":"PRIVATE_ADDRESS","credentials":"PRIVATE_SECRET","network_topology":{"edges":["private"]}})]
        v=view(m,rows);wire=json.dumps(v)
        for value in ("PRIVATE_","sensor.private_name","registry:","private_name","edges","credentials","ip_address",
                      "http","/config/matter/visualization"):
            self.assertNotIn(value,wire)
        self.assert_map(v,"matter_network_map","verified_core_route")

    def test_member_state_list_duplicate_unrelated_ignored_and_input_unchanged(self):
        z=zone(1);m=dict([member(10,z)]);rows=[state(10,"on"),state(99,"unavailable"),state(99,"unavailable")]
        original=json.dumps(rows,sort_keys=True)
        a=view(m,rows);b=view(m,rows)
        self.assertEqual(a,b);self.assertEqual(original,json.dumps(rows,sort_keys=True))
        self.assertEqual(a["inventory"]["counts"]["reported"],1)


if __name__=="__main__":
    unittest.main()
