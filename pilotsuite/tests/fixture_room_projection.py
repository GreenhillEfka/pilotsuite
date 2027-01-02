"""Synthetic exact topology; no HA or socket. Zone, area and entity names carry no role authority."""
from copy import deepcopy
import json
import socket
import unittest
from unittest.mock import patch
import ha_gateway as g

MARKER='habitus_zone'; TAG='z00'
class Rooms:
    def __init__(self,n=1):
        self.raw=dict(labels=[dict(label_id=MARKER,name='Auswahl')],areas=[],devices=[],entities=[],states=[])
        self.configs={}
        self.reads=[]
        self.pairs=[]
        for i in range(n):
            tag=f"z{i:02}"; zone=self.add_zone(tag,2 if i==0 else 1);self.pairs.append(zone)
    def add(self,eid,tag,area,platform,state,attrs,**fields):
        row=dict(entity_id=eid,id=f"{len(self.raw['entities'])+1:032x}",labels=[tag],area_id=area,device_id=None,
                 hidden_by=None,disabled_by=None,platform=platform,unique_id=eid,**fields)
        if eid.startswith("binary_sensor.aggregate"):row["labels"]=[MARKER,tag]
        self.raw["entities"].append(row)
        self.raw["states"].append(dict(entity_id=eid,state=state,attributes=attrs,last_updated="2027-01-02T18:00:00+00:00"))
        return row["id"]
    def rule(self,eid,tag,area,tr,co,ac):
        name=eid.partition(".")[2];uid=f"rule_{name}"
        self.add(eid,tag,area,"automation","on",{"id":uid})
        self.raw["entities"][-1]["unique_id"]=uid
        self.configs[eid]=dict(id=uid,alias="Unabhängige Testregel",triggers=tr,conditions=co,actions=ac,mode="single")
    def add_zone(self,tag,rooms):
        self.raw["labels"].append(dict(label_id=tag,name='Fiktiver Badbereich' if rooms==2 else 'Fiktive Zone'))
        logical=tag+"_logical"
        self.raw["areas"].append(dict(area_id=logical,labels=[tag],name="Nur Anker",floor_id="logical",temperature_entity_id=None))
        root="binary_sensor.aggregate_"+tag
        zone_id="ha-zone-"+self.add(root,tag,logical,"template","on",{"device_class":"occupancy"})
        media='media_player.'+tag
        audio_area=tag+"_extra0" if rooms==2 else None
        self.add(media,tag,audio_area,"fixture","playing",{})
        if rooms==2:
            # One anchor area + two functional areas + six additional areas.
            # The latter carry real devices, not merely empty fixture records.
            for k in range(6):
                aid=f"{tag}_extra{k}"
                self.raw["areas"].append(dict(area_id=aid,name=f"Bereich {k}",labels=[tag],
                    floor_id=f"floor_nonliving_{k}",temperature_entity_id=None))
                self.add(f"sensor.technical_{tag}_{k}",tag,aid,"fixture","31",dict(device_class="temperature",unit_of_measurement="°C"))
                self.add(f"switch.technical_{tag}_{k}",tag,aid,"fixture","on",{})

        for j in range(rooms):
            area=f"{tag}_room{j}"
            s=f"{tag}_{j}";temp="sensor.temp_"+s;lux="sensor.lux_"+s
            motion="binary_sensor.motion_"+s;boolean="input_boolean.local_"+s
            timer="timer.delay_"+s;lamp="light.target_"+s;protect="input_boolean.protect_"+s
            self.raw["areas"].append(dict(area_id=area,labels=[tag],name=("Bad" if j==0 else "Toilette") if rooms==2 else "Raum",
                temperature_entity_id=temp,floor_id="floor_real",humidity_entity_id=None if j==1 else "sensor.humidity_"+s))
            if rooms==2 and j==0:
                sources=[temp+"_a",temp+"_b"]
                for k,source in enumerate(sources):
                    self.add(source,tag,area,"fixture","22" if k==0 else "unavailable",dict(device_class="temperature",unit_of_measurement="°C"))
                self.add(temp,tag,area,"group","23",dict(device_class="temperature",unit_of_measurement="°C",entity_id=sources))
            else:
                self.add(temp,tag,area,"fixture","21",dict(device_class="temperature",unit_of_measurement="°C"))
            if j==0:self.add("sensor.humidity_"+s,tag,area,"fixture","55",dict(device_class="humidity",unit_of_measurement="%"))
            self.add(motion,tag,area,"fixture","on" if j==0 else "off",dict(device_class="motion"))
            self.add(boolean,tag,area,"input_boolean","on" if j==0 else "off",{})
            self.add(timer,tag,area,"timer","idle",dict(duration="0:05:00" if j==0 else "0:02:00", editable=True))
            self.add(lamp,tag,area,"hue","on" if j==0 else "off",{"brightness":100,"is_hue_group":False})
            self.add(protect,tag,area,"input_boolean","off",{})
            if j==0:self.add(lux,tag,area,"fixture","0",dict(device_class="illuminance",unit_of_measurement="lx"))
            def trigger(e,t):
                return dict(trigger="state",entity_id=e,**{"from":"off" if t=="on" else "on","to":t})
            def state(e,s):
                return dict(condition="state",entity_id=e,state=s)
            def action(op,e,**extra):
                return dict(action=op,target={"entity_id":e},**extra)
            # Boilerplate native routines with deliberately neutral names.
            self.rule("automation.enter_"+s,tag,None,[trigger(motion,"on")],[],[action("input_boolean.turn_on",boolean),action("timer.cancel",timer)])
            self.rule("automation.leave_"+s,tag,None,[trigger(motion,"off")],[state(motion,"off")],[action("timer.start",timer)])
            self.rule("automation.expire_"+s,tag,None,[dict(trigger="event",event_type="timer.finished",event_data=dict(entity_id=timer))],
                      [state(motion,"off")],[action("input_boolean.turn_off",boolean)])
            self.rule("automation.light_on_"+s,tag,None,[trigger(boolean,"on")],
                      [dict(condition="numeric_state",entity_id=lux,below=25)] if j==0 else [],[action("light.turn_on",lamp)])
            self.rule("automation.light_off_"+s,tag,None,[trigger(boolean,"off")],
                      [state(protect,"off")] if j==0 else [],[action("light.turn_off",lamp)])
            self.rule("automation.music_"+s,tag,None,[trigger(boolean,"on")],[],[action("media_player.media_play",media)])
            self.rule("automation.special_"+s,tag,None,[trigger(protect,"on")],[],[action("light.turn_on",lamp)])
        return zone_id,tag
    def ask(self,command,**kw):
        self.reads.append(command)
        if command=="automation/config":return {"config":deepcopy(self.configs[kw["entity_id"]])}
        for key,name in g.ha.READS:
            if command==name:return deepcopy(self.raw[key])
        raise AssertionError("Unexpected call: "+command)
    def read(self):
        return g.zone_programs(self,MARKER,reuse=True)
    def row(self,eid):return next(r for r in self.raw["entities"] if r["entity_id"]==eid)
    def st(self,eid):return next(r for r in self.raw["states"] if r["entity_id"]==eid)
if __name__=="__main__":
    f=Rooms()
    def deny(*a,**kw):raise AssertionError("No network")
    with patch.object(socket.socket,"connect",side_effect=deny):
        view=f.read()
    print(json.dumps(view["room_projection"],ensure_ascii=False))
