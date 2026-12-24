"""Explicit, revocable global read-only zone policy; no state or tokens stored."""
import asyncio
from hashlib import sha256
import re
from secrets import token_hex


_ANCHOR=re.compile(r'binary_sensor\.[a-z0-9_]{1,128}')
_HEX=re.compile(r'[a-f0-9]{64}')
_NONCE=re.compile(r'[a-f0-9]{32}')


def valid_anchor(value):
    return isinstance(value,str) and _ANCHOR.fullmatch(value) is not None


def valid_record(value):
    return (type(value) is dict and set(value)=={'owner','scope_revision','nonce'} and
            isinstance(value['owner'],str) and 1<=len(value['owner'])<=128 and
            isinstance(value['scope_revision'],str) and _HEX.fullmatch(value['scope_revision']) is not None and
            isinstance(value['nonce'],str) and _NONCE.fullmatch(value['nonce']) is not None)


class GlobalZoneStatusPolicy:
    """One exact per-zone policy, explicitly activated during this Core boot.

    Durable policy review survives a restart. Runtime activation never does,
    so a failed durable revoke cannot silently revive after restart.
    """
    def __init__(self,store,*,principal,owner,scope,serving,valid_user,presence):
        self.store,self.principal,self.owner,self.scope=store,principal,owner,scope
        self.serving,self.valid_user,self.presence=serving,valid_user,presence
        self.lock=asyncio.Lock()
        self.records=None
        self.active={}
        self.boot=token_hex(16)
        self.generation=0

    async def load(self):
        if self.records is not None:return True
        try:data=await self.store.async_load()
        except Exception:return False
        if data is None:data={'schema':1,'policies':{}}
        if (type(data) is not dict or set(data)!={'schema','policies'} or type(data['schema']) is not int
                or data['schema']!=1 or type(data['policies']) is not dict or len(data['policies'])>13
                or any(not valid_anchor(key) or not valid_record(row) for key,row in data['policies'].items())):
            return False
        self.records=data['policies']
        return True

    async def save(self,records):
        try:await self.store.async_save({'schema':1,'policies':records})
        except Exception:return False
        self.records=records
        return True

    def stop(self):
        self.generation+=1
        self.active.clear()

    def invalidate_owner(self,actor):
        self.generation+=1
        for anchor in list(self.active):
            if self.records[anchor]['owner']==actor:self.active.pop(anchor,None)

    def invalidate_scope(self,identity,changed_anchor=None):
        self.generation+=1
        for anchor in list(self.active):
            try:valid=identity(anchor)==self.records[anchor]['scope_revision']
            except (ValueError,TypeError,KeyError,AttributeError):valid=False
            if changed_anchor==anchor or not valid:self.active.pop(anchor,None)

    def revision(self,actor,anchor,scope):
        return sha256(repr((self.boot,actor,anchor,scope,self.records.get(anchor),self.active.get(anchor))).encode()).hexdigest()

    def projection(self,actor,anchor,scope):
        record=self.records.get(anchor)
        active=record is not None and record['nonce']==self.active.get(anchor) and scope==record['scope_revision']
        # The owner's current entitlement is independently checked for every
        # service read. This UI status never confers an authorization.
        status='not_enrolled' if record is None else 'active' if active else 'reconfirm'
        return {'status':status,'revision':self.revision(actor,anchor,scope),'enroll_available':scope is not None,
                'revoke_available':record is not None,'global_system_access':True}

    async def command(self,connection,anchor,operation,revision=None,confirmed=False,*,live=lambda:True):
        if not valid_anchor(anchor) or operation not in ('status','enroll','revoke'):return None
        async with self.lock:
            if not live() or not self.serving() or not await self.load():return None
            user=await self.principal(connection)
            if not live() or not self.serving() or not self.valid_user(user):return None
            actor=user.id
            scope=self.scope(user,anchor)
            record=self.records.get(anchor)
            if operation=='status':
                if record is not None and record['nonce']==self.active.get(anchor):
                    owner=await self.owner(record['owner'])
                    if (not self.valid_user(owner) or self.scope(owner,anchor)!=record['scope_revision']):
                        self.active.pop(anchor,None)
                    user=await self.principal(connection)
                    if not live() or not self.serving() or not self.valid_user(user) or user.id!=actor:return None
                    scope=self.scope(user,anchor)
                return self.projection(actor,anchor,scope)
            if confirmed is not True or revision!=self.revision(actor,anchor,scope):return None
            if operation=='revoke':
                if record is None:return None
                # Deny immediately, even if the durable write fails. A new
                # Core boot also begins with no active grants.
                self.active.pop(anchor,None)
                if not await self.save({key:value for key,value in self.records.items() if key!=anchor}):return None
            else:
                authorization_generation=self.generation
                if scope is None or (record is None and len(self.records)>=13):return None
                self.active.pop(anchor,None)
                candidate={'owner':actor,'scope_revision':scope,'nonce':token_hex(16)}
                if not await self.save({**self.records,anchor:candidate}):return None
                fresh=await self.principal(connection)
                if (not live() or not self.serving() or not self.valid_user(fresh) or fresh.id!=actor
                        or self.generation!=authorization_generation or self.scope(fresh,anchor)!=scope):return None
                self.active[anchor]=candidate['nonce']
            fresh=await self.principal(connection)
            if not live() or not self.serving() or not self.valid_user(fresh) or fresh.id!=actor:
                if operation=='enroll':self.active.pop(anchor,None)
                return None
            fresh_scope=self.scope(fresh,anchor)
            if operation=='enroll' and (fresh_scope!=scope or self.generation!=authorization_generation or self.active.get(anchor)!=candidate['nonce']):
                self.active.pop(anchor,None);return None
            return self.projection(actor,anchor,fresh_scope)

    async def read(self,anchor,context):
        if not valid_anchor(anchor) or not self.serving():return None
        caller_id=context.user_id
        if caller_id is not None and (not isinstance(caller_id,str) or not caller_id or context.parent_id is not None):return None
        async with self.lock:
            if not self.serving() or not await self.load():return None
            record=self.records.get(anchor)
            if record is None or self.active.get(anchor)!=record['nonce']:return None
            generation=self.generation
            direct=await self.owner(caller_id) if caller_id is not None else None
            owner=await self.owner(record['owner'])
            # User replacements and registry changes can invalidate a caller
            # while either lookup awaits. Deny only this in-flight read; an
            # unrelated user update must not retire the enrolled owner's policy.
            if self.generation!=generation:return None
            if (not self.serving() or self.active.get(anchor)!=record['nonce'] or not self.valid_user(owner) or self.scope(owner,anchor)!=record['scope_revision']):
                self.active.pop(anchor,None)
                return None
            if caller_id is not None and (not self.valid_user(direct) or self.scope(direct,anchor)!=record['scope_revision']):return None
            # No await between the current checks and the bounded single-anchor
            # observation. This is global system authority, not a caller ID.
            if self.generation!=generation:return None
            value=self.presence(anchor)
            return {'scope_valid':True,'presence':value if value in ('on','off') else 'unknown'}
