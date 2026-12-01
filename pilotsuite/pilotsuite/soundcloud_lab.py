"""Local SoundCloud scenario: static assignment + separately pinned synthetic observations."""
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path

from pilotsuite.core.incident_evidence import (
    Event, Grant, Incident, Kind, Scope, Snapshot, Source, Window,
    check_ids, fields, sequence, unique_object, utc,
)

PIN = 'ef2b3f0e5fdfc3db79d59f7eeb9b1e54d5a887077b47145816d6a6e1345e8ab1'
EMPTY_WINDOW_PIN = '1996f6b7f14657519b05619adacdb05ba9fc02f7f954af75eeee49afe50b249d'
REVIEW_RECEIPT = 'c9f33c02f914539361c5677489fe7679d1f95acbd2b7e2bd98a94ea7911d5671'
# Alias for this lab customer and the reviewed synthetic-ha instance only.
SCOPE = Scope('77dfc1367ebb46a0a60ea257b6938036', 'c27f1659b2254da4ac798eb3f713d452')
LIMIT = 12288
MEDIA_TEXT = {
    Kind.MEDIA_ASSIGNMENT: ('Soll-Zuordnung', 'Statisch belegt: Die gebundene Regel führt über ein Skript zum vorgesehenen Player-Ziel. Das ist keine Laufspur.'),
    Kind.MEDIA_BRANCH: ('Beobachteter Zweig', 'Die synthetische Laufspur zeigt den Zweig „Player pausieren“ zur passenden Regelrevision.'),
    Kind.MEDIA_CALL: ('Dienstaufruf', 'Der synthetische Dienstaufruf media_player.media_pause ist in diesem Zweig protokolliert. Das belegt noch keine Player-Wirkung.'),
    Kind.MEDIA_REPORT: ('Player-Rückmeldung', 'Der synthetische Player meldete „pausiert“. Der Bericht ist kein Nachweis für hörbaren Ton oder für die Wirkung des Aufrufs.'),
    Kind.MEDIA_REPORT_REJECTED: ('Player-Rückmeldung', 'Der synthetische Player meldete, dass er die Pause abgelehnt hat. Der Bericht belegt weder einen Grund noch einen hörbaren Effekt.'),
}
REPORT_STATES = {
    Kind.MEDIA_REPORT: ('paused', 'pausiert'),
    Kind.MEDIA_REPORT_REJECTED: ('pause_rejected', 'Pause abgelehnt'),
}
OUTCOME_LABELS = {
    Kind.MEDIA_CALL: ('Umschaltung nicht bestätigt – keine Player-Rückmeldung', 'Keine Player-Rückmeldung'),
    Kind.MEDIA_REPORT: ('Erwartete Umschaltung · Player meldet „pausiert“', 'Erwartete Umschaltung'),
    Kind.MEDIA_REPORT_REJECTED: ('Fehlgeschlagene Umschaltung · Player meldet Ablehnung', 'Player meldet Ablehnung'),
}


def _source_matches(path, digest):
    try:
        with path.open('rb') as source:
            return sha256(source.read(LIMIT + 1)).hexdigest() == digest
    except OSError:
        return False


@dataclass(frozen=True, slots=True)
class SoundCloudLab:
    snapshot: Snapshot
    captured_at: str
    fixture_source: Path

    def status(self):
        """No fallback to a different run, clock, or provider. This is a fixture file, not HA."""
        available = _source_matches(self.fixture_source, self.snapshot.digest)
        return {'state': 'available' if available else 'stale', 'captured_at': self.captured_at}

    def grant(self, role):
        return Grant(role, SCOPE, '2026-11-20T12:00:00Z', '2026-11-20T12:15:00Z')


@dataclass(frozen=True, slots=True)
class EmptySoundCloudWindow:
    """Pinned admission metadata, not a substitute for a successful source read."""

    snapshot: Snapshot
    fixture_source: Path

    def grant(self, role):
        window, = self.snapshot.windows
        return Grant(role, window.incident.scope, window.start, window.end)

    def readable(self):
        return _source_matches(self.fixture_source, self.snapshot.digest)


