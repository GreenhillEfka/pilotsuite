"""Test/lab adapter only: translate L1 input rows; never read the expected outputs."""
import json
from collections.abc import Awaitable, Callable
from dataclasses import replace
from pathlib import Path


class BathSource:
    def __init__(self, case_id):
        fixture = Path(__file__).parent / 'fixtures' / 'bath_evidence_v1.json'
        self.fixture = json.loads(fixture.read_text(encoding='utf-8'))
        self.case = next(item for item in self.fixture['cases'] if item['id'] == case_id)
        self.reads = []
        self.before_return: Callable[[], Awaitable[None]] | None = None

    def bind(self, zone, *, areas=None):
        from pilotsuite.core.scoped_chat_evidence import Candidate, EvidenceRow, EvidenceView, Scope

        case = self.case
        source_rows = self.fixture['evidence']
        areas = areas or {'bad': 'bad', 'toilette': 'toilette'}
        scopes = {key: Scope(**dict(raw, zone_id=zone['zone_id'], zone_revision=zone['revision'],
                                   area_id=areas[raw['area_id']])) for key, raw in self.fixture['scopes'].items()}
        candidates = tuple(Candidate(source_rows[c['event_ref']]['at'], c['event_ref'], c['run_id'])
                           for c in case.get('candidates', ()))
        event, run = case.get('selected_event'), case.get('selected_run')
        if event:
            candidates = (Candidate(source_rows[event]['at'], event, run),)
        device = {'light_why': 'light.lab_bath', 'fan_why': 'fan.lab_bath'}.get(case['question_id'])
        history = case.get('window')
        self.view = EvidenceView(case['id'], '1', 'history_30m' if history else 'why' if device else 'configuration',
                                 scopes[case['scope']], case.get('rule_id'), case.get('rule_revision'),
                                 case.get('known_at', '2026-11-20T10:30:00Z'), as_of=case.get('as_of'),
                                 candidates=candidates, related_scope=scopes.get(case.get('related_scope')),
                                 device=device)
        if history:
            self.view = replace(self.view, window=(history['start'], history['end'], self.fixture['display_timezone']))
        self.rows = tuple(EvidenceRow(ref, r['kind'], scopes[r['scope']], r['at'],
                                      {k: v for k, v in r.items() if k not in {'kind', 'scope', 'at', 'known_at'}},
                                      known_at=r.get('known_at'), event_ref=event, run_id=run)
                          for ref in case['inputs'] for r in (source_rows[ref],))

    def catalog(self):
        return (self.view,)

    async def read(self, view, candidate):
        self.reads.append((view, candidate))
        if self.before_return:
            await self.before_return()
        return self.rows

    def update(self, **values):
        self.view = replace(self.view, **values)
