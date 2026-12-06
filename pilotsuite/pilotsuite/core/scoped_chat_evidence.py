"""Read-only Styx projection of explicitly injected, synthetic evidence frames."""
from __future__ import annotations

import asyncio
import re
from collections import Counter
from collections.abc import Mapping
from dataclasses import asdict, dataclass
from typing import Any, Literal, Protocol

from .bath_history import project_history_30m
from . import motion_day
from .brain_replay import timestamp
from .bound_run import Binding, binding_reason, supports_binding
from .chat_archive import bounded
from .organization import fingerprint
from .passive_comparison import PassiveWindow, project as project_passive_comparison

MAX_VIEWS = 64
MAX_TIMES = 8
MAX_ROWS = 32
READ_TIMEOUT = 3
SOURCE_UNAVAILABLE = 'Die lokale Belegquelle ist nicht verfügbar.'
ID = re.compile(r'[A-Za-z0-9_.:-]{1,128}')
WHIRLPOOL_FIXTURE = 'switch.fixture_whirlpool'


@dataclass(frozen=True)
class Scope:
    zone_id: str
    zone_revision: int
    area_id: str
    room_revision: int
    signal: str


@dataclass(frozen=True)
class Candidate:
    at: str
    event_ref: str
    run_id: str
    known_at: str | None = None


@dataclass(frozen=True)
class OpticalBasis:
    """Fixture-catalog source for this view's exact zone/area revision, not a saved HA role."""
    source_id: str
    max_age_seconds: int

    def valid(self):
        return (identifier(self.source_id) and self.source_id.startswith('fixture.')
                and type(self.max_age_seconds) is int and 0 < self.max_age_seconds <= 3600)


@dataclass(frozen=True)
class EvidenceView:
    id: str
    revision: str
    kind: Literal['why', 'configuration', 'history_30m', 'motion_day']
    scope: Scope
    rule_id: str | None
    rule_revision: str | None
    known_at: str
    as_of: str | None = None
    candidates: tuple[Candidate, ...] = ()
    related_scope: Scope | None = None
    device: str | None = None
    window: tuple[str, str, str] | None = None  # start, end, display timezone
    topic: Literal['off_request', 'whirlpool_start'] | None = None
    binding: Binding | None = None
    passive_window: PassiveWindow | None = None
    optical_basis: OpticalBasis | None = None


@dataclass(frozen=True)
class EvidenceRow:
    ref: str
    kind: str
    scope: Scope
    at: str
    data: Mapping[str, str | None]
    known_at: str | None = None
    event_ref: str | None = None
    run_id: str | None = None


class EvidenceSource(Protocol):
    """Synthetic, in-process only; changes to the evidence basis require a new revision.

    Catalog reads are metadata-only. Read returns one detached, bounded frame, never
    a proximity join; event/run on non-trace rows are source provenance for that frame.
    Changed Recorder availability need not change the catalog: a bound event may
    carry a recorder/outside_coverage gap for that exact event, run and instant.
    Return a tuple of rows (empty for no records), or None if the source is unavailable.
    """

    def catalog(self) -> tuple[EvidenceView, ...]: ...

    async def read(self, view: EvidenceView, candidate: Candidate | None) -> tuple[EvidenceRow, ...] | None: ...


class InvalidEvidenceSelection(ValueError):
    pass


def parse_selection(raw):
    if (not isinstance(raw, dict) or set(raw) - {'view', 'revision', 'selected_at', 'timeline_event'}
            or any(not identifier(raw.get(key)) for key in ('view', 'revision'))):
        raise InvalidEvidenceSelection('Ungültiger Belegkontext.')
    if 'selected_at' in raw:
        try:
            timestamp(raw['selected_at'])
        except ValueError as exc:
            raise InvalidEvidenceSelection(str(exc)) from None
    if 'timeline_event' in raw:
        event = raw['timeline_event']
        if ('selected_at' not in raw or not isinstance(event, dict)
                or set(event) != {'ref', 'run_id', 'history_view', 'history_revision'}
                or not all(identifier(value) for value in event.values())):
            raise InvalidEvidenceSelection('Ungültiger Ereignisbezug.')
    return raw


def identifier(value):
    return isinstance(value, str) and ID.fullmatch(value) is not None


def _is_visible(at, known_at, cutoff):
    effective = timestamp(at)
    known = timestamp(known_at) if known_at is not None else effective
    return effective <= known <= timestamp(cutoff)


def _visible_candidates(view):
    return [c for c in view.candidates if _is_visible(c.at, c.known_at, view.known_at)
            and (view.binding is None or view.as_of is None or c.at <= view.as_of)]


def _times(view):
    items = _visible_candidates(view)
    counts = Counter(c.at for c in items)
    return {c.at: c for c in sorted(items, key=lambda item: item.at) if counts[c.at] == 1}


