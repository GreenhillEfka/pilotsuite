"""N10/393 isolated protocol qualification; old general oracle UNCHANGED.

Origin and phase come from test-owned transport/HTTP boundaries, not from
untrusted packet fields. Only already evidenced reads are admitted. Any
unseen genuine frontend startup/detail query is a blocked test, never a
name-pattern-based exception.
"""
import json

GATEWAY_FIELDS={
    "config/label_registry/list","config/entity_registry/list",
    "config/area_registry/list","config/device_registry/list","get_states"
}
GATEWAY_PHASES={"snapshot","zone-services/reference-role","zone-services/presence-source-review",
                "original","events"}
HOST_PHASES={"bootstrap","workspace","original","cleanup"}
HOST_READS={"auth/current_user","get_config","get_states"}
HOST_EVENT_TYPES={"state_changed","entity_registry_updated","device_registry_updated",
                  "area_registry_updated","label_registry_updated"}


def require(ok,message):
    if not ok:raise ValueError(message)


def packet(req):
    require(type(req) is dict and type(req.get("id")) is int and 0<req["id"]<=9007199254740991
            and type(req.get("type")) is str,"exact native packet identity required")
    return req["type"]


def exact_keys(req,*extra):
    require(set(req)=={"id","type",*extra},"unexpected packet arguments")


def fixture_set(values):
    require(isinstance(values,(list,tuple,set,frozenset,dict)),"missing fixture scope")
    require(all(type(v) is str and v for v in values),"malformed fixture scope")
    result=set(values)
    return result


def check_gateway_request(phase, req, fixture_entities, fixture_rules, owner_confirmed=False):
    require(phase in GATEWAY_PHASES,"unknown Gateway route phase")
    kind=packet(req)
    if kind=="config/auth/list":
        exact_keys(req)
        return kind
    require(owner_confirmed is True,"Gateway owner not confirmed on this connection")
    if phase=="events":
        raise ValueError("unexpected additional Gateway events read")
    if kind in GATEWAY_FIELDS:
        exact_keys(req)
    elif kind=="config/entity_registry/get_entries" and phase=="snapshot":
        exact_keys(req,"entity_ids")
        ids=req["entity_ids"]
        require(type(ids) is list and 0<len(ids)<=1024
                and all(type(e) is str for e in ids)
                and ids==sorted(set(ids)) and set(ids)<=fixture_set(fixture_entities),
                "extended registry read outside exact admitted fixture identities")
    elif kind=="automation/config" and phase in ("snapshot","zone-services/presence-source-review"):
        exact_keys(req,"entity_id")
        require(type(req["entity_id"]) is str and req["entity_id"] in fixture_set(fixture_rules),
                "rule not independently admitted in fixture")
    else:
        raise ValueError("unapproved Gateway command: "+kind)
    return kind


def check_owner_reply(response,owner):
    require(type(owner) is str and owner and type(response) is dict and response.get("type")=="result"
            and response.get("success") is True and type(response.get("result")) is list,
            "native owner reply missing")
    matches=[r for r in response["result"] if isinstance(r,dict) and r.get("id")==owner]
    require(len(matches)==1,"native owner identity ambiguous")
    row=matches[0]
    require(row.get("is_active") is True and row.get("system_generated") is False
            and row.get("is_owner") is True,"current human owner required")
    return True


def check_host_request(phase, req, fixture_entities, original_entity, approved_subscriptions):
    require(phase in HOST_PHASES,"unknown native frontend phase")
    kind=packet(req)
    # Scope is explicit even before original is selected. Never activate a
    # non-fixture Original nor allow an Original-specific request by name guess.
    if phase=="original":
        require(type(original_entity) is str and original_entity in fixture_set(fixture_entities),
                "Original scope must be the verified fixture member")
    if kind in HOST_READS and phase!="cleanup":
        exact_keys(req)
    elif kind=="subscribe_events" and phase in ("workspace","original"):
        exact_keys(req,"event_type")
        require(type(req["event_type"]) is str and req["event_type"] in HOST_EVENT_TYPES,
                "wildcard/unknown native host event subscription")
    elif kind=="unsubscribe_events" and phase!="bootstrap":
        exact_keys(req,"subscription")
        require(isinstance(approved_subscriptions,(list,tuple,set,frozenset,dict))
                and all(type(v) is int and v>0 for v in approved_subscriptions)
                and type(req["subscription"]) is int and req["subscription"]>0
                and req["subscription"] in approved_subscriptions,
                "not an ACKed subscription of this native host connection")
    else:
        raise ValueError("unapproved/unproven native frontend command: "+kind)
    return kind


