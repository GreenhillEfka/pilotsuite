from datetime import datetime, timezone
from pathlib import Path
from runpy import run_path
import unittest

module = run_path(str(Path(__file__).resolve().parents[2] /
                      'custom_components/pilotsuite_single_action/afterrun_trial.py'))
Trial,evaluate = module['Trial'],module['evaluate']


def at(hour):
    return datetime(2026,1,1,hour,tzinfo=timezone.utc)


B=('zone','automation.r','rev','input_number.h','timer.t')
T=Trial(B,10,5,'old',at(1),at(9))


def receipt(**kw):
    return dict(dict(at=at(4), binding=B, from_revision='old', revision='new', source='native_editor',
                     chain_complete=True, readback_verified=True, value=5), **kw)


def observation(ident,start,end,rev):
    return dict(id=ident,at=at(start),until=at(end),binding=B,eligible=True,revision=rev)


class TrialTests(unittest.TestCase):
    def test_partition(self):
        rows=[observation('before',2,3,'old'),observation('cross',3,5,'new'),
              observation('after',5,6,'new'),observation('future',7,8,'new')]
        got=evaluate(T,now=at(7),binding=B,receipts=[receipt()],observations=rows)
        self.assertEqual(got['observed_ids'],('after',))
        self.assertEqual(got['comparison_ids'],('before',))
        self.assertTrue(got['applied'])

    def test_no_apply(self):
        got=evaluate(T,now=at(7),binding=B,observations=[observation('a',2,3,'old'),observation('b',5,6,'new')])
        self.assertEqual(got['comparison_ids'],('a',))
        self.assertFalse(got['applied'])

    def test_uncertain_edit(self):
        for r in (receipt(source='manual'),receipt(from_revision='gap'),receipt(readback_verified=False)):
            self.assertEqual(evaluate(T,now=at(7),binding=B,receipts=[r])['state'],'helper_changed')

    def test_daily_and_expiry(self):
        got=evaluate(T,now=at(10),binding=B,daily=True)
        self.assertEqual(got['state'],'expired')
        self.assertEqual(evaluate(T,now=at(10),binding=B,daily=True,last_daily_day=got['daily_key'])['state'],'cached')
        self.assertIsNone(evaluate(T,now=at(10),binding=B)['daily_key'])
