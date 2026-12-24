"""Private, bounded trial metadata; never changes a Home Assistant helper."""
import asyncio
from collections.abc import Mapping
from copy import deepcopy
from datetime import datetime, timedelta
import json
from hashlib import sha256
import re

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

    @staticmethod
    def _basis(proof,actor,session):
        # The digest binds exact *server-resolved* current scope and session.
        # It is neither a grant nor a secret/token substitute.
        try:
            if (not isinstance(proof,Mapping) or set(proof)!={'binding','baseline','grid','config','native_rule_id','path','helper_reported'}
                    or type(session) is not str or not 1<=len(session)<=128
                    or not TrialStore._key(actor,proof['binding'])
                    or type(proof['baseline']) is not int or not 5<=proof['baseline']<=30
                    or type(proof['grid']) is not tuple or len(proof['grid'])!=3
                    or any(type(x) is not int for x in proof['grid'])
                    or not isinstance(proof['config'],Mapping) or not proof['config']
                    or type(proof['native_rule_id']) is not str or not proof['native_rule_id']
                    or proof['path'] not in ('action/0/choose/0/sequence/0','action/1/then/0')
                    or type(proof['helper_reported']) is not str
                    or datetime.fromisoformat(proof['helper_reported']).utcoffset()!=timedelta(0)):
                return None
            lo,hi,step=proof['grid']
            if step<=0 or not lo<=proof['baseline']<=hi or (proof['baseline']-lo)%step:return None
            raw=json.dumps(['pilotsuite/afterrun-trial-basis/1',actor,session,dict(proof)],
                sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode()
            if len(raw)>65536:return None
            return {'digest':sha256(raw).hexdigest(),'minutes':proof['baseline'],
                    'grid':list(proof['grid']),'reported':proof['helper_reported']}
        except (ValueError,TypeError,KeyError,OverflowError,RecursionError):return None

    async def open(self, *, actor, session, authorize):
        async with self.lock:
            rows=await self._load()
            proof=await authorize(actor)
            basis=self._basis(proof,actor,session)
            key=self._key(actor,proof.get('binding')) if isinstance(proof,Mapping) else None
            if rows is None or not key or basis is None:return None
            trial=self._trial(rows[key]) if key in rows else None
            if key in rows and trial is None:return None
            return (trial if trial and trial.binding==proof['binding'] else None,basis)

    async def start(self, *, actor, session, candidate, days, expected_basis, authorize):
        if (type(days) is not int or not 1<=days<=14 or type(candidate) is not int or not 5<=candidate<=30
                or type(expected_basis) is not str or not re.fullmatch(r'[a-f0-9]{64}',expected_basis)):
            return None
        async with self.lock:
            rows=await self._load()
            proof=await authorize(actor)
            key=self._key(actor,proof.get('binding')) if isinstance(proof,Mapping) else None
            basis=self._basis(proof,actor,session)
            if rows is None or not key or basis is None or basis['digest']!=expected_basis:
                return None
            # The exact current proof was resolved under the lock after load;
            # no await between this comparison and the bounded metadata save.
            proof=deepcopy(dict(proof))
            now=utc(self.clock())
            prior=self._trial(rows[key]) if key in rows else None
            if key in rows and prior is None:
                return None
            if prior and now<utc(prior.expires):
                return prior if (prior.binding==proof['binding'] and prior.candidate==candidate
                    and prior.baseline==proof['baseline'] and prior.start_helper_revision==proof['helper_reported']
                    and utc(prior.expires)-utc(prior.starts)==timedelta(days=days)) else None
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


async def afterrun_trial_request(request, *, actor, session, resolve, trials, now):
    """Project metadata only, never modify an existing helper or attest a run."""
    scoped=('anchor','rule','helper','path')
    if not isinstance(request,Mapping):
        return None
    operation=request.get('operation')
    if operation not in ('open','start'):
        return None
    marked='basis_protocol' in request
    if marked and (type(request['basis_protocol']) is not int or request['basis_protocol']!=1):
        return None
    if operation=='start' and not marked:
        return None
    expected=set(scoped)|{'operation'}|({'basis_protocol'} if marked else set())|({'candidate','days','expected_basis'} if operation=='start' else set())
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

    basis=None
    if operation=='start':
        trial=await trials.start(actor=actor,session=session,candidate=request['candidate'],days=request['days'],
                                 expected_basis=request['expected_basis'],authorize=authorize)
        if trial is None:return None
    else:
        opened=await trials.open(actor=actor,session=session,authorize=authorize)
        # Old clients understand available:false and expired as permission to
        # start. Neither is safe without the explicitly negotiated basis.
        if opened is None:
            return {'available':False,'basis_protocol':1} if marked else {'state':'basis_capability_required'}
        trial,basis=opened
        if trial is None:
            return {'available':False,'basis':basis,'basis_protocol':1} if marked else {'state':'basis_capability_required'}
    expired=utc(now())>=utc(trial.expires)
    legacy_history=not marked and expired
    return dict(available=True,state='read_only_history' if legacy_history else 'expired' if expired else 'metadata_only',
                baseline=trial.baseline,candidate=trial.candidate,starts=trial.starts.isoformat(),
                expires=trial.expires.isoformat(),applied=False,observed_count=0,
                **({'reason':'basis_capability_required'} if legacy_history else {}),
                **({'basis_protocol':1} if marked else {}),
                **({'basis':basis} if marked and basis is not None else {}))
