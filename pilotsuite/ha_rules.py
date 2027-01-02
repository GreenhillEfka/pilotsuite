"""Create and revise explicitly confirmed PilotSuite rules. HA owns the automation, scheduling and runtime.

Only the exact receipt-backed, unchanged native definition can be revised.
A receipt contains a hash. HA remains the sole editable definition.
"""
from http.client import HTTPConnection, HTTPException
from hashlib import sha256
import json
import re
import secrets
from threading import Lock
from time import monotonic, sleep

import ha_user_data as ha
from ha_user_data import Problem
from brain_layout import valid_anchors
from member_view import candidates, reading

ID = re.compile(r"pilotsuite_v1_[a-f0-9]{40}")
TARGETS = {"scene.turn_on":"scene", "light.turn_on":"light",
           "light.turn_off":"light", "script.turn_on":"script"}

NUMBER_ID = re.compile(r"input_number\.[a-z0-9_]{1,192}")
HELPERS = {"duration": ("min", 0, 1440), "threshold": ("lx", 1, 200000), "brightness": ("%", 1, 100)}


def _helper_template(role, eid):
    """Only for.minutes and brightness_pct need templates. Invalid readings must never become zero."""
    unit, low, high = HELPERS[role]
    return ("{% set h = '" + eid + "' %}{% set n = states(h) | float(none) %}"
            "{{ n | int if n is not none and " + str(low) + " <= n <= " + str(high) +
            " and n == n | int and state_attr(h, 'unit_of_measurement') == '" + unit +
            "' and not state_attr(h, 'restored') and not state_attr(h, 'assumed_state') else 'unknown' }}")


# Stable HA automation identity: version the recipe, not its UID. A new
# recipe version must not bypass the existing per-target duplicate check.
COLOR_SUFFIX = " · Rezept 2 · Kelvin"
CLOCK_SUFFIX = " · Rezept 3 · Tagesweiß"
COLOR_SUFFIXES = {2:COLOR_SUFFIX,3:CLOCK_SUFFIX}


def color_version(description):
    return next((v for v,s in COLOR_SUFFIXES.items()
                 if isinstance(description,str) and description.endswith(s)),1)
COLOR_ID = re.compile(r"light\.[a-z0-9_]{1,192}")
GUARD_ID = re.compile(r"input_boolean\.[a-z0-9_]{1,192}")


def _valid_color(c, version=None):
    if not isinstance(c,dict):
        return False
    common={"min_kelvin","max_kelvin","manual_guard"}
    if (not all(type(c.get(k)) is int for k in ("min_kelvin","max_kelvin"))
            or not 1<=c["min_kelvin"]<=c["max_kelvin"]<=20000
            or not isinstance(c.get("manual_guard"),str)
            or GUARD_ID.fullmatch(c["manual_guard"]) is None):
        return False
    if version in (None,2) and set(c)==common|{"kelvin"}:
        return type(c["kelvin"]) is int and c["min_kelvin"]<=c["kelvin"]<=c["max_kelvin"]
    if version not in (None,3) or set(c)!=common|{"anchors","night_kelvin","day_kelvin","time_basis"}:
        return False
    anchors=c["anchors"]
    return (c["time_basis"]=="ha_local_clock" and isinstance(anchors,list) and len(anchors)==4
            and all(type(m) is int and 0<=m<1440 for m in anchors)
            and all(a<b for a,b in zip(anchors,anchors[1:]))
            and type(c["night_kelvin"]) is int and type(c["day_kelvin"]) is int
            and 1<=c["night_kelvin"]<=c["day_kelvin"]<=20000)


def clock_kelvin_template(c):
    # Integer smoothstep with half-up rounding, bounded to this actual leaf.
    # No scheduler, extra service or dependence on any browser/ToD state.
    # now() is sampled once, at evaluation of the existing turn_on action.
    if not _valid_color(c,3):
        raise ValueError("invalid clock recipe")
    a,b,d,e=c["anchors"]
    return ("{% set anchors = ["+str(a)+", "+str(b)+", "+str(d)+", "+str(e)+"] %}"
            "{% set night = "+str(c["night_kelvin"])+" %}{% set day = "+str(c["day_kelvin"])+" %}"
            "{% set lo = "+str(c["min_kelvin"])+" %}{% set hi = "+str(c["max_kelvin"])+" %}"
            "{% set t = now() %}{% set m = t.hour * 60 + t.minute %}"
            "{% if m < anchors[1] %}{% set span = anchors[1] - anchors[0] %}"
            "{% set x = [0, [span, m - anchors[0]] | min] | max %}"
            "{% elif m <= anchors[2] %}{% set span = 1 %}{% set x = 1 %}"
            "{% else %}{% set span = anchors[3] - anchors[2] %}"
            "{% set x = [0, [span, anchors[3] - m] | min] | max %}{% endif %}"
            "{% set den = span * span * span %}{% set num = x * x * (3 * span - 2 * x) %}"
            "{% set k = (2 * (night * den + (day - night) * num) + den) // (2 * den) %}"
            "{{ [lo, [hi, k] | min] | max | int }}")

def color_condition(target, c):
    # Only the fixed grammar below is ever generated or recognized. The HA
    # condition is not a service, a task scheduler, or a general template API.
    # No periodic recolouring; an already-on light and an unknown/active
    # explicit hand-control lock stop this *same* automatic light path.
    if not _valid_color(c) or not COLOR_ID.fullmatch(target):
        raise ValueError("invalid color recipe")
    return {"condition":"template","value_template":
            "{% set lamp = '" + target + "' %}{% set lock = '" + c["manual_guard"] +
            "' %}{% set lo = " + str(c["min_kelvin"]) + " %}{% set hi = " + str(c["max_kelvin"]) +
            " %}{% set modes = state_attr(lamp, 'supported_color_modes') %}"
            "{{ is_state(lamp, 'off') and is_state(lock, 'off') "
            "and not state_attr(lamp, 'restored') and not state_attr(lamp, 'assumed_state') "
            "and not state_attr(lock, 'restored') and not state_attr(lock, 'assumed_state') "
            "and state_attr(lamp, 'entity_id') is none and state_attr(lamp, 'effect') in (none, 'off') "
            "and modes is sequence and modes is not string and modes is not mapping and 'color_temp' in modes "
            "and state_attr(lamp, 'min_color_temp_kelvin') == lo and state_attr(lamp, 'max_color_temp_kelvin') == hi }}"}


def _color_from_condition(step, target, kelvin, version):
    if not isinstance(step,dict) or set(step)!={"condition","value_template"} or step.get("condition")!="template":
        return None
    t = step.get("value_template")
    if not isinstance(t,str) or len(t)>1600:
        return None
    m = re.match(r"\{% set lamp = '(light\.[a-z0-9_]{1,192})' %\}\{% set lock = '(input_boolean\.[a-z0-9_]{1,192})' %\}\{% set lo = ([0-9]{1,5}) %\}\{% set hi = ([0-9]{1,5}) %\}", t)
    if not m or m[1]!=target:
        return None
    c={"min_kelvin":int(m[3]),"max_kelvin":int(m[4]),"manual_guard":m[2]}
    if version==3:
        if not isinstance(kelvin,str) or len(kelvin)>2500:
            return None
        shape=re.match(r"\{% set anchors = \[([0-9]{1,4}), ([0-9]{1,4}), ([0-9]{1,4}), ([0-9]{1,4})\] %\}"
                       r"\{% set night = ([0-9]{1,5}) %\}\{% set day = ([0-9]{1,5}) %\}",kelvin)
        if not shape:
            return None
        c.update(anchors=[int(shape[i]) for i in range(1,5)],night_kelvin=int(shape[5]),
                 day_kelvin=int(shape[6]),time_basis="ha_local_clock")
        if not _valid_color(c,3) or clock_kelvin_template(c)!=kelvin:
            return None
    elif version==2:
        c["kelvin"]=kelvin
    else:
        return None
    return c if _valid_color(c,version) and color_condition(target,c)==step else None


