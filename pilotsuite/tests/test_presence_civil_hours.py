"""Duration projection only; no event-count, sampled-coverage or proof claim."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import runpy
import unittest

ROOT=Path(__file__).resolve().parents[2]
project=runpy.run_path(str(ROOT/'scripts/presence_civil_hours.py'))['project_presence_civil_hours']
US=1000000


def row(start,end,state='present',source='source-one',authority='scope-one'):
    parse=lambda value:datetime.fromisoformat(value) if type(value) is str else value
    return dict(start=parse(start),end=parse(end),state=state,source=source,authority=authority)


def run(rows,zone='Europe/Berlin'):
    return project(rows,source='source-one',authority='scope-one',timezone_name=zone)


class CivilHourTests(unittest.TestCase):
    def assert_duration(self,result,total):
        for kind in ('hours','folds'):
            self.assertEqual(sum(sum(row[key] for key in ('present_microseconds','absent_microseconds','unknown_microseconds'))
                                 for row in result[kind]),total)

    def test_spring_missing_civil_hour(self):
        result=run([row('2026-03-29T00:00:00+00:00','2026-03-29T02:00:00+00:00')])
        self.assertEqual([(x['date'],x['hour'],x['present_microseconds']) for x in result['hours']],
                         [('2026-03-29',1,3600*US),('2026-03-29',3,3600*US)])
        self.assert_duration(result,7200*US)

    def test_fall_two_folds_one_date_and_hour(self):
        result=run([row('2026-10-25T00:00:00+00:00','2026-10-25T02:00:00+00:00')])
        self.assertEqual([(x['date'],x['hour'],x['fold'],x['present_microseconds']) for x in result['folds']],
                         [('2026-10-25',2,0,3600*US),('2026-10-25',2,1,3600*US)])
        self.assertEqual(result['hours'],[{'date':'2026-10-25','hour':2,
            'present_microseconds':7200*US,'absent_microseconds':0,'unknown_microseconds':0}])
        self.assert_duration(result,7200*US)

    def test_cross_hour_fraction_and_gap_not_absence(self):
        a=row('2026-12-01T10:59:59.750000+00:00','2026-12-01T11:00:00.250000+00:00')
        b=row('2026-12-01T11:10:00+00:00','2026-12-01T11:20:00+00:00','unknown')
        c=row('2026-12-01T12:15:00+00:00','2026-12-01T12:30:00+00:00','absent')
        result=run([c,b,a])
        self.assertEqual([(x['hour'],x['present_microseconds'],x['unknown_microseconds'],x['absent_microseconds']) for x in result['hours']],
                         [(11,250000,0,0),(12,250000,600*US,0),(13,0,0,900*US)])
        self.assert_duration(result,1500*US+500000)
        self.assertNotIn('source-one',str(result));self.assertNotIn('scope-one',str(result))
        self.assertEqual(result,run([a,b,c]))

    def test_nonhour_offset_and_halfhour_fold(self):
        result=run([row('2026-01-01T00:10:00+00:00','2026-01-01T00:20:00+00:00')],'Asia/Kathmandu')
        self.assertEqual([(x['hour'],x['present_microseconds']) for x in result['hours']],[(5,300*US),(6,300*US)])
        # Lord Howe's autumn transition is a 30-minute repeated civil interval.
        result=run([row('2026-04-04T14:00:00+00:00','2026-04-04T16:00:00+00:00')],'Australia/Lord_Howe')
        self.assertEqual([(x['hour'],x['fold'],x['present_microseconds']) for x in result['folds']],
                         [(1,0,3600*US),(1,1,1800*US),(2,0,1800*US)])
        self.assert_duration(result,7200*US)
        # Spring skips half of civil hour 02 rather than a full hour.
        result=run([row('2026-10-03T15:00:00+00:00','2026-10-03T16:30:00+00:00')],'Australia/Lord_Howe')
        self.assertEqual([(x['hour'],x['present_microseconds']) for x in result['hours']],
                         [(1,1800*US),(2,1800*US),(3,1800*US)])
        self.assert_duration(result,5400*US)

    def test_fail_closed_overlap_authority_zone_and_bounds(self):
        a=row('2026-01-01T00:00:00+00:00','2026-01-01T01:00:00+00:00')
        invalid=[None,[None],[a,a],[a,row('2026-01-01T00:59:00+00:00','2026-01-01T02:00:00+00:00')],
                 [dict(a,source='foreign')],[dict(a,authority='revoked')],[dict(a,state='off')],
                 [dict(a,start=a['end'])],[dict(a,start=datetime(2026,1,1))],
                 [dict(a,start=datetime(2026,1,1,tzinfo=timezone(timedelta(hours=1))))],
                 [dict(a,end=datetime(2026,3,1,tzinfo=timezone.utc))],
                 [dict(a,extra=True)],[a]*4097]
        for rows in invalid:
            with self.subTest(rows=str(rows)[:120]):
                self.assertEqual(run(rows)['status'],'unavailable')
        self.assertEqual(run([a],'not/a-zone')['status'],'unavailable')
        self.assertEqual(run([])['status'],'empty')
        self.assertEqual(run([dict(a,state='unknown')])['hours'][0]['unknown_microseconds'],3600*US)
        adjacent=dict(a,start=a['end'],end=a['end']+timedelta(seconds=1),state='absent')
        self.assert_duration(run([adjacent,a]),3601*US)