def _scope_matches(view, zones):
    scopes = (view.scope,) if view.related_scope is None else (view.scope, view.related_scope)
    for scope in scopes:
        if (scope.zone_id, scope.zone_revision) != (view.scope.zone_id, view.scope.zone_revision):
            return False
        if not any(z['zone_id'] == scope.zone_id and z['revision'] == scope.zone_revision and z['enabled']
                   and any(a['area_id'] == scope.area_id and a['binding'] != 'ambiguous' for a in z['areas'])
                   for z in zones):
            return False
    return True


def _valid_view(view):
    if (not identifier(view.id) or not identifier(view.revision)
            or (view.rule_revision is not None and not identifier(view.rule_revision))):
        return False
    if view.topic is not None:
        if view.kind != 'why' or view.related_scope is not None:
            return False
        if view.topic == 'whirlpool_start':
            if view.binding is None or view.device != WHIRLPOOL_FIXTURE or view.passive_window is not None:
                return False
        elif view.topic != 'off_request' or not isinstance(view.device, str) or not view.device.startswith('light.'):
            return False
    try:
        timestamp(view.known_at)
        for scope in (view.scope, view.related_scope) if view.related_scope else (view.scope,):
            if (not isinstance(scope, Scope) or not bounded(scope.zone_id, 128) or not bounded(scope.area_id, 128)
                    or type(scope.zone_revision) is not int or scope.zone_revision < 0
                    or type(scope.room_revision) is not int or scope.room_revision < 0
                    or not bounded(scope.signal, 128)
                    or not re.fullmatch(r'(?:binary_sensor|sensor)\.[a-z0-9_]+', scope.signal)):
                return False
        if view.binding is not None and (not isinstance(view.binding, Binding) or not view.binding.valid_for(view)):
            return False
        if view.binding is not None and view.as_of is not None and timestamp(view.as_of) > timestamp(view.known_at):
            return False
        if view.optical_basis is not None and (
                view.binding is None or view.kind != 'why' or view.as_of is None
                or not isinstance(view.device, str) or not view.device.startswith('light.')
                or not isinstance(view.optical_basis, OpticalBasis) or not view.optical_basis.valid()):
            return False
        if view.passive_window is not None:
            if (view.binding is None or view.as_of is None or not isinstance(view.passive_window, PassiveWindow)
                    or not view.passive_window.valid()):
                return False
            for candidate in view.candidates:
                view.passive_window.bounds(candidate.at)
        if view.kind in ('history_30m', 'motion_day'):
            if (not isinstance(view.window, tuple) or len(view.window) != 3 or view.candidates
                    or any(v is not None for v in (view.related_scope, view.device, view.as_of,
                                                   view.rule_id, view.rule_revision))):
                return False
            start, end, tz = view.window
            if view.kind == 'motion_day':
                return (view.binding is None and view.scope.signal.startswith('binary_sensor.')
                        and motion_day.yesterday(view.known_at, tz)[1:] == (start, end))
            project_history_30m(selection=asdict(view.scope), start=start, end=end,
                               known_at=view.known_at, display_timezone=tz, rows={})
            return True
        if view.window is not None or not identifier(view.rule_id):
            return False
        if view.kind == 'configuration':
            timestamp(view.as_of)
            return not view.candidates and view.related_scope is None and view.device is None
        return (view.kind == 'why' and (view.binding is not None or view.as_of is None) and view.rule_revision is not None
                and isinstance(view.device, str) and (view.topic == 'whirlpool_start'
                    or re.fullmatch(r'(?:light|fan)\.[a-z0-9_]+', view.device))
                and (view.related_scope is None or (view.device.startswith('light.')
                     and view.related_scope.area_id != view.scope.area_id))
                and len(view.candidates) <= MAX_TIMES
                and all(identifier(c.event_ref) and identifier(c.run_id)
                        and timestamp(c.at) and (c.known_at is None or timestamp(c.known_at))
                        for c in view.candidates))
    except (AttributeError, OverflowError, TypeError, ValueError):
        return False


def _views(source):
    try:
        views = source.catalog()
    except (OSError, ValueError):
        return {}
    if not isinstance(views, tuple) or len(views) > MAX_VIEWS:
        return {}
    views = tuple(view for view in views if isinstance(view, EvidenceView) and identifier(view.id))
    counts = Counter(view.id for view in views)
    bound_source = supports_binding(source)
    return {v.id: v for v in views if counts[v.id] == 1 and (v.binding is not None) == bound_source and _valid_view(v)}


async def catalog(source, archive, zones, *, zone_id=None):
    result = []
    for view in _views(source).values():
        if zone_id is not None and (view.kind != 'why' or view.binding is None or view.scope.zone_id != zone_id):
            continue
        if _scope_matches(view, zones):
            item = dict(view=view.id, revision=view.revision, kind=view.kind, scope=asdict(view.scope),
                        times=list(_times(view)))
            if view.binding is not None:
                if await binding_reason(source, archive, view) or _views(source).get(view.id) != view:
                    continue
                if view.kind == 'why':
                    item['automation_id'] = view.binding.automation.entity_id
                elif view.kind == 'history_30m' and view.window is not None:
                    start, end, display_timezone = view.window
                    item['window'] = dict(start=start, end=end, display_timezone=display_timezone)
            if view.device is not None:
                item['subject'] = view.device.split('.', 1)[0]
            if view.topic is not None:
                item['topic'] = view.topic
            result.append(item)
    return result