CLOCK_ID = re.compile(r"input_datetime\.[a-z0-9_]{1,192}")


def _clock_pair(pair):
    return (isinstance(pair,dict) and set(pair)=={"after","before"}
            and all(isinstance(eid,str) and CLOCK_ID.fullmatch(eid) for eid in pair.values())
            and pair["after"] != pair["before"])


def _clock_guard(pair,key):
    """Fixed validity guard before native time. Never interpret equal edges as all day."""
    # The receipt binds native identity on reopen, not just current helper names.
    # HA evaluates the actual time condition; no browser clock or second schedule.
    a,b=pair["after"],pair["before"]
    return dict(condition="template", value_template=(
        "{# PilotSuite Uhrzeit " + key + " #}"
        "{% set a = '" + a + "' %}{% set b = '" + b + "' %}"
        "{% set clock = '^(?:[01][0-9]|2[0-3]):[0-5][0-9]:00$' %}"
        "{{ states(a) is match(clock) and states(b) is match(clock) and states(a) != states(b)"
        " and state_attr(a, 'has_time') is true and state_attr(b, 'has_time') is true"
        " and state_attr(a, 'has_date') is false and state_attr(b, 'has_date') is false"
        " and not state_attr(a, 'restored') and not state_attr(b, 'restored')"
        " and not state_attr(a, 'assumed_state') and not state_attr(b, 'assumed_state') }}"))


def clock_binding(raw, pair, prior=None):
    """Owner inventory only: two existing time-only helpers. No ToD occurrence or derived hour."""
    from ha_time_policy import time_sources
    sources = time_sources(raw)
    ids, values, evidence = [], {}, []
    if not _clock_pair(pair):
        raise Problem("invalid_request")
    for direction in ("after","before"):
        eid = pair[direction]
        matches = [s for s in sources if s["entity_id"] == eid and s["kind"] == "clock"]
        if len(matches) != 1:
            raise Problem("selection_expired")
        src = matches[0]
        if (not src["value"] or not src["value"].endswith(":00")
                or prior is not None and (src["member_id"],src["revision"]) not in prior):
            raise Problem("selection_expired")
        entries = [e for e in raw["entities"] if e["entity_id"]==eid]
        if (len(entries)!=1 or
                [s.get("state") for s in raw["states"] if s["entity_id"]==eid] != [src["value"]]):
            raise Problem("selection_expired")
        row=entries[0]
        uid=row.get("unique_id")
        if (not isinstance(uid,str) or not uid.strip() or row.get("device_id") is not None
                or sum(e.get("id")==row["id"] for e in raw["entities"])!=1
                or sum(e.get("platform")=="input_datetime" and e.get("unique_id")==uid
                       for e in raw["entities"])!=1):
            raise Problem("selection_expired")
        ids.append([eid,src["member_id"],uid,row.get("config_entry_id")])
        values[direction] = src["value"][:5]
        evidence.append(src["revision"])
    if values["after"] == values["before"]:
        raise Problem("selection_expired")
    return signature(ids), values, evidence


def _valid_options(options, when, action):
    if "time_helpers" in options:
        if (when!="entered" or action!="light.turn_on" or not _clock_pair(options["time_helpers"])
                or set(options)-{"time_helpers","clock_key"}):
            return False
    version=options.get("recipe_version")
    if "recipe_version" in options or "color_temperature" in options:
        if (type(version) is not int or version not in (2,3) or not _valid_color(options.get("color_temperature"),version)
                or when!="entered" or action!="light.turn_on" or "music_script" in options):
            return False
    if "time_window" in options:
        window = options["time_window"]
        if (not isinstance(window, dict) or set(window) != {"after", "before"}
                or window["after"] == window["before"]
                or not all(isinstance(t, str) and re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", t)
                           for t in window.values())):
            return False
    if "music_script" in options:
        eid = options["music_script"]
        if (when != "entered" or action != "light.turn_on"
                or not isinstance(eid, str) or not re.fullmatch(r"script\.[a-z0-9_]{1,192}", eid)):
            return False
    return True


def _steps(anchor, when, target, action, minutes, lux, below, helpers, options):
    trigger = {"trigger":"state","entity_id":anchor,
               "from":"off" if when=="entered" else "on","to":"on" if when=="entered" else "off"}
    if "duration" in helpers:
        trigger["for"] = {"minutes": _helper_template("duration", helpers["duration"])}
    elif minutes:
        trigger["for"] = {"minutes":minutes}
    conditions = [] if not lux else [{"condition":"numeric_state","entity_id":lux,
                                     "below":helpers.get("threshold", below)}]
    command = {"action":action,"target":{"entity_id":target}}
    if "brightness" in helpers:
        command["data"] = {"brightness_pct": _helper_template("brightness", helpers["brightness"])}
    if "time_helpers" in options:
        pair = options["time_helpers"]
        conditions.extend([_clock_guard(pair,options["clock_key"]),dict(condition="time",**pair)])
    if "time_window" in options:
        # HA evaluates local [after, before) when the trigger fires, including overnight.
        window = options["time_window"]
        conditions.append({"condition":"time", "after":window["after"]+":00", "before":window["before"]+":00"})
    if options.get("recipe_version") in (2,3):
        c=options["color_temperature"]
        conditions.append(color_condition(target,c))
        command.setdefault("data",{})["color_temp_kelvin"]=(c["kelvin"] if options["recipe_version"]==2
                                                             else clock_kelvin_template(c))
    if "music_script" in options:
        script = {"action":"script.turn_on","target":{"entity_id":options["music_script"]}}
        command = {"parallel":[{"sequence":[command]}, {"sequence":[script]}]}
    return {"triggers":[trigger],"conditions":conditions,"actions":[command]}


