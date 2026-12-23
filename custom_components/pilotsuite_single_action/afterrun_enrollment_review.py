"""Durable scoped guard review. A saved review cannot arm an observer."""
from asyncio import Lock
from copy import deepcopy
from dataclasses import asdict
import json
from secrets import token_urlsafe


class EnrollmentReviewStore:
    def __init__(self,storage,clock,*,read_persisted=None):
        self.storage,self.clock=storage,clock
        self.read_persisted=read_persisted or storage.async_load
        self.lock=Lock()
        self.pending={}
        self.generation=0

    @staticmethod
    def _record(projection):
        if projection is None:
            return None
        config,ids,revision=projection
        return dict(config=dict(deepcopy(config),enabled=False),identities=[asdict(item) for item in ids],
                    revision=revision,status="review_only")

    @staticmethod
    def _key(actor,scope):
        return json.dumps([actor,*scope],separators=(",",":"))

    async def preview(self,actor,session,scope,selection,*,resolve):
        if not actor or not session:
            return None
        async with self.lock:
            record=self._record(await resolve(actor,session,scope,selection))
            if record is None:
                return None
            self.pending={key:value for key,value in self.pending.items() if value[0]>self.clock()}
            if len(self.pending)>=32:
                return None
            proof=token_urlsafe(24)
            self.pending[proof]=(self.clock()+60,actor,session,scope,deepcopy(selection),record)
            return dict(proof=proof,guards=deepcopy(record["config"]["guards"]),status="review_only",active=False)

    async def status(self,actor,session,scope,*,resolve):
        if not actor or not session:
            return dict(status="unavailable",active=False)
        async with self.lock:
            raw=await self.read_persisted()
            if not isinstance(raw,dict) or raw.get("schema")!=1 or not isinstance(raw.get("rows"),dict):
                return dict(status="not_reviewed",active=False)
            record=raw["rows"].get(self._key(actor,scope))
            if not isinstance(record,dict) or record.get("status")!="review_only":
                return dict(status="not_reviewed",active=False)
            try:
                selection={row["role"]:dict(entity=row["entity"],clear_when=row["clear_when"])
                           for row in record["config"]["guards"]}
            except (TypeError,KeyError):
                return dict(status="changed",active=False)
            current=self._record(await resolve(actor,session,scope,selection))
            if current!=record:
                return dict(status="changed",active=False)
            return dict(status="review_only",active=False,guards=deepcopy(record["config"]["guards"]))

    async def current_review(self,actor,session,scope,*,resolve):
        """Read a still-current passive guard review; never enable it."""
        if not actor or not session:return None
        async with self.lock:
            raw=await self.read_persisted()
            if not isinstance(raw,dict) or raw.get("schema")!=1 or not isinstance(raw.get("rows"),dict):return None
            record=raw["rows"].get(self._key(actor,scope))
            if not isinstance(record,dict) or record.get("status")!="review_only":return None
            try:
                selection={row["role"]:dict(entity=row["entity"],clear_when=row["clear_when"])
                           for row in record["config"]["guards"]}
            except (TypeError,KeyError):return None
            if self._record(await resolve(actor,session,scope,selection))!=record:return None
            return deepcopy(record)

    async def confirm(self,actor,session,scope,proof,*,confirmed,resolve):
        if confirmed is not True or not isinstance(proof,str):
            return None
        async with self.lock:
            pending=self.pending.get(proof)
            if pending is None:
                return None
            until,owner,token,expected,selection,record=pending
            if (owner,token,expected)!=(actor,session,scope):
                return None
            self.pending.pop(proof,None)
            if self.clock()>=until:
                return None
            raw=await self.read_persisted()
            if raw is not None and (not isinstance(raw,dict) or raw.get("schema")!=1 or not isinstance(raw.get("rows"),dict)):
                return None
            rows={} if raw is None else raw["rows"].copy()
            current=self._record(await resolve(actor,session,scope,selection))
            if current!=record or self.clock()>=until:
                return None
            key=self._key(actor,scope)
            if key not in rows and len(rows)>=64:
                return None
            rows[key]=current
            proposed=dict(schema=1,rows=rows)
            self.generation+=1  # Invalidate any outstanding observation lease before a write.
            await self.storage.async_save(proposed)
            if await self.read_persisted()!=proposed or self._record(await resolve(actor,session,scope,selection))!=record:
                return None
            return dict(status="review_only",active=False)
