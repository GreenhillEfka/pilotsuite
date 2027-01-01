"""Explicit, action-capable Hermes Agent chat. No generic provider or tools."""
import asyncio
from dataclasses import dataclass,field
import json
from hashlib import sha256
import re
import ssl
from aiohttp import ClientConnectorCertificateError,ClientError,ClientSession,ClientTimeout,DummyCookieJar

from .hermes_catalog_tls import _BoundCatalogueTransport,catalogue_tls_context,MAX_BYTES
from .hermes_models_contract import DEFAULT_HERMES_BASE,ModelsRequest,canonical_base,valid_key

MODEL=re.compile(r'[A-Za-z0-9][A-Za-z0-9._:/-]{0,95}\Z')
MAX_TEXT=4000
MAX_UTF8=8192


def valid_text(value):
    return (type(value) is str and 0<len(value)<=MAX_TEXT and value.strip() and
            len(value.encode('utf-8','strict'))<=MAX_UTF8 and
            all(ord(c)>=32 or c in '\n\r\t' for c in value) and '\x7f' not in value)


def parse_json(raw):
    def pairs(items):
        result={}
        for key,value in items:
            if key in result:raise ValueError('duplicate field')
            result[key]=value
        return result
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=lambda _:(_ for _ in ()).throw(ValueError('invalid number')))


@dataclass(frozen=True)
class ChatRequest:
    origin:str
    model:str
    text:str=field(repr=False)
    key:str=field(repr=False)


class BoundManualTransport(_BoundCatalogueTransport):
    """Same fixed verified TLS as catalogue; no redirect, cookie, proxy or retry."""
    async def complete(self,request):
        try:
            if (type(request) is not ChatRequest or request.origin!=self._origin or
                not valid_key(request.key) or not MODEL.fullmatch(request.model) or not valid_text(request.text)):
                return 400,None
            # One explicit prompt. No history, system/Home Assistant prompt,
            # attachments, tools, session identifiers or metadata.
            body={'model':request.model,'messages':[{'role':'user','content':request.text}],
                  'stream':False,'max_tokens':512}
            async with ClientSession(timeout=ClientTimeout(total=25,connect=4),trust_env=False,
                    cookie_jar=DummyCookieJar(),auto_decompress=False) as session:
                async with session.post(self._origin+'/v1/chat/completions',ssl=self._tls,json=body,
                    headers={'Authorization':'Bearer '+request.key,'Accept':'application/json','Accept-Encoding':'identity'},
                    allow_redirects=False) as reply:
                    if reply.status!=200:return reply.status,None
                    if (reply.content_type!='application/json' or
                        reply.headers.get('Content-Encoding','identity').lower()!='identity' or
                        reply.content_length is not None and reply.content_length>MAX_BYTES):return 502,None
                    raw=bytearray()
                    async for chunk in reply.content.iter_chunked(4096):
                        raw.extend(chunk)
                        if len(raw)>MAX_BYTES:return 502,None
                    return 200,parse_json(raw)
        except ClientConnectorCertificateError:return 495,None
        except (ClientError,TimeoutError,ValueError,TypeError,AttributeError,OSError,RecursionError):return 502,None


def fixed_manual_transport(operator_ca=''):
    return BoundManualTransport(approved_origin=DEFAULT_HERMES_BASE,tls_context=catalogue_tls_context(operator_ca))


def catalogue_contains(payload,model,key):
    """True or False for a validated list, None for an invalid catalogue."""
    if type(payload) is not dict or payload.get('object')!='list' or type(payload.get('data')) is not list:
        return None
    rows=payload['data']
    if not 1<=len(rows)<=64:return None
    ids=[]
    for row in rows:
        item=row.get('id') if type(row) is dict else None
        if not isinstance(item,str) or not MODEL.fullmatch(item) or key in item or item in ids:return None
        ids.append(item)
    return model in ids


def message_result(payload,model,key):
    try:
        if type(payload) is not dict or payload.get('object')!='chat.completion' or payload.get('model')!=model:
            return None
        choices=payload.get('choices')
        if type(choices) is not list or len(choices)!=1:return None
        choice=choices[0]
        if (type(choice) is not dict or type(choice.get('index')) is not int or choice['index']!=0 or
            choice.get('finish_reason')!='stop' or set(choice)-{'index','finish_reason','message','logprobs'}):return None
        message=choice.get('message')
        if (type(message) is not dict or message.get('role')!='assistant' or
            set(message)-{'role','content','tool_calls','function_call','refusal','reasoning_content'} or
            any(message.get(name) not in (None,[]) for name in ('tool_calls','function_call','refusal','reasoning_content'))):return None
        text=message.get('content')
        if not valid_text(text) or key in text:return None
        # Treat as plain, untrusted text only. Never interpret returned JSON,
        # links, tool calls or claimed actions as commands or evidence.
        return {'status':'answered','provider':'hermes_agent','model':model,'text':text,
                'agent_side_effects_unknown':True}
    except (ValueError,TypeError,AttributeError,UnicodeError):return None


def request_revision(config_revision, model, request_id, text):
    """One exact manual prompt identity, not a transferable credential.

    Both explicit human transports bind to this same exact prompt identity.
    Neither the credential nor this revision is sent to the provider.
    """
    if (type(config_revision) is not str or not re.fullmatch(r'[a-f0-9]{64}',config_revision)
            or type(model) is not str or not MODEL.fullmatch(model)
            or type(request_id) is not str or not re.fullmatch(r'[a-f0-9]{32}',request_id)
            or not valid_text(text)):
        return None
    return sha256(json.dumps([config_revision,model,request_id,
        sha256(text.encode()).hexdigest()],separators=(',',':')).encode()).hexdigest()


async def run_manual_chat(*,origin,model,key,text,transport,current,diagnose=False):
    """Revalidate before catalogue, dispatch and delivery. Never retry/fallback."""
    dispatched=False
    def failed(status,reason):
        # Keep the native contract. The App can request a fixed classification,
        # never a provider body, identifier, endpoint or exception string.
        return {'status':reason if diagnose else status}
    try:
        if (not valid_key(key) or not MODEL.fullmatch(model) or not valid_text(text) or key in text or not await current()):
            return {'status':'authority_unavailable'}
        origin=canonical_base(origin)
        async with asyncio.timeout(30):
            status,models=await transport.read(ModelsRequest(origin,authorization='Bearer '+key))
            if not await current():return {'status':'authority_unavailable'}
            if status==495:return failed('tls_untrusted','hermes_catalog_tls')
            if status in (401,403):return failed('auth_failed','hermes_catalog_auth')
            if status!=200:return failed('model_unavailable','hermes_catalog_unavailable')
            found=catalogue_contains(models,model,key)
            if found is None:return failed('model_unavailable','hermes_catalog_invalid')
            if not found:return failed('model_unavailable','hermes_model_missing')
            dispatched=True
            status,payload=await transport.complete(ChatRequest(origin,model,text,key))
            # Provider could have acted even on timeout/unparseable output.
            # Post-check role and exact request lease even for failures.
            if not await current():return {'status':'authority_unavailable'}
            if status==495:return failed('tls_untrusted','hermes_chat_tls')
            if status in (401,403):return failed('auth_failed','hermes_chat_auth')
            if status!=200:return {'status':'outcome_unconfirmed'}
            return message_result(payload,model,key) or {'status':'outcome_unconfirmed'}
    except (ValueError,TypeError,TimeoutError,AttributeError,OSError,UnicodeError,RecursionError):
        if not dispatched:
            return failed('outcome_unconfirmed','hermes_catalog_unavailable')
        return {'status':'outcome_unconfirmed'}