def _declaration(config, local):
    """Recognize the full receipt-backed declaration, never evaluate a template."""
    if (not isinstance(config, dict) or set(config) != {"id","alias","description","mode","triggers","conditions","actions"}
            or config["mode"] != "single" or not isinstance(config["id"], str) or not ID.fullmatch(config["id"])
            or not isinstance(config["alias"], str) or not config["alias"].startswith("PilotSuite · ")
            or not isinstance(config["description"], str)
            or not config["description"].startswith("PilotSuite · Bestätigte Zonenregel · ")):
        return None
    try:
        trigger, = config["triggers"]
        command, = config["actions"]
        options = {}
        if "parallel" in command:
            light, music = command["parallel"]
            command, = light["sequence"]
            script, = music["sequence"]
            options["music_script"] = script["target"]["entity_id"]
        conditions = config["conditions"]
        version = color_version(config["description"])
        if version in (2,3):
            kelvin=command.get("data",{}).get("color_temp_kelvin")
            c=_color_from_condition(conditions[-1],command["target"]["entity_id"],kelvin,version)
            if c is None or c["manual_guard"] not in local:
                return None
            options.update(recipe_version=version,color_temperature=c)
            conditions=conditions[:-1]
        elif "color_temp_kelvin" in command.get("data",{}):
            return None
        if conditions and conditions[-1].get("condition") == "time":
            window={k:conditions[-1][k] for k in ("after","before")}
            if _clock_pair(window):
                match=re.match(r"^\{# PilotSuite Uhrzeit ([a-f0-9]{64}) #\}",conditions[-2]["value_template"])
                if not match:
                    return None
                options.update(time_helpers=window,clock_key=match[1])
                conditions=conditions[:-2]
            else:
                options["time_window"]={k:value[:5] for k,value in window.items()}
                conditions=conditions[:-1]
        anchor, target, action = trigger["entity_id"], command["target"]["entity_id"], command["action"]
        when = "entered" if trigger["to"] == "on" else "left"
        minutes = trigger.get("for", {}).get("minutes", 0)
        condition = conditions[0] if conditions else {}
        lux, below = condition.get("entity_id"), condition.get("below")
        brightness = command.get("data", {}).get("brightness_pct")
        if (not _valid_options(options, when, action)
                or ("music_script" in options and options["music_script"] not in local)
                or not anchor.startswith("binary_sensor.") or not target.startswith(TARGETS[action]+".")
                or (lux is not None and not lux.startswith("sensor."))
                or (brightness is not None and action != "light.turn_on")):
            return None
    except (AttributeError, IndexError, KeyError, TypeError, ValueError):
        return None
    helpers = {}
    if isinstance(below, str):
        helpers["threshold"] = below
    elif lux is not None and (type(below) is not int or not 1 <= below <= 200000):
        return None
    if not isinstance(minutes, str) and (type(minutes) is not int or not 0 <= minutes <= 1440):
        return None
    for role, value in (("duration", minutes), ("brightness", brightness)):
        if isinstance(value, str):
            # Candidate only. Require byte-for-byte template equality below.
            helpers[role] = value.partition("'")[2].partition("'")[0]
    if (any(not NUMBER_ID.fullmatch(eid) for eid in helpers.values())
            or len(set(helpers.values())) != len(helpers)
            or not {anchor, target, *helpers.values()}.issubset(local) or (lux and lux not in local)):
        return None
    expected = _steps(anchor, when, target, action, minutes, lux, below, helpers, options)
    return (helpers, options) if all(config[k] == v for k, v in expected.items()) else None


def helper_links(config, local):
    parts = _declaration(config, local)
    return parts[0] if parts else {}


def rule_options(config, local):
    """Only for a separately verified managed rule. None means unrecognized."""
    parts = _declaration(config, local)
    return parts[1] if parts else None


def signature(data):
    return sha256(json.dumps(data, sort_keys=True, allow_nan=False).encode()).hexdigest()



def _literal_independence(config, raw, *, indexed=None):
    """Narrow proof of literal direct endpoints; unknown is NOT disjoint.

    Never expand templates, device/area/service aliases, scenes, scripts,
    aggregates, event selectors or arbitrary data. No claim of physical
    isolation or conflict-freedom; used only for top-level title equivalence.
    """
    if not isinstance(config,dict) or not config.keys()<={"id","alias","description","mode","max","max_exceeded",
                                    "trigger","triggers","condition","conditions","action","actions"}:
        return None
    if any(k in config and plural in config for k,plural in (("trigger","triggers"),("condition","conditions"),("action","actions"))):
        return None
    if "alias" in config and (not isinstance(config["alias"],str) or not config["alias"].strip()
            or len(config["alias"])>255 or not config["alias"].isprintable()):
        return None
    registered,states=indexed if indexed is not None else (
        {r["entity_id"]:r for r in raw["entities"]},{r["entity_id"]:r for r in raw["states"]})
    refs=set()
    opaque={"group","min_max","template","statistics","filter","integration","derivative","utility_meter","average",
            "trend","threshold","switch_as_x","universal","proxy","script","automation"}
    def endpoints(value,domains=None):
        seq=value if isinstance(value,list) else [value]
        if not 1<=len(seq)<=64 or not all(isinstance(e,str) for e in seq) or len(set(seq))!=len(seq):
            return False
        for eid in seq:
            row=registered.get(eid,{})
            attrs=states.get(eid,{}).get("attributes")
            dom=eid.partition(".")[0]
            if (not re.fullmatch(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}",eid)
                or domains is not None and dom not in domains
                or dom not in ("light","switch","input_boolean","sensor","binary_sensor","input_number","input_datetime")
                or not isinstance(row.get("platform"),str) or not row["platform"] or row["platform"] in opaque
                or not isinstance(row.get("id"),str) or not re.fullmatch(r"[a-f0-9]{32}",row["id"])
                or not isinstance(row.get("unique_id"),str) or not row["unique_id"]
                or row.get("disabled_by",True) is not None or row.get("hidden_by",True) is not None
                or not isinstance(attrs,dict) or attrs.get("is_hue_group",False) is not False
                or any(k in attrs for k in ("entity_id","group_entities"))):
                return False
            refs.add(("entity",eid))
            if row.get("device_id"):refs.add(("device",row["device_id"]))
        return True
    def simple_time(value):
        return isinstance(value,str) and re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9](?::[0-5][0-9])?",value) is not None
    def clauses(k,plural):
        v=config.get(plural,config.get(k,[]));return v if isinstance(v,list) else None
    def literal(v):
        return isinstance(v,str) and v in ("on","off","open","closed","home","not_home")
    triggers,conditions,actions=[clauses(k,plural) for k,plural in (("trigger","triggers"),("condition","conditions"),("action","actions"))]
    if any(x is None or len(x)>64 for x in (triggers,conditions,actions)) or not triggers or not actions:return None
    for v in triggers+conditions:
        if not isinstance(v,dict):return None
        is_trigger=v in triggers
        selector=("trigger" if "trigger" in v else "platform") if is_trigger else "condition"
        kind=v.get(selector)
        meta={selector,"alias","enabled","id"}
        if kind=="state":
            allowed={"entity_id","from","to"} if is_trigger else {"entity_id","state"}
            if not v.keys()<=meta|allowed or not endpoints(v.get("entity_id")):return None
            if not all(literal(v[x]) for x in ("from","to","state") if x in v):return None
        elif kind=="numeric_state":
            if not v.keys()<=meta|{"entity_id","above","below"} or not endpoints(v.get("entity_id")):return None
            if not all(type(v[x]) in (int,float) or endpoints(v[x]) for x in ("above","below") if x in v):return None
        elif kind=="time":
            allowed={"at"} if is_trigger else {"after","before"}
            if not v.keys()<=meta|allowed or not all(simple_time(v[x]) for x in allowed if x in v):return None
        else:return None
    for v in actions:
        if not isinstance(v,dict) or not v.keys()<={"action","service","target","alias","enabled","data"}:
            return None
        if ("action" in v)==("service" in v):return None
        service=v.get("action",v.get("service"))
        if service not in ("light.turn_on","light.turn_off","switch.turn_on","switch.turn_off","input_boolean.turn_on","input_boolean.turn_off"):return None
        target=v.get("target")
        if not isinstance(target,dict) or target.keys()!={"entity_id"} or not endpoints(target["entity_id"],{service.partition(".")[0]}):
            return None
        data=v.get("data",{})
        if not isinstance(data,dict) or not data.keys()<={"brightness","brightness_pct","color_temp_kelvin","transition"} or any(type(n) not in (int,float) for n in data.values()):
            return None
    return refs