def _reply(model, status, answer, *, view=None, candidate=None, rows=(), claims=None, trace=False,
           rule_revision=None, history=None) -> dict[str, Any]:
    result = dict(mode='simulation', status=status, claims=claims or {}, evidence=list(rows),
                  physical_effect='unconfirmed', synapse='trace_confirmed' if trace else 'static')
    if view is not None:
        result.update(view=view.id, revision=view.revision, kind=view.kind, scope=asdict(view.scope))
        if view.as_of is not None:
            result['as_of'] = view.as_of
    if rule_revision is not None:
        result['rule_revision'] = rule_revision
    if candidate is not None:
        result['selected_at'] = candidate.at
    if history is not None:
        result['history'] = history
    return dict(answer=answer, mode='local', model=model, evidence_view=result)


class Claims:
    def __init__(self):
        self.claims = {}
        self.rows = []
        self.lines = []

    def add(self, code, row, text):
        self.claims.setdefault(code, []).append(row.ref)
        self.rows.append(dict(ref=row.ref, kind=row.kind, timestamp=row.at, source=f'fixture:{row.ref}',
                              text=text, scope=asdict(row.scope)))
        self.lines.append(text)


def _bounded_row(row):
    return (isinstance(row, EvidenceRow) and identifier(row.ref) and identifier(row.kind)
            and isinstance(row.data, Mapping) and len(row.data) <= 8
            and all(identifier(key) and (v is None or isinstance(v, str) and len(v) <= 600)
                    for key, v in row.data.items()))


def _eligible_rows(view, rows):
    eligible = []
    for row in rows:
        if not _bounded_row(row):
            continue
        if row.scope != view.scope and not (row.kind == 'manual_input' and row.scope == view.related_scope):
            continue
        try:
            if (_is_visible(row.at, row.known_at, view.known_at)
                    and (view.binding is None or view.as_of is None or row.at <= view.as_of)):
                eligible.append(row)
        except ValueError:
            continue
    return sorted(eligible, key=lambda item: (item.at, item.ref))


def _attested(row, view, candidate):
    data = row.data
    if view.binding is not None and data.get('branch') == 'presence_evaluated':
        # Today's saved binding alone cannot attest yesterday's trace.
        expected = fingerprint({'profile_revision': view.binding.profile_hash,
                                'signal_identity': asdict(view.binding.signal)})
        if data.get('binding_revision') != expected:
            return False
    return (row.kind == 'trace' and row.at >= candidate.at
            and data.get('attestation') == 'fixture_exact'
            and data.get('rule_id') == view.rule_id and data.get('rule_revision') == view.rule_revision
            and data.get('run_id') == candidate.run_id and data.get('trigger_ref') == candidate.event_ref
            and isinstance(data.get('action_path'), str)
            and re.fullmatch(r'action(?:/[a-z0-9_]+){1,16}', data['action_path']))


BRANCHES = {
    ('light', 'shower_protection'):
        'Der gewählte Lauf belegt Duschschutz: Das automatische Ausschalten wurde zurückgestellt.',
    ('fan', 'normal_afterrun'): 'Der gewählte Lauf belegt den regulären Nachlauf.',
    ('fan', 'safety_cutoff'): 'Der gewählte Lauf belegt die Sicherheitsabschaltung.',
}
OFF_REQUEST_BRANCHES = {
    'off_request_too_early': 'Die Regelspur belegt: Der Aus-Antrag war zu früh. Die Regel hat keinen Aus-Auftrag ausgelöst.',
    'off_request_superseded': 'Die Regelspur belegt: Der Aus-Antrag war überholt. Die Regel hat keinen Aus-Auftrag ausgelöst.',
    'manual_priority': 'Die Regelspur belegt: Handvorrang wurde respektiert. Die Regel hat keinen Aus-Auftrag ausgelöst.',
    'automatic_off': 'Die Regelspur belegt: Bei Automatikbesitz hat die Regel einen Aus-Auftrag ausgelöst.',
}
DEVICES = {'light': 'Das Licht', 'fan': 'Der Lüfter'}
TRACE_GAPS = {
    'trace_missing': 'Für den gewählten Lauf fehlt die Regelspur.',
    'incomplete_trace': 'Die Regelspur ist unvollständig oder nicht eindeutig an diesen Lauf gebunden.',
}


