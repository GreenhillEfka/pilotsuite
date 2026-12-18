"""Advisory follow-on replay. This module has no HA, storage or action access.

Only a trusted reader may construct episodes; a caller must authorize the
current stable zone/rule scope and prove each episode's native branch,
independent occupancy coverage and device feedback. Timeline order alone
cannot provide any of that.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median


@dataclass(frozen=True)
class Scope:
    zone_id: str
    zone_revision: int
    automation_identity: str
    rule_revision: str


@dataclass(frozen=True)
class Episode:
    scope: Scope
    trace_id: str
    departure: datetime
    native_off: datetime
    output_off: datetime
    coverage_until: datetime
    exact_native_trace: bool
    independent_occupancy: bool
    protected_or_manual: bool
    first_return: datetime | None = None


def follow_on_advisory(scope: Scope, episodes: list[Episode], *,
                       current_seconds: int, candidate_seconds: int) -> dict:
    """Compare one proposed fixed-delay change against chronological holdout.

    Proposed and current delay share the same proven start. Unsupported delays,
    incomplete samples, manual overrides and conflicting return evidence cannot
    qualify. The result is a review observation, never approval or YAML.
    """
    def result(status, **extra):
        return dict(status=status, executable=False, **extra)

    if (type(current_seconds) is not int or type(candidate_seconds) is not int
            or not 1 <= candidate_seconds < current_seconds <= 86400
            or not isinstance(episodes, list) or not 6 <= len(episodes) <= 256
            or not isinstance(scope, Scope)
            or not all(isinstance(s, str) and 0 < len(s) <= 256 for s in
                       (scope.zone_id, scope.automation_identity, scope.rule_revision))
            or type(scope.zone_revision) is not int or scope.zone_revision < 0):
        return result('invalid_basis')
    expected = timedelta(seconds=current_seconds)
    candidate = timedelta(seconds=candidate_seconds)
    previous_until = None
    ids, savings = set(), []
    for row in episodes:
        if (not isinstance(row, Episode) or row.scope != scope
                or not isinstance(row.trace_id, str) or not 0 < len(row.trace_id) <= 256
                or row.trace_id in ids or row.exact_native_trace is not True
                or row.independent_occupancy is not True or row.protected_or_manual is not False):
            return result('insufficient_evidence')
        times = (row.departure, row.native_off, row.output_off, row.coverage_until)
        if row.first_return is not None:
            times += (row.first_return,)
        if any(not isinstance(t, datetime) or t.utcoffset() is None for t in times):
            return result('invalid_basis')
        if (row.native_off - row.departure != expected
                or not row.native_off <= row.output_off <= row.coverage_until
                or previous_until is not None and row.departure <= previous_until):
            return result('baseline_unverified')
        if row.first_return is not None and row.first_return <= row.output_off:
            return result('return_observed')
        previous_until = row.coverage_until
        ids.add(row.trace_id)
        # Compare modeled dispatch time, not assumed device response or savings.
        savings.append(int((row.native_off - row.departure - candidate).total_seconds()))
    holdout = max(2, len(savings) // 3)
    return result('review_candidate', scope=scope, current_seconds=current_seconds,
                  candidate_seconds=candidate_seconds, training_count=len(savings)-holdout,
                  holdout_count=holdout, holdout_dispatch_delta_seconds=median(savings[-holdout:]))
