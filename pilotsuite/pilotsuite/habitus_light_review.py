"""Read-only evidence for manually added lights, using normalized episodes."""
from dataclasses import dataclass
from datetime import datetime
import re

_LIGHT = re.compile(r"light\.[a-z0-9_]+\Z")


@dataclass(frozen=True)
class LightOpportunity:
    """One same-revision episode. Origin needs independent evidence."""
    started: datetime
    comparable_lights: frozenset[str]
    actions: tuple[tuple[str, str], ...] = ()
    complete: bool = True


def added_light_evidence(*, zone_lights, rule_targets, group_members, episodes):
    """Expand known groups; require a later positive holdout before recommending."""
    def expand(target, visiting):
        if not isinstance(target, str) or not _LIGHT.fullmatch(target) or target in visiting:
            raise ValueError('unresolved target')
        if target not in group_members:
            return {target}
        members = group_members[target]
        if not members:
            raise ValueError('unresolved group')
        return set().union(*(expand(member, visiting | {target}) for member in members))

    try:
        covered = set().union(*(expand(target, set()) for target in rule_targets))
    except (ValueError, RecursionError):
        return {'status': 'unresolved_rule_scope', 'lights': {}}
    by_start = {}
    for episode in episodes:
        if episode.started.utcoffset() is None:
            raise ValueError('episode start needs a timezone')
        by_start.setdefault(episode.started, set()).add(episode)
    reports = {}
    for lamp in sorted(set(zone_lights) - covered - set(group_members)):
        if not _LIGHT.fullmatch(lamp):
            continue
        bins = dict(manual=[], no_action=[], automation=[], ambiguous=[])
        usable = []
        for start, rows in sorted(by_start.items()):
            eligible = [row for row in rows if lamp in row.comparable_lights]
            if not eligible:
                continue
            origins = {origin for row in eligible for target, origin in row.actions if target == lamp}
            if len(rows) != 1 or not eligible[0].complete or len(origins) > 1:
                reason = 'ambiguous'
            elif not origins:
                reason = 'no_action'
            else:
                origin, = origins
                reason = origin if origin in {'manual', 'automation'} else 'ambiguous'
            bins[reason].append(start.isoformat())
            if reason in {'manual', 'no_action'}:
                usable.append((start, reason))
        training, holdout = usable[:-1], usable[-1:]
        hit_dates = {start.date() for start, reason in training if reason == 'manual'}
        total = sum(len(items) for items in bins.values())
        recommend = bool(len(hit_dates) >= 2 and holdout and holdout[0][1] == 'manual'
                         and 4 * len(bins['manual']) >= 3 * total
                         and by_start and holdout[0][0] == max(by_start))
        reports[lamp] = {**bins, 'holdout': holdout[0][0].isoformat() if holdout else None,
                         'recommend': recommend}
    return {'status': 'evaluated', 'lights': reports}
