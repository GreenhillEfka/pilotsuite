"""One deliberate Ingress-admin Hermes model-catalogue probe.

No generic HA admin proxy, no model invocation, no provider choice. The only
stock Core user-list response is reduced immediately to the exact ingress actor.
"""
import asyncio
from dataclasses import dataclass,field
from hashlib import sha256
import json
import re
from aiohttp import ClientError, ClientSession, ClientTimeout, DummyCookieJar, TraceConfig, web

from .core.hermes_catalog_tls import fixed_local_catalogue_transport
from .core.hermes_models_contract import DEFAULT_HERMES_BASE, catalog_options_status, probe_models
from .core.hermes_manual_chat import MODEL, catalogue_contains, parse_json

PEER = "172.30.32.2"
INFO = f"http://{PEER}/info"
CORE = f"ws://{PEER}/core/websocket"
SUPERVISOR_VERSION = "2026.12.4"
CORE_VERSION = "2026.12.3"
LIMIT = 128 * 1024
ADMIN = "system-admin"
NO_STORE = {"Cache-Control":"no-store"}
ACTOR = re.compile(r"[0-9a-f]{32}")


def ingress_actor(request, settings):
    transport = request.transport
    peer = transport.get_extra_info("peername") if transport is not None else None
    if (not settings.canonical_build or settings.ingress_allowed_peers != (PEER,)
            or request.remote != PEER or not isinstance(peer,tuple) or peer[0] != PEER
            or not settings.supervisor_token or settings.ha_ws_url != "ws://supervisor/core/websocket"):
        return None
    ids=request.headers.getall("X-Remote-User-Id",[])
    groups=request.headers.getall("X-Remote-User-Groups",[])
    if (len(ids)!=1 or not ACTOR.fullmatch(ids[0]) or len(groups)!=1
            or len(groups[0])>512 or ADMIN not in groups[0].split(",")):
        return None
    return ids[0]


def current_human_admin(rows, actor):
    if type(rows) is not list or len(rows)>512:return False
    matches=[row for row in rows if type(row) is dict and row.get("id")==actor]
    if len(matches)!=1:return False
    row=matches[0];groups=row.get("group_ids")
    return (row.get("is_active") is True and row.get("system_generated") is False
            and type(groups) is list and (row.get("is_owner") is True or ADMIN in groups))


def versions_match(payload):
    if type(payload) is not dict or payload.get("result")!="ok":return False
    data=payload.get("data")
    return (type(data) is dict and data.get("supervisor")==SUPERVISOR_VERSION
            and data.get("homeassistant")==CORE_VERSION)


async def _reject_redirect(*_):
    raise ValueError("redirect refused")


def confirmed_native_panel(panels):
    """Only the exact current PilotSuite native route, never an arbitrary URL."""
    if type(panels) is not dict or len(panels)>256:return False
    panel=panels.get("pilotsuite-zone")
    if type(panel) is not dict or panel.get("url_path")!="pilotsuite-zone" or panel.get("component_name")!="custom":return False
    # The hidden compatibility route shares protocol/module with the real
    # native product, but is not a deliberately enrolled native entry.
    if (panel.get("title")!="PilotSuite" or panel.get("require_admin") is not True
            or panel.get("default_visible") is not True or panel.get("show_in_sidebar") is not True):return False
    config=panel.get("config")
    if type(config) is not dict or type(config.get("pilotsuite_control_protocol")) is not int or config["pilotsuite_control_protocol"]!=3:return False
    custom=config.get("_panel_custom")
    return (type(custom) is dict and custom.get("name")=="ps-zone-action" and
            custom.get("module_url")=="/pilotsuite-single-action/zone-v27.js" and
            custom.get("embed_iframe") is False and custom.get("trust_external") is False)


async def verify_admin(token, actor, *, native_panel=False):
    """Fixed documented Supervisor/Core endpoints, existing app grant only."""
    trace=TraceConfig();trace.on_request_redirect.append(_reject_redirect)
    try:
        async with asyncio.timeout(5):
            async with ClientSession(timeout=ClientTimeout(total=4),trust_env=False,
                    cookie_jar=DummyCookieJar(),trace_configs=[trace],auto_decompress=False) as session:
                async with session.get(INFO,headers={"Authorization":"Bearer "+token,
                      "Accept":"application/json","Accept-Encoding":"identity"},allow_redirects=False) as reply:
                    if (reply.status!=200 or reply.content_type!="application/json" or
                            reply.headers.get("Content-Encoding","identity").lower()!="identity"):return False
                    raw=bytearray()
                    async for chunk in reply.content.iter_chunked(4096):
                        raw.extend(chunk)
                        if len(raw)>LIMIT:return False
                    if not versions_match(json.loads(raw)):return False
                async with session.ws_connect(CORE,max_msg_size=LIMIT) as socket:
                    challenge=await socket.receive_json()
                    if challenge.get("type")!="auth_required" or challenge.get("ha_version")!=CORE_VERSION:return False
                    await socket.send_json({"type":"auth","access_token":token})
                    auth=await socket.receive_json()
                    if auth.get("type")!="auth_ok" or auth.get("ha_version")!=CORE_VERSION:return False
                    await socket.send_json({"id":1,"type":"config/auth/list"})
                    reply=await socket.receive_json()
                    if not (reply.get("id")==1 and reply.get("type")=="result" and reply.get("success") is True
                            and current_human_admin(reply.get("result"),actor)):return False
                    if not native_panel:return True
                    # The stock get_panels response is reduced immediately to
                    # one exact native descriptor. No user identity, panel data,
                    # credentials or URL are exposed to the browser.
                    await socket.send_json({"id":2,"type":"get_panels"})
                    reply=await socket.receive_json()
                    if not (reply.get("id")==2 and reply.get("type")=="result" and reply.get("success") is True
                            and confirmed_native_panel(reply.get("result"))):return False
                    await socket.send_json({"id":3,"type":"config/auth/list"})
                    reply=await socket.receive_json()
                    return (reply.get("id")==3 and reply.get("type")=="result" and reply.get("success") is True
                            and current_human_admin(reply.get("result"),actor))
    except (ClientError,TimeoutError,ValueError,TypeError,AttributeError,OSError,RecursionError):
        return False