def _project_optical(view, frame, counts, claims):
    basis = view.optical_basis
    if basis is None:
        return None
    samples = [row for row in frame if row.kind == 'optical_sample'
               and row.data.get('source_id') == basis.source_id]
    if len(samples) == 1:
        row = samples[0]
        data = row.data
        value = data.get('value')
        age = int((timestamp(view.as_of) - timestamp(row.at)).total_seconds())
        if (counts[row.ref] == 1 and 0 <= age <= basis.max_age_seconds
                and (data.get('quantity'), data.get('unit'), data.get('quality'), data.get('attestation'))
                == ('illuminance', 'lx', 'valid', 'fixture_exact')
                and value is not None and re.fullmatch(r'[0-9]{1,7}(?:\.[0-9]{1,3})?', value)):
            number = float(value) if '.' in value else int(value)
            claims.add('optical_observed', row,
                       f'Optischer Istbeleg (synthetisch): Beleuchtungsstärke {value} lx; '
                       f'Quelle {basis.source_id}, Messzeit {row.at} (UTC), '
                       f'zum Stichtag gültig (Alter {age} s, maximal {basis.max_age_seconds} s). '
                       'Kein Sollwert, kein Schaltauftrag und keine Gerätemeldung.')
            return dict(status='observed', source_id=basis.source_id, quantity='illuminance', unit='lx',
                        value=number, measured_at=row.at, as_of=view.as_of, age_seconds=age,
                        max_age_seconds=basis.max_age_seconds, evidence_ref=row.ref)
    claims.lines.append('Optische Messlücke offen: Kein gültiger synthetischer Istbeleg. '
                        'Sollwert, Schaltauftrag und Gerätemeldung ersetzen keine Messung.')
    return dict(status='open')


def _why(model, view, candidate, rows):
    frame = [row for row in rows if (row.event_ref, row.run_id) == (candidate.event_ref, candidate.run_id)]
    if view.binding is not None and any(
            row.kind == 'gap' and row.at == candidate.at
            and (row.data.get('source'), row.data.get('reason')) == ('recorder', 'outside_coverage')
            for row in frame):
        result = _reply(model, 'selection_required',
                        'Das gewählte Ereignis liegt außerhalb der Recorder-Abdeckung. Bitte neu auswählen.',
                        view=view, candidate=candidate)
        result['evidence_view']['reason'] = 'outside_coverage'
        return result
    claims = Claims()
    domain = view.device.split('.', 1)[0]
    counts = Counter(row.ref for row in frame)
    unique = [row for row in frame if counts[row.ref] == 1]
    off_request = view.topic == 'off_request'
    whirlpool_start = view.topic == 'whirlpool_start'
    trigger_kind = 'state_change' if off_request else 'sensor'
    trigger_values = ('off',) if off_request else ('on',) if whirlpool_start else ('on', 'off')
    trigger = next((row for row in unique if row.kind == trigger_kind
                    and (row.ref, row.at) == (candidate.event_ref, candidate.at)
                    and row.data.get('value') in trigger_values), None)
    if view.binding is not None and trigger is None:
        optical = _project_optical(view, frame, counts, claims)
        result = _reply(model, 'partial', 'Das gewählte Ereignis ist nicht belegt; die Ursache bleibt offen.'
                        + (' Ob der Ablauf ausgeführt wurde, ist nicht belegt.' if whirlpool_start else ''),
                        view=view, candidate=candidate)
        if not whirlpool_start:
            result['evidence_view']['passive_comparison'] = project_passive_comparison(view, candidate, frame, None, None)
        if optical is not None:
            result['answer'] += ' ' + ' '.join([*claims.lines, 'Physische Wirkung ist nicht belegt.'])
            result['evidence_view'].update(optical_observation=optical, claims=claims.claims, evidence=claims.rows)
        return result
    traces = [row for row in frame if _attested(row, view, candidate)] if trigger else []
    if view.binding is not None and any(
            row.kind == 'gap' and row.data.get('source') == 'trace'
            and row.data.get('reason') in TRACE_GAPS for row in frame):
        traces = []  # A contradiction is neither a cause nor a usable passive trace.
    trace = None
    for row in unique:
        value = row.data.get('value')
        if (row.kind == 'manual_input' and row.scope == view.related_scope and row.at <= candidate.at
                and value == 'off_requested' and identifier(row.data.get('control'))):
            claims.add('manual_off_requested', row, 'Handbedienung im getrennten Teilraum: Aus wurde angefordert.')
        elif row is trigger:
            state = 'an' if value == 'on' else 'aus'
            subject = 'Das Zonensignal' if off_request else 'Der Sensor'
            claims.add(f'sensor_{value}', row, f'{subject} meldete zum gewählten Zeitpunkt „{state}“.')
        elif len(traces) == 1 and row is traces[0]:
            branch = row.data.get('branch')
            if off_request:
                text = OFF_REQUEST_BRANCHES.get(branch) if row.data.get('target') == view.device else None
            elif whirlpool_start:
                text = (f'Der Regelzweig sperrte den Start (synthetisch; Pfad {row.data["action_path"]}, '
                        f'Regelrevision {view.rule_revision}).'
                        if branch == 'start_blocked' and row.data.get('target') == view.device else None)
            elif view.binding is not None:
                text = ('Die synthetische Spur belegt den ausgewählten Auswertungszweig der Anwesenheitsregel.'
                        if branch == 'presence_evaluated' else None)
            else:
                text = BRANCHES.get((domain, branch))
            if text:
                trace = row
                claims.add(f'{branch}_branch', row, text)
        elif (domain in DEVICES and row.kind == 'device_report' and row.at >= candidate.at
              and row.data.get('device') == view.device
              and value in ('on', 'off')):
            state = 'an' if value == 'on' else 'aus'
            claims.add(f'{domain}_reports_{value}', row, f'{DEVICES[domain]} meldete „{state}“.')
    if trace is None:
        for row in unique:
            if (row.kind == 'gap' and row.data.get('source') == 'trace'
                    and (text := TRACE_GAPS.get(row.data.get('reason')))):
                claims.add('cause_open', row, text)
        if not claims.claims.get('cause_open'):
            claims.lines.append('Für die Auswahl gibt es keine eindeutig gebundene Regelspur.')
        if off_request:
            claims.lines.append('Ob und in welcher Regelrevision ein Zweig lief, ist nicht belegt.')
        if whirlpool_start:
            claims.lines.append('Ob der Ablauf ausgeführt wurde, ist nicht belegt.')
        claims.lines.append('Warum das Licht an blieb, ist offen.' if view.binding is None and not off_request
                            and domain == 'light' and 'light_reports_on' in claims.claims else 'Die Ursache bleibt offen.')
    optical = _project_optical(view, frame, counts, claims)
    result = _reply(model, 'supported' if trace else 'partial',
                  ' '.join([*claims.lines, 'Physische Wirkung ist nicht belegt.']),
                  view=view, candidate=candidate, rows=claims.rows, claims=claims.claims, trace=trace is not None,
                  rule_revision=view.rule_revision if trace and view.binding is not None else None)
    if view.binding is not None:
        result['evidence_view'].update(run_id=candidate.run_id, event_ref=candidate.event_ref)
        if trace and trace.data.get('branch') == 'presence_evaluated':
            result['evidence_view']['historical_binding'] = {
                'signal': view.binding.signal.entity_id, 'profile_revision': view.binding.profile_hash}
        if not whirlpool_start:
            result['evidence_view']['passive_comparison'] = project_passive_comparison(view, candidate, frame, trigger, trace)
        if optical is not None:
            result['evidence_view']['optical_observation'] = optical
    return result


