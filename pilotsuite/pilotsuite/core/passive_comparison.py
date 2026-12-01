"""Compare one attested synthetic expectation to a device report; never actuate."""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import timedelta
from typing import TYPE_CHECKING, Literal, TypedDict

from .brain_replay import timestamp

if TYPE_CHECKING:
    from .scoped_chat_evidence import Candidate, EvidenceRow, EvidenceView


@dataclass(frozen=True)
class PassiveWindow:
    """Seconds relative to the selected trigger; ages relative to effective as_of."""

    opens_after_seconds: int
    closes_after_seconds: int
    max_trace_age_seconds: int
    max_report_age_seconds: int

    def valid(self) -> bool:
        values = (self.opens_after_seconds, self.closes_after_seconds,
                  self.max_trace_age_seconds, self.max_report_age_seconds)
        return (all(type(n) is int and 0 <= n <= 3600 for n in values)
                and self.opens_after_seconds < self.closes_after_seconds
                and min(self.max_trace_age_seconds, self.max_report_age_seconds) > 0)

    def bounds(self, selected_at):
        start = timestamp(selected_at)
        return (start + timedelta(seconds=self.opens_after_seconds),
                start + timedelta(seconds=self.closes_after_seconds))


class NotChecked(TypedDict):
    status: Literal['not_checked']
    reason: str


class Compared(TypedDict):
    status: Literal['matched', 'deviation']
    as_of: str
    known_at: str
    window: dict[str, str]
    target: str
    rule_revision: str
    expected: str
    reported: str
    reported_at: str
    source_refs: dict[str, str]
    source_age_seconds: dict[str, int]


def not_checked(reason: str) -> NotChecked:
    return {'status': 'not_checked', 'reason': reason}


def explain(comparison: NotChecked | Compared | None) -> str:
    """Explain an existing finding when Styx is explicitly asked for this run."""
    if comparison is None:
        return ''
    if comparison['status'] == 'deviation':
        want = 'an' if comparison['expected'] == 'on' else 'aus'
        got = 'an' if comparison['reported'] == 'on' else 'aus'
        return f'Abweichung belegt: Soll „{want}“, Meldung „{got}“. Das belegt keine physische Wirkung.'
    if comparison['status'] == 'not_checked':
        reason = {
            'basis_missing': 'Die Vergleichsbasis fehlt.',
            'window_pending': 'Das Prüffenster ist zum Stichtag noch offen.',
            'manual_priority': 'Handvorrang verhindert den Vergleich.',
            'trigger_open': 'Das auslösende Ereignis ist nicht belegt.',
            'trace_open': 'Die zugehörige Regelspur fehlt oder ist nicht eindeutig.',
            'trace_stale': 'Die Regelspur liegt außerhalb des zulässigen Zeitbezugs.',
            'expectation_open': 'Ein eindeutig attestierter Sollwert fehlt.',
            'report_open': 'Es liegt keine eindeutige, zulässig gebundene Meldung vor.',
            'report_stale': 'Die Meldung liegt außerhalb des zulässigen Zeitbezugs.',
        }.get(comparison['reason'], 'Die Belege reichen für den Vergleich nicht aus.')
        return f'Quelle nicht prüfbar: {reason} Eine Abweichung ist damit nicht belegt.'
    return ''


def project(view: EvidenceView, candidate: Candidate, frame: list[EvidenceRow],
            trigger: EvidenceRow | None, trace: EvidenceRow | None) -> NotChecked | Compared:
    """Consume one scope-, run- and time-filtered frame, after context revalidation.

    `trace` is the existing attested branch, not authority for an expected value.
    Only a separate fixture attestation tied to that trace and target can supply it.
    """
    window = view.passive_window
    if view.as_of is None or window is None or view.device is None or view.rule_revision is None:
        return not_checked('basis_missing')
    as_of = timestamp(view.as_of)
    opens, closes = window.bounds(candidate.at)
    if as_of < closes:
        return not_checked('window_pending')
    if any(row.kind == 'manual_override' and row.data.get('target') == view.device
           for row in frame):
        # A same-target hold or indeterminate hand state is never a device deviation.
        return not_checked('manual_priority')
    if trigger is None:
        return not_checked('trigger_open')
    if trace is None or sum(row.kind == 'trace' for row in frame) != 1:
        return not_checked('trace_open')
    trace_at = timestamp(trace.at)
    trace_age = int((as_of - trace_at).total_seconds())
    if trace_at > closes or trace_age > window.max_trace_age_seconds:
        return not_checked('trace_stale')

    refs = Counter(row.ref for row in frame)
    expectations = [row for row in frame if row.kind == 'expected_device_report']
    if len(expectations) != 1:
        return not_checked('expectation_open')
    expected = expectations[0]
    want = expected.data.get('value')
    if (refs[expected.ref] != 1 or expected.data.get('attestation') != 'fixture_exact'
            or expected.data.get('target') != view.device or expected.data.get('trace_ref') != trace.ref
            or expected.data.get('rule_revision') != view.rule_revision
            or want not in ('on', 'off') or expected.at > trace.at):
        return not_checked('expectation_open')
    reports = [row for row in frame if row.kind == 'device_report' and row.data.get('device') == view.device]
    if len(reports) != 1:
        return not_checked('report_open')
    reported = reports[0]
    got = reported.data.get('value')
    if refs[reported.ref] != 1 or got not in ('on', 'off'):
        return not_checked('report_open')
    reported_at = timestamp(reported.at)
    report_age = int((as_of - reported_at).total_seconds())
    if reported_at < max(opens, trace_at) or reported_at > closes or report_age > window.max_report_age_seconds:
        return not_checked('report_stale')

    return {'status': 'matched' if want == got else 'deviation', 'as_of': view.as_of, 'known_at': view.known_at,
            'window': {'opens_at': opens.isoformat().replace('+00:00', 'Z'),
                       'closes_at': closes.isoformat().replace('+00:00', 'Z')},
            'target': view.device, 'rule_revision': view.rule_revision, 'expected': want, 'reported': got,
            'reported_at': reported.at,
            'source_refs': {'trigger': trigger.ref, 'trace': trace.ref,
                            'expectation': expected.ref, 'report': reported.ref},
            'source_age_seconds': {'trace': trace_age, 'report': report_age}}
