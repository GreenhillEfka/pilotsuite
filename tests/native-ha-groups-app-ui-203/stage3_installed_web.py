"""Actual installed product HTTP handler and source assets in loopback lab.

Only the Supervisor peer is represented by the authenticated test proxy.
All product actor/owner/ref checks, native Gateway reads, original-selection
route, UI bytes and native HA dialog remain genuine.
"""
from contextlib import contextmanager
from contextvars import ContextVar
from http import HTTPStatus
from http.server import ThreadingHTTPServer
import io
import json
import re
from pathlib import Path
import sys
import tempfile
from threading import RLock,Thread
from types import MappingProxyType

from projection_read import load_pinned_product
from stage2_app_worker import local_fixture_url
from n10_read_contract import GatewayBoundary, require
from stage3_isolation import isolated

READ_PATHS={"/snapshot","/zone-services","/original","/events"}


def reference(value,allowed):
    require(type(value) is dict and set(value)=={"entity_id","member_id","revision"}
            and value["entity_id"] in allowed
            and re.fullmatch(r"registry:[a-f0-9]{32}",str(value["member_id"]))
            and re.fullmatch(r"[a-f0-9]{64}",str(value["revision"])),"invalid fixture reference")


def phase_for(path,body,seed):
    require(type(body) is dict and path in READ_PATHS,"unknown installed App HTTP read")
    if path=="/snapshot":
        require(not body,"snapshot argument injection");return "snapshot"
    if path=="/events":
        require(set(body) in ({"ref"},{"ref","after"}) and type(body["ref"]) is str and body["ref"]
                and ("after" not in body or re.fullmatch(r"[a-f0-9]{64}",str(body["after"]))),
                "invalid event cursor")
        return "events"
    matches=[r for r in seed["rooms"] if r["zone_id"]==body.get("zone_id") and r["label"]==body.get("label_id")]
    require(len(matches)==1 and type(body.get("ref")) is str and 0<len(body["ref"])<=255,"wrong fixture-zone scope")
    room=matches[0]
    if path=="/original":
        require(set(body)=={"ref","zone_id","label_id","entity_id","member_id"}
                and room==seed["rooms"][0] and body["entity_id"]==seed["lux"]["entity"]
                and body["member_id"]=="registry:"+seed["lux"]["registry"],
                "foreign Original selection")
        return "original"
    mode=body.get("mode")
    if mode=="presence-source-review":
        require(set(body)=={"mode","zone_id","label_id","ref","anchor","selection"},
                "unexpected presence comparison arguments")
        reference(body["anchor"],{room["presence"]})
        require(body["anchor"]["member_id"]=="registry:"+room["presence_registry"],
                "wrong native presence anchor")
        choices=body["selection"]
        require(type(choices) is list and len(choices)<=len(room["presence_leaves"]),
                "invalid presence selection")
        for value in choices:reference(value,set(room["presence_leaves"]))
        require(len({v["entity_id"] for v in choices})==len({v["member_id"] for v in choices})==len(choices),
                "duplicate presence selection")
        return "zone-services/presence-source-review"
    if mode=="reference-role":
        require(set(body)=={"mode","zone_id","label_id","ref","role","selection"}
                and body["role"] in ("zone-presence","house-lux"),"unsupported reference role")
        allowed={room["presence"],*room["presence_leaves"]} if body["role"]=="zone-presence" else {seed["lux"]["entity"]}
        if body["selection"] is not None:reference(body["selection"],allowed)
        return "zone-services/reference-role"
    raise ValueError("unapproved installed App zone-services mode")


def send(data):
    print("STAGE3_APP:"+json.dumps(data,ensure_ascii=True,allow_nan=False),flush=True)


