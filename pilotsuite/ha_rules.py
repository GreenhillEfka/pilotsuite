"""Create and revise explicitly confirmed PilotSuite rules. HA owns the automation, scheduling and runtime.

Only the exact receipt-backed, unchanged native definition can be revised.
A receipt contains a hash. HA remains the sole editable definition.
"""
from http.client import HTTPConnection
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


def _valid_options(options, when, action):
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
    if "time_window" in options:
        # HA evaluates local [after, before) when the trigger fires, including overnight.
        window = options["time_window"]
        conditions.append({"condition":"time", "after":window["after"]+":00", "before":window["before"]+":00"})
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
        if conditions and conditions[-1].get("condition") == "time":
            options["time_window"] = {k:conditions[-1][k][:5] for k in ("after", "before")}
            conditions = conditions[:-1]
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
        if (set(fields)-{"edit","helpers","time_window","music_script","presence_source"} != required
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
        options = {k: fields[k] for k in ("time_window", "music_script") if k in fields}
        if not _valid_options(options, when, action):
            raise Problem("invalid_request")
        music = options.get("music_script")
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
        helper_values = {}
        helper_roles = {eid: role for role, eid in helpers.items()}
        for eid in [anchor,target,*group]+([lux] if lux else [])+sorted(helper_roles)+([music] if music else []):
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
            if eid == music:
                source = next(r for r in raw["entities"] if r["entity_id"] == eid)
                unique = source.get("unique_id")
                if (row.get("platform") != "script" or tag not in source["labels"]
                        or states[eid].get("state") not in ("on", "off")
                        or not isinstance(unique, str) or not unique or unique != unique.strip()
                        or any(r["entity_id"] != eid and r["entity_id"].startswith("script.")
                               and r.get("unique_id") == unique for r in raw["entities"])):
                    raise Problem("selection_expired")
                identities.append([eid, unique, states[eid]["state"], states[eid].get("last_updated")])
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
        domain,service = action.split(".")
        services = link.ask("get_services")
        if (not isinstance(services.get(domain,{}).get(service),dict)
                or (music and not isinstance(services.get("script",{}).get("turn_on"),dict))):
            raise Problem("unlisted")
        if music:
            # The stock script/config response has no revision. Bind its exact
            # definition privately to this preview, never send its content to the UI.
            result = link.ask("script/config", entity_id=music)
            config = result.get("config") if isinstance(result, dict) else None
            if not isinstance(config, dict) or not isinstance(config.get("sequence"), (dict, list)):
                raise Problem("selection_expired")
            identities.append([music, signature(config)])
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
               "description":"PilotSuite · Bestätigte Zonenregel · "+tag, **steps, "mode":"single"}
        preview = {"helper_values": helper_values} if helpers else {}
        legacy = sorted((eid,row["id"],states[eid].get("state")) for eid,row in local.items()
                        if eid.startswith("automation."))
        if editing:
            # Keep HA id, trigger direction, source, zone and target fixed. A
            # renamed target, new scene or changed owner needs a new review.
            prev=old.get("triggers",[{}])[0]
            previous = old["actions"][0]
            if "parallel" in previous:
                if _declaration(old, local) is None:
                    raise Problem("selection_expired")
                previous = previous["parallel"][0]["sequence"][0]
            if (prev.get("entity_id")!=trigger_entity or prev.get("from")!=trigger["from"] or prev.get("to")!=trigger["to"]
                    or previous.get("target")!={"entity_id":target}
                    or old.get("description")!=cfg["description"]):
                raise Problem("selection_expired")
            cfg["alias"]=old["alias"]
            if dict(cfg,id=uid)==old:
                raise Problem("invalid_request")
            return (dict(rule_id=uid,definition=cfg,legacy_count=len(legacy),recreate=False,editing=editing,**preview),
                    signature([uid,cfg,identities,legacy,edit]))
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
        return draft, signature([uid,cfg,identities,legacy,recreate])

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
                    row,=[r for r in link.ask("config/entity_registry/list")
                          if r["entity_id"]==eid or (r["entity_id"].startswith("automation.")
                                                   and r.get("unique_id")==uid)]
                    layout=app.layouts[user]
                    if (row["entity_id"]!=eid or row.get("platform")!="automation" or row.get("unique_id")!=uid
                            or row.get("hidden_by") or row.get("disabled_by") or row.get("labels")!=[fields["label_id"]]
                            or layout.ref!=fields["ref"] or layout.until<=monotonic()
                            or (fields["zone_id"],fields["label_id"],"registry:"+row["id"],eid) not in layout.members
                            or config_request(app.key,uid)!=expected):
                        return {"status":"rule_uncertain"}
                    link.human(user,owner=True)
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
                if draft["recreate"]:
                    if not self.managed(expected):
                        return {"status":"rule_uncertain"}
                else:
                    with receipt.open("x") as f:
                        f.write(signature(expected))
            except Exception:
                return {"status":"rule_uncertain"}
            # HA reloads asynchronously. Only a *new*, uniquely identified
            # automation with no prior labels is eligible for the selected tag.
            try:
                for pause in (0,.25,.5,1,1.5):
                    if pause:
                        sleep(pause)
                    found = [s for s in link.ask("get_states") if s["entity_id"].startswith("automation.")
                             and (s.get("attributes") or {}).get("id")==uid]
                    if not found:
                        continue
                    state,=found
                    eid=state["entity_id"]
                    row,=[r for r in link.ask("config/entity_registry/list") if r["entity_id"]==eid]
                    if (row.get("platform")!="automation" or row.get("labels")!=[]
                            or link.ask("automation/config",entity_id=eid).get("config")!=expected):
                        break
                    link.human(user,owner=True)
                    link.ask("config/entity_registry/update",entity_id=eid,labels=[fields["label_id"]])
                    after,=[r for r in link.ask("config/entity_registry/list") if r["entity_id"]==eid]
                    if after.get("id")==row["id"] and after.get("labels")==[fields["label_id"]]:
                        return {"status":"rule_created","entity_id":eid}
                    break
            except Exception:
                pass
            return {"status":"rule_saved_unverified","rule_id":uid}
