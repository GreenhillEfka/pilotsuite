"""Private, bounded daily evidence for explicitly scoped routine observation."""
import asyncio
from contextlib import closing
from dataclasses import asdict
from datetime import date
import json
import sqlite3

from .routine_discovery import Opportunity, discover_routine

KEY = 'native_routine_observations_v1'
PERIODS = ('morning', 'midday', 'afternoon', 'evening', 'night')
STATUSES = ('manual_on', 'observed_no_action', 'native_action', 'unknown', 'protected')


class RoutineObservationStore:
    def __init__(self, context):
        self.context = context

    def _active(self, db, scope):
        row = db.execute('''SELECT h.definition, COALESCE(z.revision, 0) FROM habitus_zones h
            LEFT JOIN zones z ON z.zone_id=h.zone_id WHERE h.zone_id=?''', (scope.zone_id,)).fetchone()
        return row is not None and row[1] == scope.zone_revision and json.loads(row[0]).get('enabled') is True

    async def record(self, opportunity):
        if (not isinstance(opportunity, Opportunity) or opportunity.period not in PERIODS
                or opportunity.status not in STATUSES or type(opportunity.day) is not date):
            return False
        return await asyncio.to_thread(self._record, opportunity)

    def _record(self, opportunity):
        scope = opportunity.scope
        with closing(sqlite3.connect(self.context.path, timeout=5)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            if not self._active(db, scope):
                return False
            config = self.context.read(db,scope.zone_id)
            records = [row for row in config.get(KEY, ())
                       if row.get('scope', {}).get('zone_revision') == scope.zone_revision]
            day = opportunity.day.isoformat()
            scoped = asdict(scope)
            existing = next((row for row in records if row['scope']==scoped and row['day']==day
                             and row['period']==opportunity.period), None)
            if existing is not None:
                # Any native competitor is stronger than contradictory or duplicate manual evidence.
                existing['status'] = 'native_action' if 'native_action' in (existing['status'],opportunity.status) else 'unknown'
            else:
                records.append(dict(scope=scoped,day=day,period=opportunity.period,status=opportunity.status))
            config[KEY] = sorted(records,key=lambda r:r['day'])[-360:]
            db.execute('INSERT INTO zone_context VALUES (?,?) ON CONFLICT(zone_id) DO UPDATE SET config=excluded.config',
                       (scope.zone_id,json.dumps(config)))
            return True

    async def review(self, scope, period, split_day, coverage):
        rows = await asyncio.to_thread(self._read,scope,period)
        return discover_routine(scope,rows,period=period,split_day=split_day,native_coverage=coverage)

    def _read(self, scope, period):
        with closing(sqlite3.connect(self.context.path)) as db:
            db.execute('BEGIN')
            if not self._active(db,scope):
                return []
            config = self.context.read(db,scope.zone_id)
            shape = asdict(scope)
            return [Opportunity(scope,date.fromisoformat(row['day']),period,row['status'])
                    for row in config.get(KEY, ()) if row['scope']==shape and row['period']==period]
