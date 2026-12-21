"""Read-only paired timer replay. The adapter must supply authorized trace evidence."""
from collections import Counter
from math import isfinite


def replay(episodes, *, binding, baseline, candidate, minimum=8):
    """Compare two minute values on identical ordered, disjoint opportunities."""
    if any(type(x) is not int or not 5 <= x <= 30 for x in (baseline, candidate)):
        raise ValueError('invalid pilot bounds')
    if type(minimum) is not int or minimum < 1:
        raise ValueError('invalid coverage threshold')
    if type(binding) is not tuple or len(binding) != 5 or any(not isinstance(x, str) or not x for x in binding):
        raise ValueError('missing exact native binding')

    def finite(x):
        return type(x) in (float, int) and abs(x) <= 1e15 and isfinite(x)

    pairs, seen = [], set()
    horizon = None
    for row in episodes:
        key = row.get('id')
        if not isinstance(key, str) or not key or key in seen:
            continue
        seen.add(key)
        start, end = row.get('start'), row.get('covered_until')
        duration, returned = row.get('trace_duration'), row.get('return_at')
        status, before, after = 'indeterminate', None, None
        if (
            row.get('binding') == binding and row.get('independent') is True
            and row.get('complete') is True and row.get('clear_at_start') is True
            and row.get('external_effect') is False
            and finite(start) and finite(end)
            and (horizon is None or start >= horizon)
            and type(duration) is int and 0 <= duration - baseline * 60 <= 9999
            and (returned is None or finite(returned) and start < returned <= end)
        ):
            a, b = start + duration, start + duration + (candidate - baseline) * 60
            if end >= max(a, b):
                horizon = max(a, b)
                if returned not in (a, b):
                    before = returned is not None and returned < a
                    after = returned is not None and returned < b
                    if before != after:
                        status = 'return_coverage_changed'
                    elif returned is None or returned > max(a, b):
                        status = 'shorter_empty_timer' if b < a else 'longer_empty_timer' if b > a else 'unchanged'
                    else:
                        status = 'unchanged'
        pairs.append(dict(id=key, result=status, baseline_return_covered=before, candidate_return_covered=after))
    counts = Counter(pair['result'] for pair in pairs)
    eligible = len(pairs) - counts['indeterminate']
    return dict(pairs=pairs, counts=dict(counts), eligible=eligible, sufficient_coverage=eligible >= minimum)
