"""Actual product Gateway on the test-only Core loopback socket.

Separate pinned product venv, not the Core pytest venv. Product performs
native auth, owner checks, registry reads and snapshot/zone-services.
The transport guard forwards real read requests and records real replies:
no canned data, Options adapter or production write capability.
"""
from contextlib import contextmanager
from importlib import import_module
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import urlsplit
import json
import os
import re
import subprocess
import sys

from projection_read import load_pinned_product

READ_COMMANDS = frozenset({
    "config/auth/list", "config/entity_registry/list", "config/entity_registry/get_entries",
    "config/device_registry/list", "config/area_registry/list", "config/label_registry/list",
    "get_states", "automation/config", "get_services",
})


def isolated():
    assert hasattr(os,"geteuid") and os.geteuid()!=0,"unprivileged isolated lab required"
    links=subprocess.check_output(["/usr/sbin/ip","-o","link","show"],text=True,timeout=10).splitlines()
    assert len(links)==1 and re.match(r"^\d+: lo:",links[0]),"loopback-only network required"
    for family in ("-4","-6"):
        assert not subprocess.check_output(
            ["/usr/sbin/ip",family,"route","show","default"],text=True,timeout=10).strip()


def local_fixture_url(value):
    parsed=urlsplit(value)
    assert parsed.scheme=="ws" and parsed.hostname is not None
    assert ip_address(parsed.hostname).is_loopback
    assert parsed.path=="/api/websocket" and parsed.port and parsed.port>=1024
    assert parsed.username is parsed.password is None and not parsed.query and not parsed.fragment
    return value


class ReadBoundary:
    def __init__(self, socket, token, traces, handshakes, forbidden, entities, automations):
        self.socket=socket
        self.token=token
        self.traces=traces
        self.handshakes=handshakes
        self.forbidden=forbidden
        self.entities=entities
        self.automations=automations
        self.pending={}
        self.auth_sent=False
        self.auth_ok=False

    def send(self, raw):
        request=json.loads(raw)
        kind=request.get("type")
        if kind=="auth":
            assert not self.auth_sent and set(request)=={"type","access_token"}
            assert request["access_token"]==self.token
            self.auth_sent=True
            # Never retain the fixture bearer token in any trace or result.
            self.handshakes.append("auth")
        else:
            legal=kind in READ_COMMANDS and self.auth_ok
            if kind=="automation/config":
                legal=legal and request.get("entity_id") in self.automations
            elif kind=="config/entity_registry/get_entries":
                selected=request.get("entity_ids")
                legal=legal and isinstance(selected,list) and set(selected)<=self.entities
            if not legal:
                self.forbidden.append(kind)
                raise AssertionError("unapproved native command during read stage")
            ident=request.get("id")
            assert type(ident) is int and ident not in self.pending
            row={"channel":"ws","request":request}
            self.pending[ident]=row
            self.traces.append(row)
        self.socket.send(raw)

    def recv(self, **kw):
        raw=self.socket.recv(**kw)
        value=json.loads(raw)
        kind=value.get("type")
        if kind=="auth_required":
            self.handshakes.append(kind)
        elif kind=="auth_ok":
            assert self.auth_sent
            self.handshakes.append(kind)
            self.auth_ok=True
        else:
            assert kind=="result" and value.get("id") in self.pending
            self.pending.pop(value["id"])["response"]=value
        return raw

    def complete(self):
        assert self.auth_sent and self.auth_ok and not self.pending


def main():
    isolated()
    request=json.load(sys.stdin)
    root=Path(sys.argv[1]).resolve()
    store=Path(request["app_store"])
    assert not store.exists() and not store.is_symlink()
    store.mkdir(mode=0o700)
    repo=Path(request["product"]).resolve()
    assert not store.resolve().is_relative_to(repo) and not repo.is_relative_to(store.resolve())
    product=load_pinned_product(repo,root/"product-source-gateway.json")
    gateway=import_module("ha_gateway")
    expected=repo/"pilotsuite"
    for name in ("ha_gateway","ha_insights","ha_camera","ha_macro_roles","styx_chat",
                 "pilotsuite","pilotsuite.core","pilotsuite.core.hermes_catalog_tls",
                 "pilotsuite.core.hermes_manual_chat","pilotsuite.core.hermes_models_contract",
                 "pilotsuite.core.w08_window_reference"):
        actual=Path(import_module(name).__file__).resolve()
        assert actual.is_relative_to(expected), f"non-product import: {name}"
    # Real product channel/connect/Link/auth; route only to fixture server.
    gateway.SOCKET=local_fixture_url(request["ws_url"])
    original_connect=gateway.connect
    trace,handshakes,forbidden=[],[],[]
    entities=set(request["allowed_entities"])
    automations=set(request["allowed_automations"])

    @contextmanager
    def connect(uri,**kw):
        assert uri==gateway.SOCKET
        with original_connect(uri,**kw) as actual:
            boundary=ReadBoundary(actual,request["fixture_token"],trace,handshakes,
                                  forbidden,entities,automations)
            yield boundary
            boundary.complete()

    def forbidden_blueprint(*args,**kw):
        forbidden.append("unexpected stored blueprint HTTP read")
        raise AssertionError("unexpected external read; fixture is literal automation")
    gateway.connect=connect
    gateway.blueprint_source=forbidden_blueprint
    app=gateway.InstalledApp({"zone_marker":request["marker"]},store,request["fixture_token"])
    user,scope=request["owner"],"/ps-test-only"
    snap=app.snapshot(user,scope=scope)
    assert snap["status"]=="supplied"
    role=next(r for r in snap["rows"]["reference_roles"] if r["label_id"]==request["zone_label"])
    pair={k:role[k] for k in ("zone_id","label_id")}
    ctx=snap["rows"]["house_context"]
    lux=next(r for r in ctx["lux_candidates"] if r["entity_id"]==request["lux_anchor"])
    ref=product.ha_reference_roles.ref
    house_reply=app.workspace(user,scope,"/zone-services",dict(
        mode="reference-role",ref=snap["layout_ref"],role="house-lux",**pair,selection=ref(lux)))
    picks=[ref(next(r for r in role["candidates"] if r["entity_id"]==eid))
           for eid in request["presence_selection"]]
    presence_reply=app.workspace(user,scope,"/zone-services",dict(
        mode="presence-source-review",ref=snap["layout_ref"],**pair,
        anchor=ref(role["configured_reference"]),selection=picks))
    assert not forbidden and not app.plans,"read path must not issue a write plan"
    assert all("response" in item for item in trace)
    assert handshakes==["auth_required","auth","auth_ok"]*3
    output={"house_lux":lux,"house_observation":ctx["sources"]["lux"],
            "presence_role":role,"house_reply":house_reply,"presence_reply":presence_reply,
            "programs":snap["rows"]["programs"],"trace":trace,"handshakes":handshakes,
            "forbidden":forbidden,"write_plan_count":len(app.plans)}
    serialized=json.dumps(output,ensure_ascii=True,allow_nan=False)
    assert request["fixture_token"] not in serialized
    print(serialized)


if __name__=="__main__":
    main()
