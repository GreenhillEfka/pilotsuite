"""Bounded incident receipts in, immutable typed evidence and gaps out. No connectors."""
from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from hashlib import sha256
import json
import re


class Kind(Enum):
    SENSOR_WET = 'sensor_wet'
    PROTECTION_REQUESTED = 'protection_requested'
    DEVICE_OFF = 'device_off'
    INTERNAL_NOTICE = 'internal_notice'
    PUSH_NOT_CALLED = 'push_not_called'
    PUSH_CALLED = 'push_called'
    ACK_WAIT = 'ack_wait'
    HA_LATCH_CLEARED = 'ha_latch_cleared'
    VENDOR_UNOBSERVABLE = 'vendor_unobservable'
    SIGNAL_REPORTED = 'signal_reported'
    MEDIA_ASSIGNMENT = 'media_assignment'
    MEDIA_BRANCH = 'media_branch'
    MEDIA_CALL = 'media_call'
    MEDIA_REPORT = 'media_report'
    MEDIA_REPORT_REJECTED = 'media_report_rejected'
    PROTECTION_CALL = 'protection_call'
    DISPATCH_LOGGED = 'dispatch_logged'
    ACK_RECORDED = 'ack_recorded'


# Vocabulary, not case answers. Every entry restricts the permitted source type.
VOCABULARY = {
    Kind.SENSOR_WET: ('sensor', 'Der Sensor hat Feuchtigkeit gemeldet.'),
    Kind.PROTECTION_REQUESTED: ('run', 'Die native Regel hat eine Schutzabschaltung angefordert. Das belegt noch keine Wirkung.'),
    Kind.DEVICE_OFF: ('device', 'Die Geräterückmeldung meldet „Aus“. Die Ursache ist aus dieser Rückmeldung allein nicht ableitbar.'),
    Kind.INTERNAL_NOTICE: ('notice', 'In Home Assistant wurde ein interner Hinweis angelegt. Das ist kein Handy-Push.'),
    Kind.PUSH_NOT_CALLED: ('complete_branch', 'Im vollständig erfassten Hinweiszweig wurde der vorgesehene Push nicht aufgerufen. Das sagt nichts über andere Kanäle.'),
    Kind.PUSH_CALLED: ('run', 'In diesem Hinweiszweig wurde der Push-Dienst aufgerufen.'),
    Kind.ACK_WAIT: ('run', 'Die Quittierung wurde abgelehnt: Die konfigurierte Wartebedingung war noch nicht erfüllt.'),
    Kind.HA_LATCH_CLEARED: ('latch', 'Die HA-Sperre war nach der Quittierung laut Rücklesung aufgehoben. Das belegt weder eine Wiederinbetriebnahme noch eine Herstellerquittierung.'),
    Kind.VENDOR_UNOBSERVABLE: ('capability', 'Der Alarmstatus beim Hersteller war über die erfasste Anbindung nicht beobachtbar.'),
    Kind.SIGNAL_REPORTED: ('sensor', 'Der Sensor hat eine Zustandsänderung gemeldet.'),
    Kind.PROTECTION_CALL: ('command_log', 'Abschaltbefehl aufgerufen. Ob das Gerät reagiert hat, geht daraus nicht hervor.'),
    Kind.DISPATCH_LOGGED: ('dispatch_log', 'Versand ausdrücklich protokolliert. Das Protokoll bestätigt keinen Handyempfang.'),
    Kind.ACK_RECORDED: ('ack_log', 'Quittierung protokolliert. Das belegt keine Freigabe und keine Herstellerquittierung.'),
}
BRANCH_SOURCES = frozenset({'run', 'complete_branch'})
RULE_SOURCES = BRANCH_SOURCES | {'command_log'}


def opaque(value):
    return isinstance(value, str) and re.fullmatch(r'[a-f0-9]{32}', value) is not None