CONFIG_GAPS = {
    ('recorder', 'unavailable'): ('recorder_unavailable', 'Verlaufsdaten sind nicht verfügbar.'),
    ('trace', 'not_requested'): ('trace_not_requested', 'Für die Soll-Frage wurde keine Regelspur abgefragt.'),
}


def _effective_configuration(row, view):
    data = row.data
    if row.kind != 'configuration' or row.scope != view.scope or data.get('rule_id') != view.rule_id:
        return False
    if not identifier(data.get('rule_revision')) or 'valid_until' not in data:
        return False
    policy = data.get('policy')
    if not isinstance(policy, str) or len(policy) > 600 or not policy.strip():
        return False
    try:
        effective = timestamp(view.as_of)
        end = None if data['valid_until'] is None else timestamp(data['valid_until'])
        return timestamp(row.at) <= effective and (end is None or effective < end)
    except ValueError:
        return False


def _configuration(model, view, rows):
    active = [row for row in rows if _effective_configuration(row, view)]
    counts = Counter(row.ref for row in rows)
    rows = [row for row in rows if counts[row.ref] == 1]
    claims = Claims()
    revision = None
    stale = 'Die ausgewählte Regelrevision ist veraltet oder zum gewählten Zeitpunkt nicht gültig.'
    if len(active) > 1 or (active and counts[active[0].ref] != 1):
        claims.lines.append('Zum gewählten Zeitpunkt sind mehrere gültige Konfigurationen bekannt. Die Soll-Regel ist nicht eindeutig.')
    elif not active:
        claims.lines.append('Zum gewählten Zeitpunkt ist keine gültige Regelrevision belegt.')
    elif view.rule_revision is not None and active[0].data['rule_revision'] != view.rule_revision:
        gap = next((row for row in rows if row.kind == 'gap'
                    and (row.data.get('source'), row.data.get('reason')) == ('configuration', 'stale_rule')), None)
        if gap is None:
            claims.lines.append(stale)
        else:
            claims.add('selected_rule_stale', gap, stale)
    else:
        revision = active[0].data['rule_revision']
        claims.add('configured_policy', active[0], active[0].data['policy'].strip())
    for row in rows:
        if row.kind == 'gap' and (gap_info := CONFIG_GAPS.get((row.data.get('source'), row.data.get('reason')))):
            claims.add(gap_info[0], row, gap_info[1])
    claims.lines.append('Das ist keine Aussage über eine Ausführung oder physische Wirkung.')
    return _reply(model, 'supported' if revision else 'partial', ' '.join(claims.lines),
                  view=view, rows=claims.rows, claims=claims.claims, rule_revision=revision)


