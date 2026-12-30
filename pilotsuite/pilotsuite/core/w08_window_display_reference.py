"""Private, passive German presentation reference for fictive W08 results.

Consumes only the existing exact composition result shape, not windows, ticks,
real data, a product view or a model. No statistical formula, qualification,
confidence inference, suggestion, action or second engine.
"""
from dataclasses import dataclass
from decimal import Decimal
from fractions import Fraction
from typing import Optional

from .w08_window_reference import Comparison, Counts
from .w08_wilson_interval import WilsonInterval95, CONFIDENCE_LEVEL, MAX_TRIALS
from .w08_window_wilson_composition import (
    BinomialBasis, MarginalWilson, WilsonStatus, WindowComparisonWithWilson,
)


@dataclass(frozen=True)
class RoleLabels:
    title: str
    eligible: str
    hits: str
    misses: str
    unknown_with_b: str
    unknown_without_b: str
    observed_share: str
    binomial_basis: str
    interval_status: str
    interval_value: Optional[str]


@dataclass(frozen=True)
class WindowDisplayLabels:
    episodes: RoleLabels
    reference: RoleLabels
    interpretation: str


_BASIS = {
    BinomialBasis.NOT_ESTABLISHED: "Binomialbasis: nicht belegt.",
    BinomialBasis.EXPLICITLY_UNSUITABLE: "Binomialbasis: ausdrücklich ungeeignet.",
    BinomialBasis.EXTERNALLY_QUALIFIED: "Binomialbasis: extern als geeignet erklärt; hier nicht geprüft.",
}
_ABSENT = {
    WilsonStatus.NO_ELIGIBLE_TRIALS: "Kein Intervall: keine geeigneten Fenster.",
    WilsonStatus.BASIS_NOT_ESTABLISHED: "Kein Intervall: Binomialbasis nicht belegt.",
    WilsonStatus.BASIS_UNSUITABLE: "Kein Intervall: Binomialbasis ausdrücklich ungeeignet.",
    WilsonStatus.NO_NUMERIC_INTERVAL: "Kein Intervall: mathematische Referenz liefert keinen numerischen Wert.",
}
_INTERVAL_STATUS = "Nominales zweiseitiges 95-%-Wilson-Intervall; Anzeige nach außen auf eine Nachkommastelle gerundet."


def _tenths_percent(value, *, up):
    # Exact formatting of an existing Decimal endpoint. Integer arithmetic
    # rounds the *display* outwards; it does not calculate an interval.
    numerator, denominator = value.as_integer_ratio()
    units, remainder = divmod(numerator * 1000, denominator)
    if up and remainder:
        units += 1
    whole, tenths = divmod(units, 10)
    return f"{whole},{tenths} %"


def _validated_interval(counts, marginal):
    if type(marginal) is not MarginalWilson:
        raise TypeError("expected original marginal result")
    if type(marginal.basis) is not BinomialBasis or type(marginal.status) is not WilsonStatus:
        raise TypeError("expected explicit original basis and status")

    # Check only coherence of the supplied display record. Never declare a
    # basis suitable from window counts and never construct an interval.
    if counts.eligible == 0:
        allowed = (WilsonStatus.NO_ELIGIBLE_TRIALS,)
    elif marginal.basis is BinomialBasis.NOT_ESTABLISHED:
        allowed = (WilsonStatus.BASIS_NOT_ESTABLISHED,)
    elif marginal.basis is BinomialBasis.EXPLICITLY_UNSUITABLE:
        allowed = (WilsonStatus.BASIS_UNSUITABLE,)
    else:
        allowed = (WilsonStatus.NO_NUMERIC_INTERVAL, WilsonStatus.NOMINAL_95)
    if marginal.status not in allowed:
        raise ValueError("incoherent supplied basis/status/count record")

    result = marginal.interval
    if marginal.status is not WilsonStatus.NOMINAL_95:
        if result is not None:
            raise ValueError("absent-interval status with a supplied interval")
        return _ABSENT[marginal.status], None

    if type(result) is not WilsonInterval95:
        raise ValueError("nominal interval status without the original interval record")
    if (
        type(result.successes) is not int or type(result.trials) is not int
        or result.successes != counts.hits or result.trials != counts.eligible
        or not 1 <= result.trials <= MAX_TRIALS
        or type(result.proportion) is not Fraction or result.proportion != counts.proportion
        or type(result.nominal_confidence) is not Decimal
        or result.nominal_confidence != CONFIDENCE_LEVEL
    ):
        raise ValueError("interval and supplied count basis do not agree")
    if (
        type(result.lower) is not Decimal or type(result.upper) is not Decimal
        or not result.lower.is_finite() or not result.upper.is_finite()
        or not Decimal(0) <= result.lower < result.upper <= Decimal(1)
    ):
        raise ValueError("invalid supplied interval endpoints")
    # Coherence only: the original observed share must lie within the
    # supplied nondegenerate interval, strictly inside for an interior
    # share. Valid zero/all successes may lie on their respective edge.
    low, high = Fraction(result.lower), Fraction(result.upper)
    share = result.proportion
    if not low <= share <= high or (0 < share < 1 and not low < share < high):
        raise ValueError("observed share is not coherently within the nominal interval")
    value = f"{_tenths_percent(result.lower, up=False)} bis {_tenths_percent(result.upper, up=True)}"
    return _INTERVAL_STATUS, value


def _role(title, eligible_label, counts, marginal):
    if type(counts) is not Counts or any(
        type(n) is not int or n < 0
        for n in (counts.hits, counts.misses, counts.unknown_with_b, counts.unknown_without_b)
    ):
        raise ValueError("expected original nonnegative count record")
    status, value = _validated_interval(counts, marginal)
    share = (
        f"Beobachteter Anteil geeigneter Fenster: {counts.hits}/{counts.eligible}."
        if counts.eligible
        else "Beobachteter Anteil: nicht bestimmbar (keine geeigneten Fenster)."
    )
    return RoleLabels(
        title,
        f"{eligible_label}: {counts.eligible} (Treffer + Nichttreffer).",
        f"Geeignete Treffer: {counts.hits}.",
        f"Geeignete Nichttreffer: {counts.misses}.",
        f"Eignung unbekannt, B beobachtet: {counts.unknown_with_b}.",
        f"Eignung unbekannt, kein B beobachtet: {counts.unknown_without_b}.",
        share,
        _BASIS[marginal.basis],
        status,
        value,
    )


def describe_comparison(result):
    """Provide passive labels without an inferred score or interval for a difference."""
    if type(result) is not WindowComparisonWithWilson or type(result.comparison) is not Comparison:
        raise TypeError("expected the original composed comparison record")
    return WindowDisplayLabels(
        _role("A-Folgefenster", "Geeignete A-Folgefenster (Nenner)",
              result.comparison.episodes, result.episode_wilson),
        _role("Referenzfenster", "Geeignete Referenzfenster (Nenner)",
              result.comparison.reference, result.reference_wilson),
        "Nur geeignete beobachtete Fenster; unbekannte Fenster sind nicht im Nenner. "
        "Ein ggf. vorhandenes Intervall gilt einzeln, nicht für die Differenz; "
        "keine Vorhersage oder Wirkungsbestätigung.",
    )