def _configured_record(settings):
    try:
        with settings.options_path.open("rb") as source:
            raw=source.read(LIMIT+1)
        if len(raw)>LIMIT:return None
        options=parse_json(raw)
        if catalog_options_status(options)!="configured":return None
        key=options["styx_hermes_catalog_key"]
        # Never route a different service's key to Hermes.
        if key in (settings.supervisor_token,options.get("styx_assist_key"),options.get("styx_assist_hermes_key"),
                   options.get("styx_litellm_key")):return None
        return raw,options,(key,options.get("styx_hermes_catalog_ca",""))
    except (ValueError,TypeError,AttributeError,KeyError,OSError,RecursionError):
        return None


def configured_credentials(settings):
    record=_configured_record(settings)
    return record[2] if record is not None else None


@dataclass(frozen=True)
class CatalogueSnapshot:
    credentials:tuple=field(repr=False)
    revision:str=field(repr=False)
    selection_state:str
    model:str|None=field(repr=False)


def _catalogue_snapshot(settings):
    """One read of the only App options; no provider IDs or secrets projected."""
    record=_configured_record(settings)
    if record is None:return None
    raw,options,credentials=record
    alias=options.get('styx_hermes_manual_profile','')
    state='unselected' if alias=='' else 'invalid'
    model=None
    # The existing configured alias is checked internally against the one
    # deliberate catalogue response. Never publish an alias or infer a default.
    passwords=(credentials[0],settings.supervisor_token,options.get('styx_assist_key'),
               options.get('styx_assist_hermes_key'),options.get('styx_litellm_key'))
    if (type(alias) is str and MODEL.fullmatch(alias) and '://' not in alias and
            not re.fullmatch(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',alias) and
            not any(type(secret) is str and secret and secret in alias for secret in passwords)):
        state='configured';model=alias
    return CatalogueSnapshot(credentials,sha256(raw).hexdigest(),state,model)


def register_hermes_catalogue(app,settings):
    if not settings.canonical_build:return
    gate=asyncio.Lock()

    async def probe(request):
        actor=ingress_actor(request,settings)
        if (actor is None or request.query or request.can_read_body
                or request.headers.getall("X-PilotSuite-Chat",[])!=["1"]
                or request.headers.get("Sec-Fetch-Site") not in (None,"same-origin")):
            return web.json_response({"status":"denied"},status=403,headers=NO_STORE)
        if gate.locked():
            return web.json_response({"status":"busy"},status=429,headers=NO_STORE)
        async with gate:
            if not await verify_admin(settings.supervisor_token,actor):
                return web.json_response({"status":"authority_unavailable"},status=403,headers=NO_STORE)
            snapshot=_catalogue_snapshot(settings)
            if snapshot is None:
                return web.json_response({"status":"not_configured"},headers=NO_STORE)
            ingress_transport=request.transport
            if ingress_transport is None or ingress_transport.is_closing():
                return web.json_response({"status":"unavailable"},headers=NO_STORE)
            key,operator_ca=snapshot.credentials
            try:
                transport=fixed_local_catalogue_transport(operator_ca)
            except ValueError:
                return web.json_response({"status":"invalid_ca"},headers=NO_STORE)
            matched=None
            async def read_once(model_request):
                nonlocal matched
                status,payload=await transport.read(model_request)
                if status==200 and snapshot.model is not None:
                    matched=catalogue_contains(payload,snapshot.model,key)
                return status,payload
            result=await probe_models(configured_origin=DEFAULT_HERMES_BASE,requested_origin=DEFAULT_HERMES_BASE,
                                     key=key,read_models=read_once)
            # Bind a positive return to the same exact configuration bytes,
            # not merely the password and CA. A changed model or other option
            # while the catalogue is held cannot receive a stale confirmation.
            if (not await verify_admin(settings.supervisor_token,actor) or _catalogue_snapshot(settings)!=snapshot
                    or ingress_actor(request,settings)!=actor or request.transport is not ingress_transport
                    or ingress_transport.is_closing()):
                return web.json_response({"status":"authority_unavailable"},status=403,headers=NO_STORE)
            if result.get('status')=='connected':
                if snapshot.selection_state=='invalid':result={**result,'configured_model':'invalid'}
                elif snapshot.selection_state=='configured':
                    if type(matched) is not bool:return web.json_response({'status':'unavailable'},headers=NO_STORE)
                    result={**result,'configured_model':'matched' if matched else 'missing'}
            return web.json_response(result,headers=NO_STORE)

    app.router.add_post("/api/v1/chat/hermes-models",probe)
