"""Fictional same-device thermostat census; no network or writes."""
import unittest
from copy import deepcopy
from tests.new_domain.test_ha_user_data import sample
from tests.test_alpha200_reuse import add,fixture
from ha_user_data import narrow
from ha_zone_helpers import reuse_inventory
from ha_gateway import _reuse_review

D1,D2,D3="1"*32,"2"*32,"3"*32
def thermostat(raw,eid,n,dev,labels):
    return add(raw,eid,n,"matter",labels=labels,device_id=dev,state="heat",
               attrs={"temperature_unit":"°C","hvac_modes":["heat","off"],"current_temperature":20,"temperature":21})
def setup_fixture():
    raw=sample();fixture(raw)
    for d in [D1,D2,D3]:raw["devices"].append(dict(id=d,labels=[] if d==D2 else ["Flur"],area_id="test",disabled_by=None))
    thermostat(raw,"climate.alpha",101,D1,["Flur"])
    thermostat(raw,"climate.beta",102,D2,[]) # unassigned second choice
    add(raw,"sensor.alpha_temp",103,"matter",labels=[],device_id=D1,cls="temperature",unit="°C",state="20")
    add(raw,"sensor.beta_hum",104,"matter",labels=["Flur"],device_id=D2,cls="humidity",unit="%",state="45")
    add(raw,"sensor.statistics",105,"statistics",labels=["Flur"],device_id=D1,cls="humidity",unit="%",state="42")
    add(raw,"sensor.foreign_point",106,"matter",labels=["Flur"],device_id=D3,cls="temperature",unit="°C",state="24")
    add(raw,"climate.cleaner",107,"matter",labels=["Flur"],device_id=D3,state="off",attrs={"temperature_unit":"°C","hvac_modes":["off"],"current_temperature":0})
    return raw

def census(before,after):
    a=narrow(before,"habitus_zone")
    b=narrow(after,"habitus_zone");b["hints_incomplete"]=False
    prior=reuse_inventory(before,a,"habitus_zone")
    out=_reuse_review(before,prior,after,b,"habitus_zone",{},{},{})
    return {r["entity_id"]:r for row in out if row["label_id"]=="Flur" for r in row["candidates"]}

class ThermostatAssignment(unittest.TestCase):
    def test_device_pair_assignment_distinct_from_room_sensor(self):
        raw=setup_fixture();items=census(raw,deepcopy(raw))
        self.assertTrue(items["climate.alpha"]["local"])
        self.assertFalse(items["climate.beta"]["local"])
        self.assertNotIn("climate.cleaner",items)
        self.assertEqual(items["sensor.alpha_temp"]["thermostatPeer"]["entity_id"],"climate.alpha")
        self.assertTrue(items["sensor.alpha_temp"]["local"])
        self.assertFalse(items["sensor.alpha_temp"]["direct"])
        self.assertEqual(items["sensor.beta_hum"]["thermostatPeer"]["entity_id"],"climate.beta")
        self.assertNotIn("thermostatPeer",items["sensor.statistics"])
        self.assertNotIn("thermostatPeer",items["sensor.foreign_point"])

    def test_device_drift_and_hidden_sensor_stop_peer_proof(self):
        first=setup_fixture();last=deepcopy(first)
        next(e for e in last["entities"] if e["entity_id"]=="sensor.alpha_temp")["device_id"]=D2
        next(e for e in last["entities"] if e["entity_id"]=="sensor.beta_hum")["hidden_by"]="user"
        items=census(first,last)
        self.assertNotIn("thermostatPeer",items["sensor.alpha_temp"])
        self.assertNotIn("sensor.beta_hum",items)

if __name__=="__main__":unittest.main()