def _history_frame(view, rows, selected):
    rows = [r for r in rows if isinstance(r, EvidenceRow) and r.scope == view.scope]
    if not all(_bounded_row(r) for r in rows):
        raise ValueError('Invalid history frame')
    frame = {r.ref: {**r.data, 'kind': r.kind, 'at': r.at,
                    'known_at': r.at if r.known_at is None else r.known_at, 'scope': selected} for r in rows}
    if len(frame) != len(rows):
        raise ValueError('Duplicate history reference')
    return frame


def _timeline_matches(views, history, ref, at):
    """Catalog metadata only: no read or trace resolution while rendering history."""
    if (history.kind != 'history_30m' or history.binding is None
            or not history.window[0] <= at < history.window[1]):
        return []
    return [(view, candidate) for view in views
            if view.kind == 'why' and view.scope == history.scope and view.binding == history.binding
            for candidate in _visible_candidates(view)
            if (candidate.event_ref, candidate.at) == (ref, at)]


def _timeline_links(views, history, changes):
    links = {}
    for row in changes:
        matches = _timeline_matches(views, history, row['id'], row['at'])
        if not matches:
            continue
        view, candidate = matches[0]
        if len(matches) != 1 or _times(view).get(candidate.at) != candidate:
            links[row['id']] = {'status': 'ambiguous'}
        else:
            links[row['id']] = dict(status='selectable', selection=dict(
                view=view.id, revision=view.revision, selected_at=candidate.at,
                timeline_event=dict(ref=candidate.event_ref, run_id=candidate.run_id,
                                    history_view=history.id, history_revision=history.revision)))
    return links


def _history(model, view, rows, views=()):
    start, end, tz = view.window
    selected = asdict(view.scope)
    try:
        frame = _history_frame(view, rows, selected)
        result = project_history_30m(selection=selected, start=start, end=end, known_at=view.known_at,
                                     rows=frame, display_timezone=tz)
    except ValueError:
        return _reply(model, 'unavailable', 'Der synthetische Verlauf ist nicht eindeutig verfügbar.', view=view)
    window = result['window']
    lines = [f"Teilraum {view.scope.area_id}: {window['start_local']} bis {window['end_local']} (Ende exklusiv)."]
    evidence = []

    def add(row, text):
        lines.append(text)
        if row and 'id' in row:
            evidence.append(dict(ref=row['id'], kind=row['kind'], timestamp=row['at'],
                                 source=f"fixture:{row['id']}", text=text, scope=selected))

    values = {'on': 'an', 'off': 'aus', 'unknown': 'unbekannt', 'unavailable': 'nicht verfügbar'}
    state = result['start_state']
    if state:
        add(state, f"Startmeldung vor dem Fenster ({state['at_local']}): {values[state['value']]}.")
    else:
        add(result['gaps']['start_state'], 'Der Startzustand ist unbekannt.')
    for row in result['changes']:
        add(row, f"Änderung um {row['at_local']}: Das Signal meldete „{values[row['value']]}“.")
    coverage = result['coverage']
    if coverage:
        add(coverage, f"Synthetisch belegte Abdeckung: {coverage['start_local']} bis {coverage['end_local']}.")
    if 'coverage' in result['gaps']:
        add(result['gaps']['coverage'], 'Die Abdeckung ist lückenhaft.' if coverage else 'Die Abdeckung ist unbekannt.')
    lines.append('Keine Aussage über einen Regellauf oder eine physische Wirkung.')
    reply = _reply(model, result['status'], ' '.join(lines), view=view, rows=evidence, history=result)
    if view.binding is not None and (links := _timeline_links(views, view, result['changes'])):
        reply['evidence_view']['run_links'] = links  # Selector metadata; not Recorder evidence.
    return reply


def _motion_day(model, view, rows):
    selected = asdict(view.scope)
    tz = view.window[2]
    try:
        result = motion_day.project(selection=selected, evaluated_at=view.known_at, display_timezone=tz,
                                    rows=_history_frame(view, rows, selected))
    except (ValueError, OverflowError):
        return _reply(model, 'unavailable', 'Der synthetische Tagesverlauf ist nicht eindeutig verfügbar.', view=view)
    day = '.'.join(reversed(result['day'].split('-')))
    lines = [f"Teilraum {view.scope.area_id} · {day} ({tz})."]
    evidence = []

    def add(row, text):
        lines.append(text)
        if row is not None:
            evidence.append(dict(ref=row['id'], kind=row['kind'], timestamp=row['at'],
                                 source=f"fixture:{row['id']}", text=text, scope=selected))

    cover, last = result['coverage'], result['latest']
    complete = cover is not None and cover['status'] == 'full'
    if cover is None:
        add(None, 'Die Abdeckung ist unbekannt. Keine belastbare Zeitangabe möglich.')
    else:
        label = 'Ganzer Kalendertag abgedeckt' if complete else 'Nur teilweise abgedeckt'
        add(cover, f"{label}: {cover['start_local']} bis {cover['end_local']} (Ende exklusiv).")
        if last is None:
            add(None, 'Im belegten Zeitraum ist keine Aktivierung dokumentiert.')
        else:
            add(last, f"Letzte belegte Bewegungsmeldung im abgedeckten Zeitraum: {last['at_local'][11:]}.")
    lines.append('Das ist eine Sensormeldung, kein Nachweis einer Person oder tatsächlicher Anwesenheit.')
    reply = _reply(model, 'supported' if complete else 'partial', ' '.join(lines), view=view, rows=evidence)
    reply['evidence_view']['motion_day'] = result
    return reply


