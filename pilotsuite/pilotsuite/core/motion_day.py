"""Last evidenced motion report from one bounded synthetic calendar-day frame."""
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .brain_replay import timestamp


def _day(evaluated_at, display_timezone):
    cutoff = timestamp(evaluated_at)
    try:
        timezone = ZoneInfo(display_timezone)
    except (TypeError, ValueError, ZoneInfoNotFoundError):
        raise ValueError('Ungültige Anzeigezeitzone.') from None
    today = cutoff.astimezone(timezone).date()
    previous = today - timedelta(days=1)

    def boundary(day):
        wall = datetime.combine(day, time.min)
        candidates = []
        for fold in (0, 1):
            utc = wall.replace(tzinfo=timezone, fold=fold).astimezone(UTC)
            if utc.astimezone(timezone).replace(tzinfo=None) == wall:
                candidates.append(utc)
        if not candidates:
            raise ValueError('Kalendertag hat keine gültige Mitternachtsgrenze.')
        return min(candidates)

    start, end = boundary(previous), boundary(today)
    if start >= end:
        raise ValueError('Ungültiges Kalendertagsintervall.')
    return previous, start, end, timezone, cutoff


def _utc(value):
    return value.isoformat(timespec='seconds').replace('+00:00', 'Z')


def yesterday(evaluated_at, display_timezone):
    day, start, end, _, _ = _day(evaluated_at, display_timezone)
    return day.isoformat(), _utc(start), _utc(end)


def project(*, selection, evaluated_at, display_timezone, rows):
    day, start, end, timezone, cutoff = _day(evaluated_at, display_timezone)
    coverage = None
    bounds = None
    changes = {}

    def local(instant):
        return instant.astimezone(timezone).isoformat(timespec='seconds')

    for ref, row in rows.items():
        kind = row.get('kind')
        if row.get('scope') != selection or kind not in ('coverage', 'state_change'):
            continue
        if kind == 'coverage' and row.get('source') != 'fixture_history':
            continue
        if kind == 'state_change' and row.get('signal_type') != 'motion':
            continue
        at = timestamp(row.get('at'))
        known_at = row.get('known_at', row['at'])
        known = timestamp(known_at)
        if known < at:
            raise ValueError('Kenntniszeit liegt vor dem Beleg.')
        if known > cutoff:
            continue
        receipt = {'id': ref, 'kind': kind, 'at': row['at'], 'at_local': local(at), 'known_at': known_at}
        if kind == 'coverage':
            first, last = timestamp(row.get('start')), timestamp(row.get('end'))
            if coverage is not None or at != end or not start <= first < last <= end:
                raise ValueError('Ungültiger oder mehrdeutiger Abdeckungsbeleg.')
            bounds = first, last
            coverage = {**receipt, 'status': 'full' if bounds == (start, end) else 'partial',
                        'start': row['start'], 'end': row['end'],
                        'start_local': local(first), 'end_local': local(last)}
        elif start <= at < end:
            value = row.get('value')
            if value not in ('on', 'off', 'unknown', 'unavailable'):
                raise ValueError('Unbekannter Zustandswert.')
            changes.setdefault(at, []).append({**receipt, 'value': value})

    latest = None
    if bounds is not None:
        first, last = bounds
        for at in sorted(changes):
            if not first <= at < last:
                continue
            if len(changes[at]) != 1:
                raise ValueError('Mehrdeutige Zustandsänderung.')
            candidate = changes[at][0]
            if candidate['value'] == 'on':
                latest = candidate
    return {'day': day.isoformat(), 'display_timezone': display_timezone, 'evaluated_at': evaluated_at,
            'window': {'start': _utc(start), 'end': _utc(end), 'start_local': local(start), 'end_local': local(end)},
            'coverage': coverage, 'latest': latest}
