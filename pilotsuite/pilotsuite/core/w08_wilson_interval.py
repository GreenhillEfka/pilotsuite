"""Private W08 mathematical reference: two-sided nominal 95% Wilson interval.

Only for explicitly suitable, prequalified binomial counts: fixed number of
comparable independent binary trials under the statistical assumptions for
a proportion. This function cannot establish those assumptions from counts.
It does not infer unknown observations, change any rules, train any model,
or access any data source. It is not integrated into PilotSuite.

The numerical method is Wilson's score interval, as described in the NIST/SEMATECH
e-Handbook, section 7.2.4.1 (two-sided formula):
https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm
"""
from dataclasses import dataclass
from decimal import Context, Decimal, ROUND_HALF_EVEN, localcontext
from fractions import Fraction


CONFIDENCE_LEVEL = Decimal("0.95")
# Fixed two-sided 95% normal critical value, decimal approximation of z_0.975.
Z_95 = Decimal("1.95996398454005423552")
# Explicit bounded numerical domain, not a statistical adequacy threshold.
MAX_TRIALS = 10**18


@dataclass(frozen=True)
class WilsonInterval95:
    successes: int
    trials: int
    proportion: Fraction
    lower: Decimal
    upper: Decimal
    nominal_confidence: Decimal = CONFIDENCE_LEVEL


def wilson_95(successes, trials):
    """Return a two-sided nominal 95% Wilson interval, or None.

    Both arguments must be exact Python ints (not bool or float);
    1 <= trials <= MAX_TRIALS and 0 <= successes <= trials.
    A valid zero-success observation differs from zero suitable trials:
    the former has an interval with lower bound exactly zero, the latter
    has no result. Output precision is computational, not statistical
    accuracy. This is a Wilson interval, not an exact coverage guarantee.
    """
    if type(successes) is not int or type(trials) is not int:
        return None
    if not 1 <= trials <= MAX_TRIALS or not 0 <= successes <= trials:
        return None

    # Fixed local decimal arithmetic prevents caller precision changes.
    with localcontext(Context(prec=50, rounding=ROUND_HALF_EVEN)):
        n = Decimal(trials)
        k = Decimal(successes)
        z2 = Z_95 * Z_95
        center = k + z2 / 2
        radius = Z_95 * (k * (n - k) / n + z2 / 4).sqrt()
        denominator = n + z2

        # Algebraically identical Wilson endpoints; rationalizing the
        # lower numerator avoids subtractive cancellation near zero.
        # (center - radius)/(n+z2) = k^2/[n*(center+radius)].
        lower = Decimal(0) if successes == 0 else k * k / (n * (center + radius))
        upper = Decimal(1) if successes == trials else (center + radius) / denominator

    return WilsonInterval95(
        successes=successes,
        trials=trials,
        proportion=Fraction(successes, trials),
        lower=lower,
        upper=upper,
    )
