"""One explicitly enrolled finite cohort; persist only aggregate evidence."""
import asyncio
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
import re

from .arrival_observation import Episode, Scope
from . import finite_motion_profile as route
from .finite_learning_review import review_stats,valid_stats,extend_stats,qualified_review

_MAX_PROFILES=32
_MAX_WINDOWS=64
_HEX=re.compile(r"[a-f0-9]{64}")


def profile_key(scope):
    identity=(scope.actor,scope.anchor,scope.revision,scope.lights) if type(scope) is Scope else (scope.actor,"route",scope.target,scope.revision,scope.sensors)
    return sha256(repr(identity).encode()).hexdigest()


def empty_profile(scope):
    if type(scope) is route.RouteScope:return route.empty(scope)
    return {"enrolled":True,"lights":dict.fromkeys(scope.lights,0),"windows":0,"episodes":0,"last_end":None,"review":review_stats()}


def valid_profile(value):
    if isinstance(value,dict) and value.get("kind")=="route":return route.valid(value)
    if not isinstance(value,dict) or set(value)!={"enrolled","lights","windows","episodes","last_end","review"} or type(value["enrolled"]) is not bool:return False
    lights=value["lights"];windows=value["windows"];episodes=value["episodes"]
    if (type(windows) is not int or not 0<=windows<=_MAX_WINDOWS or type(episodes) is not int or not 0<=episodes<=2048*windows
            or not isinstance(lights,dict) or not 1<=len(lights)<=32
            or any(not isinstance(key,str) or not re.fullmatch(r"light\.[a-z0-9_]{1,128}",key)
                   or type(count) is not int or not 0<=count<=episodes for key,count in lights.items())):return False
    if not valid_stats(value):return False
    if not windows:return episodes==0 and value["last_end"] is None
    try:return isinstance(value["last_end"],str) and datetime.fromisoformat(value["last_end"]).utcoffset() is not None
    except (ValueError,TypeError):return False


def cohort_observation_accounting(profile, scope, *, stored_key):
    """Private, count-only proof accounting for one exact enrolled light cohort.

    Input is the existing validated scoped store row, never a UI/client
    claim. This projection gives no continuous time/arrival coverage, device
    health, rule effectiveness, cross-zone total, score or recommendation.
    A count of independently accepted episodes is not all real arrivals.
    """
    if (type(scope) is not Scope or type(scope.lights) is not tuple
            or not scope.lights or any(type(light) is not str for light in scope.lights)
            or len(set(scope.lights))!=len(scope.lights)
            or type(stored_key) is not str or stored_key!=profile_key(scope)):
        return None
    try:
        valid=valid_profile(profile)
    except (TypeError, ValueError, KeyError, OverflowError):
        return None
    if not valid or profile.get("enrolled") is not True or set(profile.get("lights",()))!=set(scope.lights):
        return None
    candidates=scope.review_lights
    resolved=(type(candidates) is tuple and all(type(light) is str for light in candidates)
              and len(set(candidates))==len(candidates) and set(candidates)<=set(scope.lights))
    stats=profile["review"];latest=stats["latest_day"]
    allocated=sum(row["episodes"] for row in stats["days"].values())
    prior_days=sum(day<latest for day in stats["days"]) if latest is not None else None
    return {
        "basis":"accepted_scoped_finite_observations_only",
        "enrolled_lights":len(scope.lights),
        "review_eligible_lights":len(candidates) if resolved else None,
        "completed_windows":profile["windows"],
        "accepted_arrival_episodes":profile["episodes"],
        "utc_day_allocated_episodes":allocated,
        "utc_day_unallocated_episodes":profile["episodes"]-allocated,
        "distinct_prior_utc_days":prior_days,
        "latest_utc_day_episodes":stats["days"][latest]["episodes"] if latest is not None else None,
        "latest_day_observation_present":not stats["blocked"] and latest is not None,
        "continuous_coverage":"unavailable",
        "performance_quality":"unavailable",
    }


def add_window(profile,scope,episodes,started,ended):
    """No overlap, dedup by durable end, no raw state or event storage."""
    if type(scope) is route.RouteScope:return route.add(profile,scope,episodes,started,ended)
    if (not valid_profile(profile) or profile["enrolled"] is not True or set(profile["lights"])!=set(scope.lights)
            or profile["windows"]>=_MAX_WINDOWS or type(episodes) is not tuple or len(episodes)>2048
            or started.utcoffset() is None or ended.utcoffset() is None or ended<=started):return None
    if profile["last_end"] is not None and started<datetime.fromisoformat(profile["last_end"]):return None
    counts=dict(profile["lights"])
    for episode in episodes:
        if (type(episode) is not Episode or type(episode.manual_targets) is not tuple
                or len(set(episode.manual_targets))!=len(episode.manual_targets)
                or any(key not in counts for key in episode.manual_targets)):return None
        for key in episode.manual_targets:counts[key]+=1
    result={"enrolled":True,"lights":counts,"windows":profile["windows"]+1,
            "episodes":profile["episodes"]+len(episodes),"last_end":ended.isoformat(),
            "review":extend_stats(profile,episodes,started,ended)}
    return result if valid_profile(result) else None