def _automation_revision_review(raw, link, *, focus=None, protected=(), reviewed_configs=None):
    """Bounded owner-only comparison of all loaded native automations.

    Adjacent/untagged rules may write the same target. A matching registry
    ID and activation state is not a definition revision. Keep exact config
    hashes private, including unchanged/disabled rules; fail closed if a
    potentially loaded definition cannot be read. A disabled registry-only
    entry is still part of the census, so reactivation invalidates the ticket.
    This is not a conflict solver or a native compare-and-swap operation.
    """
    registered={r["entity_id"]:r for r in raw["entities"] if r["entity_id"].startswith("automation.")}
    states={r["entity_id"]:r for r in raw["states"] if r["entity_id"].startswith("automation.")}
    ids=sorted(registered.keys()|states.keys())
    if len(ids)>256:
        raise Problem("rule_unavailable")
    load=[]
    result=[]
    for eid in ids:
        row=registered.get(eid,{})
        state=states.get(eid,{})
        if eid not in states and row.get("disabled_by") is None:
            raise Problem("rule_unavailable")
        if eid in states:
            if state.get("state") not in ("on","off") or any(
                    (state.get("attributes") or {}).get(flag,False) is not False
                    for flag in ("assumed_state","restored")):
                raise Problem("rule_unavailable")
            load.append(eid)
        result.append([eid, {key:row.get(key) for key in
            ("id","platform","unique_id","labels","area_id","device_id","disabled_by","hidden_by")},
            state.get("state"),(state.get("attributes") or {}).get("id")])
    deadline=monotonic()+18
    revisions={}
    definitions={}
    for i in range(0,len(load),16):
        batch=load[i:i+16]
        configs=link.automation_revision_configs(batch,deadline)
        if set(configs)!=set(batch) or monotonic()>=deadline:
            raise Problem("rule_unavailable")
        for eid,value in configs.items():
            config=value.get("config") if isinstance(value,dict) else None
            if not isinstance(config,dict):
                raise Problem("rule_unavailable")
            definitions[eid]=config
            revisions[eid]=signature(config)
    if focus is not None:
        # A foreign template/script/area selector might consume titles or
        # connect nominally disjoint objects. With any unknown dependency,
        # retain every exact native revision. The selected rule is always
        # protected and is never compared as a metadata-only change.
        indexed=({r["entity_id"]:r for r in raw["entities"]},{r["entity_id"]:r for r in raw["states"]})
        direct={eid:_literal_independence(cfg,raw,indexed=indexed) for eid,cfg in definitions.items()}
        if all(refs is not None for refs in direct.values()):
            entities=indexed[0]
            devices={r["id"]:r for r in raw["devices"]}
            areas={r["area_id"]:r for r in raw["areas"]}
            def endpoint_proof(refs):
                proof=[]
                for domain,eid in sorted(refs):
                    if domain=="entity":
                        r=entities[eid]
                        dev=devices.get(r.get("device_id"),{})
                        area=areas.get(r.get("area_id") or dev.get("area_id"),{})
                        proof.append([eid,{k:r.get(k) for k in ("id","platform","unique_id","config_entry_id",
                                "device_id","area_id","labels","hidden_by","disabled_by")},
                                {k:dev.get(k) for k in ("id","area_id","labels","hidden_by","disabled_by")},
                                {k:area.get(k) for k in ("area_id","labels")}])
                    else:
                        r=devices.get(eid,{})
                        proof.append([domain,eid,{k:r.get(k) for k in ("id","area_id","labels","hidden_by","disabled_by")}])
                return proof
            own_identity=endpoint_proof(focus)
            for eid,refs in direct.items():
                if eid not in protected and not (refs & focus):
                    cfg=definitions[eid]
                    # Only the native top-level human title. Functional
                    # definition, description/receipt, registry/enable state,
                    # every other field and any subsequently shared endpoint
                    # still change proof. No alternate ticket or CAS claim.
                    revisions[eid]=signature(["literal-disjoint-title-v1",
                        {k:v for k,v in cfg.items() if k!="alias"},own_identity,endpoint_proof(refs)])
    if reviewed_configs is not None:
        # Private for this review only. No second config fetch or browser payload.
        reviewed_configs.update(definitions)
    return [[*row,revisions.get(row[0])] for row in result]


def config_request(key, uid, config=None):
    if not ID.fullmatch(uid):
        raise Problem("invalid_request")
    return _config_exchange(key, uid, config, 12)


# Extended review only. Normal reads use 2 s, or 4 s once for a strong unassigned match.
BLUEPRINT_REVIEW_TIMEOUT = 5