def utc(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ', value, re.ASCII):
        raise ValueError('Expected UTC seconds')
    return datetime.fromisoformat(value)


def fields(value, keys):
    if not isinstance(value, dict) or value.keys() != set(keys.split()):
        raise ValueError('Unexpected manifest fields')


def label(value):
    if not isinstance(value, str) or not 1 <= len(value) <= 100 or not value.isprintable():
        raise ValueError('Invalid display label')
    return value


def check_ids(*values):
    if not all(map(opaque, values)):
        raise ValueError('Expected opaque IDs')


def sequence(value, limit):
    if not isinstance(value, list) or not 1 <= len(value) <= limit:
        raise ValueError('Manifest exceeds row bounds')
    return value


def unique_object(items):
    result = dict(items)
    if len(items) != len(result):
        raise ValueError('Duplicate manifest key')
    return result


@dataclass(frozen=True, slots=True)
class Scope:
    customer: str
    instance: str


@dataclass(frozen=True, slots=True)
class Source:
    id: str
    kind: str
    label: str
    revision: str
    rule_revision: str | None


@dataclass(frozen=True, slots=True)
class BranchAttestation:
    incident: str
    event: str
    run: str
    branch: str
    expected_step: str
    expected_call: str
    start: str
    end: str
    coverage: str
    outcome: str

    @classmethod
    def load(cls, row):
        fields(row, 'incident event run branch expected_step expected_call start end coverage outcome')
        check_ids(row['incident'], row['event'], row['run'], row['branch'], row['expected_step'])
        if row['expected_call'] != 'notify.push' or not utc(row['start']) < utc(row['end']):
            raise ValueError('Invalid branch attestation call or coverage interval')
        return cls(**row)


@dataclass(frozen=True, slots=True)
class Event:
    id: str
    at: str
    kind: Kind
    source: Source
    cause: str | None
    branch_attestation: BranchAttestation | None
    details: tuple[tuple[str, str], ...] = ()


@dataclass(frozen=True, slots=True)
class Incident:
    id: str
    scope: Scope
    label: str
    start: str
    end: str
    events: tuple[Event, ...]


@dataclass(frozen=True, slots=True)
class Window:
    id: str
    label: str
    start: str
    end: str
    incident: Incident


@dataclass(frozen=True, slots=True)
class Gap:
    kind: str
    text: str
    event: str | None = None


@dataclass(frozen=True, slots=True)
class Snapshot:
    digest: str
    windows: tuple[Window, ...]

    @classmethod
    def load(cls, data: bytes, expected_digest: str):
        if len(data) > 32_768 or sha256(data).hexdigest() != expected_digest:
            raise ValueError('Snapshot bytes do not match the pinned manifest')
        raw = json.loads(data, object_pairs_hook=unique_object)
        fields(raw, 'schema sources incidents')
        if raw['schema'] != 'pilotsuite-synthetic-incidents-v2':
            raise ValueError('Unknown manifest schema')
        ids, sources, attestations = set(), {}, {}

        def new_id(value):
            check_ids(value)
            if value in ids:
                raise ValueError('Reused record ID')
            ids.add(value)
            return value

        for row in sequence(raw['sources'], 32):
            has_attestation = isinstance(row, dict) and 'branch_attestation' in row
            fields(row, 'id kind label revision rule_revision' + (' branch_attestation' if has_attestation else ''))
            sid = new_id(row['id'])
            kind = row['kind']
            if not isinstance(kind, str) or kind not in {item[0] for item in VOCABULARY.values()}:
                raise ValueError('Unknown source kind')
            check_ids(row['revision'])
            if kind in RULE_SOURCES:
                check_ids(row['rule_revision'])
            elif row['rule_revision'] is not None:
                raise ValueError('Only trace sources attest a rule revision')
            if has_attestation:
                if kind not in BRANCH_SOURCES:
                    raise ValueError('Unexpected branch attestation for this source')
                attestations[sid] = BranchAttestation.load(row['branch_attestation'])
            elif kind == 'complete_branch':
                raise ValueError('Missing branch attestation')
            sources[sid] = Source(sid, kind, label(row['label']), row['revision'], row['rule_revision'])

        windows = []
        source_owners = {}
        observed_steps = set()
        used_attestations = set()
        for row in sequence(raw['incidents'], 8):
            fields(row, 'id customer instance label start end windows events')
            incident_id = new_id(row['id'])
            check_ids(row['customer'], row['instance'])
            scope = Scope(row['customer'], row['instance'])
            start, end = row['start'], row['end']
            if not utc(start) < utc(end):
                raise ValueError('Invalid incident interval')
            events = []
            for fact in sequence(row['events'], 48):
                fields(fact, 'id at kind source cause')
                eid = new_id(fact['id'])
                at = fact['at']
                if not utc(start) <= utc(at) < utc(end):
                    raise ValueError('Event outside capture')
                kind = Kind(fact['kind'])
                check_ids(fact['source'])
                source = sources.get(fact['source'])
                if kind not in VOCABULARY or source is None or source.kind != VOCABULARY[kind][0]:
                    raise ValueError('Source cannot attest this event type')
                if source_owners.setdefault(source.id, scope) != scope:
                    raise ValueError('Source crosses tenant or instance')
                proof = attestations.get(source.id)
                if kind in (Kind.PUSH_NOT_CALLED, Kind.PUSH_CALLED):
                    expected = (('complete', 'not_called') if kind == Kind.PUSH_NOT_CALLED
                                else ('call_observed', 'called'))
                    if (proof is None or (proof.coverage, proof.outcome) != expected
                            or (proof.incident, proof.event) != (incident_id, eid)
                            or not start <= proof.start <= at < proof.end <= end):
                        raise ValueError('Missing or inconsistent branch attestation for push event')
                    step = scope, proof.run, proof.branch, proof.expected_step
                    if step in observed_steps:
                        raise ValueError('Duplicate or conflicting attestation for push step')
                    observed_steps.add(step)
                    used_attestations.add(source.id)
                elif proof is not None:
                    raise ValueError('Unexpected branch attestation for this event')
                cause = fact['cause']
                if cause is not None:
                    check_ids(cause)
                    # A run attests its own trigger, never the cause of a device report.
                    if kind != Kind.PROTECTION_REQUESTED or not any(
                            item.id == cause and item.at < at and item.kind in {Kind.SENSOR_WET, Kind.SIGNAL_REPORTED}
                            for item in events):
                        raise ValueError('Unattested causal edge')
                events.append(Event(eid, at, kind, source, cause, proof))
            incident = Incident(incident_id, scope, label(row['label']), start, end,
                                tuple(sorted(events, key=lambda item: (item.at, item.id))))
            for item in sequence(row['windows'], 4):
                fields(item, 'id label start end')
                if not utc(start) <= utc(item['start']) < utc(item['end']) <= utc(end):
                    raise ValueError('Window outside capture')
                windows.append(Window(new_id(item['id']), label(item['label']), item['start'], item['end'], incident))
        if used_attestations != attestations.keys():
            raise ValueError('Unbound branch attestation')
        return cls(expected_digest, tuple(windows))


@dataclass(frozen=True, slots=True)
class Grant:
    role: str
    scope: Scope
    start: str
    end: str

    def __post_init__(self):
        check_ids(self.scope.customer, self.scope.instance)
        if self.role not in {'operator', 'observer'} or not utc(self.start) < utc(self.end):
            raise ValueError('Invalid synthetic grant')

    def permits(self, window):
        return (self.role == 'operator' and self.scope == window.incident.scope
                and self.start <= window.start < window.end <= self.end)


def visible_events(window):
    # A clipped proof is not a publishable event. Use the same projection for
    # the explanation and the canonical receipt, not just the event timestamp.
    return tuple(item for item in window.incident.events
                 if window.start <= item.at < window.end
                 and (item.branch_attestation is None or
                      window.start <= item.branch_attestation.start < item.branch_attestation.end <= window.end))


def diagnose(events):
    """Only links with both ends inside the projection may become claims."""
    shown = {event.id for event in events}
    edges = tuple((event.cause, event.id) for event in events if event.cause in shown)
    gaps = []
    if not edges:
        gaps.append(Gap('cause_unknown', 'In diesem Fenster ist keine Ursache durch eine passende Laufspur belegt. Zeitliche Nähe allein reicht nicht.'))
    if not any(event.kind in {Kind.PUSH_CALLED, Kind.PUSH_NOT_CALLED} for event in events):
        gaps.append(Gap('push_unknown', 'Ob ein Push-Dienst aufgerufen wurde, ist hier nicht belegt. Eine fehlende Spur ist kein Nachweis, dass nichts gesendet wurde.'))
    gaps.extend(Gap('push_delivery_unknown', 'Die Zustellung am Handy ist nicht belegt.', event.id)
                for event in events if event.kind == Kind.PUSH_CALLED)
    return edges, tuple(gaps)
