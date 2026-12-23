"""One-shot server-held Companion save receipts, with no route registration.

Follows native grant confirmation's pattern: bind to the exact authenticated
connection, refresh identity and actor; short monotonic TTL; consume before
calling fresh authorization. No automatic write retry, HA setup or activation.
"""
import asyncio
from copy import deepcopy
from dataclasses import dataclass
import re
from secrets import token_urlsafe
from time import monotonic
from uuid import uuid4

from .managed_scene_save import Preview,SaveRefused,save_confirmed_scene
from .managed_scene_edited_draft import EditedDraft,build_edited_draft,save_confirmed_edited_scene

_ROUTE="pilotsuite_single_action/managed_scene_save"
_DRAFT_ROUTE="pilotsuite_single_action/managed_scene_edited_save"
_TOKEN=re.compile(r"[A-Za-z0-9_-]{32}")
_LIGHT=re.compile(r"light\.[a-z0-9_]{1,128}")
_MAX_OPEN=32
_TTL=30


@dataclass(frozen=True)
class Principal:
    connection: object
    actor: str
    refresh: str


@dataclass(frozen=True)
class Issue:
    receipt: str
    expires_in: int


@dataclass(frozen=True)
class Outcome:
    status: str
    scene_uid: str | None=None


@dataclass(frozen=True)
class _Plan:
    principal: Principal
    route: str
    zone: str
    name: str
    selected: tuple[str,...]
    preview: Preview
    deadline: float
    candidate_uid: str
    edited: EditedDraft | None = None


class _FixedCreate:
    """Bind the plan's server-assigned UID without changing the existing guard."""
    def __init__(self,store,uid):
        self.store,self.uid=store,uid
    def add(self,zone,name,targets,bindings):
        return self.store.add(zone,name,targets,bindings,uid=self.uid)


def _same(a,b):
    return (isinstance(b,Principal) and a.connection is b.connection and
            a.actor==b.actor and a.refresh==b.refresh)


class SceneSaveReceipts:
    """Own in the single Companion instance/event loop, not a client session.

    Resolve must check the actual current authenticated session, admin authority
    and fixture/native writable scope. Storage runner must call the supplied
    sync function exactly once (normally HA executor). Return saved only after
    DB commit; read registration independently.
    """
    def __init__(self,store,*,clock=monotonic):
        self._store=store
        self._clock=clock
        self._plans={}
        self._save_lock=asyncio.Lock()

    def issue(self,principal: Principal, preview: Preview, *,name,selected) -> Issue:
        return self._issue(principal,preview,name=name,selected=selected,route=_ROUTE,edited=None)

    def issue_edited(self,principal,preview,*,name,desired,capabilities):
        edited=build_edited_draft(preview,capabilities,desired)
        issue=self._issue(principal,preview,name=name,selected=list(edited.targets),route=_DRAFT_ROUTE,edited=edited)
        return issue,edited

    def _issue(self,principal,preview,*,name,selected,route,edited) -> Issue:
        if (not isinstance(principal,Principal) or principal.connection is None or
            not isinstance(principal.actor,str) or not 1<=len(principal.actor)<=160 or
            not isinstance(principal.refresh,str) or not 1<=len(principal.refresh)<=160 or
            not isinstance(preview,Preview) or preview.owner!=principal.actor or
            preview.session!=principal.refresh or not isinstance(preview.zone,str) or
            not 1<=len(preview.zone)<=160 or not isinstance(name,str) or not 1<=len(name.strip())<=120 or
            any(ord(char)<32 or ord(char)==127 for char in name) or not isinstance(selected,(list,tuple)) or
            not 1<=len(selected)<=128 or any(not isinstance(x,str) or not _LIGHT.fullmatch(x) or
                x not in preview.targets for x in selected) or len(set(selected))!=len(selected)):
            raise ValueError("invalid_preview")
        now=self._clock()
        for token,row in tuple(self._plans.items()):
            if row.deadline<=now or row.principal.connection is principal.connection:
                self._plans.pop(token,None)
        if len(self._plans)>=_MAX_OPEN:
            raise ValueError("preview_limit")
        token=token_urlsafe(24)
        self._plans[token]=_Plan(principal,route,preview.zone,name.strip(),tuple(selected),
            deepcopy(preview),now+_TTL,"pilotsuite_"+uuid4().hex,deepcopy(edited))
        return Issue(token,_TTL)

    async def confirm(self,principal: Principal,receipt,*,route,zone,confirmed,
                      resolve_current,run_storage) -> Outcome:
        if not isinstance(receipt,str) or not _TOKEN.fullmatch(receipt):
            return Outcome("unavailable")
        async with self._save_lock:
            plan=self._plans.get(receipt)
            if plan is None or not _same(plan.principal,principal):
                return Outcome("unavailable")
            # Consume an exact caller's receipt once even when confirmation,
            # authorization, scope or storage fails. No retry of that intent.
            self._plans.pop(receipt)
            if (plan.deadline<=self._clock() or plan.route!=route or plan.zone!=zone or confirmed is not True):
                return Outcome("refresh_required")
            try:
                resolved=await resolve_current(principal,zone)
                fresh_principal,fresh=resolved[:2]
                capabilities=resolved[2] if plan.edited is not None else None
            except Exception:
                return Outcome("refresh_required")
            if not _same(plan.principal,fresh_principal) or plan.deadline<=self._clock():
                return Outcome("refresh_required")
            try:
                def store_once():
                    if plan.edited is not None:
                        return save_confirmed_edited_scene(_FixedCreate(self._store,plan.candidate_uid),
                            presented=plan.edited,current=fresh,capabilities=capabilities,name=plan.name,
                            confirmed=True,currently_authorized=True)
                    return save_confirmed_scene(_FixedCreate(self._store,plan.candidate_uid),
                        presented=plan.preview,current=fresh,name=plan.name,selected=plan.selected,
                        confirmed=True,currently_authorized=True)
                result=await run_storage(store_once)
            except SaveRefused:
                return Outcome("refresh_required")
            except Exception:
                # The commit can have succeeded before the runner failed;
                # scene_uid is only a reconciliation handle, never receipt proof.
                return Outcome("storage_unconfirmed",plan.candidate_uid)
            if getattr(result,"uid",None)!=plan.candidate_uid:
                return Outcome("storage_unconfirmed",plan.candidate_uid)
            return Outcome("stored_registration_pending",plan.candidate_uid)
