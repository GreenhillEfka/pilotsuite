"""Read-only routine discovery over scoped, reviewed opportunities.

The caller supplies admitted, separately witnessed episodes and a current review
of native rules. This module does not turn recorder time proximity into evidence,
grant collection scope, infer failure from missing events, or generate HA actions.
"""
from dataclasses import dataclass
from datetime import date
import re
from hashlib import sha256
import json


@dataclass(frozen=True)
class RoutineScope:
    zone_id: str
    zone_revision: int
    input_id: str
    output_id: str
    native_revision: str


@dataclass(frozen=True)
class Opportunity:
    scope: RoutineScope
    day: date  # Derived by the trusted producer in the configured local timezone.
    period: str  # Preselected profile; no fitting to the holdout.
    status: str  # manual_on, observed_no_action, native_action, unknown, protected


def discover_routine(scope, opportunities, *, period, split_day, native_coverage):
    """Offer one question, not a plan. The native review must exclude overlap.

    Require paired positive/negative opportunities from independent days in an
    earlier cohort, then recurrence in a later cohort, without tuning thresholds.
    Ambiguous or protected days are excluded, not counted as negative outcomes.
    """
    base = {'schema': 'pilotsuite-routine-discovery-v1', 'status': 'unknown',
            'execution': {'allowed': False, 'actions': []}}
    if not isinstance(scope, RoutineScope) or type(scope.zone_revision) is not int or scope.zone_revision < 0:
        return base
    if not all(isinstance(v, str) and 0 < len(v) <= 150 for v in (
            scope.zone_id, scope.input_id, scope.output_id, scope.native_revision)):
        return base
    if (not re.fullmatch(r'binary_sensor\.[a-z0-9_]+', scope.input_id)
            or not re.fullmatch(r'light\.[a-z0-9_]+', scope.output_id)
            or not re.fullmatch(r'[0-9a-f]{64}', scope.native_revision)
            or type(split_day) is not date or period not in
            ('morning', 'midday', 'afternoon', 'evening', 'night')
            or not isinstance(opportunities, (list, tuple)) or len(opportunities) > 400):
        return base
    if native_coverage == 'covered':
        return {**base, 'status': 'already_covered'}
    if native_coverage != 'reviewed_uncovered':
        return base

    days = {}
    for item in opportunities:
        if not isinstance(item, Opportunity) or item.scope != scope or item.period != period:
            continue
        if type(item.day) is not date or item.status not in (
                'manual_on', 'observed_no_action', 'native_action', 'unknown', 'protected'):
            return base
        if item.status == 'native_action':
            return {**base, 'status': 'already_covered'}
        days.setdefault(item.day, []).append(item.status)

    cohorts = {key: {'manual_on': 0, 'observed_no_action': 0, 'excluded': 0}
               for key in ('earlier', 'later')}
    for day, statuses in days.items():
        cohort = cohorts['earlier' if day < split_day else 'later']
        if len(statuses) != 1 or statuses[0] not in ('manual_on', 'observed_no_action'):
            cohort['excluded'] += 1
        else:
            cohort[statuses[0]] += 1
    early, late = cohorts['earlier'], cohorts['later']
    if (early['manual_on'] < 4 or early['observed_no_action'] < 1
            or late['manual_on'] < 2):
        return {**base, 'status': 'insufficient_evidence', 'cohorts': cohorts}
    if any(c['manual_on'] < 3 * c['observed_no_action'] for c in cohorts.values()):
        return {**base, 'status': 'mixed_evidence', 'cohorts': cohorts}
    digest = sha256(json.dumps([split_day.isoformat(),[(d.isoformat(),sorted(values))
                    for d,values in sorted(days.items())]],separators=(',',':')).encode()).hexdigest()
    return {**base, 'status': 'reviewable', 'cohorts': cohorts, 'evidence_revision':digest,
            'question': 'Soll bei diesem wiederkehrenden Lichtbedarf eine Routine geprüft werden?'}
