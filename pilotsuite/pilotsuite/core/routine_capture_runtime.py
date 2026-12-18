"""Private opt-in runtime for daily routine opportunities."""
from dataclasses import dataclass
from datetime import date
import asyncio
import json
from hashlib import sha256
from pathlib import Path
import re
from hmac import compare_digest

from .native_capture_catalog import PIN
from .reviewed_product_runs import _read_bytes, _reject_constant, _unique_object
from .routine_discovery import RoutineScope
from .routine_event import RoutineObserver
from .routine_observations import RoutineObservationStore, PERIODS


@dataclass(frozen=True)
class RoutineBinding:
    anchor: str
    scope: RoutineScope
    timezone: str
    period: str
    split_day: date


def read_routine_bindings(root, pin):
    if not isinstance(pin,str) or not PIN.fullmatch(pin):
        return ()
    try:
        raw = _read_bytes(Path(root),filename='routine-capture-bindings.json')
        if not compare_digest(sha256(raw).hexdigest(),pin):
            return ()
        data = json.loads(raw.decode('utf-8'),object_pairs_hook=_unique_object,parse_constant=_reject_constant)
        if (type(data) is not dict or set(data) != {'schema','bindings'}
                or data['schema'] != 'pilotsuite-routine-capture-v1' or type(data['bindings']) is not list
                or not 1 <= len(data['bindings']) <= 8):
            return ()
        rows, keys = [], set()
        for row in data['bindings']:
            if (type(row) is not dict or set(row) != {'anchor','scope','timezone','period','split_day','coverage'}
                    or row['coverage'] != 'reviewed_uncovered' or row['period'] not in PERIODS):
                return ()
            scope = RoutineScope(**row['scope'])
            if (not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}',row['anchor'])
                    or type(scope.zone_revision) is not int or scope.zone_revision < 0
                    or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',scope.zone_id)
                    or not re.fullmatch(r'[a-z0-9]{64}',scope.native_revision)
                    or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,128}',scope.input_id)
                    or not re.fullmatch(r'light\.[a-z0-9_]{1,128}',scope.output_id) or scope in keys):
                return ()
            keys.add(scope)
            binding = RoutineBinding(row['anchor'],scope,row['timezone'],row['period'],date.fromisoformat(row['split_day']))
            RoutineObserver(scope,binding.timezone)
            rows.append(binding)
        return tuple(rows)
    except (OSError,ValueError,TypeError,KeyError,RecursionError):
        return ()


class RoutineCaptureRuntime:
    def __init__(self, context, bindings, read_authority):
        self.store = RoutineObservationStore(context)
        self.bindings, self.authority = bindings, read_authority
        self.observers = {}
        self.generation = 0
        self.pending = set()

    @staticmethod
    def matches(binding, authority):
        scope = binding.scope
        return (authority is not None and (scope.zone_id,scope.zone_revision,scope.native_revision) == authority[:3]
                and {scope.input_id,scope.output_id} <= authority[3])

    async def connected(self, load_states):
        generation = self.generation
        for binding in self.bindings:
            try:
                async with asyncio.timeout(12):
                    authority = await self.authority(binding.anchor)
            except Exception:
                continue
            if generation != self.generation:
                return
            if self.matches(binding,authority):
                observer = RoutineObserver(binding.scope,binding.timezone)
                try:
                    states = await load_states()
                except Exception:
                    continue
                if generation != self.generation:
                    return
                observer.seed_output(states.get(binding.scope.output_id))
                self.observers[binding.scope] = (binding,observer)

    async def disconnected(self, now):
        self.generation += 1
        self.observers.clear()  # No negative evidence through a gap.
        for task in tuple(self.pending):
            task.cancel()

    async def _verified_record(self, binding, opportunity, generation):
        try:
            async with asyncio.timeout(18):
                authority = await self.authority(binding.anchor)
                if self.generation == generation and self.matches(binding,authority):
                    await self.store.record(opportunity)
        except Exception:
            return

    async def _handle(self, method, now, *args):
        for binding,observer in tuple(self.observers.values()):
            rows = getattr(observer,method)(*args,now)
            for row in rows:
                if row.period == binding.period and len(self.pending) < 4:
                    task = asyncio.create_task(self._verified_record(binding,row,self.generation))
                    self.pending.add(task)
                    task.add_done_callback(self.pending.discard)

    async def state(self,event,now):
        await self._handle('state',now,event)

    async def service(self,event,now):
        data = event.get('data')
        if isinstance(data,dict):
            await self._handle('service',now,dict(data,context=event.get('context')))

    async def expire(self,now):
        await self._handle('expire',now)

    async def reviews(self,anchor,authority):
        results = []
        for binding in self.bindings:
            if binding.anchor != anchor or not self.matches(binding,authority):
                continue
            scope = binding.scope
            result = await self.store.review(scope,binding.period,binding.split_day,'reviewed_uncovered')
            results.append(dict(result,period=binding.period,input_id=scope.input_id,
                                output_id=scope.output_id,source='native_observation'))
        return results
