"""Private W08 composition of two independently reviewed pure references.

For fictive, preclassified nominal windows only. This is not a new learner,
sample-qualification procedure, data integration, or PilotSuite feature.

Window coverage and binomial applicability are different assertions. Per role,
EXTERNALLY_QUALIFIED means the caller has independently established fixed,
comparable independent binary trial semantics for the *eligible subset*,
including its selection/missingness assumptions. The declaration is not proof
provided by this function. No role qualifies because its count is positive,
its coverage is COMPLETE, or the other role is qualified.
"""
from dataclasses import dataclass
from enum import Enum
from typing import Optional

from .w08_window_reference import Comparison, compare_windows
from .w08_wilson_interval import WilsonInterval95, wilson_95


class BinomialBasis(Enum):
    NOT_ESTABLISHED = "not_established"
    EXPLICITLY_UNSUITABLE = "explicitly_unsuitable"
    EXTERNALLY_QUALIFIED = "externally_qualified"


class WilsonStatus(Enum):
    NO_ELIGIBLE_TRIALS = "no_eligible_trials"
    BASIS_NOT_ESTABLISHED = "basis_not_established"
    BASIS_UNSUITABLE = "basis_unsuitable"
    NO_NUMERIC_INTERVAL = "no_numeric_interval"
    NOMINAL_95 = "nominal_95"


@dataclass(frozen=True)
class MarginalWilson:
    basis: BinomialBasis
    status: WilsonStatus
    interval: Optional[WilsonInterval95]


@dataclass(frozen=True)
class WindowComparisonWithWilson:
    comparison: Comparison
    episode_wilson: MarginalWilson
    reference_wilson: MarginalWilson


def _marginal(counts, basis):
    # Keep the declaration even if zero suitable observations are available.
    if counts.eligible == 0:
        return MarginalWilson(basis, WilsonStatus.NO_ELIGIBLE_TRIALS, None)
    if basis is BinomialBasis.NOT_ESTABLISHED:
        return MarginalWilson(basis, WilsonStatus.BASIS_NOT_ESTABLISHED, None)
    if basis is BinomialBasis.EXPLICITLY_UNSUITABLE:
        return MarginalWilson(basis, WilsonStatus.BASIS_UNSUITABLE, None)

    interval = wilson_95(counts.hits, counts.eligible)
    if interval is None:
        return MarginalWilson(basis, WilsonStatus.NO_NUMERIC_INTERVAL, None)
    return MarginalWilson(basis, WilsonStatus.NOMINAL_95, interval)


def compare_with_optional_wilson(
    episodes,
    reference,
    observed_b_ticks,
    *,
    episode_basis=BinomialBasis.NOT_ESTABLISHED,
    reference_basis=BinomialBasis.NOT_ESTABLISHED,
):
    """Reuse exact window counts and optionally two marginal Wilson intervals.

    Inputs/validation and all four count categories per role remain those of
    compare_windows. Unknown windows never enter a marginal binomial denominator.
    The two basis declarations are explicit and independent; no statistical
    suitability, sample independence, context, causality or future effect is
    inferred. The default yields no interval. For n=0, preserve the absence
    of eligible trials and the original basis declaration, not a result of zero.

    The arithmetic difference of the observed proportions is retained unchanged.
    Two marginal nominal intervals are not an interval or test of that difference,
    not a significance test, and not a joint coverage or prediction guarantee.
    """
    if type(episode_basis) is not BinomialBasis or type(reference_basis) is not BinomialBasis:
        raise TypeError("binomial basis must be explicitly classified per role")
    comparison = compare_windows(episodes, reference, observed_b_ticks)
    return WindowComparisonWithWilson(
        comparison,
        _marginal(comparison.episodes, episode_basis),
        _marginal(comparison.reference, reference_basis),
    )