class GatewayBoundary:
    """Live native wire guard for one actual InstalledApp Gateway connection."""
    def __init__(self,socket,token,owner,phase,connection,fixtures,rules,trace):
        self.socket=socket; self.token=token; self.owner=owner; self.phase=phase
        self.connection=connection; self.fixtures=fixtures; self.rules=rules; self.trace=trace
        self.auth_required=False; self.sent_auth=False; self.authenticated=False; self.owner_confirmed=False
        self.pending={};self.seen=set();self.observed_registry={}
        self.failed=False;self.closed=False
        self.record("open")
    def record(self,kind,**fields):
        row={"origin":"installed_gateway","phase":self.phase,"connection":self.connection,
             "kind":kind,**fields}
        self.trace.append(row);return row
    def send(self,raw):
        require(not self.failed and not self.closed,"Gateway connection terminally failed or closed")
        try:
            self._send(raw)
        except Exception as exc:
            self.failed=True;self.owner_confirmed=False
            try:
                request=json.loads(raw)
                if type(request) is dict and "access_token" in request:
                    request={**request,"access_token":"<redacted>"}
            except (TypeError,ValueError):
                request={"invalid_json":True}
            self.record("terminal_send_failure",request=request,reason=str(exc))
            raise
    def _send(self,raw):
        req=json.loads(raw)
        require(type(req) is dict,"native packet object required")
        if req.get("type")=="auth":
            require(self.auth_required and not self.sent_auth and set(req)=={"type","access_token"}
                    and req["access_token"]==self.token,"wrong Gateway fixture auth lifecycle")
            self.sent_auth=True
            self.record("auth_send",request={"type":"auth","credential":"fixture-token-not-retained"})
        else:
            require(self.authenticated,"Gateway transport not authenticated")
            try:
                # The exact prior native registry reply is an independent
                # second requirement for a targeted extended read.
                kind=check_gateway_request(self.phase,req,self.fixtures,self.rules,self.owner_confirmed)
                if kind=="config/entity_registry/get_entries":
                    require(set(req["entity_ids"])<=set(self.observed_registry),
                            "target not present in this connection's native registry read")
                require(req["id"] not in self.seen,"duplicate Gateway request ID")
            except ValueError as exc:
                self.record("blocked",request=req,reason=str(exc));raise
            self.seen.add(req["id"])
            row=self.record("request",request=req);self.pending[req["id"]]=row
        self.socket.send(raw)
    def recv(self,**kw):
        require(not self.failed and not self.closed,"Gateway connection terminally failed or closed")
        try:
            return self._recv(**kw)
        except Exception:
            self.failed=True;self.owner_confirmed=False
            raise
    def _recv(self,**kw):
        raw=self.socket.recv(**kw);response=json.loads(raw)
        # Exact response frame retained before semantic validation, including
        # rejected/misbound packets. Synthetic auth token is never echoed.
        self.record("received_frame",response=response)
        require(type(response) is dict,"native reply object required")
        kind=response.get("type")
        if kind=="auth_required":
            require(not self.auth_required and not self.authenticated,"unexpected auth restart")
            self.auth_required=True;self.record("auth_required",response=response)
        elif kind=="auth_ok":
            require(self.sent_auth and not self.authenticated,"unexpected auth result")
            self.authenticated=True;self.record("auth_ok",response=response)
        else:
            require(kind=="result" and type(response.get("id")) is int and response["id"] in self.pending,
                    "unsolicited or misbound Gateway response")
            row=self.pending.pop(response["id"]);req=row["request"]
            self.record("response",response=response)
            if req["type"]=="config/auth/list":
                self.owner_confirmed=False
                self.owner_confirmed=check_owner_reply(response,self.owner)
            elif req["type"]=="config/entity_registry/list" and response.get("success") is True:
                result=response.get("result")
                require(type(result) is list,"invalid registry read")
                seen={r.get("entity_id"):r.get("id") for r in result if type(r) is dict}
                require(len(seen)==len(result) and None not in seen and
                        all(type(i) is str and i for i in seen.values()) and len(set(seen.values()))==len(seen),
                        "invalid or duplicated registry identities")
                self.observed_registry=seen
            elif req["type"]=="config/entity_registry/get_entries" and response.get("success") is True:
                result=response.get("result")
                require(type(result) is dict and set(result)<=set(req["entity_ids"]),
                        "unrequested extended registry response")
                require(all(v is None or type(v) is dict and v.get("entity_id")==k
                            and v.get("id")==self.observed_registry[k] for k,v in result.items()),
                        "extended registry identity mismatch")
        return raw
    def complete(self):
        require(not self.failed and not self.closed and self.authenticated and self.owner_confirmed and not self.pending,
                "Gateway channel not completely evidenced")
        self.closed=True;self.owner_confirmed=False
        self.record("close",pending=[])
