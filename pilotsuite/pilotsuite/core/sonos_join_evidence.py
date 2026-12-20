"""Read-only interpretation of the reply and topology for one player join.

Inputs are observations trusted by the local caller. This module is not a
service endpoint, does not call Sonos, and never authorizes or retries a join.
"""
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from math import isfinite
import re


_ENTITY = re.compile(r'media_player\.[a-z0-9_]{1,128}')
_CODE = re.compile(r'[1-9][0-9]{2}')


@dataclass(frozen=True)
class TransportEvidence:
    status: str
    code: str | None = None


def transport_evidence(error: Exception | None) -> TransportEvidence:
    """Read structured Home Assistant translation metadata, never the log text."""
    if error is None:
        return TransportEvidence('returned')
    if isinstance(error, TimeoutError):
        return TransportEvidence('timeout')
    placeholders = getattr(error, 'translation_placeholders', None)
    if (getattr(error, 'translation_domain', None) == 'sonos'
            and getattr(error, 'translation_key', None)
            in ('upnp_call_failed', 'upnp_call_failed_music_service_unavailable')
            and isinstance(placeholders, Mapping)):
        code = placeholders.get('error_code')
        if isinstance(code, str) and _CODE.fullmatch(code):
            return TransportEvidence('device_rejected', code)
    return TransportEvidence('error_unclassified')


@dataclass(frozen=True)
class JoinTopology:
    """Snapshot from one new read of all relevant player memberships."""
    observed_at: float
    groups: Mapping[str, Sequence[str]]
    playing: frozenset[str] = frozenset()


def join_topology(*, before: JoinTopology, after: Sequence[JoinTopology],
                  started_at: float, leader: str, member: str) -> str:
    """A stable membership readback, not a proof of playback or causality."""
    if (not _ENTITY.fullmatch(leader) or not _ENTITY.fullmatch(member) or leader == member
            or not isfinite(started_at) or not isfinite(before.observed_at)
            or not before.observed_at <= started_at <= before.observed_at + 10):
        return 'unconfirmed'
    old = before.groups.get(leader)
    if (not isinstance(old, (tuple, list)) or not 1 <= len(old) <= 32
            or old[0] != leader or any(not isinstance(key, str) or not _ENTITY.fullmatch(key) for key in old)
            or len(set(old)) != len(old) or member in old):
        return 'unconfirmed'

    def is_consistent(snapshot: JoinTopology, peers: tuple, solo: bool) -> bool:
        wanted = set(peers)
        for key in peers:
            reported = snapshot.groups.get(key)
            if (not isinstance(reported, (tuple, list)) or len(reported) != len(peers)
                    or reported[0] != leader or any(not isinstance(item, str) for item in reported)
                    or set(reported) != wanted):
                return False
        if solo and snapshot.groups.get(member) not in ((member,), [member]):
            return False
        # Reject simultaneous claims about the target by another known group.
        for key, group in snapshot.groups.items():
            if key not in wanted and key != member and isinstance(group, (tuple, list)) and member in group:
                return False
        return True

    if not is_consistent(before, tuple(old), True) or len(after) < 2:
        return 'unconfirmed'
    first, last = after[-2:]
    if (not all(isfinite(x.observed_at) for x in (first,last))
            or not started_at < first.observed_at <= last.observed_at <= started_at + 60
            or last.observed_at - first.observed_at < 1):
        return 'unconfirmed'
    pair=(first,last)
    if all(is_consistent(row, (*old,member), False) for row in pair):
        return 'requested_group_observed'
    if all(is_consistent(row, tuple(old), True) for row in pair):
        return 'prior_groups_observed'
    return 'unconfirmed'


@dataclass(frozen=True)
class FollowupReview:
    """Diagnostic recommendation only; this deliberately grants no write authority."""
    status: str
    candidate: str | None = None


def review_join_followup(*, failure: TransportEvidence, before: JoinTopology,
                         after: Sequence[JoinTopology], started_at: float,
                         now: float, leader: str, member: str,
                         intent_revision: int, current_revision: int, intent_allowed: bool,
                         alternate: str | None = None) -> FollowupReview:
    """Review a configured alternate without actuating, replaying, or retrying.

    The caller must supply structured service evidence and freshly read
    group vectors. The intent revision must change on deliberate stop, new
    presence session, or policy/zone changes. An alternate playing according
    to Sonos still does not prove any audible result in the target room.
    """
    if not intent_allowed or current_revision != intent_revision:
        return FollowupReview('intent_ended')
    if not (isfinite(now) and len(after) >= 2 and after[-1].observed_at <= now
            and 0 <= now - after[-2].observed_at <= 5):
        return FollowupReview('evidence_missing')
    observed = join_topology(before=before, after=after, started_at=started_at, leader=leader, member=member)
    if observed == 'requested_group_observed':
        return FollowupReview('requested_group_observed')
    if observed != 'prior_groups_observed' or failure != TransportEvidence('device_rejected', '806'):
        return FollowupReview('keep_groups')
    if (not isinstance(alternate, str) or not _ENTITY.fullmatch(alternate)
            or alternate in before.groups.get(leader, ()) or alternate == member):
        return FollowupReview('keep_groups')

    def group(snapshot: JoinTopology) -> frozenset[str] | None:
        peers = snapshot.groups.get(alternate)
        if (alternate not in snapshot.playing or not isinstance(peers, (tuple, list))
                or not 1 <= len(peers) <= 32 or peers[0] != alternate
                or any(not isinstance(key, str) or not _ENTITY.fullmatch(key) for key in peers)):
            return None
        members = frozenset(peers)
        if (len(members) != len(peers) or member in members or members.intersection(before.groups[leader])):
            return None
        for key in peers:
            reported = snapshot.groups.get(key)
            if (not isinstance(reported,(list,tuple)) or len(reported)!=len(peers)
                    or reported[0]!=alternate or any(not isinstance(item,str) for item in reported)
                    or set(reported)!=members):
                return None
        for key, reported in snapshot.groups.items():
            if key not in members and isinstance(reported,(list,tuple)) and any(item in members for item in reported if isinstance(item,str)):
                return None
        return members

    first, last = map(group, after[-2:])
    if first and first == last:
        return FollowupReview('alternate_for_review', alternate)
    return FollowupReview('keep_groups')
