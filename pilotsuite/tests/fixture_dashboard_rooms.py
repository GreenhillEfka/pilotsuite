"""Entirely fictional dashboard. IDs, titles and navigation never refer to a real household."""
from tests.fixture_room_projection import Rooms,MARKER
from copy import deepcopy
import ha_gateway as g

COUNTS=(2,2,4,1,1,2,1,1,1,3,2,1,1)
ROOT='habitus-zonen'
OVERVIEW='/'+ROOT+'/raeume'

def nav(path):
    return dict(type='custom:mushroom-template-card',primary='Gleiche Beschriftung',
        tap_action=dict(action='navigate',navigation_path=path),hold_action=dict(action='none'),double_tap_action=dict(action='none'))
def card(path,refs):
    c=nav(path)
    c["secondary"]="{% set ns = namespace(values=[]) %}\n"+"\n".join('{% set s'+str(i)+' = states("'+e+'") %}' for i,e in enumerate(refs))
    return c
def section(cards):
    return dict(cards=cards)
def view(path,cards,**fields):
    return dict(path=path,type="sections",sections=[section(cards)],**fields)
def make(counts=COUNTS,*,complex_bad=False):
    f=Rooms(0)
    panels=[];inside=[];external=[];table={}
    for i,n in enumerate(counts):
        tag=f"z{i:02}"
        f.pairs.append(f.add_zone(tag,n))
        ppath=f"/{ROOT}/anchor_{i*7+1}"
        cards=[];backs=[]
        for j in range(n):
            suffix=f"{tag}_{j}"
            area=f"{tag}_room{j}"
            ref="binary_sensor.report_"+suffix
            f.add(ref,tag,area,"template","on" if j==0 else "off",dict(device_class="occupancy"))
            # Two room cards intentionally omit the native binary reference.
            references=[ref,"sensor.temp_"+suffix] if (i,j) not in ((1,1),(2,2)) else ["sensor.temp_"+suffix]
            if j==0:references.append("sensor.lux_"+suffix)
            if j%2==1:
                # The explicit device area is a reliable fallback; no name
                # or implicit relationship is used.
                f.raw["devices"].append(dict(id="device_"+suffix,area_id=area,labels=[tag],hidden_by=None,disabled_by=None))
                row=f.row("sensor.temp_"+suffix);row["device_id"]="device_"+suffix;row["area_id"]=None
            ext=(i,j)==(10,1)
            path=f"/extra-fictitious/route_{i}_{j}" if ext else f"/{ROOT}/route_{i}_{j}"
            rc=card(path,references);cards.append(rc);backs.append(nav(path))
            details=[dict(type="entities",entities=[ref,"input_boolean.local_"+suffix,"timer.delay_"+suffix,
                "sensor.temp_"+suffix,"sensor.humidity_"+suffix])]
            if ext:external.append(view(f"route_{i}_{j}",details))
            else:inside.append(view(f"route_{i}_{j}",details,subview=True,back_path=ppath))
            table[(i,j)]=(rc,path,area,ref)
        hero=dict(type="custom:wohnatlas-card",mode="hero",status="binary_sensor.aggregate_"+tag)
        inside.append(view(ppath.split("/")[-1],[hero,*backs]))
        panels.append(dict(type="custom:wohnatlas-card",mode="panel",title="Gleich",cards=cards))
    configs={ROOT:{"views":[view("raeume",panels),*inside]},"extra-fictitious":{"views":external}}
    if complex_bad:
        for j in range(2):
            s=f"z00_{j}";eid="automation.enter_"+s
            motion="binary_sensor.motion_"+s;boolean="input_boolean.local_"+s
            timer="timer.delay_"+s;lamp="light.target_"+s;protect="input_boolean.protect_"+s
            for name in ("leave","expire","light_on","light_off","music","special"):
                target="automation."+name+"_"+s
                f.configs.pop(target,None)
                f.raw["entities"]=[r for r in f.raw["entities"] if r["entity_id"]!=target]
                f.raw["states"]=[r for r in f.raw["states"] if r["entity_id"]!=target]
            def tr(e,to,old=None):
                item=dict(trigger="state",entity_id=e,to=to)
                if old is not None:item["from"]=old
                return item
            triggers=[tr(motion,"on"),tr(motion,"off","on"),
                dict(trigger="event",event_type="timer.finished",event_data=dict(entity_id=timer)),
                dict(trigger="homeassistant",event="start"),dict(trigger="time_pattern",minutes="/1"),
                dict(trigger="event",event_type="some_local_event"),dict(trigger="event",event_type="another_local_event")]
            if j:triggers.extend([tr(protect,"on"),tr(boolean,"on")])
            def cond(e,state):return dict(condition="state",entity_id=e,state=state)
            def a(op,e):return dict(action=op,target=dict(entity_id=e))
            actions=[dict(**{"if":[cond(motion,"on")],"then":[a("timer.cancel",timer)]}),
                dict(**{"if":[cond(motion,"on")],"then":[a("input_boolean.turn_on",boolean)]}),
                dict(**{"if":[cond(boolean,"on")],"then":[a("light.turn_on",lamp)]}),
                dict(**{"if":[cond(motion,"off")],"then":[a("timer.start",timer)]}),
                dict(**{"if":[cond(protect,"off")],"then":[a("input_boolean.turn_off",boolean)]}),
                dict(choose=[dict(conditions=[cond(boolean,"off")],sequence=[a("light.turn_off",lamp)])],default=[])]
            f.configs[eid].update(mode="restart",triggers=triggers,conditions=[],actions=actions)
    return f,configs,table

def project(f,configs,before=None,owner=True):
    return g.dashboard_room_structure(configs,before if before is not None else f.raw,f.raw,g.ha.narrow(f.raw,MARKER),
        MARKER,overview=OVERVIEW,owner_confirmed=owner)