def main():
    isolated()
    seed=json.loads(sys.stdin.readline())
    root=Path(__file__).parent
    repo=Path(seed["product"]).resolve()
    m=json.loads((root/"product-source-n10.json").read_text())
    load_pinned_product(repo,root/"product-source-n10.json")
    import ha_gateway as gateway
    import pilotsuite_runtime as runtime
    assert Path(runtime.__file__).resolve()==repo/"pilotsuite/pilotsuite_runtime.py"
    assert set(runtime.ASSET_FILES)==set(m["asset_mapping"])
    assets={}
    for name,path in m["asset_mapping"].items():
        body=(repo/path).read_bytes()
        assert body
        assets["/"+name]=runtime.StaticResponse(HTTPStatus.OK,runtime.CONTENT_TYPES[Path(name).suffix],body)
    assets["/"]=assets["/index.html"]
    gateway.SOCKET=local_fixture_url("ws://127.0.0.1:"+str(seed["port"])+"/api/websocket")
    actual_connect=gateway.connect
    wire,forbidden,http=[],[],[]
    route_phase=ContextVar("fixture_gateway_route")
    serial=0
    guard=RLock()
    @contextmanager
    def connect(uri,**kw):
        nonlocal serial
        assert uri==gateway.SOCKET
        phase=route_phase.get()
        with guard:
            serial+=1
            connection=serial
        with actual_connect(uri,**kw) as actual:
            boundary=GatewayBoundary(actual,seed["token"],seed["owner"],phase,connection,
                                     seed["allowed_entities"],[],wire)
            try:
                yield boundary
                boundary.complete()
            except Exception:
                forbidden.append("Gateway connection failed or rejected")
                raise
    def no_blueprint(*args,**kw):
        forbidden.append("unexpected stored blueprint HTTP read")
        raise AssertionError("no other HTTP source in this test")
    gateway.connect=connect;gateway.blueprint_source=no_blueprint
    with tempfile.TemporaryDirectory(prefix="ps-native-ui-app-") as directory:
        app=gateway.InstalledApp({},Path(directory),seed["token"])
        real_handler=runtime.create_handler(MappingProxyType(assets),app)
        class Guard(real_handler):
            def checked_static(self,head=False):
                require(self.client_address[0]=="127.0.0.1","nonlocal fixture App")
                if self.path not in assets or self.headers.get_all("X-Remote-User-Id",[])!=[seed["owner"]]:
                    forbidden.append("unknown App static request")
                    return self._reply(HTTPStatus.FORBIDDEN,b'{"status":"blocked_fixture"}')
                return super().do_HEAD() if head else super().do_GET()
            def do_GET(self):return self.checked_static()
            def do_HEAD(self):return self.checked_static(True)
            def do_POST(self):
                assert self.client_address[0]=="127.0.0.1"
                path=self.path
                try:
                    require(self.headers.get_all("Transfer-Encoding",[])==[],"unsupported fixture transfer")
                    lengths=self.headers.get_all("Content-Length",[])
                    require(len(lengths)<=1 and (not lengths or lengths[0].isdecimal()),"invalid fixture body length")
                    length=int(lengths[0]) if lengths else 0
                    require(0<=length<=16384,"fixture body exceeds bounded read")
                    raw=self.rfile.read(length)
                    require(len(raw)==length,"incomplete fixture body")
                    body=json.loads(raw) if raw else {}
                    phase=phase_for(path,body,seed)
                    require(self.headers.get_all("X-Remote-User-Id",[])==[seed["owner"]],
                            "wrong fixture ingress actor")
                except (ValueError,TypeError,KeyError,UnicodeError):
                    with guard:http.append(dict(path=path,allowed=False,reason="fixture_request_denied"))
                    forbidden.append(path)
                    self._reply(HTTPStatus.FORBIDDEN,b'{"status":"blocked_fixture"}')
                    return
                with guard:http.append(dict(path=path,request=body,allowed=True,phase=phase))
                # Preserve actual body and current native actor/ref checks.
                mark=route_phase.set(phase)
                try:
                    self.rfile=io.BytesIO(raw)
                    super().do_POST()
                finally:route_phase.reset(mark)
        server=ThreadingHTTPServer(("127.0.0.1",0),Guard)
        thread=Thread(target=server.serve_forever,daemon=True);thread.start()
        send(dict(port=server.server_port))
        try:
            while line:=sys.stdin.readline():
                assert json.loads(line)=={"operation":"audit"}
                with guard:
                    data=dict(wire=wire,http=http,forbidden=forbidden,
                              write_plans=len(app.plans))
                    out=json.dumps(data,ensure_ascii=True,allow_nan=False)
                    assert seed["token"] not in out
                    print("STAGE3_APP:"+out,flush=True)
        finally:server.shutdown();server.server_close();thread.join(timeout=10)


if __name__=="__main__":main()
