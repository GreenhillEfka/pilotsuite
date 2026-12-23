"""Read-only, local Habitus evidence. No implicit default authority or input."""
from collections.abc import Mapping
from dataclasses import dataclass
import asyncio
from types import MappingProxyType

from aiohttp import web

from .habitus_light_review import LightOpportunity, added_light_evidence

PATH = '/api/v1/habitus-light-review'
NO_STORE = {'Cache-Control': 'no-store'}


@dataclass(frozen=True)
class ScopedLightEvidence:
    """One explicitly authorized bound zone/rule revision, prepared locally.

    Authorization is separate: the embedding must attest that the session may
    read this exact set before supplying evidence. Episodes must already be
    normalized from bounded, comparable HA history with evidenced origin.
    """
    zone_lights: frozenset[str]
    rule_targets: frozenset[str]
    group_members: Mapping[str, frozenset[str]]
    episodes: tuple[LightOpportunity, ...]

    def __post_init__(self):
        # Detach from the supplier's mutable mapping.
        object.__setattr__(self, 'group_members', MappingProxyType(dict(self.group_members)))


def register_habitus_light_review(app, *, authorize=None, read_evidence=None):
    """Both injected functions must be server-owned; no forwarded identity headers."""
    def unavailable(code=503):
        return web.json_response({'status':'unavailable', 'lights':{}}, status=code, headers=NO_STORE)

    async def report(request):
        if request.query or request.can_read_body:
            return unavailable(400)
        if authorize is None or read_evidence is None:
            return unavailable()
        try:
            async with asyncio.timeout(5):
                scope = await authorize(request)
                if scope is None:
                    return unavailable(403)
                evidence = await read_evidence(scope)
            if (not isinstance(evidence, ScopedLightEvidence) or len(evidence.zone_lights) > 128
                    or len(evidence.rule_targets) > 128 or len(evidence.group_members) > 32
                    or sum(map(len, evidence.group_members.values())) > 128
                    or len(evidence.episodes) > 256
                    or any(not isinstance(episode, LightOpportunity)
                           or len(episode.actions) > 128 or len(episode.comparable_lights) > 128
                           or (episode.complete_lights is not None and
                               (type(episode.complete_lights) is not frozenset or
                                not episode.complete_lights <= episode.comparable_lights))
                           for episode in evidence.episodes)):
                return unavailable()
            return web.json_response(added_light_evidence(zone_lights=evidence.zone_lights,
                rule_targets=evidence.rule_targets, group_members=evidence.group_members,
                episodes=evidence.episodes), headers=NO_STORE)
        except (ValueError, TypeError, AttributeError, OSError, TimeoutError, RecursionError):
            return unavailable()

    app.router.add_get(PATH, report, allow_head=False)
