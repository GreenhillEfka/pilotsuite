"""Styx explanations for one deliberately submitted, already displayed selection.

Only trusted App options designate providers. The browser only acknowledges
the destinations. No generic relay, tool calls, transcript or action handling.
"""
import asyncio
from dataclasses import dataclass, field
from ipaddress import ip_address, ip_network
import json
import re
import socket
import ssl
from urllib.parse import urlsplit

from aiohttp import ClientSession, ClientTimeout, DummyCookieJar, TCPConnector
from aiohttp.resolver import ThreadedResolver

from ha_user_data import Problem
from pilotsuite.core.hermes_catalog_tls import catalogue_tls_context
from pilotsuite.core.hermes_manual_chat import (
    MODEL, fixed_manual_transport, parse_json, run_manual_chat, valid_text,
)
from pilotsuite.core.hermes_models_contract import DEFAULT_HERMES_BASE, valid_key

PRIMARY = ("bundled", "hermes", "ollama_local", "ollama_cloud")
FALLBACK = ("none", "bundled", "ollama_local", "ollama_cloud")
LOCAL = tuple(map(ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16",
                                "127.0.0.0/8", "fc00::/7", "::1/128")))
MAX_REPLY = 65536


def _private(host):
    try:
        address = ip_address(host)
        return any(address in net for net in LOCAL)
    except ValueError:
        return False


def local_origin(value, key):
    if (not isinstance(value, str) or not value.isascii() or len(value)>255
            or any(ord(c)<=32 or ord(c)==127 or c in "@?#%\\" for c in value)):
        raise ValueError
    url = urlsplit(value)
    host = url.hostname
    if (url.scheme not in ("http", "https") or not host or url.path not in ("", "/")
            or url.port == 0 or url.netloc.endswith(":")
            or (key and url.scheme!="https")
            or not (_private(host) or host == "localhost" or
                    re.fullmatch(r"(?:[a-z0-9][a-z0-9-]{0,62}\.)+local",host))):
        raise ValueError
    return value.rstrip("/")


class PrivateResolver(ThreadedResolver):
    async def resolve(self, host, port=0, family=socket.AF_INET):
        rows = await super().resolve(host, port, family)
        if not rows or not all(_private(row["host"]) for row in rows):
            raise OSError("local address required")
        return rows


@dataclass(frozen=True, repr=False)
class Target:
    name: str
    model: str = ""
    origin: str = ""
    key: str = field(default="", repr=False)
    ca: str = field(default="", repr=False)


def _target(name, opts):
    if name in ("bundled", "none"):
        return Target(name)
    if name == "hermes":
        model = opts.get("styx_hermes_model") or "hermes-agent"
        key = opts.get("styx_hermes_api_key")
        ca = opts.get("styx_hermes_ca","")
        if not valid_key(key) or not MODEL.fullmatch(model):
            raise ValueError
        if ca != "":
            catalogue_tls_context(ca)
        return Target(name, model, DEFAULT_HERMES_BASE, key, ca)
    cloud = name == "ollama_cloud"
    key = opts.get("styx_ollama_cloud_key" if cloud else "styx_ollama_api_key","")
    model = opts.get("styx_ollama_cloud_model" if cloud else "styx_ollama_model")
    if (not MODEL.fullmatch(model) or (key != "" or cloud) and not valid_key(key)
            or (not cloud and "cloud" in model.lower())):
        raise ValueError
    origin = "https://ollama.com" if cloud else local_origin(opts.get("styx_ollama_origin"),key)
    return Target(name,model,origin,key)


def _text(payload, target):
    if (not isinstance(payload,dict) or payload.get("done") is not True or payload.get("error")
            or payload.get("done_reason","stop") != "stop"
            or payload.get("model") not in (target.model,target.model+":latest")):
        raise ValueError
    message = payload.get("message")
    if not isinstance(message,dict) or message.get("role")!="assistant" or message.get("tool_calls"):
        raise ValueError
    answer = message.get("content")
    if not valid_text(answer) or (target.key and target.key in answer):
        raise ValueError
    return answer.strip()


