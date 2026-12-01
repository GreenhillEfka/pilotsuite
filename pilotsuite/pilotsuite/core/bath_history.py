"""Pure L1-v1 projection of a synthetic 30-minute snapshot; no source I/O."""
import re
from collections.abc import Mapping
from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .brain_replay import timestamp

_SCOPE = {'zone_id', 'zone_revision', 'area_id', 'room_revision', 'signal'}
_REVISIONS = {'zone_revision', 'room_revision'}
_HISTORY_KINDS = {'start_state', 'state_change', 'coverage', 'gap'}
_GAP_REASONS = {'start_state': 'not_observed', 'coverage': 'partial_coverage'}


def _valid_scope(scope):
    return (isinstance(scope, Mapping) and scope.keys() == _SCOPE
            and all(type(scope[key]) is int and scope[key] >= 0 for key in _REVISIONS)
            and all(type(scope[key]) is str and 0 < len(scope[key]) <= 128
                    and scope[key].strip() == scope[key] for key in _SCOPE - _REVISIONS)
            and re.fullmatch(r'binary_sensor\.[a-z0-9_]+', scope['signal']) is not None)


def project_history_30m(*, selection, start, end, known_at, rows, display_timezone):
    """Project explicitly bound, in-memory fixture rows with resolved L1 scopes."""
    if not _valid_scope(selection):
        raise ValueError('Ungültige Verlaufsbindung.')
    first, last, cutoff = map(timestamp, (start, end, known_at))
    if last - first != timedelta(minutes=30) or cutoff != last:
        raise ValueError('Verlauf erfordert genau 30 Minuten mit Kenntnisstand am Fensterende.')
    try:
        timezone = ZoneInfo(display_timezone)
    except (TypeError, ValueError, ZoneInfoNotFoundError):
        raise ValueError('Ungültige Anzeigezeitzone.') from None
    if not isinstance(rows, Mapping):
        raise ValueError('Ungültige Verlaufsbelege.')

    def local(instant):
        return instant.astimezone(timezone).isoformat(timespec='seconds')

    start_state, coverage, changes, observed_gaps = None, None, [], {}
    covered_from = covered_until = None
    for ref, row in rows.items():
        if not isinstance(row, Mapping):
            raise ValueError('Ungültiger Verlaufsbeleg.')
        scope = row.get('scope')
        if not _valid_scope(scope) or scope != selection:
            continue
        kind = row.get('kind')
        if not isinstance(kind, str) or kind not in _HISTORY_KINDS:
            continue
        source, reason = row.get('source'), row.get('reason')
        if kind == 'coverage' and source != 'fixture_history':
            continue
        if kind == 'gap' and (not isinstance(source, str) or source not in _GAP_REASONS
                              or _GAP_REASONS[source] != reason):
            continue
        if not isinstance(ref, str) or not ref.strip():
            raise ValueError('Ungültige Beleg-ID.')
        source_time = row.get('at')
        knowledge_time = row.get('known_at', source_time)
        at, learned = map(timestamp, (source_time, knowledge_time))
        if learned < at:
            raise ValueError('Kenntniszeit liegt vor der Quellzeit.')
        if learned > cutoff:
            continue
        evidence = {'id': ref, 'kind': kind, 'at': source_time, 'at_local': local(at),
                    'known_at': knowledge_time}
        if kind == 'coverage':
            left, right = map(timestamp, (row.get('start'), row.get('end')))
            if coverage is not None or at != cutoff or not first <= left < right <= last:
                raise ValueError('Ungültiger oder mehrdeutiger synthetischer Abdeckungsbeleg.')
            covered_from, covered_until = left, right
            coverage = {**evidence, 'status': 'full' if (left, right) == (first, last) else 'partial',
                        'start': row['start'], 'end': row['end'],
                        'start_local': local(left), 'end_local': local(right)}
        elif kind == 'start_state':
            if at >= first:
                continue
            if start_state is not None or row.get('value') not in ('on', 'off'):
                raise ValueError('Ungültiger oder mehrdeutiger Startzustand.')
            start_state = dict(evidence, value=row['value'])
        elif kind == 'state_change' and first <= at < last:
            if row.get('value') not in ('on', 'off', 'unknown', 'unavailable'):
                raise ValueError('Unbekannter Zustandswert.')
            changes.append((at, ref, dict(evidence, value=row['value'])))
        elif kind == 'gap' and at == cutoff:
            if source in observed_gaps:
                raise ValueError('Mehrdeutiger Verlaufs-Lückenbeleg.')
            observed_gaps[source] = dict(evidence, reason=reason)

    missing = {}
    if start_state is None:
        missing['start_state'] = 'not_observed'
    if coverage is None or coverage['status'] != 'full':
        missing['coverage'] = 'partial_coverage' if coverage else 'coverage_missing'
    if observed_gaps.keys() - missing.keys():
        raise ValueError('Widersprüchlicher Verlaufs-Lückenbeleg.')
    gaps = {source: observed_gaps.get(source, {'reason': reason}) for source, reason in missing.items()}
    return {
        'source': 'fixture_history', 'mode': 'simulation', 'scope': dict(selection),
        'status': 'partial' if gaps else 'supported',
        'window': {'start': start, 'end': end, 'start_local': local(first), 'end_local': local(last)},
        'known_at': known_at, 'display_timezone': display_timezone, 'start_state': start_state,
        'coverage': coverage, 'gaps': gaps,
        'changes': [row for at, _, row in sorted(changes)
                    if covered_from is not None and covered_until is not None
                    and covered_from <= at < covered_until],
        'physical_effect': 'unconfirmed', 'synapse': 'static',
    }
