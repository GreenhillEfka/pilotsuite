"""Private opt-in native observation. A trace list only supplies candidates."""
import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
import re

from .brain_mcp import ReviewedRun, _instant
from .brain_replay import validate_replay_rows
from .brain_trace_origin import SupervisorTraceSource, TraceOrigin


@dataclass(frozen=True)
class CaptureBinding:
    zone_id: str
    zone_revision: int
    area_id: str
    signal: str
    signal_platform: str
    signal_unique_id: str
    automation: str
    config_id: str
    rule_revision: str
    action_path: str

    def __post_init__(self):
        specs = {'zone_id':r'[A-Za-z0-9_-]{1,128}', 'area_id':r'[A-Za-z0-9_-]{1,128}',
                 'signal':r'binary_sensor\.[a-z0-9_]{1,100}', 'automation':r'automation\.[a-z0-9_]{1,100}',
                 'config_id':r'[A-Za-z0-9_-]{1,128}', 'rule_revision':r'[a-f0-9]{64}',
                 'action_path':r'action/\d+(?:(?:/(?:choose|sequence)/\d+)|(?:/default/\d+))*'}
        if (type(self.zone_revision) is not int or not 0 <= self.zone_revision <= 2**53-1
                or any(not isinstance(value := getattr(self,k), str) or len(value) > 128
                       or not re.fullmatch(rx,value) for k,rx in specs.items())
                or any(not isinstance(value,str) or not 0 < len(value) <= 128 or not value.isprintable()
                       for value in (self.signal_platform,self.signal_unique_id))):
            raise ValueError('Invalid native capture binding')


class NativeCapture:
    def __init__(self, client, archive, bindings, *, settle=2, admitted=None):
        """The archive sink must recheck current zone authority before saving."""
        self.client, self.archive = client, archive
        self.bindings = {}
        for index, row in enumerate(bindings):
            if index >= 64 or not isinstance(row,CaptureBinding) or row.signal in self.bindings:
                raise ValueError('Duplicate or invalid native capture binding')
            self.bindings[row.signal] = row
        self.settle = settle
        self.admitted = admitted
        self.tasks = set()
        self.generation = 0

    def disconnect(self):
        self.generation += 1
        for task in tuple(self.tasks):
            task.cancel()

    def offer(self, event_data):
        """Enqueue from the fresh, accepted HA state-change stream only."""
        try:
            row = self.bindings.get(event_data['entity_id'])
            old,new = event_data['old_state'],event_data['new_state']
            if (row is None or len(self.tasks) >= 2 or new['entity_id'] != row.signal
                    or old['entity_id'] != row.signal or (old['state'],new['state']) != ('off','on')):
                return
            context = new['context']['id']
            occurred = _instant(new['last_changed'])
            if (not isinstance(context,str) or not re.fullmatch(r'[a-zA-Z0-9_-]{16,64}',context)
                    or not timedelta(0) <= datetime.now(UTC) - occurred <= timedelta(seconds=8)):
                return
        except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
            return
        task = asyncio.create_task(self._record(row, context, occurred, self.generation))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    async def _record(self, row, context, occurred, generation):
        scope = dict(zone_id=row.zone_id, area_id=row.area_id, zone_revision=row.zone_revision,
                     signal=row.signal, rule_revision=row.rule_revision, mode='recording',
                     timestamp=occurred.strftime('%Y-%m-%dT%H:%M:%SZ'))
        origin = TraceOrigin(row.signal_platform, row.signal_unique_id, context, occurred.isoformat())
        try:
            async with asyncio.timeout(35):
                await asyncio.sleep(self.settle)
                if self.generation != generation:
                    return
                if self.admitted is not None and not await self.admitted(row):
                    return
                if self.generation != generation:
                    return
                runs = await self.client._reviewed_trace_candidates(row.config_id)
                if not 0 < len(runs) <= 8:
                    return
                matches = []
                for run in runs:
                    link = ReviewedRun(scope,row.automation,row.config_id,run,row.action_path,
                                       'Nativ ausgeführter, kontextexakt geprüfter Regelzweig.')
                    verdict, trace = await SupervisorTraceSource(self.client,[(link,origin)]).read(scope)
                    if verdict == 'available':
                        matches.append(trace)
                    elif verdict not in ('incomplete_trace','trace_missing'):
                        return
                if self.generation != generation or len(matches) != 1:
                    return
                rows = validate_replay_rows(scope,[dict(kind='sensor',source='ha-native:state',
                    timestamp=scope['timestamp'],text='Nativer Zustandswechsel am zugeordneten Eingang.'),*matches])
                await self.archive.replace_brain_replay(scope, rows)
        except Exception:
            # Drop rather than retaining unconfirmed candidates or raw payloads.
            return
