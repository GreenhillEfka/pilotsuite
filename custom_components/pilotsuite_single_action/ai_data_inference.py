"""Bounded, tool-free, global local inference transport. No HA data or credentials."""
from dataclasses import dataclass
from ipaddress import IPv4Address, IPv4Network
import asyncio
import json
from math import isfinite
import re

from .native_ai_task_contract import DataTask, TaskUnavailable, _valid_request, _validate_data

KIND = "ai_data_inference_v1"
UNIQUE_ID = "pilotsuite_ai_data_inference_v1"
_MODEL = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80}(?::[a-zA-Z0-9][a-zA-Z0-9_.-]{0,80})")
# Deliberately omit link-local, multicast, public, names and IPv6 aliases.
_LOCAL = tuple(IPv4Network(value) for value in ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
_MAX_REPLY = 65536
_TIMEOUT = 20


@dataclass(frozen=True, slots=True)
class InferenceProfile:
    host: str
    model: str

    @property
    def url(self):
        return f"http://{self.host}:11434/api/generate"


def profile_from_data(data):
    """Only a globally confirmed dedicated local Ollama inference profile."""
    try:
        if set(data) != {"kind", "host", "model", "global_confirm", "local_inference_confirm"}:
            return None
        if (data['kind'] != KIND or data['global_confirm'] is not True
                or data['local_inference_confirm'] is not True):
            return None
        host, model = data['host'], data['model']
        if type(host) is not str or type(model) is not str or not _MODEL.fullmatch(model):
            return None
        # Cloud models are not local inference. No provider namespace/model URI.
        if any(part in model.lower() for part in ("cloud", "remote", "latest-cloud")):
            return None
        ip = IPv4Address(host)
        if str(ip) != host or not any(ip in network for network in _LOCAL) or ip.is_multicast or ip.is_unspecified:
            return None
        # Reject the network/broadcast edges of each admitted block; no DNS.
        if any(ip in (network.network_address, network.broadcast_address) for network in _LOCAL):
            return None
        return InferenceProfile(host,model)
    except (ValueError,TypeError,KeyError):
        return None


def _valid_profile(profile):
    return type(profile) is InferenceProfile and profile == profile_from_data({
        'kind':KIND,'host':profile.host,'model':profile.model,'global_confirm':True,'local_inference_confirm':True
    })


def payload(profile, task):
    if not _valid_profile(profile) or not _valid_request(task) or (task.fields is not None and any(x.kind not in ('string','boolean') for x in task.fields)):
        raise TaskUnavailable('task unavailable')
    result = {'model':profile.model,'prompt':task.instructions,'stream':False,'raw':True,
              'options':{'num_predict':2048},'think':False}
    if task.fields is not None:
        result['format']={'type':'object','properties':{x.name:{'type':x.kind} for x in task.fields},
                          'required':[x.name for x in task.fields],'additionalProperties':False}
    return result


def _pairs(items):
    result={}
    for key,value in items:
        if key in result:raise ValueError('duplicate key')
        result[key]=value
    return result


def _invalid_constant(_):raise ValueError('nonfinite value')


def _finite_float(value):
    result=float(value)
    if not isfinite(result):raise ValueError('nonfinite value')
    return result


def _decode(raw):
    return json.loads(raw,object_pairs_hook=_pairs,parse_constant=_invalid_constant,parse_float=_finite_float)


def checked_response_text(profile, raw):
    if type(raw) is not bytes or not 1<=len(raw)<=_MAX_REPLY:
        raise TaskUnavailable('task unavailable')
    try:
        data=_decode(raw.decode('utf-8','strict'))
        # Ollama's non-streaming response can contain timing counters and
        # generated context; never reuse that context in another request.
        allowed={'model','created_at','response','done','done_reason','context','total_duration','load_duration',
                 'prompt_eval_count','prompt_eval_duration','eval_count','eval_duration','thinking'}
        if (type(data) is not dict or set(data)-allowed or data.get('model')!=profile.model
                or data.get('done') is not True or data.get('done_reason')!='stop'
                or type(data.get('response')) is not str or data.get('thinking') not in (None,'')):
            raise ValueError
        if 'created_at' in data and (type(data['created_at']) is not str or len(data['created_at'])>128):raise ValueError
        if 'context' in data and (type(data['context']) is not list or len(data['context'])>8192
                or any(type(value) is not int or not 0<=value<=2**31-1 for value in data['context'])):raise ValueError
        counters=allowed-{'model','created_at','response','done','done_reason','context','thinking'}
        if any(key in data and (type(data[key]) is not int or not 0<=data[key]<=10**18) for key in counters):raise ValueError
        text=data['response']
        if len(text)>8192:raise ValueError
        return text
    except Exception:
        raise TaskUnavailable('task unavailable') from None


def checked_reply(profile, task, raw):
    try:
        text=checked_response_text(profile,raw)
        return _validate_data(task.fields,text if task.fields is None else _decode(text))
    except Exception:
        raise TaskUnavailable('task unavailable') from None


async def direct_local_request(profile, body):
    """Fixed IP/port/path, no inherited auth, DNS names, redirects or proxies."""
    import aiohttp
    if not _valid_profile(profile):raise TaskUnavailable('task unavailable')
    async with aiohttp.ClientSession(trust_env=False,cookie_jar=aiohttp.DummyCookieJar(),
                                    auto_decompress=False,timeout=aiohttp.ClientTimeout(total=_TIMEOUT)) as session:
        async with session.post(profile.url,json=body,allow_redirects=False,headers={'Accept':'application/json','Accept-Encoding':'identity'}) as response:
            if (response.status!=200 or response.content_type!='application/json'
                    or response.headers.get('Content-Encoding','identity').lower()!='identity'
                    or response.content_length is not None and response.content_length>_MAX_REPLY):
                raise TaskUnavailable('task unavailable')
            raw=bytearray()
            async for chunk in response.content.iter_chunked(4096):
                raw.extend(chunk)
                if len(raw)>_MAX_REPLY:raise TaskUnavailable('task unavailable')
            return bytes(raw)


async def generate_local_data(profile, task, *, current, request=direct_local_request):
    """Never retry, pull, switch provider, send tools or infer an actor."""
    try:
        body=payload(profile,task)
        if not current():raise TaskUnavailable('task unavailable')
        loop=asyncio.get_running_loop(); deadline=loop.time()+_TIMEOUT
        async with asyncio.timeout_at(deadline):
            raw=await request(profile,body)
        if loop.time()>=deadline or not current():raise TaskUnavailable('task unavailable')
        data=checked_reply(profile,task,raw)
        if not current():raise TaskUnavailable('task unavailable')
        return data
    except Exception:
        raise TaskUnavailable('task unavailable') from None