def blueprint_source(key, uid, timeout):
    """Read the stored input block only. Never edit a pre-existing automation."""
    if not isinstance(uid, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", uid):
        raise Problem("invalid_request")
    data = _config_exchange(key, uid, None, min(BLUEPRINT_REVIEW_TIMEOUT, timeout))
    if data and data.get("id") == uid and isinstance(data.get("use_blueprint"), dict):
        return {"id": uid, "use_blueprint": data["use_blueprint"]}
    return None


def _config_exchange(key, uid, config, timeout):
    if config is not None and not ID.fullmatch(uid):
        raise Problem("invalid_request")
    conn = HTTPConnection("supervisor", timeout=timeout)
    path = "/core/api/config/automation/config/" + uid
    headers = {"Authorization":"Bearer " + key, "Content-Type":"application/json"}
    try:
        conn.request("GET" if config is None else "POST", path,
                     None if config is None else json.dumps(config), headers)
        response = conn.getresponse()
        data = json.loads(response.read(65537))
        if config is None and response.status == 404 and data.get("message") == "Resource not found":
            return None
        if response.status != 200 or not isinstance(data, dict):
            raise Problem("rule_unavailable")
        if config is not None and data.get("result") != "ok":
            raise Problem("rule_unavailable")
        return data
    finally:
        conn.close()


def scene_config_request(key, uid):
    """Read only a native editable scene using HA's own configuration API."""
    if not isinstance(uid,str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}",uid):
        raise Problem("rule_unavailable")
    conn = HTTPConnection("supervisor", timeout=5)
    try:
        conn.request("GET", "/core/api/config/scene/config/"+uid,
                     headers={"Authorization":"Bearer "+key})
        response = conn.getresponse()
        body = response.read(65537)
        if response.status != 200 or len(body) > 65536:
            return None
        data = json.loads(body)
        return data if isinstance(data,dict) else None
    except (OSError,ValueError,HTTPException):
        return None
    finally:
        conn.close()


def _scoped_target_review(key, raw, local, members, layout, zone, tag, target, action):
    """Bind the directly declared target and exact expanded group roster.

    Only used in a zone-rule draft. Ordinary manual service calls and unrelated
    device edits do not use it. It is not a loaded-scene API or a runtime effect
    proof; unknown vendor scenes remain available in the original UI. Never
    substitute a group leaf, another scene or a label selector in the command.
    """
    entity = {r["entity_id"]:r for r in raw["entities"]}
    states = {s["entity_id"]:s for s in raw["states"]}
    row = entity.get(target,{})
    report = states.get(target,{})
    attrs = report.get("attributes") or {}
    scene = action == "scene.turn_on"
    # A vendor roster cannot become a single leaf just because it does
    # not use HA's standard entity_id attribute. Keep this classification
    # aligned with the inventory and the effect evidence on reconnect.
    def group_candidate(platform, a):
        return (platform == "group" or ha.has_light_members(a)
                or a.get("is_hue_group", False) is not False)
    group = action.startswith("light.") and group_candidate(row.get("platform"), attrs)
    if not scene and not group:
        return None, None
    scope = (zone,tag)
    def require(ok):
        if not ok:
            raise Problem("scene_target_review_required")
    def admitted(eid):
        obj = entity.get(eid,{})
        k = (*scope,"registry:"+str(obj.get("id")),eid)
        require(eid in local and k in members and members[k] == layout.members.get(k)
                and members[k] is not None)
        narrow = local[eid]
        # A foreign or shared member must be inspected at the original scene;
        # never silently resolve it in a supposedly single-zone rule.
        require(narrow.get("labels") == [tag])
        return obj
    def reading(eid):
        st = states.get(eid,{})
        a = st.get("attributes")
        require(isinstance(a,dict)
                and st.get("state") not in (None,"","unknown","unavailable")
                and all(a.get(f,False) is False for f in ("restored","assumed_state")))
        return a
    def listed(a):
        names = a.get("entity_id")
        # A second, conflicting roster is not authority to qualify either.
        require(a.get("group_entities", names) == names and a.get("is_hue_group", False) is False)
        require(isinstance(names,list) and 0<len(names)<=128
                and all(isinstance(e,str) for e in names)
                and len(set(names)) == len(names))
        return sorted(names)
    registry_keys=("id","entity_id","platform","unique_id","device_id","area_id","labels","hidden_by","disabled_by")
    stamp = {}
    leaves, active = set(),set()
    def visit(eid):
        require(eid not in active)
        if eid in stamp:
            return
        require(len(stamp)<256 and len(active)<12)
        obj = admitted(eid)
        a = reading(eid)
        require(not eid.startswith(("group.","scene.","script.","automation.")))
        scope_kind = obj.get("platform")
        if group_candidate(scope_kind, a):
            # Only the existing typed light-group pattern is qualified. A
            # vendor fixture with nested endpoints may have opaque effects.
            require(scope_kind == "group" and eid.startswith("light."))
            children = listed(a)
            require(all(e.startswith("light.") for e in children))
        else:
            children = []
        stamp[eid] = [{k:obj.get(k) for k in registry_keys},children]
        if not children:
            leaves.add(eid)
            return
        active.add(eid)
        for child in children:
            visit(child)
        active.remove(eid)

    saved = None
    if scene:
        row=admitted(target)
        attrs=reading(target)
        uid=attrs.get("id")
        require(row.get("platform")=="homeassistant" and isinstance(uid,str)
                and uid==row.get("unique_id")
                and sum(r.get("platform")=="homeassistant" and r.get("unique_id")==uid
                        for r in entity.values() if r["entity_id"].startswith("scene."))==1)
        roots=listed(attrs)
        config=scene_config_request(key,uid)
        require(isinstance(config,dict) and config.get("id")==uid
                and isinstance(config.get("entities"),dict)
                and sorted(config["entities"])==roots)
        # Store only a private digest. No selected scene changes its contents.
        saved=signature(config)
        stamp[target]=[{k:row.get(k) for k in registry_keys},roots]
        for eid in roots:
            visit(eid)
    else:
        roots=[target]
        visit(target)
    # Bind direct labels on involved rows together with parent scopes. A label
    # rename by name alone does not affect target membership. Include changes
    # of other recipients of these labels, not unrelated zone labels.
    devices = {r["id"]:r for r in raw["devices"]}
    areas = {r["area_id"]:r for r in raw["areas"]}
    labelset = {tag}
    relevant = []
    def tags(r):
        labels=r.get("labels")
        return set(labels) if isinstance(labels,list) and all(isinstance(v,str) for v in labels) else set()
    for eid in stamp:
        obj=entity[eid]
        device=devices.get(obj.get("device_id"),{})
        area=areas.get(obj.get("area_id") or device.get("area_id"),{})
        labelset.update(tags(obj)|tags(device)|tags(area))
        relevant.append([eid,device.get("id"),area.get("area_id"),sorted(tags(device)),sorted(tags(area))])
    # Include effective parent labels separately, not as direct entity labels.
    # This is deliberately an upper bound on recipients of related labels, not
    # an attempt to calculate HA's service/domain-specific final dispatch.
    label_members=[]
    for eid,obj in entity.items():
        device=devices.get(obj.get("device_id"),{})
        area=areas.get(obj.get("area_id") or device.get("area_id"),{})
        matched=[sorted(tags(r)&labelset) for r in (obj,device,area)]
        if any(matched):
            label_members.append([eid,obj.get("id"),device.get("id"),area.get("area_id"),matched])
    proof=signature([saved,stamp,sorted(relevant),sorted(label_members)])
    # Known local identities only. 'members' are not a guarantee of effects or
    # every listener; the native configuration is still the automation owner.
    return proof,{"kind":"scene" if scene else "group","members":sorted(leaves),"effects_complete":False}


class Rules:
    def __init__(self, directory, *, group_summaries=None):
        self.directory = directory
        self._group_summaries = group_summaries
        self.pending = {}
        self.lock = Lock()

    def managed(self, config):
        uid = config.get("id")
        if not isinstance(uid,str) or not ID.fullmatch(uid):
            return False
        try:
            return (self.directory / uid).read_text() == signature(config)
        except (OSError,ValueError):
            return False

    def _presence_group(self, raw, rows, marker, zone, tag, eid, group):
        # Reuse the same admission and coverage check as the zone view. Keep the
        # exact roster and identities private to this preview/confirmation pair.
        if (self._group_summaries is None or group.get("platform") != "group"
                or not isinstance(group.get("id"), str)):
            raise Problem("selection_expired")
        matches = [s for s in self._group_summaries(raw, rows, marker)
                   if (s["zone_id"], s["label_id"], s["member_id"], s["kind"])
                   == (zone, tag, "registry:"+group["id"], "presence")]
        if len(matches) != 1 or matches[0]["reported"] != matches[0]["total"]:
            raise Problem("selection_expired")
        state = next(s for s in raw["states"] if s["entity_id"] == eid)
        if state.get("state") not in ("on", "off"):
            raise Problem("selection_expired")
        registry = {r["entity_id"]: r for r in raw["entities"]}
        return {key: registry[key] for key in [eid, *sorted(state["attributes"]["entity_id"])]}

    def prepare(self, app, user, link, fields):
        edit = fields.get("edit")
        if "edit" in fields and (not isinstance(edit,dict) or set(edit)!={"entity_id","revision"}
            or not isinstance(edit["entity_id"],str) or not edit["entity_id"].startswith("automation.")
            or not isinstance(edit["revision"],str) or not re.fullmatch("[a-f0-9]{64}",edit["revision"])):
            raise Problem("invalid_request")
        required = {"ref","zone_id","label_id","when","target","action","minutes","lux","below"}
        presence = fields.get("presence_source")
        if (set(fields)-{"edit","helpers","time_window","time_helpers","freeze_time_helpers","music_script","presence_source","recipe_version","color_temperature"} != required
                or ("presence_source" in fields and (not isinstance(presence, str)
                    or not re.fullmatch(r"binary_sensor\.[a-z0-9_]{1,192}", presence)))):
            raise Problem("invalid_request")
        layout = app.layouts.get(user)
        zone,tag = fields["zone_id"],fields["label_id"]
        if (not layout or fields["ref"]!=layout.ref or layout.until<=monotonic()
                or not isinstance(zone,str) or not isinstance(tag,str) or (zone,tag) not in layout.allowed):
            raise Problem("selection_expired")
        when,target,action,minutes,lux,below = (fields[k] for k in ("when","target","action","minutes","lux","below"))
        if (when not in ("entered","left") or type(minutes) is not int or not 0<=minutes<=1440
                or not isinstance(action,str) or action not in TARGETS or not isinstance(target,str)
                or not target.startswith(TARGETS[action]+".") or (lux is None)!=(below is None)
                or (lux is not None and (not isinstance(lux,str) or not lux.startswith("sensor.")
                    or type(below) is not int or not 1<=below<=200000))):
            raise Problem("invalid_request")
        options = {k: fields[k] for k in ("time_window","time_helpers", "music_script","recipe_version","color_temperature") if k in fields}
        if not _valid_options(options, when, action):
            raise Problem("invalid_request")
        freeze = fields.get("freeze_time_helpers")
        if "freeze_time_helpers" in fields and (not edit or not _clock_pair(freeze)
                or when!="entered" or action!="light.turn_on" or set(options)!={"time_window"}):
            raise Problem("invalid_request")
        music = options.get("music_script")
        # A standalone script is no less mutable than the parallel branch.
        # _valid_options excludes two scripts in one recipe.
        script = target if action == "script.turn_on" else music
        color = options.get("color_temperature")
        manual = color["manual_guard"] if color else None
        if color and not COLOR_ID.fullmatch(target):
            raise Problem("invalid_request")
        helpers = fields.get("helpers", {})
        if ("helpers" in fields and (not isinstance(helpers, dict) or not helpers or not helpers.keys() <= HELPERS.keys()
                or any(not isinstance(eid, str) or not NUMBER_ID.fullmatch(eid) for eid in helpers.values())
                or len(set(helpers.values())) != len(helpers)
                or ("threshold" in helpers and not lux) or ("brightness" in helpers and action != "light.turn_on"))):
            raise Problem("invalid_request")
        raw = ha.read_view(lambda _,kind,**args:link.ask(kind,**args),None)
        rows = ha.narrow(raw,app.marker)
        if (zone,tag) not in valid_anchors(rows,app.marker):
            raise Problem("selection_expired")
        members = candidates(rows,app.marker)
        local = {r["entity_id"]:r for r in rows["entities"] if tag in r["labels"]}
        states = {s["entity_id"]:s for s in rows["states"]}
        anchor, = [e for e,r in local.items() if app.marker in r["labels"] and "ha-zone-"+r["id"]==zone]
        group = (self._presence_group(raw, rows, app.marker, zone, tag, presence, local.get(presence, {}))
                 if presence else {})
        trigger_entity = presence or anchor
        identities = []
        pair=options.get("time_helpers")
        if pair:
            clock_key,time_values,evidence=clock_binding(raw,pair,getattr(layout,"time_sources",()))
            options["clock_key"]=clock_key
            identities.append(["time_helpers",clock_key,evidence])
        helper_values = {}
        helper_roles = {eid: role for role, eid in helpers.items()}
        for eid in [anchor,target,*group]+([lux] if lux else [])+sorted(helper_roles)+([music] if music else [])+([manual] if manual else []):
            row = local.get(eid)
            if not row or not isinstance(row.get("id"),str):
                raise Problem("selection_expired")
            k = (zone, tag, "registry:"+row["id"], eid)
            if eid!=anchor and (k not in members or members[k]!=layout.members.get(k)):
                raise Problem("selection_expired")
            attrs = states[eid].get("attributes") or {}
            if any(attrs.get(k,False) is not False for k in ("assumed_state","restored")):
                raise Problem("selection_expired")
            if eid==lux and ((attrs.get("device_class") or row.get("device_class") or row.get("original_device_class"))!="illuminance"
                             or attrs.get("unit_of_measurement")!="lx"):
                raise Problem("selection_expired")
            if eid == lux and "threshold" in helpers:
                _, value = reading({"s": states[eid].get("state"), "a": attrs}, "lx")
                if value is None or value < 0:
                    raise Problem("selection_expired")
            if eid in group:
                role = attrs.get("device_class") or row.get("device_class") or row.get("original_device_class")
                identities.append([eid, group[eid]["unique_id"], group[eid].get("config_entry_id"), role])
            if eid == script:
                source = next(r for r in raw["entities"] if r["entity_id"] == eid)
                unique = source.get("unique_id")
                if (row.get("platform") != "script" or tag not in source["labels"]
                        or states[eid].get("state") not in ("on", "off")
                        or not isinstance(unique, str) or not unique or unique != unique.strip()
                        or any(r["entity_id"] != eid and r["entity_id"].startswith("script.")
                               and r.get("unique_id") == unique for r in raw["entities"])):
                    raise Problem("selection_expired")
                identities.append([eid, unique, source.get("config_entry_id"),
                                   states[eid]["state"], states[eid].get("last_updated")])
            if eid in helper_roles:
                role = helper_roles[eid]
                unit, low, high = HELPERS[role]
                state = states[eid].get("state")
                if (row.get("platform") != "input_number" or attrs.get("unit_of_measurement") != unit
                        or not isinstance(state, str) or not re.fullmatch(r"[0-9]{1,6}(?:\.0+)?", state)):
                    raise Problem("selection_expired")
                number = int(state.partition(".")[0])
                if (not low <= number <= high or (role == "duration" and number != minutes)
                        or (role == "threshold" and number != below)):
                    raise Problem("selection_expired")
                helper_values[role] = number
                # Dynamic declarations do not contain the reviewed value. Bind
                # the current registry and report revision to this one preview.
                raw_row = next(r for r in raw["entities"] if r["entity_id"] == eid)
                unique = raw_row.get("unique_id")
                if unique is not None and (not isinstance(unique, str) or not unique.strip()
                        or any(r["entity_id"] != eid and r["entity_id"].startswith("input_number.")
                               and r.get("platform") == "input_number" and r.get("unique_id") == unique
                               for r in raw["entities"])):
                    raise Problem("selection_expired")
                identities.append([role, eid, unique, unit, state, states[eid].get("last_updated")])
            identities.append([eid,row["id"],row.get("device_id"),row.get("platform"),sorted(row["labels"])])
        if color:
            native={r["entity_id"]:r for r in raw["entities"]}
            lamp_row,guard_row=native[target],native[manual]
            lamp_state,guard_state=states[target],states[manual]
            lamp_report=next(s for s in rows["states"] if s["entity_id"]==target)
            info=lamp_report.get("attributes",{}).get("color_info")
            # Same exact, local, native leaf as the current colour projection;
            # additionally require a genuine device and direct one-zone label
            # and bind both raw native registry identities to this preview.
            for eid,r in ((target,lamp_row),(manual,guard_row)):
                identity=ha._color_identity(r)
                if (r.get("labels") is None or tag not in r["labels"] or local[eid]["labels"]!=[tag]
                        or identity is None or sum(ha._color_identity(x)==identity for x in raw["entities"])!=1):
                    raise Problem("selection_expired")
                identities.append([eid,*identity,r.get("config_entry_id")])
            if (not lamp_row.get("device_id") or not any(d["id"]==lamp_row["device_id"] for d in raw["devices"])
                    or lamp_row.get("platform") in ("group","template")
                    or not info or "color_temp" not in info.get("modes",[]) or info.get("effect_active") is not False
                    or info.get("kelvin")!=[color["min_kelvin"],color["max_kelvin"]]
                    or lamp_state.get("attributes",{}).get("effect") not in (None,"off")
                    or guard_row.get("platform")!="input_boolean" or guard_row.get("device_id") is not None
                    or guard_state.get("state")!="off"):
                raise Problem("selection_expired")
            # Changed state/limits or hand-over during a pending preview must
            # not be silently accepted; the native run guard acts independently.
            identities.append(["kelvin",info,lamp_state["state"],lamp_state.get("last_updated"),
                               guard_state.get("last_updated")])
        domain,service = action.split(".")
        services = link.ask("get_services")
        if (not isinstance(services.get(domain,{}).get(service),dict)
                or (music and not isinstance(services.get("script",{}).get("turn_on"),dict))):
            raise Problem("unlisted")
        if color:
            params=services[domain][service].get("fields")
            if not isinstance(params,dict) or not isinstance(params.get("color_temp_kelvin"),dict):
                raise Problem("unlisted")
        if script:
            # The stock script/config response has no revision. Bind its exact
            # definition privately to this preview, never send its content to the UI.
            result = link.ask("script/config", entity_id=script)
            config = result.get("config") if isinstance(result, dict) else None
            if not isinstance(config, dict) or not isinstance(config.get("sequence"), (dict, list)):
                raise Problem("selection_expired")
            identities.append([script, signature(config)])
        uid = "pilotsuite_v1_"+signature([zone,tag,when,target])[:40]
        editing = None
        if edit:
            editing = edit["entity_id"]
            row = local.get(editing)
            matches = [s for s in raw["states"] if s["entity_id"].startswith("automation.")
                       and (s.get("attributes") or {}).get("id")==uid]
            registry = [r for r in raw["entities"] if r["entity_id"]==editing]
            if (not row or row.get("platform")!="automation" or row.get("labels")!=[tag]
                    or len(registry)!=1 or registry[0].get("labels")!=[tag]
                    or registry[0].get("unique_id")!=uid
                    or any(r["entity_id"]!=editing and r["entity_id"].startswith("automation.") and
                           r.get("unique_id")==uid for r in raw["entities"])
                    or len(matches)!=1 or matches[0]["entity_id"]!=editing or matches[0].get("state") not in ("on","off")
                    or any(matches[0]["attributes"].get(flag, False) is not False for flag in ("assumed_state","restored"))
                    or getattr(layout,"program_keys",{}).get(editing)!=(uid,edit["revision"])):
                raise Problem("selection_expired")
            k = (zone,tag,"registry:"+str(row.get("id")),editing)
            if k not in members or members[k]!=layout.members.get(k):
                raise Problem("selection_expired")
            old = config_request(app.key,uid)
            if (not isinstance(old,dict) or old.get("id")!=uid or not self.managed(old)
                    or signature(old)!=edit["revision"] or link.ask("automation/config",entity_id=editing).get("config")!=old):
                raise Problem("rule_receipt_mismatch")
            identities.append([editing,row["id"],edit["revision"]])
        elif (any(s["entity_id"].startswith("automation.") and (s.get("attributes") or {}).get("id")==uid
                for s in raw["states"])
                or any(r["entity_id"].startswith("automation.") and r.get("unique_id")==uid
                       for r in raw["entities"])
                or config_request(app.key,uid) is not None):
            raise Problem("rule_exists")
        name, = [(r.get("name") or tag) for r in rows["labels"] if r["label_id"]==tag]
        steps = _steps(trigger_entity, when, target, action, minutes, lux, below, helpers, options)
        trigger = steps["triggers"][0]
        label = "Präsenz beginnt" if when=="entered" else "Präsenz endet"
        cfg = {"alias":f"PilotSuite · {name[:60]} · {label} · {target[:70]}",
               "description":"PilotSuite · Bestätigte Zonenregel · "+tag+COLOR_SUFFIXES.get(options.get("recipe_version"),""), **steps, "mode":"single"}
        preview = {"helper_values": helper_values} if helpers else {}
        if pair:
            preview.update(time_helpers=pair,time_values=time_values)
        if color:
            preview.update(recipe_version=options["recipe_version"],color_temperature=color)
        legacy = sorted((eid,row["id"],states[eid].get("state")) for eid,row in local.items()
                        if eid.startswith("automation."))
        target_proof,target_review=_scoped_target_review(app.key,raw,local,members,layout,zone,tag,target,action)
        focus=_literal_independence(cfg,raw)
        # Compound scenes, derived sources and opaque helpers retain the full
        # census. This deliberately does not relax module-helper confirmations.
        rule_census=_automation_revision_review(raw,link,focus=focus,protected=(editing,) if editing else ())
        if target_review:
            preview["target_review"]=target_review
        if editing:
            # Keep HA id, trigger direction, source, zone and target fixed. A
            # renamed target, new scene or changed owner needs a new review.
            prev=old.get("triggers",[{}])[0]
            previous = old["actions"][0]
            if "parallel" in previous:
                if _declaration(old, local) is None:
                    raise Problem("selection_expired")
                previous = previous["parallel"][0]["sequence"][0]
            # A V2 recipe may never silently degrade to V1. Only a
            # complete V1 light declaration can migrate, under the same UID;
            # no existing media branch can disappear in the migration.
            old_options=rule_options(old,local)
            # Older clients must not silently erase the native clock pair.
            old_pair=old_options.get("time_helpers") if old_options else None
            if freeze and freeze!=old_pair:
                raise Problem("selection_expired")
            if old_pair:
                old_key,old_values,old_evidence=clock_binding(raw,old_pair,getattr(layout,"time_sources",()))
                if not (pair or freeze) or old_key!=old_options["clock_key"]:
                    raise Problem("selection_expired")
                identities.append(["old_time_helpers",old_key,old_evidence])
                if freeze:
                    # Only freeze the current pair at its two freshly verified values.
                    # Never let an old client, a different pair or an unrelated edit
                    # quietly turn a linked window into a fixed or all-day rule.
                    if options["time_window"]!=old_values:
                        raise Problem("selection_expired")
                    replacement=dict(old,conditions=[*old["conditions"][:-2],cfg["conditions"][-1]])
                    if replacement!=dict(cfg,id=uid,alias=old["alias"]):
                        raise Problem("invalid_request")
                    preview.update(freeze_time_helpers=old_pair,time_values=old_values)
            if pair and (old_options is None or old_options.get("music_script") or old_options.get("recipe_version")):
                raise Problem("selection_expired")
            old_description=old.get("description")
            old_version=color_version(old_description)
            if (color and (old_options is None or "music_script" in old_options or previous.get("action")!="light.turn_on")
                    or old_version in (2,3) and not color):
                raise Problem("selection_expired")
            # Explicit fixed/daylight transitions may revise the same UID;
            # never infer a downgrade from an omitted colour or a bad shape.
            prior_prefix="PilotSuite · Bestätigte Zonenregel · "+tag+COLOR_SUFFIXES.get(old_version,"")
            if (prev.get("entity_id")!=trigger_entity or prev.get("from")!=trigger["from"] or prev.get("to")!=trigger["to"]
                    or previous.get("target")!={"entity_id":target}
                    or old_description!=prior_prefix):
                raise Problem("selection_expired")
            cfg["alias"]=old["alias"]
            if dict(cfg,id=uid)==old:
                raise Problem("invalid_request")
            return (dict(rule_id=uid,definition=cfg,legacy_count=len(legacy),recreate=False,editing=editing,**preview),
                    signature([uid,cfg,identities,legacy,rule_census,target_proof,edit]))
        # A local receipt is evidence of a past save, never a current HA rule.
        # Only the very same definition can reuse it after HA removal.
        try:
            recorded = (self.directory / uid).read_bytes()
        except FileNotFoundError:
            recorded = None
        except OSError as exc:
            raise Problem("rule_receipt_mismatch") from exc
        recreate = recorded is not None
        if recreate and recorded != signature(dict(cfg,id=uid)).encode():
            raise Problem("rule_receipt_mismatch")
        draft = dict(rule_id=uid,definition=cfg,legacy_count=len(legacy),recreate=recreate,**preview)
        return draft, signature([uid,cfg,identities,legacy,rule_census,target_proof,recreate])

    @staticmethod
    def _verified_binding(app, user, link, fields, expected, labels):
        """Check identity and both HA definitions after editing or around labelling.

        Missing state may mean the initial reload is pending. Every other
        mismatch is terminal. Do not retry a write, adopt a different row or
        regard a matching registry label alone as a successful creation.
        """
        uid = expected["id"]
        raw = ha.read_view(lambda _, kind, **args: link.ask(kind, **args), None)
        rows = ha.narrow(raw, app.marker)
        found = [state for state in raw["states"] if state["entity_id"].startswith("automation.")
                 and (state.get("attributes") or {}).get("id") == uid]
        if not found:
            return None
        state, = found
        eid = state["entity_id"]
        row, = [entry for entry in raw["entities"] if entry["entity_id"] == eid or
                (entry["entity_id"].startswith("automation.") and entry.get("unique_id") == uid)]
        registry_id = row.get("id")
        layout = app.layouts.get(user)
        zone = (fields["zone_id"], fields["label_id"])
        if "time_helpers" in fields:
            pair=fields["time_helpers"]
            proof,_,_=clock_binding(raw,pair,getattr(layout,"time_sources",()))
            if expected["conditions"][-2:]!=[_clock_guard(pair,proof),dict(condition="time",**pair)]:
                raise Problem("rule_receipt_mismatch")
        if "freeze_time_helpers" in fields:
            _,values,_=clock_binding(raw,fields["freeze_time_helpers"],getattr(layout,"time_sources",()))
            fixed={k:value+":00" for k,value in values.items()}
            if values!=fields["time_window"] or expected["conditions"][-1]!=dict(condition="time",**fixed):
                raise Problem("rule_receipt_mismatch")
        if (row["entity_id"] != eid or row.get("platform") != "automation"
                or not isinstance(registry_id, str) or not re.fullmatch("[a-f0-9]{32}", registry_id)
                or row.get("unique_id") != uid or row.get("labels") != labels
                or row.get("disabled_by", True) is not None or row.get("hidden_by", True) is not None
                or state.get("state") not in ("on", "off")
                or any(state["attributes"].get(flag, False) is not False for flag in ("restored", "assumed_state"))
                or not layout or layout.ref != fields["ref"] or layout.until <= monotonic()
                or zone not in layout.allowed or zone not in valid_anchors(rows, app.marker)
                or signature(link.ask("automation/config", entity_id=eid).get("config")) != signature(expected)
                or signature(config_request(app.key, uid)) != signature(expected)):
            raise Problem("rule_receipt_mismatch")
        link.human(user, owner=True)
        return eid, registry_id

    def handle(self,app,user,scope,link,path,data):
        with self.lock:
            previous = self.pending.pop(user,None)
            link.human(user,owner=True)
            if path=="/rule-preview":
                draft,proof = self.prepare(app,user,link,data)
                link.human(user,owner=True)
                ticket=secrets.token_urlsafe(24)
                self.pending[user]=(ticket,scope,monotonic()+120,dict(data),proof)
                return dict(status="rule_preview",ticket=ticket,**draft)
            if (not previous or set(data) not in ({"ticket"},{"ticket","recreate"},{"ticket","edit"})
                    or ("recreate" in data and data["recreate"] is not True)
                    or ("edit" in data and data["edit"] is not True)
                    or ("edit" in previous[3]) != ("edit" in data)
                    or data.get("ticket")!=previous[0]
                    or scope!=previous[1] or monotonic()>=previous[2]):
                raise Problem("expired")
            fields=previous[3]
            draft,proof=self.prepare(app,user,link,fields)
            uid,cfg=draft["rule_id"],draft["definition"]
            if (proof!=previous[4] or monotonic()>=previous[2]
                    or draft["recreate"] != ("recreate" in data)):
                raise Problem("expired")
            self.directory.mkdir(mode=0o700,parents=True,exist_ok=True)
            receipt=self.directory/uid
            if "editing" not in draft and not draft["recreate"] and receipt.exists():
                raise Problem("rule_exists")
            link.human(user,owner=True)
            if monotonic()>=previous[2]:
                raise Problem("expired")
            expected=dict(cfg,id=uid)
            if "editing" in draft:
                # The stock HA endpoint has no conditional update. Re-read
                # directly before the single confirmed write. On uncertainty,
                # never retry, roll back HA or claim continued management.
                current=config_request(app.key,uid)
                if (not isinstance(current,dict) or signature(current)!=fields["edit"]["revision"]
                        or not self.managed(current) or monotonic()>=previous[2]):
                    raise Problem("expired")
                try:
                    config_request(app.key,uid,cfg)
                    if config_request(app.key,uid)!=expected:
                        return {"status":"rule_uncertain"}
                    link.human(user,owner=True)
                    eid=draft["editing"]
                    # Reload in HA can trail the saved document. Only wait
                    # for the exact previous revision; never resend an edit.
                    for pause in (0,.25,.5,1,1.5):
                        if pause:
                            sleep(pause)
                        loaded=link.ask("automation/config",entity_id=eid).get("config")
                        if loaded==expected:
                            break
                        if loaded!=current:
                            return {"status":"rule_uncertain"}
                    else:
                        return {"status":"rule_uncertain"}
                    # A matching document and registry row alone cannot
                    # certify a disabled, restored or replaced live rule.
                    binding = self._verified_binding(app, user, link, fields, expected, [fields["label_id"]])
                    if (not binding or binding[0] != eid or
                            (fields["zone_id"], fields["label_id"], "registry:"+binding[1], eid)
                            not in app.layouts[user].members):
                        return {"status":"rule_uncertain"}
                    tmp=receipt.with_suffix("."+secrets.token_hex(8))
                    with tmp.open("x") as f:
                        f.write(signature(expected))
                    tmp.replace(receipt)
                    return dict(status="rule_updated",entity_id=eid)
                except Exception:
                    return {"status":"rule_uncertain"}
            try:
                config_request(app.key,uid,cfg)
                if config_request(app.key,uid)!=expected:
                    return {"status":"rule_uncertain"}
                link.human(user,owner=True)
                if draft["recreate"] and not self.managed(expected):
                    return {"status":"rule_uncertain"}
            except Exception:
                return {"status":"rule_uncertain"}
            # HA reloads asynchronously. Only a *new*, uniquely identified
            # automation with no prior labels is eligible for the selected tag.
            try:
                for pause in (0,.25,.5,1,1.5):
                    if pause:
                        sleep(pause)
                    before = self._verified_binding(app, user, link, fields, expected, [])
                    if before is None:
                        continue
                    eid, _ = before
                    if monotonic() >= previous[2]:
                        break
                    labels = [fields["label_id"]]
                    link.ask("config/entity_registry/update", entity_id=eid, labels=labels)
                    if self._verified_binding(app, user, link, fields, expected, labels) != before:
                        break
                    # A new receipt must not grant ownership on partial success.
                    if draft["recreate"]:
                        if not self.managed(expected):
                            break
                    else:
                        with receipt.open("x") as f:
                            f.write(signature(expected))
                    return {"status":"rule_created","entity_id":eid}
            except Exception:
                pass
            return {"status":"rule_saved_unverified","rule_id":uid}
