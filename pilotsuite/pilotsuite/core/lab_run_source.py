"""Fixed, digest-pinned native lab runs and timeline; no network or HA history.

Only the disposable test registry's exact names and identities are supported.
The reviewed zone/revision and recorded trace ledger are supplied separately.
"""
from dataclasses import asdict
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat

from .bound_run import Binding, Identity
from .organization import SCHEMA, fingerprint
from .scoped_chat_evidence import Candidate, EvidenceRow, EvidenceView, Scope

AREA = 'ps_native_room_01'
SIGNAL = Identity('binary_sensor.ps_native_anchor_01', 'template', 'ps_native_anchor_01')
AUTOMATION = Identity('automation.ps_native_automation', 'automation', 'ps_native_automation')
DEVICE = 'light.ps_native_simulated_lamp'
RULE = 'native-lab-presence-v1'
ROWS = ('native-run-1', 'native-run-2', 'native-run-3')
WINDOW = ('2026-11-20T10:00:00Z', '2026-11-20T10:30:00Z', 'Europe/Berlin')
PROFILE = fingerprint({'schema': SCHEMA, 'timing': 'observe', 'assignments': {
    'presence_sources': [asdict(SIGNAL)], 'presence_automations': [asdict(AUTOMATION)]}})
BINDING = Binding('native-lab-fixture', 'native-lab-registry-v1', PROFILE, SIGNAL, AUTOMATION)
HEX = re.compile(r'[a-f0-9]{64}')
MAX_BYTES = 4096


class LabRunSource:
    def __init__(self, path: Path, pin: str):
        self.path = path
        self.pin = pin

    def _load(self):
        if not HEX.fullmatch(self.pin):
            raise ValueError('Invalid lab pin')
        with os.fdopen(os.open(self.path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as file:
            meta = os.fstat(file.fileno())
            if not stat.S_ISREG(meta.st_mode) or meta.st_size > MAX_BYTES:
                raise ValueError('Invalid lab source')
            raw = file.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES or sha256(raw).hexdigest() != self.pin:
            raise ValueError('Lab pin mismatch')
        try:
            obj = json.loads(raw)
        except RecursionError as exc:
            raise ValueError('Invalid lab source') from exc
        if (type(obj) is not dict or set(obj) != {'schema', 'zone', 'zone_revision', 'traces'}
                or obj['schema'] != 'pilotsuite-native-synthetic-runs-v1'
                or not isinstance(obj['zone'], str) or not re.fullmatch(r'hz_[a-f0-9]{32}', obj['zone'])
                or type(obj['zone_revision']) is not int or not 1 <= obj['zone_revision'] <= 2**31 - 1
                or type(obj['traces']) is not dict or set(obj['traces']) != set(ROWS)):
            raise ValueError('Invalid lab source')
        for trace in obj['traces'].values():
            if (type(trace) is not dict or set(trace) != {'rule_revision', 'binding_revision'}
                    or any(value is not None and (not isinstance(value, str) or
                        re.fullmatch(r'[a-z0-9-]{1,64}', value) is None) for value in trace.values())):
                raise ValueError('Invalid lab trace')
        return obj

    def available(self):
        try:
            self._load()
        except (OSError, ValueError):
            return False
        return True

    def catalog(self):
        return self._views(self._load())

    def _views(self, obj):
        scope = Scope(obj['zone'], obj['zone_revision'], AREA, obj['zone_revision'], SIGNAL.entity_id)
        candidates = tuple(Candidate(f'2026-11-20T10:0{i}:00Z', f'native-signal-{i}', run)
                           for i, run in enumerate(ROWS, 1))
        return (EvidenceView('native-lab-presence', self.pin, 'why', scope, AUTOMATION.unique_id,
                             RULE, WINDOW[1], candidates=candidates, device=DEVICE, binding=BINDING),
                EvidenceView('native-lab-history', self.pin, 'history_30m', scope, None, None,
                             WINDOW[1], window=WINDOW, binding=BINDING))

    def registry(self):
        # A detached synthetic snapshot, independent from any HA client.
        return dict(ha_instance=BINDING.ha_instance, revision=BINDING.registry_revision, complete=True,
                    entities=[dict(asdict(item), area_id=AREA) for item in (SIGNAL, AUTOMATION)])

    async def read(self, view, candidate):
        obj = self._load()
        expected, history = self._views(obj)
        if view == history and candidate is None:
            # Independent, packaged synthetic observations; never derive history from the run ledger.
            return (EvidenceRow('native-history-start', 'start_state', history.scope,
                                '2026-11-20T09:59:00Z', {'value': 'off'}),
                    EvidenceRow('native-history-change', 'state_change', history.scope,
                                '2026-11-20T10:08:00Z', {'value': 'on'}),
                    EvidenceRow('native-history-coverage', 'coverage', history.scope, WINDOW[1],
                                {'source': 'fixture_history', 'start': WINDOW[0],
                                 'end': '2026-11-20T10:18:00Z'}))
        if view != expected or candidate not in expected.candidates:
            return None
        def row(ref, kind, data):
            return EvidenceRow(ref, kind, view.scope, candidate.at, data,
                               event_ref=candidate.event_ref, run_id=candidate.run_id)
        trace = obj['traces'][candidate.run_id]
        # Candidate 3 has no trigger observation. Do not create a timeline event for it.
        signal = () if candidate.run_id == ROWS[2] else (row(candidate.event_ref, 'sensor', {'value': 'off'}),)
        # The historical stamp is file data, not reconstructed from today's profile.
        return (*signal, row('reported-' + candidate.run_id, 'device_report', {'device': DEVICE, 'value': 'on'}),
                row('trace-' + candidate.run_id, 'trace', dict(trace, attestation='fixture_exact',
                    rule_id=AUTOMATION.unique_id, run_id=candidate.run_id, trigger_ref=candidate.event_ref,
                    action_path='action/0', branch='presence_evaluated')))
