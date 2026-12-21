"""Non-registered Core HTTP bearer admission and ordinary-light preview receipts.

No routes, discovery, authority grants, executor or generic service proxy.
A future native route must still revalidate PilotSuite's ledger, exact zone
binding, observed state, current permission and existing ownership fence.
"""
from dataclasses import dataclass
from datetime import datetime
import hashlib
from hmac import compare_digest
import re
from secrets import token_urlsafe
from time import monotonic,time

from aiohttp.web import Request
from homeassistant.auth.models import TOKEN_TYPE_NORMAL
from homeassistant.components.http.const import KEY_HASS_REFRESH_TOKEN_ID,KEY_HASS_USER
from homeassistant.helpers.http import KEY_AUTHENTICATED,KEY_HASS

_ENTITY=re.compile(r"light\.[a-z0-9_]{1,128}")
_ZONE=re.compile(r"binary_sensor\.[a-z0-9_]{1,128}")
_ID=re.compile(r"[A-Za-z0-9._:-]{1,160}")
_PROOF=re.compile(r"[A-Za-z0-9_-]{32}")
_TTL=10
_MAX_PENDING=32


@dataclass(frozen=True)
class HttpPrincipal:
    owner: str
    refresh: str
    credential_mark: bytes
    remote: str


async def current_http_principal(hass,request):
    """Use only the native HTTP middleware and a newly validated normal bearer.

    The credential mark is private memory, not a wire value or log field.
    Signed URLs, system users, Supervisor, and raw asserted IDs cannot qualify.
    """
    if (not isinstance(request,Request) or request.app.get(KEY_HASS) is not hass or
        request.get(KEY_AUTHENTICATED) is not True or "authSig" in request.query or
        not isinstance(request.remote,str) or not request.remote):
        return None
    headers=request.headers.getall("Authorization",[])
    if len(headers)!=1 or not headers[0].startswith("Bearer "):
        return None
    bearer=headers[0][7:]
    if not 1<=len(bearer)<=4096 or not bearer.isascii() or any(char.isspace() for char in bearer):
        return None
    attached=request.get(KEY_HASS_USER)
    refresh_id=request.get(KEY_HASS_REFRESH_TOKEN_ID)
    if (not attached or not isinstance(refresh_id,str) or not _ID.fullmatch(refresh_id) or
        not isinstance(getattr(attached,"id",None),str) or not _ID.fullmatch(attached.id)):
        return None

    def verified_token():
        token=hass.auth.async_validate_access_token(bearer)
        if (token is None or token.id!=refresh_id or token.user.id!=attached.id or
            token.token_type!=TOKEN_TYPE_NORMAL or token.expire_at is None or token.expire_at<=time()):
            return None
        hass.auth.async_validate_refresh_token(token,request.remote)
        return token

    try:
        if verified_token() is None:
            return None
        user=await hass.auth.async_get_user(attached.id)
        if (user is None or user.id!=attached.id or not user.is_active or user.system_generated or
            verified_token() is None):
            return None
    except Exception:
        return None
    return HttpPrincipal(user.id,refresh_id,hashlib.sha256(bearer.encode("ascii")).digest(),request.remote)


@dataclass(frozen=True)
class LightIntent:
    zone: str
    entity: str
    registry: str
    binding_revision: str
    action: str
    observed: str
    reported: str
    grant_epoch: int | None=None


@dataclass(frozen=True)
class _Preview:
    principal: HttpPrincipal
    intent: LightIntent
    deadline: float


def _is_valid(intent):
    if (not isinstance(intent,LightIntent) or
        not all(isinstance(value,str) and pattern.fullmatch(value) for value,pattern in (
            (intent.zone,_ZONE),(intent.entity,_ENTITY),(intent.registry,_ID),
            (intent.binding_revision,_ID))) or
        (intent.action,intent.observed) not in (("turn_on","off"),("turn_off","on")) or
        not isinstance(intent.reported,str) or len(intent.reported)>64):
        return False
    try:
        return datetime.fromisoformat(intent.reported).utcoffset() is not None
    except ValueError:
        return False


def _same_trusted(left,right):
    return (isinstance(right,HttpPrincipal) and left.owner==right.owner and
            left.refresh==right.refresh and left.remote==right.remote and
            compare_digest(left.credential_mark,right.credential_mark))


class HttpLightPreviews:
    """Only call with server-resolved authorized light state, never client input.

    Receipt ownership is per HTTP credential instance, separate from WebSocket.
    Consume before any awaited execution check. This class defines no executor,
    and possession of a receipt is neither actuation nor an authority grant.
    """
    def __init__(self,clock=monotonic):
        self._clock=clock
        self._pending={}

    def issue(self,principal,intent):
        if not isinstance(principal,HttpPrincipal) or not _is_valid(intent):
            return None
        now=self._clock()
        for key,row in tuple(self._pending.items()):
            if row.deadline<=now or _same_trusted(row.principal,principal):
                self._pending.pop(key)
        if len(self._pending)>=_MAX_PENDING:
            return None
        receipt=token_urlsafe(24)
        self._pending[receipt]=_Preview(principal,intent,now+_TTL)
        return receipt

    def claim(self,principal,receipt,*,zone,entity,confirmed):
        """Spend an exact HTTP actor's receipt before execution revalidation."""
        if not isinstance(receipt,str) or not _PROOF.fullmatch(receipt):
            return None
        preview=self._pending.get(receipt)
        if preview is None or not _same_trusted(preview.principal,principal):
            return None
        self._pending.pop(receipt)
        if (confirmed is not True or not self.fresh(preview) or
            zone!=preview.intent.zone or entity!=preview.intent.entity):
            return None
        return preview

    def fresh(self,preview):
        return isinstance(preview,_Preview) and self._clock()<preview.deadline

    def consume(self,principal,receipt,*,current,confirmed):
        pending=self.claim(principal,receipt,zone=getattr(current,"zone",None),
                           entity=getattr(current,"entity",None),confirmed=confirmed)
        return pending.intent if pending and _is_valid(current) and current==pending.intent else None
