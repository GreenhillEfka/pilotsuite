"""Existing owner snapshot: passive Matter route offer, no native map request."""
from unittest import TestCase
from unittest.mock import patch
import json

import ha_gateway
from tests.new_domain import test_app_access as stock


class NetworkSnapshot(TestCase):
    def setUp(self):
        access=self.access=stock.AppAccess()
        access.setUp()
        self.addCleanup(access.doCleanups)
        self.app,self.client=access.app,access.client
        self.call=access.request
        self.app.events.subscription=7
        self.app.events.connected=True
        self.client.home["devices"]=[dict(id="f"*32,labels=["Flur"],area_id="test",
                                          disabled_by=None,hidden_by=None)]
        self.client.home["entities"][1].update(platform="matter",device_id="f"*32)
        self.version="2026.12.3"
        send=self.client.send
        def welcome(raw):
            send(raw)
            if json.loads(raw)["type"]=="auth":
                self.client.pending["ha_version"]=self.version
        self.enterContext(patch.object(self.client,"send",side_effect=welcome))

    def test_existing_owner_and_exact_core_only(self):
        rows=self.call("/snapshot")["rows"]
        m=rows["matter_map"]
        self.assertEqual(m["as_of"],rows["health"]["as_of"])
        self.assertEqual(m["map"]["route_kind"],"matter_network_map")
        self.assertEqual(m["inventory"]["device_count"],1)
        self.assertEqual(m["inventory"]["counts"]["total"],1)
        self.assertEqual(m["zones"][0]["zone_id"],"ha-zone-"+"1"*32)
        self.assertNotIn("_health_core_version",rows)
        self.assertNotIn("f"*32,json.dumps(m))
        self.assertNotIn("sensor.temp",json.dumps(m))
        self.assertEqual([x["type"] for x in self.client.commands],
                         ["config/auth/list","config/label_registry/list","config/entity_registry/list",
                          "config/area_registry/list","config/device_registry/list","get_states","config/auth/list"])
        self.assertEqual(self.client.writes,[])
        for other in (None,"2026.12.4","2026.12.3.dev0","/config/matter/visualization"):
            self.version=other
            m=self.call("/snapshot")["rows"]["matter_map"]
            self.assertIsNone(m["map"]["route_kind"])
            self.assertEqual(m["map"]["reason"],"version_unverified")

    def test_unadmitted_device_not_route(self):
        self.client.home["devices"]=[]
        m=self.call("/snapshot")["rows"]["matter_map"]
        self.assertEqual(m["inventory"]["device_count"],0)
        self.assertEqual(m["map"]["reason"],"no_admitted_device")
        self.assertIsNone(m["map"]["route_kind"])
        self.assertEqual(self.client.writes,[])

    def test_stream_gap_and_owner_loss(self):
        self.app.events.lost()
        m=self.call("/snapshot")["rows"]["matter_map"]
        self.assertFalse(m["stream_valid"])
        self.assertIsNone(m["map"]["route_kind"])
        self.assertEqual(m["map"]["reason"],"stream_unverified")
        self.client.users[0].update(is_owner=False,group_ids=["system-admin"])
        rows=self.call("/snapshot")["rows"]
        self.assertNotIn("matter_map",rows)
        self.assertNotIn("_health_core_version",rows)
        self.client.users[0].update(is_owner=True,group_ids=[])
        with patch.object(ha_gateway.Link,"human",side_effect=[True,False]):
            rows=self.call("/snapshot")["rows"]
        self.assertNotIn("matter_map",rows)
        self.assertEqual(self.client.writes,[])

    def test_observed_core_change_retires_offered_routes_without_new_reads(self):
        a=self.app.snapshot(stock.USER,scope="matter-a")
        b=self.app.snapshot(stock.USER,scope="matter-b")
        self.assertEqual(a["rows"]["matter_map"]["map"]["route_kind"],"matter_network_map")
        self.version="2026.12.4"
        with self.assertRaisesRegex(ha_gateway.Problem,"selection_expired"):
            self.app.workspace(stock.USER,"matter-a","/events",{"ref":a["layout_ref"]})
        c=self.app.snapshot(stock.USER,scope="matter-c")
        self.assertIsNone(c["rows"]["matter_map"]["map"]["route_kind"])
        self.version="2026.12.3"
        with self.assertRaisesRegex(ha_gateway.Problem,"selection_expired"):
            self.app.workspace(stock.USER,"matter-b","/events",{"ref":b["layout_ref"]})
        self.assertEqual(self.app.workspace(stock.USER,"matter-c","/events",{"ref":c["layout_ref"]})["status"],"events")
        self.assertEqual(self.client.writes,[])
