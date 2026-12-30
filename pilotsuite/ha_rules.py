"""Create-only HA rules. HA owns the automation, scheduling and runtime.

Never upload a caller-supplied HA definition or change the configuration of an
existing automation. A receipt contains a hash, not a second editable rule.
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
from member_view import candidates

ID = re.compile(r"pilotsuite_v1_[a-f0-9]{40}")
TARGETS = {"scene.turn_on":"scene", "light.turn_on":"light",
           "light.turn_off":"light", "script.turn_on":"script"}


def signature(data):
    return sha256(json.dumps(data, sort_keys=True, allow_nan=False).encode()).hexdigest()


def config_request(key, uid, config=None):
    if not ID.fullmatch(uid):
        raise Problem("invalid_request")
    conn = HTTPConnection("supervisor", timeout=12)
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
    def __init__(self, directory):
        self.directory = directory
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

    def prepare(self, app, user, link, fields):
        if set(fields) != {"ref","zone_id","label_id","when","target","action","minutes","lux","below"}:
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
        raw = ha.read_view(lambda _,kind,**args:link.ask(kind,**args),None)
        rows = ha.narrow(raw,app.marker)
        if (zone,tag) not in valid_anchors(rows,app.marker):
            raise Problem("selection_expired")
        members = candidates(rows,app.marker)
        local = {r["entity_id"]:r for r in rows["entities"] if tag in r["labels"]}
        states = {s["entity_id"]:s for s in rows["states"]}
        anchor, = [e for e,r in local.items() if app.marker in r["labels"] and "ha-zone-"+r["id"]==zone]
        identities = []
        for eid in [anchor,target]+([lux] if lux else []):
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
            identities.append([eid,row["id"],row.get("device_id"),row.get("platform"),sorted(row["labels"])])
        domain,service = action.split(".")
        if not isinstance(link.ask("get_services").get(domain,{}).get(service),dict):
            raise Problem("unlisted")
        uid = "pilotsuite_v1_"+signature([zone,tag,when,target])[:40]
        if (any(s["entity_id"].startswith("automation.") and (s.get("attributes") or {}).get("id")==uid
                for s in raw["states"])
                or any(r["entity_id"].startswith("automation.") and r.get("unique_id")==uid
                       for r in raw["entities"])
                or config_request(app.key,uid) is not None):
            raise Problem("rule_exists")
        name, = [(r.get("name") or tag) for r in rows["labels"] if r["label_id"]==tag]
        trigger = {"trigger":"state","entity_id":anchor,
                   "from":"off" if when=="entered" else "on","to":"on" if when=="entered" else "off"}
        if minutes:
            trigger["for"] = {"minutes":minutes}
        conditions = [] if not lux else [{"condition":"numeric_state","entity_id":lux,"below":below}]
        label = "Präsenz beginnt" if when=="entered" else "Präsenz endet"
        cfg = {"alias":f"PilotSuite · {name[:60]} · {label} · {target[:70]}",
               "description":"PilotSuite · Bestätigte Zonenregel · "+tag,
               "triggers":[trigger],"conditions":conditions,
               "actions":[{"action":action,"target":{"entity_id":target}}],"mode":"single"}
        legacy = sorted((eid,row["id"],states[eid].get("state")) for eid,row in local.items()
                        if eid.startswith("automation."))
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
        draft = dict(rule_id=uid,definition=cfg,legacy_count=len(legacy),recreate=recreate)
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
            if (not previous or set(data) not in ({"ticket"},{"ticket","recreate"})
                    or ("recreate" in data and data["recreate"] is not True)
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
            if not draft["recreate"] and receipt.exists():
                raise Problem("rule_exists")
            link.human(user,owner=True)
            if monotonic()>=previous[2]:
                raise Problem("expired")
            expected=dict(cfg,id=uid)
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