def source_available(source):
    return source is not None and (not callable(getattr(source, 'available', None)) or source.available())


async def answer(source, archive, selection, model, *, inspector=None):
    unavailable = _reply(model, 'unavailable', SOURCE_UNAVAILABLE)
    if not source_available(source):
        return unavailable
    view = _views(source).get(selection['view'])
    stale = _reply(model, 'stale_context', 'Der Belegkontext ist nicht mehr gültig. Bitte neu auswählen.')
    if view is None or view.revision != selection['revision']:
        return stale
    if inspector is not None and (view.kind != 'why' or view.binding is None or inspector != (
            view.scope.zone_id, view.binding.automation.entity_id)):
        return stale

    async def check_context():
        if view.binding is None:
            reason = None if _scope_matches(view, await archive.brain_catalog()) else 'stale_context'
        else:
            reason = await binding_reason(source, archive, view)
        if not source_available(source):
            return unavailable
        if _views(source).get(view.id) != view or reason == 'stale_context':
            return stale
        if reason:
            denial = _reply(model, 'binding_open', 'Die gespeicherte Bindung ist nicht eindeutig belegt. Bitte Kontext prüfen.')
            denial['evidence_view']['reason'] = reason
            return denial
        return None

    if unbound := await check_context():
        return unbound
    candidate = None
    if view.kind == 'why':
        candidate = _times(view).get(selection.get('selected_at'))
        if candidate is None:
            return _reply(model, 'selection_required', 'Bitte zuerst eine eindeutige Laufzeit wählen.', view=view)
    elif 'selected_at' in selection:
        raise InvalidEvidenceSelection('Dieses Belegfenster braucht keine Laufzeit.')

    event = selection.get('timeline_event')

    def timeline_history(views):
        if candidate is None:
            return None
        history = views.get(event['history_view'])
        if (history is not None and history.revision == event['history_revision']
                and (candidate.event_ref, candidate.run_id) == (event['ref'], event['run_id'])
                and _timeline_matches(views.values(), history, event['ref'], candidate.at) == [(view, candidate)]):
            return history
        return None

    timeline = event_value = None
    if event is not None:
        if (timeline := timeline_history(_views(source))) is None:
            return stale
        try:
            async with asyncio.timeout(READ_TIMEOUT):
                history_rows = await source.read(timeline, None)
        except (OSError, TimeoutError, ValueError):
            return unavailable
        if unbound := await check_context():
            return unbound
        views = _views(source)
        if timeline_history(views) != timeline:
            return stale
        if not isinstance(history_rows, tuple) or len(history_rows) > MAX_ROWS:
            return unavailable
        proof = _history(model, timeline, history_rows, views.values())['evidence_view']
        link = proof.get('run_links', {}).get(event['ref'], {})
        if link.get('selection') != selection:
            return stale
        event_value = next(row['value'] for row in proof['history']['changes'] if row['id'] == event['ref'])

    try:
        async with asyncio.timeout(READ_TIMEOUT):
            rows = await source.read(view, candidate)
    except (OSError, TimeoutError, ValueError):
        rows = None
    if unbound := await check_context():
        return unbound
    views = _views(source) if event is not None or (view.kind == 'history_30m' and view.binding is not None) else {}
    if event is not None and timeline_history(views) != timeline:
        return stale
    if view.kind == 'history_30m' and view.binding is not None and views.get(view.id) != view:
        return stale
    if not isinstance(rows, tuple) or len(rows) > MAX_ROWS:
        return _reply(model, 'unavailable', SOURCE_UNAVAILABLE, view=view)
    if candidate is not None:
        result = _why(model, view, candidate, _eligible_rows(view, rows))
        if event is not None and event['ref'] not in result['evidence_view']['claims'].get(f'sensor_{event_value}', []):
            return stale
        return result
    if view.kind == 'history_30m':
        return _history(model, view, rows, views.values())
    if view.kind == 'motion_day':
        return _motion_day(model, view, rows)
    return _configuration(model, view, _eligible_rows(view, rows))