@dataclass
class Active:
    connection: object
    scope: Scope | route.RouteScope
    started: datetime
    ended: datetime
    finish: object
    cancel: object
    stop_timer: object=None


class FiniteLearningSessions:
    def __init__(self,*,store,resolve,allowed,start_observer,schedule,now=lambda:datetime.now(timezone.utc),seconds=900,review_projection=qualified_review):
        self.store,self.resolve,self.allowed,self.start_observer,self.schedule=store,resolve,allowed,start_observer,schedule
        self.now,self.seconds=now,seconds
        self.review_projection=review_projection
        self.lock=asyncio.Lock();self.active=None;self.profiles=None
        self.subscription_key=("pilotsuite","finite-learning",id(self))
        self.failure=None

    async def _load(self):
        if self.profiles is not None:return True
        try:data=await self.store.async_load()
        except Exception:return False
        if data is None:data={"schema":1,"profiles":{}}
        if (not isinstance(data,dict) or set(data)!={"schema","profiles"} or type(data["schema"]) is not int or data["schema"]!=1
                or not isinstance(data["profiles"],dict) or len(data["profiles"])>_MAX_PROFILES):return False
        profiles={}
        for key,row in data["profiles"].items():
            if not isinstance(key,str) or not _HEX.fullmatch(key) or not isinstance(row,dict):return False
            if set(row)=={"enrolled","lights","windows","episodes","last_end"}:
                # Earlier aggregate had no day/holdout evidence. Keep counts,
                # never reconstruct training dates or a latest positive case.
                row={**row,"review":review_stats()}
            if not valid_profile(row):return False
            profiles[key]=row
        self.profiles=profiles
        return True

    def _allowed(self,connection,scope):
        try:return self.allowed(connection,scope) is True
        except Exception:return False

    def cancel(self,connection=None):
        active=self.active
        if active is None or connection is not None and active.connection is not connection:return
        self.active=None
        active.connection.subscriptions.pop(self.subscription_key,None)
        try:
            if active.stop_timer is not None:active.stop_timer()
        finally:active.cancel()

    def _status(self,scope,connection,*,include_observation_accounting=False):
        key=profile_key(scope);profile=self.profiles.get(key)
        result={"status":"available" if profile is None or not profile["enrolled"] else "enrolled","revision":scope.revision,
                "duration_seconds":self.seconds}
        if type(scope) is route.RouteScope:
            result.update(kind="route",pair=list(scope.target),sensors=list(scope.sensors))
            if profile is not None:
                result["summary"]={"windows":profile["windows"],"last_end":profile["last_end"],
                    "review":profile["review"] if profile["enrolled"] and not profile["blocked"] else None}
        else:result["lights"]=list(scope.lights)
        if profile is not None and type(scope) is Scope:
            result["summary"]={"windows":profile["windows"],"episodes":profile["episodes"],
                               "per_light":[{"entity":light,"attested_manual_arrivals":profile["lights"][light]}
                                            for light in scope.lights],"last_end":profile["last_end"],
                               "review":self.review_projection(profile,scope)}
            if include_observation_accounting:
                # The existing command has already revalidated its actor/session,
                # exact roster and stored key; this is a synchronous projection
                # of the same loaded row, not another Store/Recorder operation.
                accounting=cohort_observation_accounting(profile,scope,stored_key=key)
                if accounting is not None:result["summary"]["observation_accounting"]=accounting
        active=self.active
        if active is not None and active.connection is connection and active.scope==scope:
            result["status"]="observing";result["ends_at"]=active.ended.isoformat()
        elif self.failure==key and profile and profile["enrolled"]:result["status"]="incomplete"
        return result

    async def command(self,connection,anchor,operation,revision=None,confirmed=False):
        subscriptions=getattr(connection,"subscriptions",None)
        pending_key=self.subscription_key+("pending",)
        if not isinstance(subscriptions,dict) or pending_key in subscriptions:return None
        live=True
        def disconnected():
            nonlocal live
            live=False
        subscriptions[pending_key]=disconnected
        try:
            return await self._command(connection,anchor,operation,revision,confirmed,
                                       lambda:live and subscriptions.get(pending_key) is disconnected)
        finally:
            if subscriptions.get(pending_key) is disconnected:subscriptions.pop(pending_key,None)

    async def _command(self,connection,anchor,operation,revision,confirmed,live):
        async with self.lock:
            if not live():return None
            scope=await self.resolve(connection,anchor)
            active=self.active
            if (active is not None and active.connection is connection
                    and (active.scope!=scope or not self._allowed(connection,active.scope))):
                self.cancel(connection)
            if (not live() or type(scope) not in (Scope,route.RouteScope) or not self._allowed(connection,scope) or not await self._load()
                    or not live() or not self._allowed(connection,scope)):return None
            key=profile_key(scope)
            existing=self.profiles.get(key)
            if existing is not None:
                if type(scope) is route.RouteScope:
                    if existing.get("kind")!="route" or existing["pair"]!=list(scope.target):return None
                elif existing.get("kind")=="route" or set(existing["lights"])!=set(scope.lights):return None
            if operation=="status":return self._status(scope,connection,include_observation_accounting=True)
            if revision!=scope.revision:return None
            if operation=="stop":
                if self.active is not None and self.active.connection is connection and self.active.scope==scope:
                    self.cancel(connection)
                return self._status(scope,connection)
            if operation=="enroll":
                if confirmed is not True:return None
                if key not in self.profiles:
                    if len(self.profiles)>=_MAX_PROFILES:return None
                    if not await self._save(scope,connection,{**self.profiles,key:empty_profile(scope)}):return None
                elif not self.profiles[key]["enrolled"]:
                    if not await self._save(scope,connection,{**self.profiles,key:{**self.profiles[key],"enrolled":True}}):return None
            elif operation=="revoke":
                if confirmed is not True or key not in self.profiles:return None
                if self.active is not None and profile_key(self.active.scope)==key:self.cancel()
                if not await self._save(scope,connection,{**self.profiles,key:{**self.profiles[key],"enrolled":False}}):return None
            elif operation=="start":
                if (self.active is not None or key not in self.profiles or not self.profiles[key]["enrolled"]
                        or self.profiles[key]["windows"]>=_MAX_WINDOWS):return None
                from datetime import timedelta
                started=self.now()
                last=self.profiles[key]["last_end"]
                if last is not None and started<datetime.fromisoformat(last):return None
                if self.subscription_key in connection.subscriptions:return None
                # Mark the newest attempted window unfinished before opening the
                # source. A crash, Stop, revoke or failed comparison cannot
                # leave an older proposal looking like the latest review.
                profile=self.profiles[key]
                blocked=profile["blocked"] if type(scope) is route.RouteScope else profile["review"]["blocked"]
                if not blocked:
                    pending_profile={**profile,"blocked":True} if type(scope) is route.RouteScope else {**profile,"review":{**profile["review"],"blocked":True}}
                    if not await self._save(scope,connection,{**self.profiles,key:pending_profile}):return None
                if not live() or not self._allowed(connection,scope):return None
                # Consent is durable and exactly revision-bound; Start is still explicit.
                observer=self.start_observer(scope,lambda wanted:wanted==scope and self._allowed(connection,scope))
                if observer is None:return None
                try:
                    finish,cancel=observer
                    started,ended=observer.start,observer.end
                    if (started.utcoffset() is None or ended-started!=timedelta(seconds=self.seconds)
                            or last is not None and started<datetime.fromisoformat(last)):
                        cancel();return None
                except (ValueError,TypeError,AttributeError):
                    if callable(getattr(observer,"cancel",None)):observer.cancel()
                    return None
                active=Active(connection,scope,started,ended,finish,cancel)
                self.active=active;self.failure=None
                def disconnected():
                    # Core removes the subscription after this callback.
                    if self.active is active:
                        self.active=None
                        try:
                            if active.stop_timer is not None:active.stop_timer()
                        finally:active.cancel()
                connection.subscriptions[self.subscription_key]=disconnected
                try:active.stop_timer=self.schedule(self.seconds+.25,lambda:self.complete(active))
                except Exception:self.cancel(connection);return None
            else:return None
            return self._status(scope,connection) if live() and self._allowed(connection,scope) else None

    async def _save(self,scope,connection,profiles):
        if not self._allowed(connection,scope):return False
        try:await self.store.async_save({"schema":1,"profiles":profiles})
        except Exception:return False
        self.profiles=profiles
        return self._allowed(connection,scope)

    async def complete(self,active):
        if self.active is not active:return
        try:episodes=await active.finish()
        except Exception:episodes=None
        async with self.lock:
            if self.active is not active:return
            scope,connection=active.scope,active.connection
            key=profile_key(scope)
            try:
                fresh=await self.resolve(connection,scope.target if type(scope) is route.RouteScope else scope.anchor)
                if self.active is not active or fresh!=scope or not self._allowed(connection,scope):return
                profile=self.profiles.get(key)
                updated=add_window(profile,scope,episodes,active.started,active.ended) if episodes is not None else None
                if updated is None or not await self._save(scope,connection,{**self.profiles,key:updated}):
                    self.failure=key
            except Exception:
                self.failure=key
            finally:
                if self.active is active:self.cancel(connection)
