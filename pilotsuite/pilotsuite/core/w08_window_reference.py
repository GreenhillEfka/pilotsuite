"""Pure mathematical reference for preclassified W08 observation windows.

Private proposal, not integrated into PilotSuite. Only synthetic/discrete
windows and ticks: no event acquisition, source identity, inference about people,
actual actions, persistence, runtime/model operations, or coverage inference.

A window is (start_tick, end_tick]. COMPLETE means its suitability/coverage
has already been positively established for the caller's question; UNKNOWN
means it cannot be counted as a comparable trial. This function accepts only
equal-length, mutually non-overlapping windows across both sets. The caller
must independently establish the comparable context and sample independence.
It does not prove any real-world event, causal relationship or prediction.
"""
from bisect import bisect_right
from dataclasses import dataclass
from enum import Enum
from fractions import Fraction


class Coverage(Enum):
    COMPLETE = "complete"
    UNKNOWN = "unknown"


@dataclass(frozen=True)
class Window:
    start_tick: int
    end_tick: int
    coverage: Coverage

    def __post_init__(self):
        if type(self.start_tick) is not int or type(self.end_tick) is not int:
            raise TypeError("window bounds must be exact integer ticks")
        if self.start_tick < 0 or self.end_tick <= self.start_tick:
            raise ValueError("window must have positive width and nonnegative start")
        if type(self.coverage) is not Coverage:
            raise TypeError("coverage must be explicitly classified")


@dataclass(frozen=True)
class Counts:
    hits: int
    misses: int
    unknown_with_b: int
    unknown_without_b: int

    @property
    def eligible(self):
        return self.hits + self.misses

    @property
    def unknown(self):
        return self.unknown_with_b + self.unknown_without_b

    @property
    def total(self):
        return self.eligible + self.unknown

    @property
    def proportion(self):
        return Fraction(self.hits, self.eligible) if self.eligible else None


@dataclass(frozen=True)
class Comparison:
    episodes: Counts
    reference: Counts

    @property
    def difference(self):
        episode_p = self.episodes.proportion
        reference_p = self.reference.proportion
        if episode_p is None or reference_p is None:
            return None
        return episode_p - reference_p


def _validate_windows(episodes, reference):
    if type(episodes) is not tuple or type(reference) is not tuple:
        raise TypeError("window collections must be tuples")
    windows = episodes + reference
    if any(type(w) is not Window for w in windows):
        raise TypeError("window collections must contain Window records")
    if len({w.end_tick - w.start_tick for w in windows}) > 1:
        raise ValueError("all windows must have the same nominal duration")
    ordered = sorted(windows, key=lambda w: (w.start_tick, w.end_tick))
    for before, after in zip(ordered, ordered[1:]):
        if after.start_tick < before.end_tick:
            raise ValueError("comparison windows must not overlap")


def _counts(windows, ordered_b_ticks):
    hits = misses = unknown_with_b = unknown_without_b = 0
    for w in windows:
        pos = bisect_right(ordered_b_ticks, w.start_tick)
        has_b = pos < len(ordered_b_ticks) and ordered_b_ticks[pos] <= w.end_tick
        if w.coverage is Coverage.COMPLETE:
            if has_b:
                hits += 1
            else:
                misses += 1
        elif has_b:
            # Keep the observed occurrence visible, not a comparable hit.
            unknown_with_b += 1
        else:
            # No observed occurrence in an incomplete window is not a miss.
            unknown_without_b += 1
    return Counts(hits, misses, unknown_with_b, unknown_without_b)


def compare_windows(episodes, reference, observed_b_ticks):
    """Count eligible occupied windows in two preclassified disjoint sets.

    Each set is a tuple of Window records. observed_b_ticks is a tuple of
    nonnegative exact integer ticks. Multiple/duplicate ticks in one window
    count only once; ticks outside all windows do not affect the results.
    At a shared boundary a tick belongs to the ending window, not the next.
    All ratios are exact Fractions, or None when no eligible denominator exists.
    No smoothing, imputation, feedback, statistical confidence or causal
    conclusions are produced.
    """
    _validate_windows(episodes, reference)
    if type(observed_b_ticks) is not tuple:
        raise TypeError("observed B ticks must be a tuple")
    if any(type(t) is not int for t in observed_b_ticks):
        raise TypeError("observed B ticks must be exact integers")
    if any(t < 0 for t in observed_b_ticks):
        raise ValueError("observed B ticks must be nonnegative")
    ticks = sorted(set(observed_b_ticks))
    return Comparison(_counts(episodes, ticks), _counts(reference, ticks))