async def ollama_answer(target, messages):
    headers = {"Accept":"application/json","Accept-Encoding":"identity"}
    if target.key:
        headers["Authorization"]="Bearer "+target.key
    body = dict(model=target.model,messages=messages,stream=False,
                options=dict(num_predict=360,temperature=0.2,num_ctx=3072))
    resolver = PrivateResolver() if target.name=="ollama_local" else None
    async with ClientSession(timeout=ClientTimeout(total=35, connect=5), trust_env=False,
                             auto_decompress=False, cookie_jar=DummyCookieJar(),
                             connector=TCPConnector(resolver=resolver)) as session:
        async with session.post(target.origin+"/api/chat", json=body, headers=headers,
                                allow_redirects=False) as reply:
            if (reply.status != 200 or reply.content_type!="application/json"
                    or reply.headers.get("Content-Encoding","identity").lower()!="identity"):
                raise ValueError
            raw = bytearray()
            async for chunk in reply.content.iter_chunked(4096):
                if len(raw)+len(chunk)>MAX_REPLY:
                    raise ValueError
                raw.extend(chunk)
            return _text(parse_json(bytes(raw)),target)


class Styx:
    def __init__(self, options):
        primary = options.get("styx_chat_provider","bundled")
        fallback = options.get("styx_chat_fallback","none")
        self.ready = False
        self.route = {"primary":primary if primary in PRIMARY else "invalid",
                      "fallback":fallback if fallback in FALLBACK else "invalid"}
        if primary not in PRIMARY or fallback not in FALLBACK or primary==fallback:
            return
        try:
            self.targets = tuple(_target(p,options) for p in (primary,fallback) if p!="none")
        except (TypeError,ValueError,UnicodeError,ssl.SSLError,OSError):
            return
        if len(self.targets)==2 and self.targets[0].key and self.targets[0].key==self.targets[1].key:
            return
        self.ready = True

    def public(self):
        return dict(self.route,ready=self.ready)

    def check(self,data):
        if not self.ready:
            raise Problem("model_configuration")
        if self.route==dict(primary="bundled",fallback="none"):
            return False
        if data.get("confirmed") is not True or data.get("route")!=self.route:
            raise Problem("invalid_request")
        return True

    def explain(self, messages, verify, local):
        async def current():
            await asyncio.to_thread(verify)
            return True
        prompt = "\n".join(m["content"] for m in messages)
        if any(target.key and target.key in prompt for target in self.targets):
            raise Problem("invalid_request")
        if self.targets[0].name=="hermes" and not valid_text(prompt):
            # The joined instruction and JSON escaping may exceed the agent limit.
            # Never silently shorten the approved evidence or redirect this request.
            raise Problem("model_input_limit")
        reason='model_unavailable'
        for index,target in enumerate(self.targets):
            if index:
                verify()
            try:
                if target.name=="hermes":
                    result = asyncio.run(run_manual_chat(origin=target.origin,model=target.model,
                        key=target.key,text=prompt,transport=fixed_manual_transport(target.ca),
                        current=current,diagnose=True))
                    status = result["status"]
                    if status=="outcome_unconfirmed":
                        # An agent may already have acted. Do not retry or redirect.
                        raise Problem("model_unconfirmed")
                    if status=="authority_unavailable":
                        raise Problem("selection_expired")
                    if status in ("hermes_catalog_auth","hermes_catalog_tls","hermes_catalog_invalid",
                                  "hermes_catalog_unavailable","hermes_model_missing",
                                  "hermes_chat_auth","hermes_chat_tls"):
                        reason=status
                        continue
                    if status!="answered":
                        # Unrecognized results cannot safely authorize a second dispatch.
                        raise Problem("model_unconfirmed")
                    answer=result["text"]
                elif target.name=="bundled":
                    answer=local()
                else:
                    answer=asyncio.run(ollama_answer(target,messages))
            except Problem as exc:
                if str(exc)!="model_unavailable":
                    raise
                continue
            except Exception:
                if target.name=="hermes":
                    raise Problem("model_unconfirmed") from None
                continue
            if any(t.key and t.key in answer for t in self.targets):
                raise Problem("model_unavailable")
            return dict(status="explained",answer=answer,provider=target.name,fallback_used=bool(index))
        raise Problem(reason)
