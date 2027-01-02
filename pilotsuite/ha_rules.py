"""Create and revise explicitly confirmed PilotSuite rules. HA owns the automation, scheduling and runtime.

Only the exact receipt-backed, unchanged native definition can be revised.
A receipt contains a hash. HA remains the sole editable definition.
"""
from copy import deepcopy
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


def _color_review(raw, rows, local, states, target, color, tag):
    proof=[]
    native={r["entity_id"]:r for r in raw["entities"]}
    manual=color["manual_guard"]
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
        proof.append([eid,*identity,r.get("config_entry_id")])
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
    proof.append(["kelvin",info,lamp_state["state"],lamp_state.get("last_updated"),
                       guard_state.get("last_updated")])
    return proof


def _combined_color_stamp(raw, local, states, target, color, proof):
    # For the newly combined path revalidate exact registry/device identity
    # and report availability after the one confirmed native update as well.
    guard=color["manual_guard"]
    raw_entities={r["entity_id"]:r for r in raw["entities"]}
    native_device=raw_entities[target].get("device_id")
    devices=[d for d in raw["devices"] if d.get("id")==native_device]
    if len(devices)!=1 or any(devices[0].get(flag) is not None for flag in ("disabled_by","hidden_by")):
        raise Problem("selection_expired")
    for eid in (target,guard):
        if any(states[eid].get("attributes",{}).get(k,False) is not False for k in ("restored","assumed_state")):
            raise Problem("selection_expired")
    rows=[[eid,local[eid]["id"],raw_entities[eid].get("device_id"),raw_entities[eid].get("labels")]
          for eid in (target,guard)]
    device={k:devices[0].get(k) for k in ("id","identifiers","connections","disabled_by","hidden_by")}
    return signature([proof,rows,device])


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


def valid_clock_shift(value):
    return type(value) is int and -720<=value<=720


def shifted_window(values, offset):
    result={}
    for k,t in values.items():
        m=(int(t[:2])*60+int(t[3:5])+offset)%1440
        result[k]=f"{m//60:02}:{m%60:02}"
    return result


def _clock_shift(pair,key,offset):
    """Fixed HA-local civil-minute gate. No timestamp arithmetic or trigger."""
    assert _clock_pair(pair) and valid_clock_shift(offset) and offset
    a,b=pair["after"],pair["before"]
    return dict(condition="template", value_template=(
        "{# PilotSuite Modulzeit " + key + " " + str(offset) + " " + a + " " + b + " #}"
        "{% set a = '" + a + "' %}{% set b = '" + b + "' %}"
        "{% set u = states(a) %}{% set v = states(b) %}"
        "{% set clock = '^(?:[01][0-9]|2[0-3]):[0-5][0-9]:00$' %}"
        "{% if u is match(clock) and v is match(clock) and u != v"
        " and state_attr(a, 'has_time') is true and state_attr(b, 'has_time') is true"
        " and state_attr(a, 'has_date') is false and state_attr(b, 'has_date') is false"
        " and not state_attr(a, 'restored') and not state_attr(b, 'restored')"
        " and not state_attr(a, 'assumed_state') and not state_attr(b, 'assumed_state') %}"
        "{% set start = (u[:2] | int * 60 + u[3:5] | int + ("+str(offset)+")) % 1440 %}"
        "{% set end = (v[:2] | int * 60 + v[3:5] | int + ("+str(offset)+")) % 1440 %}"
        "{% set t = now() %}{% set m = t.hour * 60 + t.minute %}"
        "{{ (m - start) % 1440 < (end - start) % 1440 }}{% else %}{{ false }}{% endif %}"))


def clock_shift_options(step):
    if not isinstance(step,dict) or set(step)!={"condition","value_template"} or step.get("condition")!="template":
        return None
    content=step.get("value_template")
    if not isinstance(content,str):
        return None
    matched=re.match(r"^\{# PilotSuite Modulzeit ([a-f0-9]{64}) (-?[0-9]{1,3}) (input_datetime\.[a-z0-9_]{1,192}) (input_datetime\.[a-z0-9_]{1,192}) #\}",content)
    if matched is None:
        return None
    key,minute,a,b=matched.groups()
    pair=dict(after=a,before=b);offset=int(minute)
    if not offset or not valid_clock_shift(offset) or not _clock_pair(pair) or _clock_shift(pair,key,offset)!=step:
        return None
    return dict(time_helpers=pair,clock_key=key,time_offset_minutes=offset)


def _clock_conditions(pair,key,offset=0):
    return [_clock_guard(pair,key),_clock_shift(pair,key,offset) if offset else dict(condition="time",**pair)]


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
                or set(options)-{"time_helpers","clock_key","time_offset_minutes","recipe_version","color_temperature","time_window"}
                or ("time_window" in options and "color_temperature" not in options)):
            return False
    if "time_offset_minutes" in options and ("time_helpers" not in options or
            not valid_clock_shift(options["time_offset_minutes"])):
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
        conditions.extend(_clock_conditions(pair,options["clock_key"],options.get("time_offset_minutes",0)))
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
        # A fixed absolute gate, if present, follows the native pair and
        # precedes the colour guard. Remove each exact declaration in reverse
        # order; the final reconstruction below rejects any omitted condition.
        if conditions and conditions[-1].get("condition") == "time":
            window={k:conditions[-1][k] for k in ("after","before")}
            if not _clock_pair(window):
                options["time_window"]={k:value[:5] for k,value in window.items()}
                conditions=conditions[:-1]
        shifted=clock_shift_options(conditions[-1]) if conditions else None
        if shifted is not None:
            options.update(shifted)
            conditions=conditions[:-2]
        elif conditions and conditions[-1].get("condition") == "time":
            window={k:conditions[-1][k] for k in ("after","before")}
            if not _clock_pair(window):
                return None
            match=re.match(r"^\{# PilotSuite Uhrzeit ([a-f0-9]{64}) #\}",conditions[-2]["value_template"])
            if not match:
                return None
            options.update(time_helpers=window,clock_key=match[1])
            conditions=conditions[:-2]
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


