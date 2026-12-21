"""Read-only candidates for a new multi-light zone rule."""
from collections import defaultdict
from dataclasses import dataclass
import re

_LIGHT = re.compile(r'light\.[a-z0-9_]+\Z')


@dataclass(frozen=True)
class RuleFootprint:
    rule_id: str
    context: str | None
    targets: frozenset[str] | None
    turns_on: bool | None


def propose_zone_lights(*, context, zone_lights, extra_read_scope, episodes,
                        existing_rules, rule_inventory_complete):
    """Use one normalized comparable context; do not generate or run commands."""
    if not isinstance(context,str) or not context.strip():
        raise ValueError('missing comparable context')
    lights = frozenset(e for e in zone_lights if isinstance(e,str) and _LIGHT.fullmatch(e))
    extras = frozenset(e for e in extra_read_scope if isinstance(e,str) and _LIGHT.fullmatch(e)) - lights
    scope = lights | extras
    grouped = defaultdict(set)
    for row in episodes:
        if row.started.utcoffset() is None:
            raise ValueError('episode start needs a timezone')
        grouped[row.started].add(row)
    observed, candidates = [], set()
    for start, rows in sorted(grouped.items()):
        comparable = frozenset.intersection(*(row.comparable_lights for row in rows)) & scope
        exact = None
        if len(rows) == 1:
            row, = rows
            actions = [(target, origin) for target, origin in row.actions if target in scope]
            if row.complete and all(target in comparable and origin == 'manual' for target, origin in actions):
                exact = frozenset(target for target, _ in actions)
        observed.append((start, comparable, exact))
        if exact and len(exact & lights) >= 2:
            candidates.add(exact & lights)

    def evidence(targets, match):
        hits, contrary, unknown = [], [], []
        for start, comparable, exact in observed:
            bucket = unknown if not targets <= comparable or exact is None else hits if match(exact) else contrary
            bucket.append(start)
        qualified = bool(hits and hits[-1] == observed[-1][0]
                         and len({start.date() for start in hits[:-1]}) >= 2
                         and 4 * len(hits) >= 3 * len(observed))
        return {key:[s.isoformat() for s in rows]
                for key,rows in [('hits',hits),('counterexamples',contrary),('uncertain',unknown)]}, qualified

    rules = tuple(existing_rules)
    output = []
    for targets in sorted(candidates,key=lambda group:tuple(sorted(group))):
        proof, qualified = evidence(targets,lambda exact:exact & lights == targets)
        if not qualified:
            continue
        matches = [rule for rule in rules if rule.targets is None or rule.targets & targets]
        if rule_inventory_complete is not True or any(rule.targets is None for rule in matches):
            status = 'inventory_incomplete'
        elif any(rule.context == context and rule.targets == targets and rule.turns_on is True for rule in matches):
            status = 'already_covered'
        else:
            status = 'possible_conflict' if matches else 'proposal'
        output.append(dict(context=context, targets=sorted(targets),status=status,
                           related_rules=sorted({rule.rule_id for rule in matches}),**proof))
    unmapped = []
    for target in sorted(extras):
        proof, qualified = evidence({target},lambda exact:target in exact and bool(exact & lights))
        if qualified:
            unmapped.append(dict(entity_id=target,status='mapping_candidate',**proof))
    return dict(patterns=output,unassigned=unmapped)
