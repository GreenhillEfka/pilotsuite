"""Private, bounded trial metadata; never changes a Home Assistant helper."""
import asyncio
from collections.abc import Mapping
from copy import deepcopy
from datetime import datetime, timedelta
import json

from .afterrun_trial import Trial, utc


class TrialStore:
    def __init__(self, storage, clock, cap=64):
        if type(cap) is not int or not 1<=cap<=256:
            raise ValueError('invalid trial limit')
        self.storage,self.clock,self.cap=storage,clock,cap
        self.lock=asyncio.Lock()

    @staticmethod
    def _trial(row):
        try:
            return Trial(tuple(row['binding']),row['baseline'],row['candidate'],row['helper_revision'],
                         datetime.fromisoformat(row['starts']),datetime.fromisoformat(row['expires']))
        except (ValueError,TypeError,KeyError):
            return None

    @staticmethod
    def _key(actor,binding):
        if not isinstance(actor,str) or not 0<len(actor)<=128 or type(binding) is not tuple or len(binding)!=5:
            return None
        if not all(isinstance(item,str) and 0<len(item)<=256 for item in binding):
            return None
        return json.dumps((actor,binding[0],binding[1],binding[3],binding[4]),separators=(',',':'))

    async def _load(self):
        found=await self.storage.async_load()
        if found is None:
            return {}
        if (not isinstance(found,Mapping) or found.get('schema')!=1
                or not isinstance(found.get('rows'),dict) or len(found['rows'])>self.cap):
            return None
        return found['rows'].copy()

    async def open(self, *, actor, authorize):
        async with self.lock:
            rows=await self._load()
            proof=await authorize(actor)
            key=self._key(actor,proof.get('binding')) if isinstance(proof,Mapping) else None
            if rows is None or not key or key not in rows:
                return None
            trial=self._trial(rows[key])
            return trial if trial and trial.binding==proof['binding'] else None

    async def start(self, *, actor, candidate, days, authorize):
        if (type(days) is not int or not 1<=days<=14 or type(candidate) is not int or not 5<=candidate<=30):
            return None
        async with self.lock:
            rows=await self._load()
            proof=await authorize(actor)
            key=self._key(actor,proof.get('binding')) if isinstance(proof,Mapping) else None
            if rows is None or not key:
                return None
            proof=deepcopy(dict(proof))
            now=utc(self.clock())
            prior=self._trial(rows[key]) if key in rows else None
            if key in rows and prior is None:
                return None
            if prior and now<utc(prior.expires):
                return prior if prior.binding==proof['binding'] and prior.candidate==candidate else None
            grid=proof.get('grid')
            if (not isinstance(grid,(tuple,list)) or len(grid)!=3 or any(type(x) is not int for x in grid)
                    or grid[2]<=0 or not grid[0]<=candidate<=grid[1] or (candidate-grid[0])%grid[2]
                    or candidate==proof.get('baseline')):
                return None
            try:
                trial=Trial(proof['binding'],proof['baseline'],candidate,proof['helper_reported'],now,now+timedelta(days=days))
            except (ValueError,TypeError,KeyError):
                return None
            for old_key,row in tuple(rows.items()):
                old=self._trial(row)
                if old and utc(old.expires)+timedelta(days=14)<=now:
                    rows.pop(old_key)
            if key not in rows and len(rows)>=self.cap:
                return None
            rows[key]=dict(binding=list(trial.binding),baseline=trial.baseline,candidate=trial.candidate,
                           helper_revision=trial.start_helper_revision,starts=trial.starts.isoformat(),
                           expires=trial.expires.isoformat())
            await self.storage.async_save(dict(schema=1,rows=rows))
            return trial if await authorize(actor)==proof else None


async def afterrun_trial_request(request, *, actor, resolve, trials, now):
    """Project metadata only, never modify an existing helper or attest a run."""
    import re
    scoped=('anchor','rule','helper','path')
    if not isinstance(request,Mapping):
        return None
    operation=request.get('operation')
    if operation not in ('open','start'):
        return None
    expected=set(scoped)|{'operation'}|({'candidate','days'} if operation=='start' else set())
    if set(request)!=expected:
        return None
    for key,domain in zip(scoped[:3],('binary_sensor','automation','input_number'),strict=True):
        val=request[key]
        if not isinstance(val,str) or not re.fullmatch(domain+r'\.[a-z0-9_]{1,128}',val):
            return None
    if request['path'] not in ('action/0/choose/0/sequence/0','action/1/then/0'):
        return None

    async def authorize(user_id):
        if user_id != actor:
            return None
        return await resolve(*(request[key] for key in scoped))

    if operation=='start':
        trial=await trials.start(actor=actor,candidate=request['candidate'],days=request['days'],authorize=authorize)
        if trial is None:
            return None
    else:
        trial=await trials.open(actor=actor,authorize=authorize)
        if trial is None:
            return {'available':False}
    return dict(available=True,state='expired' if utc(now())>=utc(trial.expires) else 'metadata_only',
                baseline=trial.baseline,candidate=trial.candidate,starts=trial.starts.isoformat(),
                expires=trial.expires.isoformat(),applied=False,observed_count=0)