def _without_clock(config):
    # Caller separately recognizes the exact pair and full recipe first.
    conditions=config["conditions"]
    i=int(conditions[0].get("condition")=="numeric_state")
    return dict(config,conditions=[*conditions[:i],*conditions[i+2:]])


def _without_color(config,options):
    if not options.get("recipe_version"):
        return config
    command=config["actions"][0]
    data={k:v for k,v in command.get("data",{}).items() if k!="color_temp_kelvin"}
    pure={k:v for k,v in command.items() if k!="data"}
    if data:
        pure["data"]=data
    suffix=COLOR_SUFFIXES[options["recipe_version"]]
    return dict(config,description=config["description"][:-len(suffix)],conditions=config["conditions"][:-1],actions=[pure])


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


def _light_group_candidate(platform, attrs):
    return (platform == "group" or ha.has_light_members(attrs)
            or any(key in attrs for key in ("group_members", "members", "source_entity_id"))
            or attrs.get("is_group", False) is not False
            or attrs.get("is_hue_group", False) is not False)


def _literal_light_children(platform, attrs):
    """One bounded native light-group roster, or None if it is opaque."""
    if not _light_group_candidate(platform, attrs):
        return ()
    ids = attrs.get("entity_id")
    if (platform != "group" or attrs.get("is_hue_group", False) is not False
            or "source_entity_id" in attrs or not isinstance(ids, list)
            or not 1 <= len(ids) <= 128
            or not all(isinstance(eid, str) and re.fullmatch(r"light\.[a-z0-9_]{1,192}", eid) for eid in ids)
            or len(set(ids)) != len(ids)
            or any(attrs.get(key, ids) != ids for key in ("group_entities", "group_members", "members"))):
        return None
    return tuple(sorted(ids))


def _literal_light_tree(rows, states, root, *, strict=False):
    """Bounded current registry/roster projection, not physical effect proof.

    Unresolved aggregate branches never establish disjointness. A direct
    literal identity is retained even for legacy lights without a typed
    leaf declaration; strict competing projections with a virtual/derived
    endpoint remain open. No additional HA read.
    """
    roster, active = {}, set()
    opaque = {"template","switch_as_x","universal","proxy","script","automation"}
    def visit(eid):
        if eid in active or len(active) >= 12:
            raise Problem("rule_target_review_required")
        if eid in roster:
            return
        if len(roster) >= 256:
            raise Problem("rule_target_review_required")
        row, state = rows.get(eid), states.get(eid)
        attrs = state.get("attributes") if isinstance(state, dict) else None
        if (not isinstance(row, dict) or not isinstance(attrs, dict)
                or not isinstance(row.get("id"),str)
                or not re.fullmatch(r"[a-f0-9]{32}", row["id"])
                or row.get("disabled_by",True) is not None
                or row.get("hidden_by",True) is not None
                or any(attrs.get(flag,False) is not False for flag in ("restored","assumed_state"))):
            raise Problem("rule_target_review_required")
        children = _literal_light_children(row.get("platform"), attrs)
        if children is None or (children and state.get("state") not in ("on","off")):
            raise Problem("rule_target_review_required")
        if not children and strict and row.get("platform") in opaque:
            raise Problem("rule_target_review_required")
        roster[eid] = children
        active.add(eid)
        for child in children:
            visit(child)
        active.remove(eid)
    visit(root)
    return roster


def _light_rule_binding(raw, local, members, layout, zone, tag, target, target_review):
    """Same server-qualified target tree for every light draft and readback.

    Only identities/rosters, not current ON/OFF/brightness values or a
    global label-recipient census, enter this private stamp: the one new
    automation is intentionally labelled between the two readbacks.
    """
    rows={r["entity_id"]:r for r in raw["entities"]}
    states={r["entity_id"]:r for r in raw["states"]}
    tree=_literal_light_tree(rows,states,target)
    leaves=sorted(eid for eid,children in tree.items() if not children)
    group=bool(tree[target])
    if (group and (not target_review or target_review.get("kind")!="group" or target_review.get("members")!=leaves)
            or not group and target_review is not None):
        raise Problem("rule_target_review_required")
    devices={r["id"]:r for r in raw["devices"]}
    areas={r["area_id"]:r for r in raw["areas"]}
    registry_fields=("id","entity_id","platform","unique_id","config_entry_id","device_id","area_id","labels","hidden_by","disabled_by")
    device_fields=("id","identifiers","connections","area_id","labels","hidden_by","disabled_by")
    proof=[]
    for eid,children in sorted(tree.items()):
        r=rows[eid]
        k=(zone,tag,"registry:"+r["id"],eid)
        if (eid not in local or k not in members or members[k]!=layout.members.get(k) or members[k] is None
                or group and local[eid].get("labels")!=[tag]):
            raise Problem("selection_expired")
        dev=devices.get(r.get("device_id"),{})
        area=areas.get(r.get("area_id") or dev.get("area_id"),{})
        proof.append([eid,{key:r.get(key) for key in registry_fields},
                      {key:dev.get(key) for key in device_fields},
                      {key:area.get(key) for key in ("area_id","labels")},list(children)])
    return signature(proof), set(tree)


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
    group = action.startswith("light.") and _light_group_candidate(row.get("platform"), attrs)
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
        if _light_group_candidate(scope_kind, a):
            # The same bounded native roster resolver is used for competing
            # literal light targets. A vendor/derived aggregate remains open.
            require(eid.startswith("light."))
            children = _literal_light_children(scope_kind, a)
            require(children is not None and bool(children))
            children = list(children)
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



