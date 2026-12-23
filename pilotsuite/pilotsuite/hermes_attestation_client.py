"""Private App half of the one-shot native session attestation protocol.

The injected channel MUST be an already proven unique PilotSuite App channel;
the legacy Supervisor administrator proxy cannot instantiate this client.
This is not a token proxy or implementation of a second login.
"""
import asyncio
import re
from time import monotonic

from .hermes_manual_api import ManualAuthority,SCOPE,PATH

HEX32=re.compile(r'[a-f0-9]{32}\Z')
HEX64=re.compile(r'[a-f0-9]{64}\Z')
ATTESTATION_CHANNEL_READY=False


class HermesAuthorityClient:
    def __init__(self,*,send,clock=monotonic):
        self._send,self.clock=send,clock
        self.challenge=None;self.actor=None;self.revision=None
        self.expires=None;self.lease=None;self.token=None;self.closed=False
        self.lock=asyncio.Lock()
        self._request_authority_issued=False

    async def _call(self,kind,**payload):
        async with asyncio.timeout(3):
            return await self._send('pilotsuite_single_action/hermes_attest_'+kind,payload)

    async def open(self,*,actor,revision):
        async with self.lock:
            if (self.closed or self.challenge is not None or not isinstance(actor,str) or not HEX32.fullmatch(actor) or
                not isinstance(revision,str) or not HEX64.fullmatch(revision)):return None
            try:
                result=await self._call('open',actor=actor,revision=revision)
                if (type(result) is not dict or set(result)!={'challenge','scope','expires_in'} or
                    not isinstance(result['challenge'],str) or not HEX64.fullmatch(result['challenge']) or
                    result['scope']!=SCOPE or type(result['expires_in']) is not int or not 1<=result['expires_in']<=60):
                    return None
                self.challenge,self.actor,self.revision=result['challenge'],actor,revision
                self.expires=self.clock()+result['expires_in']
                # This is the only value handed to the native user's already
                # authenticated WebSocket, not a HA session credential.
                return {'challenge':self.challenge,'revision':revision,'scope':SCOPE}
            except Exception:return None

    def _valid(self,result):
        return (type(result) is dict and set(result)=={'status','actor','scope','revision','expires_in'} and
            result['status']=='bound' and result['actor']==self.actor and result['scope']==SCOPE and
            result['revision']==self.revision and type(result['expires_in']) is int and
            1<=result['expires_in']<=60)

    async def claim(self,token):
        async with self.lock:
            if (self.closed or self.challenge is None or self.lease is not None or self.token is not None or
                self.clock()>=self.expires or not isinstance(token,str) or not HEX64.fullmatch(token)):return None
            self.token=token # consume even failed/uncertain claim
            try:
                result=await self._call('verify',challenge=self.challenge,revision=self.revision,token=token,operation='claim')
                if not self._valid(result):return None
                self.expires=min(self.expires,self.clock()+result['expires_in'])
                # Opaque challenge is the binding identity on this App, not
                # the user's refresh token or native connection identifier.
                self.lease=ManualAuthority(self.actor,self.challenge,'human_admin',SCOPE,self.revision,self.expires)
                return self.lease
            except Exception:return None

    async def current(self,actor,revision):
        async with self.lock:
            if (self.closed or self.lease is None or self.clock()>=self.expires or actor!=self.actor or revision!=self.revision):
                return None
            try:
                result=await self._call('verify',challenge=self.challenge,revision=self.revision,token=self.token,operation='check')
                if not self._valid(result) or self.clock()>=self.expires:
                    self.lease=None;return None
                # Return the identical originally bound tuple; server-side
                # lifetime and local expiry may only become stricter.
                return self.lease
            except Exception:
                self.lease=None;return None

    def request_authority(self):
        """One claimed lease may attach to exactly one manual HTTP request.

        This staged adapter does not establish a trusted App channel. Its
        caller must already hold a claimed native session proof for the exact
        request revision. A second request, method, route or transport is never
        accepted, even when it copies the same actor and revision.
        """
        if self.closed or self.lease is None or self._request_authority_issued:return None
        self._request_authority_issued=True
        expected=self.lease
        request_identity=None;transport_identity=None
        lock=asyncio.Lock()

        async def verify(request,actor,revision):
            nonlocal request_identity,transport_identity
            async with lock:
                try:
                    transport=request.transport
                    if (self.closed or self.lease!=expected or actor!=expected.actor or revision!=expected.revision
                            or request.method!='POST' or request.match_info.route.resource.canonical!=PATH
                            or request.query or transport is None or transport.is_closing()):return None
                    if request_identity is None:
                        request_identity=request;transport_identity=transport
                    if request is not request_identity or transport is not transport_identity:return None
                    lease=await self.current(actor,revision)
                    if (lease!=expected or request.transport is not transport_identity
                            or transport_identity.is_closing()):return None
                    return lease
                except (AttributeError,RuntimeError,TypeError):return None
        return verify

    async def close(self):
        async with self.lock:
            if self.closed:return
            self.closed=True
            try:
                if self.challenge is not None:await self._call('revoke',challenge=self.challenge)
            except Exception:pass
            finally:self.lease=None;self.token=None;self.challenge=None


def create_authority_client(*,verified_app_channel=None):
    """No production client on the pinned shared-Supervisor transport."""
    if ATTESTATION_CHANNEL_READY is not True or verified_app_channel is None:return None
    return HermesAuthorityClient(send=verified_app_channel)
