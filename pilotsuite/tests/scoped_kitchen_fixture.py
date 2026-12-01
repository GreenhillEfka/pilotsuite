"""Synthetic kitchen input only. No private history, current rules or HA reads."""
from dataclasses import replace

from pilotsuite.core.scoped_chat_evidence import Candidate, EvidenceRow, EvidenceView, Scope

DAY = '2026-11-20T'
RULE = 'fixture-vacancy-light'
REV = 'fixture-vacancy-r2'
DEVICE = 'light.lab_vacancy'
START, END = DAY + '10:00:00Z', DAY + '10:30:00Z'

# Each independent run selects one observed zone-off event. The intervening on
# reports below make the combined Recorder-like sequence consistent.
RUNS = (
    ('02', 'early', 'off_request_too_early', 'on'),
    ('05', 'superseded', 'off_request_superseded', 'on'),
    ('08', 'manual', 'manual_priority', 'on'),
    ('12', 'automatic', 'automatic_off', 'off'),
    ('16', 'recorder', None, 'off'),
    ('21', 'foreign', 'automatic_off', None),
)


class KitchenSource:
    def __init__(self):
        self.reads = []
        self.views: tuple[EvidenceView, ...] = ()
        self.rows = ()

    def bind(self, zone, foreign_zone, *, area='kueche', foreign_area='bad'):
        scope = Scope(zone['zone_id'], zone['revision'], area, 1, 'binary_sensor.lab_vacancy')
        foreign = replace(scope, zone_id=foreign_zone['zone_id'], zone_revision=foreign_zone['revision'],
                          area_id=foreign_area)
        rows = [EvidenceRow('kit-start', 'start_state', scope, DAY + '09:59:00Z', {'value': 'on'})]
        candidates = []
        for minute, tag, branch, report in RUNS:
            event, run = f'kit-{tag}-event', f'lab-run-{tag}'
            t = DAY + f'10:{minute}:'
            candidates.append(Candidate(t + '00Z', event, run))

            def frame(ref, kind, seconds, data, row_scope=scope):
                return EvidenceRow(ref, kind, row_scope, t + seconds + 'Z', data, event_ref=event, run_id=run)

            rows.append(frame(event, 'state_change', '00', {'value': 'off'}))
            if branch:
                rows.append(frame(f'kit-{tag}-trace', 'trace', '01', {
                    'rule_id': RULE, 'rule_revision': REV, 'trigger_ref': event, 'run_id': run,
                    'attestation': 'fixture_exact', 'action_path': 'action/0/choose/0',
                    'branch': branch, 'target': DEVICE,
                }, foreign if tag == 'foreign' else scope))
            else:
                rows.append(frame('kit-recorder-gap', 'gap', '01', {'source': 'trace', 'reason': 'trace_missing'}))
            if report:
                rows.append(frame(f'kit-{tag}-report', 'device_report', '02', {'device': DEVICE, 'value': report}))
            if tag != 'foreign':
                rows.append(EvidenceRow(f'kit-{tag}-return', 'state_change', scope, t + '40Z', {'value': 'on'}))
        rows.append(EvidenceRow('kit-coverage', 'coverage', scope, END,
                                {'source': 'fixture_history', 'start': START, 'end': END}))
        self.rows = tuple(rows)
        self.views = (
            EvidenceView('kitchen-off-request', '1', 'why', scope, RULE, REV, END,
                         candidates=tuple(candidates), device=DEVICE, topic='off_request'),
            EvidenceView('kitchen-history', '1', 'history_30m', scope, None, None, END,
                         window=(START, END, 'Europe/Berlin')),
        )

    def catalog(self):
        return self.views

    async def read(self, view, candidate):
        self.reads.append((view.id, candidate))
        # Deliberately return a mixed snapshot; the existing router must isolate
        # by scope and by exact event/run, not by fixture-specific pre-filtering.
        return self.rows
