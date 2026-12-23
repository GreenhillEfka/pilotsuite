"""Dormant manual chat route, not a generic HA credential/admin proxy.

A trusted native bridge must independently attest the exact live human HA
session. Ingress user headers and Core user-list checks do not prove that the
individual session is still valid. No production bridge is installed.
"""
import asyncio
from dataclasses import dataclass,field
from hashlib import sha256
import json
import re
from time import monotonic

from aiohttp import web
from . import hermes_catalog_api as catalog
from .core.hermes_manual_chat import MODEL,valid_text,parse_json,fixed_manual_transport,run_manual_chat
from .core.hermes_models_contract import DEFAULT_HERMES_BASE

MANUAL_CHAT_READY=False
PATH='/api/v1/chat/hermes-manual'
SCOPE='hermes_manual_single_prompt'
MAX_REQUEST=12000


@dataclass(frozen=True)
class ManualAuthority:
    actor:str
    session:str=field(repr=False)
    role:str
    scope:str
    revision:str
    expires:float


def configured_profile(settings):
    try:
        credentials=catalog.configured_credentials(settings)
        if credentials is None:return None
        with settings.options_path.open('rb') as source:raw=source.read(catalog.LIMIT+1)
        if len(raw)>catalog.LIMIT:return None
        options=parse_json(raw)
        model=options.get('styx_hermes_manual_profile')
        if (options.get('styx_hermes_manual_enabled') is not True or type(model) is not str or
            not MODEL.fullmatch(model) or credentials[0] in model or
            options.get('styx_hermes_catalog_key')!=credentials[0] or options.get('styx_hermes_catalog_ca','')!=credentials[1] or
            catalog.configured_credentials(settings)!=credentials):return None
        # Revision is bound to the exact provisioned configuration; not returned
        # to browser or persisted, no credential duplicated.
        return model,credentials,sha256(raw).hexdigest()
    except (ValueError,TypeError,OSError,AttributeError,RecursionError):return None


def request_revision(config_revision, model, request_id, text):
    """One exact manual prompt identity, not a transferable credential.

    Share the calculation with a *future independently attested* App challenge
    preparer. Neither the text nor the provisioned configuration leaves App.
    """
    if (type(config_revision) is not str or not re.fullmatch(r'[a-f0-9]{64}',config_revision)
            or type(model) is not str or not MODEL.fullmatch(model)
            or type(request_id) is not str or not re.fullmatch(r'[a-f0-9]{32}',request_id)
            or not valid_text(text)):
        return None
    return sha256(json.dumps([config_revision,model,request_id,
        sha256(text.encode()).hexdigest()],separators=(',',':')).encode()).hexdigest()


def register_hermes_manual_chat(app,settings,*,session_authority=None):
    if not settings.canonical_build:return
    gate=asyncio.Lock()
    consumed={}
    request_id_pattern=re.compile(r'[a-f0-9]{32}\Z')

    def reply(status,code=200):
        return web.json_response({'status':status},status=code,headers=catalog.NO_STORE)

    async def send(request):
        actor=catalog.ingress_actor(request,settings)
        if (actor is None or request.query or request.headers.getall('X-PilotSuite-Chat',[])!=['1'] or
            request.headers.get('Sec-Fetch-Site') not in (None,'same-origin') or
            request.content_type!='application/json' or request.headers.get('Content-Encoding','identity').lower()!='identity'):
            return reply('denied',403)
        if MANUAL_CHAT_READY is not True or session_authority is None:
            return reply('session_unverified',403)
        if gate.locked():return reply('busy',429)
        async with gate:
            try:
                raw=bytearray()
                if request.content_length is not None and request.content_length>MAX_REQUEST:return reply('invalid_request',400)
                async with asyncio.timeout(3):
                    async for chunk in request.content.iter_chunked(2048):
                        raw.extend(chunk)
                        if len(raw)>MAX_REQUEST:return reply('invalid_request',400)
                body=parse_json(raw)
                if (type(body) is not dict or set(body)!={'model','text','confirmed_agent','request_id'} or
                    body['confirmed_agent'] is not True or not valid_text(body['text']) or
                    type(body['request_id']) is not str or not request_id_pattern.fullmatch(body['request_id']) or
                    type(body['model']) is not str or not MODEL.fullmatch(body['model'])):
                    return reply('invalid_request',400)
            except (ValueError,TypeError,TimeoutError,AttributeError,UnicodeError,RecursionError):return reply('invalid_request',400)
            profile=configured_profile(settings)
            if profile is None or profile[0]!=body['model']:return reply('not_configured',403)
            model,credentials,config_revision=profile
            if credentials[0] in body['text'] or settings.supervisor_token in body['text']:
                return reply('invalid_request',400)
            # Bind lease to this one explicit request, without giving the
            # authority adapter the prompt or provider credential.
            revision=request_revision(config_revision,model,body['request_id'],body['text'])
            if revision is None:return reply('invalid_request',400)
            transport=request.transport
            try:
                async with asyncio.timeout(3):lease=await session_authority(request,actor,revision)
            except Exception:return reply('authority_unavailable',403)
            if (type(lease) is not ManualAuthority or lease.actor!=actor or type(lease.session) is not str or
                not lease.session or lease.role!='human_admin' or lease.scope!=SCOPE or lease.revision!=revision or
                not monotonic()<lease.expires<=monotonic()+60):return reply('authority_unavailable',403)
            now=monotonic()
            for old,expiry in list(consumed.items()):
                if expiry<=now:consumed.pop(old,None)
            replay=(lease.actor,lease.session,body['request_id'])
            if replay in consumed or len(consumed)>=128:return reply('request_already_used',409)
            # Record before any provider interaction and never retry a used
            # receipt. Retain for ten minutes, independent of lease expiry.
            consumed[replay]=now+600

            async def current():
                try:
                    if (transport is None or transport.is_closing() or request.transport is not transport or
                        monotonic()>=lease.expires or catalog.ingress_actor(request,settings)!=actor or
                        configured_profile(settings)!=profile):return False
                    async with asyncio.timeout(3):latest=await session_authority(request,actor,revision)
                    if latest!=lease or not await catalog.verify_admin(settings.supervisor_token,actor):return False
                    async with asyncio.timeout(3):latest=await session_authority(request,actor,revision)
                    if latest!=lease:return False
                    return (request.transport is transport and not transport.is_closing() and monotonic()<lease.expires
                        and catalog.ingress_actor(request,settings)==actor and configured_profile(settings)==profile)
                except Exception:return False

            try:adapter=fixed_manual_transport(credentials[1])
            except ValueError:return reply('invalid_ca')
            result=await run_manual_chat(origin=DEFAULT_HERMES_BASE,model=model,key=credentials[0],
                text=body['text'],transport=adapter,current=current)
            return web.json_response(result,status=403 if result['status']=='authority_unavailable' else 200,
                headers=catalog.NO_STORE)

    app.router.add_post(PATH,send)