async def latest_zone_event(source, archive, zone_id, revision):
    """Resolve one bound event via the same read path as Styx and the Inspector."""
    views = _views(source)
    choices = [(view, candidate) for view in views.values()
               if view.kind == 'why' and view.binding is not None
               and view.device and (view.device.startswith('light.') or view.topic is None)
               and (view.scope.zone_id, view.scope.zone_revision) == (zone_id, revision)
               for candidate in _visible_candidates(view)]
    if not choices or not source_available(source):
        return None
    newest = max(timestamp(candidate.at) for _, candidate in choices)
    matches = [(view, candidate) for view, candidate in choices if timestamp(candidate.at) == newest]
    if len(matches) != 1:
        return None
    view, candidate = matches[0]
    assert view.binding is not None
    automation = view.binding.automation.entity_id
    receipt = await answer(source, archive, dict(view=view.id, revision=view.revision, selected_at=candidate.at),
                           None, inspector=(zone_id, automation))
    result = receipt['evidence_view']
    trigger = next((row for row in result['evidence']
                    if row['ref'] == candidate.event_ref and row['kind'] in ('sensor', 'state_change')), None)
    if trigger is None or _views(source) != views:
        return None
    return dict(at=candidate.at, ref=trigger['ref'], source=trigger['source'], text=trigger['text'],
                automation=automation, trace_confirmed=result['synapse'] == 'trace_confirmed',
                evidence=[row for row in result['evidence'] if row['kind'] in ('sensor', 'state_change', 'trace', 'gap')])


async def passive_day(source, archive, zone_id, revision):
    """One bounded UTC day of catalogued synthetic runs, not a Recorder scan."""
    unavailable = {'status': 'unavailable'}
    if not supports_binding(source):
        return unavailable

    def scoped_views():
        return {key: v for key, v in _views(source).items() if v.kind == 'why' and v.passive_window is not None
                and (v.scope.zone_id, v.scope.zone_revision) == (zone_id, revision)}

    catalogued = scoped_views()
    cases = []
    for view in catalogued.values():
        if await binding_reason(source, archive, view):
            return unavailable
        cutoff = view.as_of
        if cutoff is not None:
            cases.extend((view, c) for c in view.candidates if _is_visible(c.at, c.known_at, view.known_at)
                         and c.at <= cutoff)
    if not cases:
        return unavailable
    day = max(timestamp(c.at).date() for _, c in cases)
    selected = sorted(((v, c) for v, c in cases if timestamp(c.at).date() == day),
                      key=lambda pair: (pair[1].at, pair[0].id, pair[1].run_id))
    identities = {(v.scope.area_id, c.run_id) for v, c in selected}
    if len(selected) > 8 or len(identities) != len(selected):
        return {'status': 'unbounded'}  # Do not select a convenient subset or count duplicates.
    findings = []
    interrupted = False
    try:
        async with asyncio.timeout(READ_TIMEOUT):
            for view, candidate in selected:
                selection = dict(view=view.id, revision=view.revision, selected_at=candidate.at)
                receipt = await answer(source, archive, selection, None,
                    inspector=(zone_id, view.binding.automation.entity_id))
                result = receipt['evidence_view']
                if result['status'] in ('stale_context', 'binding_open'):
                    return unavailable
                if result['status'] == 'unavailable':
                    interrupted = True
                    break
                verdict = result.get('passive_comparison') or {'status': 'not_checked', 'reason': 'basis_missing'}
                finding: dict[str, Any] = dict(selected_at=candidate.at, **verdict)
                if verdict['status'] == 'deviation' and view.binding is not None:
                    finding['draft_pin'] = fingerprint({'view': view.id, 'revision': view.revision,
                        'scope': asdict(view.scope), 'binding': asdict(view.binding),
                        'run_id': candidate.run_id, 'finding': finding})
                if verdict['status'] == 'not_checked':
                    finding['available_refs'] = [row['ref'] for row in result['evidence']
                                                 if row['kind'] in ('sensor', 'trace', 'gap')]
                findings.append(finding)
    except TimeoutError:
        interrupted = True
    for view in catalogued.values():
        if await binding_reason(source, archive, view):
            return unavailable
    if scoped_views() != catalogued:
        return unavailable
    if interrupted:
        # An unreadable frame is a source failure, not a successfully observed
        # run with a missing report. Do not publish the fast subset or its count.
        return {'status': 'source_interrupted'}
    # Use only independently verified cases from this same bounded read. A
    # shared view is stricter than a matching entity name: it pins the scope,
    # signal, rule revision, target and relative observation window.
    samples = list(zip(selected, findings, strict=True))
    for ((view, run), finding) in samples:
        if finding['status'] != 'deviation':
            continue
        refs = set(finding['source_refs'].values())
        finding['counterexample'] = {'status': 'not_observed'}
        for (other_view, other_run), other in reversed(samples):
            if (other_view != view or other_run.run_id == run.run_id or other['status'] != 'matched'
                    or other['expected'] != finding['expected']
                    or not refs.isdisjoint(other['source_refs'].values())):
                continue
            finding['counterexample'] = {'status': 'matched', 'selected_at': other['selected_at'],
                                         'reported_at': other['reported_at'], 'source_refs': other['source_refs']}
            break
    counts = Counter(f['status'] for f in findings)
    return {'status': 'sampled', 'day_utc': day.isoformat(), 'cases': findings,
            'coverage': {'catalogued': len(findings), 'assessable': counts['matched'] + counts['deviation'],
                         'deviations': counts['deviation']}}
