"""Atomic batch bookkeeping, without a Home Assistant process."""
import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[2] / "custom_components/pilotsuite_single_action/ledger.py"
SPEC = importlib.util.spec_from_file_location("habitus_batch_ledger", SOURCE)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class TestGrantBatch(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.ledger = MODULE.Ledger(Path(directory.name) / "grants.sqlite3")
        self.ledger.bootstrap()
        self.on = ("admin", "zone", "id", "turn_on", "revision")
        self.off = ("admin", "zone", "id", "turn_off", "revision")

    def test_exact_batch_and_stop_invalidates_preview(self):
        keys = (self.on, self.off)
        self.assertEqual(self.ledger.grant_snapshot(keys), (0, frozenset()))
        self.assertEqual(self.ledger.grant_batch(keys, 0), 1)
        self.assertEqual(self.ledger.grant_snapshot(keys), (1, frozenset(keys)))
        self.assertEqual(self.ledger.change("stop", None), 2)
        self.assertIsNone(self.ledger.grant_batch(keys, 1))
        self.assertEqual(self.ledger.grant_snapshot(keys), (2, frozenset()))

    def test_invalid_key_or_mixed_actor_never_adds_rows(self):
        for other in (("admin", "zone", "id", "set_minutes", "revision"),
                      ("other", "zone", "id", "turn_off", "revision"), self.on):
            with self.assertRaises(ValueError):
                self.ledger.grant_batch((self.on, other), 0)
        self.assertEqual(self.ledger.grant_snapshot((self.on,)), (0, frozenset()))

    def test_insertion_failure_rolls_back_earlier_rows_and_epoch(self):
        with sqlite3.connect(self.ledger.path) as db:
            db.execute("CREATE TRIGGER forbid_off BEFORE INSERT ON grants "
                       "WHEN NEW.action='turn_off' BEGIN SELECT RAISE(ABORT, 'fixture'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            self.ledger.grant_batch((self.on, self.off), 0)
        self.assertEqual(self.ledger.grant_snapshot((self.on, self.off)), (0, frozenset()))

    def test_discard_preserves_preexisting_ordinary_and_percent_grants(self):
        percent=('admin','zone','helper','set_percent','revision')
        self.assertEqual(self.ledger.change('grant',percent),1)
        self.assertEqual(self.ledger.change('grant',self.on),2)
        self.assertEqual(self.ledger.grant_batch((self.off,),2),3)
        self.assertIsNone(self.ledger.discard_batch((self.off,),2))
        self.assertEqual(self.ledger.discard_batch((self.off,),3),4)
        self.assertEqual(self.ledger.grant_snapshot((self.on,self.off)),(4,frozenset({self.on})))
        self.assertEqual(self.ledger.decision(percent),4)
        self.ledger.change('stop',None)
        self.assertIsNone(self.ledger.decision(percent))

    def test_end_adoption_epoch_fences_stop_and_any_actor_prior_grant(self):
        key=('admin','zone','original','end_zone','revision')
        other=('other-admin','zone','original','end_zone','old-revision')
        self.assertEqual(self.ledger.end_adoption_snapshot('zone','original'),(0,False))
        self.assertEqual(self.ledger.change('grant',other),1)
        self.assertEqual(self.ledger.end_adoption_snapshot('zone','original'),(1,True))
        self.assertEqual(self.ledger.change('stop',None),2)
        self.assertIsNone(self.ledger.change('grant',key,1))
        self.assertEqual(self.ledger.end_adoption_snapshot('zone','original'),(2,False))
        self.assertEqual(self.ledger.change('grant',key,2),3)
        self.assertEqual(self.ledger.decision(key),3)
        self.assertEqual(self.ledger.change('revoke',key),4)
        self.assertIsNone(self.ledger.change('grant',key,3))
        with self.assertRaises(ValueError):self.ledger.change('grant',self.on,4)
        self.assertIsNone(self.ledger.decision(key))
        with sqlite3.connect(self.ledger.path) as db:
            db.execute("CREATE TRIGGER forbid_adoption BEFORE INSERT ON shutdown_grants BEGIN SELECT RAISE(ABORT, 'fixture'); END")
        with self.assertRaises(sqlite3.IntegrityError):self.ledger.change('grant',key,4)
        self.assertEqual(self.ledger.end_adoption_snapshot('zone','original'),(4,False))