def _load_empty_window(data, fixture_source):
    row = json.loads(data, object_pairs_hook=unique_object)
    fields(row, 'schema scope window start end observations')
    scope = row['scope']
    fields(scope, 'customer instance')
    key, start, end = row['window'], row['start'], row['end']
    check_ids(key, scope['customer'], scope['instance'])
    if (row['schema'] != 'pilotsuite-soundcloud-empty-window-v1' or Scope(**scope) != SCOPE
            or not utc(start) < utc(end) or row['observations'] != []):
        raise ValueError('Invalid empty SoundCloud observation window')
    title = 'SoundCloud · Beobachtungsfenster'
    incident = Incident(key, SCOPE, title, start, end, ())
    return EmptySoundCloudWindow(Snapshot(EMPTY_WINDOW_PIN, (Window(key, title, start, end, incident),)),
                                 fixture_source)


def bundled_fixture():
    return Path(__file__).with_name('soundcloud_demo.json').read_bytes()


def load_soundcloud(data, fixture_source):
    if len(data) > LIMIT:
        raise ValueError('Unreviewed SoundCloud fixture bytes')
    digest = sha256(data).hexdigest()
    if digest == EMPTY_WINDOW_PIN:
        return _load_empty_window(data, fixture_source)
    if digest != PIN:
        raise ValueError('Unreviewed SoundCloud fixture bytes')
    raw = json.loads(data, object_pairs_hook=unique_object)
    fields(raw, 'schema captured_at review_receipt_sha256 static cases')
    if raw['schema'] != 'pilotsuite-soundcloud-lab-v1' or raw['review_receipt_sha256'] != REVIEW_RECEIPT:
        raise ValueError('Unknown SoundCloud evidence bundle')
    captured = raw['captured_at']
    utc(captured)
    static = raw['static']
    fields(static, 'schema scope origin zone_rule_link rule_links')
    provenance, link = static['origin'], static['zone_rule_link']
    script, media = static['rule_links']
    zone, rule = link['source'], script['origin']
    target = media['target']
    if (static['schema'] != 'pilotsuite-synthetic-source-proof-v1'
            or static['scope'] != 'declared_inventory_and_flat_static_rule_targets'
            or provenance['registry']['instance'] != 'synthetic-ha'
            or zone['instance'] != provenance['source_instance']
            or link['resolved']['entity_id'] != rule['entity_id']
            or script['target']['entity_id'] != media['origin']['entity_id']
            or media['service'] != 'media_player.media_pause'):
        raise ValueError('SoundCloud static assignment does not match the declared scope and path')
    details = (
        ('Zone', zone['zone_id']), ('Zonenrevision', str(zone['revision'])),
        ('Bestandsinstanz', zone['instance']), ('Registry-Instanz', provenance['registry']['instance']),
        ('Registry-Revision', provenance['registry']['revision']),
        ('Registry SHA-256', provenance['registry_sha256']), ('Bestand SHA-256', provenance['source_sha256']),
        ('Manifest SHA-256', provenance['manifest_sha256']), ('Quittung SHA-256', REVIEW_RECEIPT),
        ('Regel', rule['entity_id']), ('Zonenfundstelle', zone['locator']), ('Regelfundstelle', rule['locator']),
        ('Skript', media['origin']['entity_id']), ('Skriptrevision', media['origin']['rule_revision']),
        ('Skriptfundstelle', media['origin']['locator']), ('Soll-Dienst', media['service']),
        ('Player', target['entity_id']), ('Player-Identität', f"{target['platform']} · {target['unique_id']}"),
    )
    revision = rule['rule_revision']
    windows, ids, runs = [], set(), set()

    def unique(*values):
        check_ids(*values)
        for value in values:
            if value in ids:
                raise ValueError('Duplicate SoundCloud evidence ID')
            ids.add(value)

    for case_index, case in enumerate(sequence(raw['cases'], 3)):
        fields(case, 'id window start end assignment scope observations')
        if case['scope'] != {'customer': SCOPE.customer, 'instance': SCOPE.instance,
                             'registry_instance': provenance['registry']['instance'],
                             'zone_id': zone['zone_id'], 'zone_revision': zone['revision']}:
            raise ValueError('Capture is not bound to the reviewed zone and lab scope')
        unique(case['id'], case['window'], case['assignment'])
        start, end = case['start'], case['end']
        if not utc(start) < utc(end) <= utc(captured):
            raise ValueError('Invalid SoundCloud evidence interval')
        rows = sequence(case['observations'], 3)
        if len(rows) < 2:
            raise ValueError('Expected a branch and a recorded call')
        kinds = [Kind.MEDIA_BRANCH, Kind.MEDIA_CALL]
        if len(rows) == 3:
            report_kind = next((kind for kind in REPORT_STATES
                                if isinstance(rows[2], dict) and rows[2].get('kind') == kind.value), None)
            if report_kind is None:
                raise ValueError('Unknown SoundCloud player report kind')
            kinds.append(report_kind)
        assignment = Source(case['assignment'], 'static_assignment', 'Revisionsgebundener Soll-Bestand',
                            provenance['manifest_sha256'], revision)
        events = [Event(case['assignment'], start, Kind.MEDIA_ASSIGNMENT, assignment, None, None, details)]
        branch, call = rows[:2]
        previous = start
        for row_index, (kind, row) in enumerate(zip(kinds, rows, strict=True)):
            common = 'kind id at source_id source_revision'
            suffix = {Kind.MEDIA_BRANCH: 'run branch step rule_revision',
                      Kind.MEDIA_CALL: 'run branch rule_revision script_revision service target',
                      Kind.MEDIA_REPORT: 'call target state', Kind.MEDIA_REPORT_REJECTED: 'call target state'}[kind]
            fields(row, f'{common} {suffix}')
            unique(row['id'], row['source_id'])
            check_ids(row['source_revision'])
            at = row['at']
            if row['kind'] != kind.value or not utc(previous) < utc(at) < utc(end):
                raise ValueError('Unordered or out-of-window SoundCloud observation')
            previous = at
            if kind in (Kind.MEDIA_BRANCH, Kind.MEDIA_CALL):
                check_ids(row['run'], row['branch'])
                if (row['run'], row['branch'], row['rule_revision']) != (branch['run'], branch['branch'], revision):
                    raise ValueError('Observation does not bind the selected run, branch and rule revision')
                event_details = (('Lauf-ID', row['run']), ('Zweig-ID', row['branch']))
                rule_revision = revision
                if kind == Kind.MEDIA_BRANCH:
                    if row['step'] != 'pause_output':
                        raise ValueError('Unexpected observed branch step')
                    event_details += (('Beobachteter Schritt', row['step']),)
                else:
                    if (row['service'], row['target'], row['script_revision']) != (
                            media['service'], target, media['origin']['rule_revision']):
                        raise ValueError('Call does not match the pinned script and target')
                    event_details += (('Dienst', row['service']), ('Player', target['entity_id']),
                                      ('Skriptrevision', row['script_revision']))
            else:
                if (row['call'], row['target'], row['state']) != (call['id'], target, REPORT_STATES[kind][0]):
                    raise ValueError('Player report does not match the recorded call and target or declared outcome')
                rule_revision = None  # Player telemetry does not attest a rule revision.
                event_details = (('Player', target['entity_id']), ('Rückmeldung', REPORT_STATES[kind][1]),
                                 ('Zuordnungsreferenz zum Aufruf', row['call']))
            source = Source(row['source_id'], kind.value, MEDIA_TEXT[kind][0], row['source_revision'], rule_revision)
            event_details += (('Labor-Fundstelle', f'/cases/{case_index}/observations/{row_index}'),)
            events.append(Event(row['id'], at, kind, source, None, None, event_details))
        if branch['run'] in runs:
            raise ValueError('Reused SoundCloud run across cases')
        runs.add(branch['run'])
        title, option = OUTCOME_LABELS[events[-1].kind]
        incident = Incident(case['id'], SCOPE, f'SoundCloud · {title}', start, end, tuple(events))
        windows.append(Window(case['window'], f'{option} · {start[11:16]} UTC', start, end, incident))
    return SoundCloudLab(Snapshot(PIN, tuple(windows)), captured, fixture_source)