def _competing_light_selection(configs, raw, editing, anchor, transition, wanted, *, prior_receipt_scope=()):
    """Bounded possible same-entry light writers, not actual HA execution.

    Both same-direction and opposing commands require native review. Only
    literal state-edge matches and existing target identities are compared.
    Unknown relevant target/branch information is not proof of disjointness.
    Other HA engines, scripts/scenes and indirect effects are not resolved.
    """
    states={r["entity_id"]:r for r in raw["states"]}
    rows={r["entity_id"]:r for r in raw["entities"]}
    before="off" if transition=="on" else "on"
    commands={"light.turn_on","light.turn_off","light.toggle",
              "homeassistant.turn_on","homeassistant.turn_off","homeassistant.toggle"}
    def sequence(value, *, optional=False, cap=128):
        if value is None and optional:
            return []
        if isinstance(value,dict):
            value=[value]
        if not isinstance(value,list) or cap is not None and len(value)>cap:
            raise Problem("rule_target_review_required")
        return value
    def strings(value):
        seq=value if isinstance(value,list) else [value]
        if (not 1<=len(seq)<=128 or not all(isinstance(v,str) and v for v in seq)
                or len(set(seq))!=len(seq)):
            raise Problem("rule_target_review_required")
        return seq
    def possible_triggers(triggers):
        matches=False
        budget=[128]
        def visit(nodes, depth=0):
            nonlocal matches
            if depth>8:
                raise Problem("rule_target_review_required")
            for t in sequence(nodes):
                budget[0]-=1
                if budget[0]<0 or not isinstance(t,dict):
                    raise Problem("rule_target_review_required")
                if t.get("enabled",True) is False:
                    continue
                if t.get("enabled",True) is not True:
                    raise Problem("rule_target_review_required")
                if "triggers" in t:
                    if "trigger" in t or "platform" in t:
                        raise Problem("rule_target_review_required")
                    visit(t["triggers"],depth+1)
                    continue
                if "trigger" in t and "platform" in t and t["trigger"]!=t["platform"]:
                    raise Problem("rule_target_review_required")
                kind=t.get("trigger",t.get("platform"))
                if not isinstance(kind,str) or not kind:
                    raise Problem("rule_target_review_required")
                if kind!="state":
                    continue
                ids=strings(t.get("entity_id"))
                if not all(re.fullmatch(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}",eid) for eid in ids):
                    raise Problem("rule_target_review_required")
                if anchor not in ids:
                    continue
                # A native state trigger with either side absent/null is
                # not an exact exclusion. Attribute-oriented triggers are
                # not a proven exclusion of this coinciding state change.
                if t.get("attribute") is not None:
                    raise Problem("rule_target_review_required")
                qualified=True
                for pos,neg,v in (("from","not_from",before),("to","not_to",transition)):
                    a,b=t.get(pos),t.get(neg)
                    if a is not None and b is not None:
                        raise Problem("rule_target_review_required")
                    if a is not None:
                        aa=strings(a)
                        if any("{{" in x or "{%" in x or x.startswith("!input ") for x in aa):
                            raise Problem("rule_target_review_required")
                        qualified &= v in aa
                    if b is not None:
                        bb=strings(b)
                        if any("{{" in x or "{%" in x or x.startswith("!input ") for x in bb):
                            raise Problem("rule_target_review_required")
                        qualified &= v not in bb
                matches |= qualified
        visit(triggers)
        return matches
    cache={}
    def target_match(step):
        # Literal current HA target, including legacy service syntax.
        # Mixed device/area/label selectors and templates cannot establish
        # disjointness. Never silently substitute the entity list.
        target=step.get("target",{})
        data=step.get("data",{})
        if not isinstance(target,dict) or not isinstance(data,dict) or step.get("data_template") is not None:
            raise Problem("rule_target_review_required")
        if not set(target)<={"entity_id"} or any(k in data or k in step for k in ("device_id","area_id","label_id","floor_id")):
            raise Problem("rule_target_review_required")
        sources=[strings(v) for v in (target.get("entity_id"),step.get("entity_id"),data.get("entity_id")) if v is not None]
        if not sources or any(set(x)!=set(sources[0]) for x in sources[1:]):
            raise Problem("rule_target_review_required")
        for eid in sources[0]:
            if not re.fullmatch(r"[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}",eid):
                raise Problem("rule_target_review_required")
            if eid in wanted:
                return True
            if not eid.startswith("light."):
                if eid.startswith(("group.","scene.","script.","automation.")):
                    raise Problem("rule_target_review_required")
                # A generic homeassistant service may select another domain.
                # A light service with a mismatched domain is not a valid
                # disjoint target declaration.
                if step.get("action",step.get("service","")).startswith("light."):
                    raise Problem("rule_target_review_required")
                continue
            if eid not in cache:
                cache[eid]=set(_literal_light_tree(rows,states,eid,strict=True))
            if wanted & cache[eid]:
                return True
        return False
    def possible(actions,budget,depth=0,*,optional=False):
        if depth>16:
            raise Problem("rule_target_review_required")
        for step in sequence(actions,optional=optional,cap=None):
            budget[0]-=1
            if budget[0]<0 or not isinstance(step,dict):
                raise Problem("rule_target_review_required")
            if step.get("enabled",True) is False:
                continue
            if step.get("enabled",True) is not True:
                raise Problem("rule_target_review_required")
            kinds=int("action" in step or "service" in step)+sum(
                key in step for key in ("stop","sequence","choose","if","repeat","parallel",
                    "condition","delay","wait_template","wait_for_trigger","variables"))
            if kinds!=1:
                raise Problem("rule_target_review_required")
            if "stop" in step:
                if set(step)-{"stop","error","alias","enabled"}:
                    raise Problem("rule_target_review_required")
                return False,True
            if "action" in step or "service" in step:
                if "action" in step and "service" in step:
                    raise Problem("rule_target_review_required")
                command=step.get("action",step.get("service"))
                if not isinstance(command,str) or not re.fullmatch(r"[a-z0-9_]+\.[a-z0-9_]+",command):
                    raise Problem("rule_target_review_required")
                if command in commands and target_match(step):
                    return True,False
                if command.startswith(("script.","scene.","automation.")):
                    # The directly relevant trigger reaches an opaque writer;
                    # never infer its targets or steal the existing path.
                    raise Problem("rule_target_review_required")
                continue
            if "sequence" in step:
                found,stopped=possible(step["sequence"],budget,depth+1)
                if found or stopped:
                    return found,stopped
                continue
            if "choose" in step:
                for branch in sequence(step["choose"]):
                    budget[0]-=1
                    if budget[0]<0 or not isinstance(branch,dict):
                        raise Problem("rule_target_review_required")
                    if branch.get("enabled",True) is False:
                        continue
                    if branch.get("enabled",True) is not True:
                        raise Problem("rule_target_review_required")
                    found,_=possible(branch.get("sequence"),budget,depth+1)
                    if found:
                        return True,False
                found,_=possible(step.get("default"),budget,depth+1,optional=True)
                if found:
                    return True,False
                continue
            if "if" in step:
                for key in ("then","else"):
                    found,_=possible(step.get(key),budget,depth+1,optional=True)
                    if found:
                        return True,False
                continue
            if "parallel" in step:
                # A stop in one branch does not exclude other branches.
                for branch in sequence(step["parallel"],cap=None):
                    found,_=possible([branch],budget,depth+1)
                    if found:
                        return True,False
                continue
            if "repeat" in step:
                repeat=step["repeat"]
                if (not isinstance(repeat,dict) or "sequence" not in repeat
                        or len(set(repeat)&{"count","for_each","while","until"})!=1
                        or not set(repeat)<={"sequence","count","for_each","while","until"}):
                    raise Problem("rule_target_review_required")
                if type(repeat.get("count")) is int and repeat["count"]==0:
                    continue
                found,_=possible(repeat["sequence"],budget,depth+1)
                if found:
                    return True,False
                continue
            if any(k in step for k in ("condition","delay","wait_template","wait_for_trigger","variables")):
                continue
            raise Problem("rule_target_review_required")
        return False,False
    for rid,cfg in configs.items():
        if rid==editing or (states.get(rid,{}).get("state")!="on" and rid not in prior_receipt_scope):
            continue
        if not isinstance(cfg,dict):
            raise Problem("rule_target_review_required")
        try:
            if "triggers" in cfg and "trigger" in cfg:
                raise Problem("rule_target_review_required")
            matches=possible_triggers(cfg.get("triggers",cfg.get("trigger")))
        except Problem:
            # Even a trigger bound/malformed selector cannot certify a
            # potentially overlapping target. A proven disjoint action
            # remains unrelated and is not blocked by another function.
            matches=None
        if matches is False:
            continue
        if "actions" in cfg and "action" in cfg:
            raise Problem("rule_target_review_required")
        found,_=possible(cfg.get("actions",cfg.get("action")),[4096])
        if found:
            if matches is None:
                raise Problem("rule_target_review_required")
            return True
    return False


def _selected_light_refs(value, when, action):
    """The module supplies exact expected leaves, never a service target list."""
    if (not isinstance(value,list) or not 1<=len(value)<=255
            or (when,action) not in (("entered","light.turn_on"),("left","light.turn_off"))
            or not all(isinstance(r,dict) and set(r)=={"entity_id","member_id"}
                       and isinstance(r["entity_id"],str) and re.fullmatch(r"light\.[a-z0-9_]{1,192}",r["entity_id"])
                       and isinstance(r["member_id"],str) and re.fullmatch(r"registry:[a-f0-9]{32}",r["member_id"]) for r in value)
            or len({r["member_id"] for r in value})!=len(value)
            or len({r["entity_id"] for r in value})!=len(value)):
        raise Problem("invalid_request")
    return sorted(value,key=lambda r:r["entity_id"])


def _selected_light_proof(raw, local, members, layout, zone, tag, target, refs, target_review):
    """Compare the exact currently resolved target with the prior module pick.

    Only existing qualified leaves in this one zone. A new roster (even
    equal-sized), a native vendor aggregate, an unavailable or replaced
    light cannot acquire authority from the previous module selection.
    """
    ids=[r["entity_id"] for r in refs]
    if target_review is None:
        if ids!=[target] or local.get(target,{}).get("light_kind")!="leaf":
            raise Problem("selection_expired")
    elif (target_review.get("kind")!="group" or target_review.get("members")!=ids
            or local.get(target,{}).get("platform")!="group"):
        raise Problem("selection_expired")
    states={r["entity_id"]:r for r in raw["states"]}
    entries={r["entity_id"]:r for r in raw["entities"]}
    devices={r["id"]:r for r in raw["devices"]}
    areas={r["area_id"]:r for r in raw["areas"]}
    root=entries[target]
    proof=[[target,{k:root.get(k) for k in ("id","platform","unique_id","config_entry_id","device_id","area_id","labels")}]]
    for ref in refs:
        eid=ref["entity_id"]
        row=local.get(eid,{})
        native=entries.get(eid,{})
        st=states.get(eid,{})
        attrs=st.get("attributes")
        k=(zone,tag,ref["member_id"],eid)
        if (row.get("light_kind")!="leaf" or row.get("labels")!=[tag] or ref["member_id"]!="registry:"+str(row.get("id"))
                or k not in members or members[k]!=layout.members.get(k)
                or st.get("state") not in ("on","off") or not isinstance(attrs,dict)
                or any(attrs.get(flag,False) is not False for flag in ("restored","assumed_state"))):
            raise Problem("selection_expired")
        device=devices.get(native.get("device_id"),{})
        if device and (device.get("hidden_by") is not None or device.get("disabled_by") is not None):
            raise Problem("selection_expired")
        area=areas.get(native.get("area_id") or device.get("area_id"),{})
        proof.append([eid,native.get("id"),native.get("platform"),native.get("unique_id"),native.get("config_entry_id"),
                      native.get("labels"),native.get("device_id"),native.get("area_id"),
                      device.get("labels"),device.get("area_id"),area.get("labels")])
    return signature(proof)

def replacement_light_snapshot(raw, member_keys, roots=None):
    """Private, non-persistent fingerprint of the already admitted light trees.

    Native UUID/registry identity can change without changing the displayed
    entity_id or browser member_id. Bind the native root and nested members
    since the same owner snapshot, not merely since clicking Preview.
    No extra HA request and no state/brightness value in this fingerprint.
    """
    admitted={key[-1] for key in member_keys if key[-1].startswith("light.")}
    entities={row["entity_id"]:row for row in raw["entities"]}
    states={row["entity_id"]:row for row in raw["states"]}
    devices={row["id"]:row for row in raw["devices"]}
    areas={row["area_id"]:row for row in raw["areas"]}
    registry_fields=("id","entity_id","platform","unique_id","config_entry_id","device_id","area_id","labels","hidden_by","disabled_by")
    device_fields=("id","identifiers","connections","area_id","labels","hidden_by","disabled_by")
    area_fields=("area_id","labels")
    result={}
    for root in sorted(admitted if roots is None else admitted.intersection(roots)):
        stamp={}
        active=set()
        def visit(eid):
            if eid not in admitted or eid in active or len(active)>=12:
                return False
            if eid in stamp:
                return True
            if len(stamp)>=256:
                return False
            row=entities.get(eid,{})
            state=states.get(eid,{})
            attrs=state.get("attributes")
            if (not isinstance(row.get("unique_id"),str) or not row["unique_id"]
                    or not isinstance(attrs,dict) or state.get("state") not in ("on","off")
                    or any(attrs.get(flag,False) is not False for flag in ("restored","assumed_state"))):
                return False
            group=row.get("platform")=="group" or ha.has_light_members(attrs) or attrs.get("is_hue_group",False) is not False
            children=[]
            if group:
                seq=attrs.get("entity_id")
                if (row.get("platform")!="group" or attrs.get("is_hue_group",False) is not False
                        or not isinstance(seq,list) or not 1<=len(seq)<=128
                        or not all(isinstance(e,str) and e.startswith("light.") for e in seq)
                        or len(set(seq))!=len(seq) or attrs.get("group_entities",seq)!=seq):
                    return False
                children=sorted(seq)
            device=devices.get(row.get("device_id"),{})
            area=areas.get(row.get("area_id") or device.get("area_id"),{})
            stamp[eid]=[{k:row.get(k) for k in registry_fields},
                        {k:device.get(k) for k in device_fields},
                        {k:area.get(k) for k in area_fields},children]
            active.add(eid)
            complete=all(visit(child) for child in children)
            active.remove(eid)
            return complete
        if visit(root):
            result[root]=signature(stamp)
    return result


def _replacement_snapshot_proof(raw,members,layout,zone,tag,roots):
    current=replacement_light_snapshot(raw,(k for k in members if k[:2]==(zone,tag)),roots)
    prior=getattr(layout,"rule_light_identities",{})
    if set(current)!=set(roots) or any(prior.get(eid)!=sig for eid,sig in current.items()):
        raise Problem("selection_expired")
    return signature(current)


def _replacement_light_refs(value,when,action):
    """Explicit old target and expected native leaves, not a second service target."""
    if (not isinstance(value,dict) or set(value)!={"entity_id","member_id","light_targets"}
            or not isinstance(value["entity_id"],str) or not re.fullmatch(r"light\.[a-z0-9_]{1,192}",value["entity_id"])
            or not isinstance(value["member_id"],str) or not re.fullmatch(r"registry:[a-f0-9]{32}",value["member_id"])):
        raise Problem("invalid_request")
    return dict(entity_id=value["entity_id"],member_id=value["member_id"],
                light_targets=_selected_light_refs(value["light_targets"],when,action))


def _replacement_light_proof(key,raw,local,members,layout,zone,tag,replacement,action):
    """Bind the previous root AND all its current qualified leaves."""
    target=replacement["entity_id"];member=replacement["member_id"]
    k=(zone,tag,member,target)
    if (member!="registry:"+str(local.get(target,{}).get("id"))
            or k not in members or members[k]!=layout.members.get(k)):
        raise Problem("selection_expired")
    root_proof,review=_scoped_target_review(key,raw,local,members,layout,zone,tag,target,action)
    leaves=_selected_light_proof(raw,local,members,layout,zone,tag,target,replacement["light_targets"],review)
    return signature([target,member,root_proof,leaves])


def _retarget_v1_definition(old,previous,target,action):
    """Only call after checking the exact canonical V1 declaration/receipt.

    Change the one literal light target; do not reconstruct any helper,
    time, music, trigger or other part of the old native document.
    """
    cfg=deepcopy(old)
    try:
        command,=cfg["actions"]
        if "parallel" in command:
            light,music=command["parallel"]
            command,=light["sequence"]
        if command.get("action")!=action or command.get("target")!={"entity_id":previous}:
            return None
        command["target"]={"entity_id":target}
        return cfg
    except (TypeError,KeyError,ValueError,AttributeError):
        return None


def _multi_room_light_guard(raw, rows, marker, zone, tag, fields):
    """Negative guard only; a room hint cannot authorize local rules."""
    places={a["area_id"]:a for a in raw["areas"]
            if isinstance(a.get("labels"),list) and tag in a["labels"]}
    if len(places)<2:
        return
    devices={d["id"]:d for d in raw["devices"]}
    states={r["entity_id"]:r for r in raw["states"]}
    admitted = {}
    confirmed=set()
    def marks(r):
        labels=r.get("labels",[])
        return {x for x in labels if isinstance(x,str)} if isinstance(labels,list) else set()
    def classification(r):
        attrs=states.get(r["entity_id"],{}).get("attributes")
        attrs=attrs if isinstance(attrs,dict) else {}
        cls=attrs.get("device_class") or r.get("device_class") or r.get("original_device_class")
        return attrs,cls
    def aggregate(r,attrs):
        return (r.get("platform") in ("group","min_max") or
                any(k in attrs for k in ("entity_id","group_members","group_entities","source_entity_id","members")) or
                any(attrs.get(k,False) is not False for k in ("is_group","is_hue_group")))
    for r in raw["entities"]:
        tags=marks(r)
        eid=r["entity_id"]
        if marker in tags:
            continue
        if r.get("disabled_by") is not None or r.get("hidden_by") is not None:
            continue
        device=devices.get(r.get("device_id"),{})
        if device and device.get("disabled_by") is None and device.get("hidden_by") is None:
            tags |= marks(device)
        if tag not in tags:
            continue
        attrs,cls=classification(r)
        area=r.get("area_id")
        if area is None:
            area=device.get("area_id")
        admitted[eid]=(r,attrs,cls,area)
        if aggregate(r,attrs):
            continue
        # An explicitly categorized, unrelated technical environmental
        # reporter is not a second occupied room. Retain the identity in
        # admitted: a deliberately selected foreign lux still conflicts.
        # Neither the category nor this negative guard grants permission.
        if (eid.startswith("sensor.") and cls in ("illuminance","temperature","humidity")
                and r.get("entity_category") in ("diagnostic","config") and eid!=fields.get("lux")):
            continue
        if (eid.startswith(("light.","climate."))
                or eid.startswith("binary_sensor.") and cls in ("motion","occupancy","presence")
                or eid.startswith("sensor.") and cls in ("illuminance","temperature","humidity")):
            if isinstance(area,str) and area in places:
                confirmed.add(area)
    if len(confirmed)>1:
        raise Problem("rule_area_unresolved")
    # Positive contradiction only. Empty declared areas do not prove a
    # second physical room. Shared physical areas still count for denial.
    target=admitted.get(fields["target"])
    lux=admitted.get(fields.get("lux"))
    if (target and lux and not aggregate(target[0],target[1]) and not aggregate(lux[0],lux[1])
        and isinstance(target[3],str) and isinstance(lux[3],str) and target[3] in places and lux[3] in places and target[3]!=lux[3]):
        raise Problem("rule_area_unresolved")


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

    def _owned_light_slot(self, configs, raw, local, tag, anchor, transition, target, wanted, editing):
        """A previous receipt can withhold a duplicate, never grant ownership.

        A native rule may have retained its UID across an unverified edit
        and later external description/condition changes. Exact current
        recipe/receipt identity may establish an existing slot; an older
        receipt plus a possible overlapping native path only requires review,
        even if the native rule is currently disabled. Do not equate copied
        names, role labels or UID-shaped strings without a prior receipt.
        """
        rows={r["entity_id"]:r for r in raw["entities"]}
        states={r["entity_id"]:r for r in raw["states"]}
        for eid,cfg in configs.items():
            if eid==editing:
                continue
            uid=cfg.get("id")
            native_uids={v for v in (uid,rows.get(eid,{}).get("unique_id"),
                                      (states.get(eid,{}).get("attributes") or {}).get("id"))
                         if isinstance(v,str) and ID.fullmatch(v)}
            for previous_uid in sorted(native_uids):
                try:
                    recorded=(self.directory/previous_uid).read_bytes()
                except FileNotFoundError:
                    continue
                except OSError:
                    # An unreadable prior receipt is no current ownership proof.
                    recorded=None
                if (previous_uid==uid and recorded==signature(cfg).encode()
                        and _declaration(cfg,local) is not None
                        and cfg.get("description") in {
                            "PilotSuite · Bestätigte Zonenregel · "+suffix_tag
                            for suffix_tag in (tag,*(tag+x for x in COLOR_SUFFIXES.values()))}):
                    tr=cfg["triggers"][0]
                    cmd=cfg["actions"][0]
                    if "parallel" in cmd:
                        cmd=cmd["parallel"][0]["sequence"][0]
                    if (tr.get("entity_id")==anchor and tr.get("to")==transition
                            and cmd.get("action") in ("light.turn_on","light.turn_off")
                            and cmd.get("target")=={"entity_id":target}):
                        return True
                # A changed or not fully recognized receipt-bound native
                # definition is an uncertain writer, not a second free UID.
                if _competing_light_selection({eid:cfg},raw,editing,anchor,transition,wanted,
                                                prior_receipt_scope={eid}):
                    raise Problem("rule_target_review_required")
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
        if (set(fields)-{"edit","helpers","time_window","time_helpers","time_offset_minutes","freeze_time_helpers","music_script","presence_source","recipe_version","color_temperature","light_targets","replace_light_target"} != required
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
        selected_lights=_selected_light_refs(fields["light_targets"],when,action) if "light_targets" in fields else None
        retarget=_replacement_light_refs(fields["replace_light_target"],when,action) if "replace_light_target" in fields else None
        if retarget is not None:
            if (not edit or selected_lights is None or retarget["entity_id"]==target
                    or any(k in fields for k in ("presence_source","recipe_version","color_temperature","freeze_time_helpers"))
                    or {r["entity_id"] for r in retarget["light_targets"]}.intersection(r["entity_id"] for r in selected_lights)
                    or {r["member_id"] for r in retarget["light_targets"]}.intersection(r["member_id"] for r in selected_lights)):
                raise Problem("invalid_request")
        if selected_lights is not None and presence and not edit:
            raise Problem("invalid_request")
        options = {k: fields[k] for k in ("time_window","time_helpers","time_offset_minutes", "music_script","recipe_version","color_temperature") if k in fields}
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
        if color and (not COLOR_ID.fullmatch(target) or "time_helpers" in options and selected_lights is not None
                and (len(selected_lights)!=1 or selected_lights[0]["entity_id"]!=target)):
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
        if action in ("light.turn_on","light.turn_off") and (not edit or retarget is not None):
            _multi_room_light_guard(raw,rows,app.marker,zone,tag,fields)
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
        color_stamp=None
        if color:
            reviewed_color=_color_review(raw,rows,local,states,target,color,tag)
            identities.extend(reviewed_color)
            if pair:
                color_stamp=_combined_color_stamp(raw,local,states,target,color,reviewed_color)
                identities.append(["combined_color",color_stamp])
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
            # The deterministic creation ID is retained after an explicit
            # target-only edit. An existing rule must instead use its
            # snapshot-bound native UID, verified below against registry,
            # state, receipt, exact native definition and zone recipe.
            key=getattr(layout,"program_keys",{}).get(editing)
            if not isinstance(key,tuple) or len(key)!=2 or not isinstance(key[0],str) or not ID.fullmatch(key[0]):
                raise Problem("selection_expired")
            uid=key[0]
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
                    or (retarget is not None and matches[0].get("state")!="on")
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
            old_conditions=old.get("conditions",[])
            old_lux=old_conditions[0].get("entity_id") if old_conditions and isinstance(old_conditions[0],dict) and old_conditions[0].get("condition")=="numeric_state" else None
            area_rebind=bool(action in ("light.turn_on","light.turn_off") and lux is not None and old_lux!=lux)
            if area_rebind:
                _multi_room_light_guard(raw,rows,app.marker,zone,tag,fields)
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
        if editing and area_rebind:preview["_area_rebind"]=True
        offset=options.get("time_offset_minutes",0)
        if pair:
            preview.update(time_helpers=pair,time_values=time_values)
            if "time_offset_minutes" in options:
                preview.update(time_offset_minutes=offset,effective_time_values=shifted_window(time_values,offset))
        if color:
            preview.update(recipe_version=options["recipe_version"],color_temperature=color)
            if color_stamp is not None:
                preview["_combined_color_stamp"]=color_stamp
        legacy = sorted((eid,row["id"],states[eid].get("state")) for eid,row in local.items()
                        if eid.startswith("automation."))
        target_proof,target_review=_scoped_target_review(app.key,raw,local,members,layout,zone,tag,target,action)
        is_light=action in ("light.turn_on","light.turn_off")
        if is_light:
            light_binding, wanted=_light_rule_binding(raw,local,members,layout,zone,tag,target,target_review)
            identities.append(["light_rule_binding",light_binding])
            preview["_light_rule_binding"]=light_binding
        if selected_lights is not None:
            if states[anchor].get("state") not in ("on","off"):
                raise Problem("selection_expired")
            selection_proof=_selected_light_proof(raw,local,members,layout,zone,tag,target,selected_lights,target_review)
            identities.append(["selected_light_targets",selection_proof])
            preview["light_targets"]=selected_lights
            preview["_selected_light_stamp"]=selection_proof
        if retarget is not None:
            old_light_stamp=_replacement_light_proof(app.key,raw,local,members,layout,zone,tag,retarget,action)
            snapshot_proof=_replacement_snapshot_proof(raw,members,layout,zone,tag,(retarget["entity_id"],target))
            identities.append(["replace_light_target",old_light_stamp,snapshot_proof])
            preview["replace_light_target"]=retarget
            preview["_replace_light_stamp"]=old_light_stamp
        focus=None if retarget is not None else _literal_independence(cfg,raw)
        # Compound scenes, derived sources and opaque helpers retain the full
        # census. This deliberately does not relax module-helper confirmations.
        reviewed={} if is_light else None
        rule_census=_automation_revision_review(raw,link,focus=focus,protected=(editing,) if editing else (),
                                                reviewed_configs=reviewed)
        if retarget is not None:
            # One explicit target-only edit; preserve the exact bounded
            # loaded-rule census for a post-save comparison (not native CAS).
            preview["_replace_rule_census"]=rule_census
        if is_light:
            if self._owned_light_slot(reviewed,raw,local,tag,trigger_entity,trigger["to"],target,wanted,editing):
                raise Problem("rule_exists")
            if _competing_light_selection(reviewed,raw,editing,trigger_entity,trigger["to"],wanted):
                raise Problem("rule_target_conflict")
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
            if retarget is not None:
                exact=(None if old_options is None or "recipe_version" in old_options
                       else _retarget_v1_definition(old,retarget["entity_id"],target,action))
                if exact!=dict(cfg,id=uid,alias=old["alias"]):
                    raise Problem("rule_options_review_required")
            if selected_lights is not None:
                # The selected-light review secures endpoints, not removal
                # of a previous independently configured module. Existing
                # music, clock and helper relationships must not disappear as
                # a side effect of a group/selection edit.
                if (old_options is None or old_options.get("music_script")!=options.get("music_script")
                        or ("time_window" in old_options and not (pair or "time_window" in options))
                        or ("time_helpers" in old_options and not (pair or freeze))
                        or not set(helper_links(old,local))<=set(helpers)):
                    raise Problem("rule_options_review_required")
            # Older clients must not silently erase the native clock pair.
            old_pair=old_options.get("time_helpers") if old_options else None
            old_offset=old_options.get("time_offset_minutes",0) if old_options else 0
            if old_offset and ("time_offset_minutes" not in options or pair!=old_pair):
                # Old clients may never silently erase the offset or freeze its base hours.
                raise Problem("selection_expired")
            if offset!=old_offset:
                # A shift is a separate, explicit change of the SAME linked pair only.
                # Fixed times, external conditions and independent quiet periods are not shifted.
                if not old_pair or pair!=old_pair:
                    raise Problem("selection_expired")
                i=int(old["conditions"][0].get("condition")=="numeric_state")
                if i!=int(lux is not None):
                    raise Problem("invalid_request")
                replacement=dict(old,conditions=[*old["conditions"][:i],*cfg["conditions"][i:i+2],*old["conditions"][i+2:]])
                if replacement!=dict(cfg,id=uid,alias=old["alias"]):
                    raise Problem("invalid_request")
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
            if pair and (old_options is None or old_options.get("music_script")):
                raise Problem("selection_expired")
            old_color=old_options.get("color_temperature") if old_options else None
            before_fixed=old_options.get("time_window") if old_options else None
            after_fixed=options.get("time_window")
            if old_pair and old_color and (not pair or not color):
                # No combined rule may downgrade through a freeze/older client.
                raise Problem("selection_expired")
            if pair and color:
                # The optional absolute time gate is an independent AND restriction,
                # never shifted or silently discarded or replaced in a combined edit.
                if before_fixed is not None and after_fixed!=before_fixed:
                    raise Problem("selection_expired")
                wanted=dict(cfg,id=uid,alias=old["alias"])
                if not old_pair:
                    # Add only the pair at offset zero to an existing colour rule;
                    # preserve the Kelvin curve, existing absolute guard and other fields.
                    if not old_color or _without_clock(wanted)!=old:
                        raise Problem("invalid_request")
                elif color!=old_color or options.get("recipe_version")!=old_options.get("recipe_version"):
                    if pair!=old_pair or offset!=old_offset or before_fixed!=after_fixed or (
                            _without_color(wanted,options)!=_without_color(old,old_options)):
                        raise Problem("invalid_request")
                elif pair!=old_pair:
                    if _without_clock(wanted)!=_without_clock(old):
                        raise Problem("invalid_request")
                elif after_fixed!=before_fixed:
                    # A new explicit absolute guard may be added separately.
                    # Never remove a previously configured absolute restriction.
                    i=int(lux is not None)+2
                    if before_fixed is not None or after_fixed is None or dict(wanted,
                            conditions=[*wanted["conditions"][:i],*wanted["conditions"][i+1:]])!=old:
                        raise Problem("invalid_request")
            old_description=old.get("description")
            old_version=color_version(old_description)
            if (color and (old_options is None or "music_script" in old_options or previous.get("action")!="light.turn_on")
                    or old_version in (2,3) and not color):
                raise Problem("selection_expired")
            # Explicit fixed/daylight transitions may revise the same UID;
            # never infer a downgrade from an omitted colour or a bad shape.
            prior_prefix="PilotSuite · Bestätigte Zonenregel · "+tag+COLOR_SUFFIXES.get(old_version,"")
            if (prev.get("entity_id")!=trigger_entity or prev.get("from")!=trigger["from"] or prev.get("to")!=trigger["to"]
                    or previous.get("target")!={"entity_id":retarget["entity_id"] if retarget is not None else target}
                    or old_description!=prior_prefix):
                raise Problem("selection_expired")
            if selected_lights is not None and previous.get("action")!=action:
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
    def _verified_binding(app, user, link, fields, expected, labels, selected_light_stamp=None, combined_color_stamp=None, replacement_light_stamp=None, replacement_rule_census=None, light_rule_binding=None, *, area_rebind=False):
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
            i=int(fields["lux"] is not None)
            if expected["conditions"][i:i+2]!=_clock_conditions(pair,proof,fields.get("time_offset_minutes",0)):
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
        if "time_helpers" in fields and "color_temperature" in fields:
            local={r["entity_id"]:r for r in rows["entities"] if zone[1] in r["labels"]}
            members=candidates(rows,app.marker)
            states={s["entity_id"]:s for s in rows["states"]}
            target,color=fields["target"],fields["color_temperature"]
            for member_eid in (target,color["manual_guard"]):
                if member_eid not in local:
                    raise Problem("rule_receipt_mismatch")
                member_key=(*zone,"registry:"+local[member_eid]["id"],member_eid)
                if member_key not in members or members[member_key]!=layout.members.get(member_key):
                    raise Problem("rule_receipt_mismatch")
            proof=_color_review(raw,rows,local,states,target,color,zone[1])
            if _combined_color_stamp(raw,local,states,target,color,proof)!=combined_color_stamp:
                raise Problem("rule_receipt_mismatch")
        is_light=fields["action"] in ("light.turn_on","light.turn_off")
        if is_light:
            if "edit" not in fields or "replace_light_target" in fields or area_rebind:
                _multi_room_light_guard(raw,rows,app.marker,*zone,fields)
            local={r["entity_id"]:r for r in rows["entities"] if zone[1] in r["labels"]}
            members=candidates(rows,app.marker)
            _,target_review=_scoped_target_review(app.key,raw,local,members,layout,*zone,fields["target"],fields["action"])
            current_binding,wanted_lights=_light_rule_binding(raw,local,members,layout,*zone,fields["target"],target_review)
            if current_binding!=light_rule_binding:
                raise Problem("rule_receipt_mismatch")
            if "light_targets" in fields:
                refs=_selected_light_refs(fields["light_targets"],fields["when"],fields["action"])
                if _selected_light_proof(raw,local,members,layout,*zone,fields["target"],refs,target_review)!=selected_light_stamp:
                    raise Problem("rule_receipt_mismatch")
        if "replace_light_target" in fields:
            replacement=_replacement_light_refs(fields["replace_light_target"],fields["when"],fields["action"])
            if _replacement_light_proof(app.key,raw,local,members,layout,*zone,replacement,fields["action"])!=replacement_light_stamp:
                raise Problem("rule_receipt_mismatch")
            _replacement_snapshot_proof(raw,members,layout,*zone,(replacement["entity_id"],fields["target"]))
            # A confirmed target-only edit does not certify the other
            # writers. Observe the same census once more, with just this
            # exact native definition expected to have changed.
            if not isinstance(replacement_rule_census,list):
                raise Problem("rule_receipt_mismatch")
            wanted=deepcopy(replacement_rule_census)
            edited=[r for r in wanted if r[0]==eid]
            if len(edited)!=1:
                raise Problem("rule_receipt_mismatch")
            edited[0][-1]=signature(expected)
        if is_light:
            # A post-write race can leave an active native path. Withhold
            # the receipt, never retry/roll back the write or label another
            # rule. Reuse the existing bounded native census on both sides
            # of the one intentional label update.
            observed={}
            actual=_automation_revision_review(raw,link,protected=(eid,),reviewed_configs=observed)
            if ("replace_light_target" in fields and actual!=wanted
                    or _competing_light_selection(observed,raw,eid,expected["triggers"][0]["entity_id"],
                        expected["triggers"][0]["to"],wanted_lights)):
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
                draft.pop("_light_rule_binding",None)
                draft.pop("_area_rebind",None)
                draft.pop("_selected_light_stamp",None)
                draft.pop("_combined_color_stamp",None)
                draft.pop("_replace_light_stamp",None)
                draft.pop("_replace_rule_census",None)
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
            light_binding=draft.get("_light_rule_binding")
            stamp=draft.get("_selected_light_stamp")
            color_stamp=draft.get("_combined_color_stamp")
            replacement_stamp=draft.get("_replace_light_stamp")
            replacement_census=draft.get("_replace_rule_census")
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
                    binding = self._verified_binding(app, user, link, fields, expected, [fields["label_id"]], stamp,color_stamp,replacement_stamp,replacement_census,light_binding,area_rebind=draft.get("_area_rebind") is True)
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
                    before = self._verified_binding(app, user, link, fields, expected, [], stamp,color_stamp,light_rule_binding=light_binding)
                    if before is None:
                        continue
                    eid, _ = before
                    if monotonic() >= previous[2]:
                        break
                    labels = [fields["label_id"]]
                    link.ask("config/entity_registry/update", entity_id=eid, labels=labels)
                    if self._verified_binding(app, user, link, fields, expected, labels, stamp,color_stamp,light_rule_binding=light_binding) != before:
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
