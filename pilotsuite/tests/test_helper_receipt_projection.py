"""Private structural journal only; never grant ownership or permissions."""
from dataclasses import asdict,replace
from datetime import datetime,timedelta,timezone
import asyncio
import json
from pathlib import Path
import tempfile
import unittest

from pilotsuite.core.audit import AuditLog
from pilotsuite.core.plans import PlanStore
from pilotsuite.core.helper_receipt_projection import (
    MAX_BYTES,MAX_LINES,MAX_LINE_BYTES,SCHEMA,ReceiptScope,TimerTuple,
    TimerIdentity,SuppliedReadback,project_helper_receipt,
)

UTC=timezone.utc
AT=datetime(2026,1,1,tzinfo=UTC)
TX="11111111-1111-4111-8111-111111111111"
OTHER="22222222-2222-4222-8222-222222222222"
WANTED=TimerTuple("pilotsuite_fixture_timer","pilotsuite_fixture_timer","0:05:00",True)
SCOPE=ReceiptScope("a"*32,"hz_fixture",7,WANTED)
FOREIGN=TimerIdentity(TimerTuple("old_timer","Other","0:02:30",False),"timer.old_timer","b"*32)
ACTUAL=TimerIdentity(WANTED,"timer.pilotsuite_fixture_timer","c"*32)
CURRENT=SuppliedReadback(SCOPE,ACTUAL,AT+timedelta(seconds=5),True)


def event(kind,index,tx=TX,scope=SCOPE,**details):
    return {"type":"helper_transaction","event":kind,"transaction_id":tx,"release":"0.1.0-alpha.138",
            "at":(AT+timedelta(seconds=index)).isoformat(),
            "details":{"schema":SCHEMA,"actor":scope.actor,"zone_id":scope.zone_id,"revision":scope.revision,
                       "wanted":asdict(scope.wanted),**details}}


def chain():
    return [event("prepared",1,before=[asdict(FOREIGN)]),
            event("acknowledged",2,ack=asdict(WANTED)),
            event("readback_verified",3,readback=asdict(ACTUAL))]


def encoded(records):return "".join(json.dumps(row)+"\n" for row in records).encode()


def project(raw,current=CURRENT,expected=SCOPE,tx=TX,now=AT+timedelta(seconds=10)):
    return project_helper_receipt(raw,transaction_id=tx,expected=expected,current=current,now=now)


class ProjectionTests(unittest.TestCase):
    def assert_unresolved(self,result,historical=False):
        self.assertEqual(result["status"],"unresolved",result)
        self.assertIs(result["historical_receipt_verified"],historical)
        self.assertIs(result["current_identity_matches"],False)
        self.assertIs(result["ownership_verified"],False)
        self.assertIs(result["permissions_verified"],False)

    def test_complete_even_forged_plaintext_is_not_authority(self):
        # This chain is intentionally constructed in the test, not genuine
        # Core transport. Its coherent plaintext cannot prove ownership.
        result=project(encoded(chain()))
        self.assertEqual(result,{"basis":"local_plaintext_structural_consistency_only",
            "status":"structurally_consistent","historical_receipt_verified":True,
            "current_identity_matches":True,"ownership_verified":False,"permissions_verified":False})
        self.assert_unresolved(project(encoded(chain()),current=None),historical=True)

    def test_crash_and_terminal_conflict_or_unknown(self):
        for records in (chain()[:1],chain()[:2],
                        [*chain()[:1],event("unknown",2,reason="ack_missing")],
                        [*chain()[:2],event("unknown",3,reason="readback_mismatch")],
                        [*chain()[:1],event("conflict",2,reason="preexisting")]):
            self.assert_unresolved(project(encoded(records)))
        collision=replace(FOREIGN,timer=WANTED)
        self.assert_unresolved(project(encoded([event("prepared",1,before=[asdict(collision)]),
                                                event("conflict",2,reason="preexisting")])))
        self.assert_unresolved(project(encoded([event("prepared",1,before=[asdict(collision)]),*chain()[1:]])))

    def test_exact_scope_identity_tuple_and_freshness(self):
        raw=encoded(chain())
        for current in (replace(CURRENT,authorized=False),replace(CURRENT,scope=replace(SCOPE,actor="d"*32)),
                        replace(CURRENT,scope=replace(SCOPE,revision=8)),
                        replace(CURRENT,scope=replace(SCOPE,zone_id="other")),
                        replace(CURRENT,identity=replace(ACTUAL,registry_id="e"*32)),
                        replace(CURRENT,identity=replace(ACTUAL,entity_id="timer.other")),
                        replace(CURRENT,identity=replace(ACTUAL,timer=replace(WANTED,name="same display elsewhere"))),
                        replace(CURRENT,identity=replace(ACTUAL,timer=replace(WANTED,restore=False)),
                        ),
                        replace(CURRENT,observed_at=AT-timedelta(seconds=60)),
                        replace(CURRENT,observed_at=AT+timedelta(seconds=2)),
                        replace(CURRENT,observed_at=AT+timedelta(seconds=20)),
                        replace(CURRENT,observed_at=datetime(2026,1,1)),{"authorized":True}):
            self.assert_unresolved(project(raw,current=current),historical=True)
        for expected in (replace(SCOPE,actor="d"*32),replace(SCOPE,zone_id="other"),
                         replace(SCOPE,revision=8),replace(SCOPE,wanted=replace(WANTED,restore=False))):
            self.assert_unresolved(project(raw,expected=expected))
        self.assert_unresolved(project(raw,now=None),historical=True)
        self.assert_unresolved(project(raw,now=AT+timedelta(seconds=2)))

    def test_replay_reorder_unknown_fields_suffix_and_registry_reuse(self):
        good=chain()
        suffix=replace(WANTED,storage_id=WANTED.storage_id+"_2")
        wrong_scope=replace(SCOPE,revision=8)
        prior=replace(ACTUAL,timer=FOREIGN.timer,entity_id=FOREIGN.entity_id)
        malformed=[
          [good[1],good[0],good[2]],good+[good[-1]],good+[event("unknown",4,reason="ack_missing")],
          [good[0],event("acknowledged",2,ack=asdict(suffix)),good[2]],
          [good[0],event("acknowledged",2,scope=wrong_scope,ack=asdict(WANTED)),good[2]],
          [event("prepared",1,before=[asdict(FOREIGN),asdict(FOREIGN)]),*good[1:]],
          [event("prepared",1,before=[asdict(prior)]),*good[1:]],
          [event("prepared",1,before=[],extra=True),*good[1:]],
          [good[0],event("acknowledged",1,ack=asdict(WANTED)),good[2]],
          [good[0],event("unknown",2,reason="invented")],
          [*good[:2],{**good[2],"details":{**good[2]["details"],"schema":"other"}}],
          good+[{**good[0],"transaction_id":OTHER,"at":(AT+timedelta(seconds=4)).isoformat(),"extra":"no"}],
          good+[{**good[0],"transaction_id":OTHER}], # reordered unrelated time also fails
        ]
        for records in malformed:
            self.assert_unresolved(project(encoded(records)))

    def test_distinct_complete_transactions_cannot_claim_same_registry_uuid(self):
        later=[event("prepared",4,tx=OTHER,before=[asdict(FOREIGN)]),
               event("acknowledged",5,tx=OTHER,ack=asdict(WANTED)),
               event("readback_verified",6,tx=OTHER,readback=asdict(ACTUAL))]
        # Each coherent chain alone can pass purely structural inspection.
        fresh=replace(CURRENT,observed_at=AT+timedelta(seconds=7))
        self.assertTrue(project(encoded(later),current=fresh,tx=OTHER)["historical_receipt_verified"])
        duplicate=encoded(chain()+later)
        self.assert_unresolved(project(duplicate,current=fresh))
        self.assert_unresolved(project(duplicate,current=fresh,tx=OTHER))
        # Historical replacement of a storage name is not an immutable UUID
        # collision. It still cannot confer any authority on either receipt.
        replacement=replace(ACTUAL,registry_id="d"*32)
        later[-1]["details"]["readback"]=asdict(replacement)
        separate=encoded(chain()+later)
        first=project(separate,current=replace(fresh,identity=replacement))
        self.assert_unresolved(first,historical=True)
        second=project(separate,current=replace(fresh,identity=replacement),tx=OTHER)
        self.assertTrue(second["historical_receipt_verified"])
        self.assertTrue(second["current_identity_matches"])
        self.assertFalse(second["ownership_verified"])
        self.assertFalse(second["permissions_verified"])

    def test_prior_unresolved_name_blocks_later_structural_receipt(self):
        replacement=replace(ACTUAL,registry_id="d"*32)
        fresh=replace(CURRENT,identity=replacement,observed_at=AT+timedelta(seconds=7))
        later=[event("prepared",4,tx=OTHER,before=[]),event("acknowledged",5,tx=OTHER,ack=asdict(WANTED)),
               event("readback_verified",6,tx=OTHER,readback=asdict(replacement))]
        for prior in (chain()[:1],chain()[:2],
                      [chain()[0],event("unknown",2,reason="ack_missing")],
                      [*chain()[:2],event("unknown",3,reason="readback_mismatch")],
                      [chain()[0],event("conflict",2,reason="preexisting")]):
            with self.subTest(prior=prior[-1]["event"]):
                raw=encoded(prior+later);original=bytes(raw)
                self.assert_unresolved(project(raw,current=fresh,tx=OTHER))
                self.assert_unresolved(project(raw))
                self.assertEqual(raw,original)
        # Distinct internal names do not share an uncertain creation chain.
        wanted=replace(WANTED,storage_id="pilotsuite_other",name="pilotsuite_other")
        scope=replace(SCOPE,wanted=wanted)
        distinct=TimerIdentity(wanted,"timer.pilotsuite_other","d"*32)
        distinct_later=[event("prepared",4,tx=OTHER,scope=scope,before=[]),
                        event("acknowledged",5,tx=OTHER,scope=scope,ack=asdict(wanted)),
                        event("readback_verified",6,tx=OTHER,scope=scope,readback=asdict(distinct))]
        raw=encoded([chain()[0],event("unknown",2,reason="ack_missing"),*distinct_later])
        result=project(raw,current=replace(fresh,scope=scope,identity=distinct),expected=scope,tx=OTHER)
        self.assertTrue(result["historical_receipt_verified"]);self.assertTrue(result["current_identity_matches"])
        self.assertFalse(result["ownership_verified"]);self.assertFalse(result["permissions_verified"])

    def test_interleaving_and_tied_timestamps_do_not_reconcile_name(self):
        replacement=replace(ACTUAL,registry_id="d"*32)
        fresh=replace(CURRENT,identity=replacement,observed_at=AT+timedelta(seconds=7))
        later=[event("prepared",2,tx=OTHER,before=[]),event("acknowledged",5,tx=OTHER,ack=asdict(WANTED)),
               event("readback_verified",6,tx=OTHER,readback=asdict(replacement))]
        self.assert_unresolved(project(encoded([*chain()[:2],later[0],chain()[2],*later[1:]]),current=fresh,tx=OTHER))
        # Same timestamp, file order is the decisive chronological relation.
        later[0]=event("prepared",3,tx=OTHER,before=[])
        self.assert_unresolved(project(encoded([*chain()[:2],later[0],chain()[2],*later[1:]]),current=fresh,tx=OTHER))
        self.assertTrue(project(encoded([*chain(),*later]),current=fresh,tx=OTHER)["current_identity_matches"])

    def test_overlapping_same_name_claims_withheld_in_both_directions(self):
        replacement=replace(ACTUAL,registry_id="d"*32)
        fresh=replace(CURRENT,observed_at=AT+timedelta(seconds=9))
        later=[event("prepared",2,tx=OTHER,before=[]),event("acknowledged",3,tx=OTHER,ack=asdict(WANTED)),
               event("readback_verified",6,tx=OTHER,readback=asdict(replacement))]
        earlier=[event("prepared",1,before=[]),event("acknowledged",4,ack=asdict(WANTED)),
                 event("readback_verified",5,readback=asdict(ACTUAL))]
        for overlapping in ([earlier[0],later[0],event("unknown",3,tx=OTHER,reason="ack_missing"),*earlier[1:]],
                            [earlier[0],*later[:2],*earlier[1:],later[-1]]):
            raw=encoded(overlapping)
            self.assert_unresolved(project(raw,current=fresh))
            self.assert_unresolved(project(raw,current=replace(fresh,identity=replacement),tx=OTHER))
        # A previously completed chain is still historical structural evidence,
        # even when another name-reusing chain later becomes unresolved.
        self.assertTrue(project(encoded([*chain(),event("prepared",4,tx=OTHER,before=[]),
              event("unknown",5,tx=OTHER,reason="ack_missing")]),current=fresh)["historical_receipt_verified"])

    def test_entire_file_legacy_and_parse_limits(self):
        legacy={"type":"helper_transaction","event":"approved","transaction_id":OTHER,
            "release":"0.1.0-alpha.138","at":AT.isoformat(),"details":{"key":"arbitrary","outcome":"pending"}}
        good=encoded(chain())
        self.assert_unresolved(project(encoded([legacy]),tx=OTHER))
        self.assertTrue(project(encoded([legacy,*chain()]))["historical_receipt_verified"])
        self.assert_unresolved(project(encoded([{**legacy,"transaction_id":TX},*chain()])))
        dup=good.replace(b'"schema":',b'"schema":"wrong","schema":',1)
        duplicate_outer=good.replace(b'"type":',b'"type":"helper_transaction","type":',1)
        for raw in (None,b"",good[:-1],good+b"\n",b"garbage\n"+good,good+b"{}\n",dup,duplicate_outer,
                    good.replace(b'"restore": true',b'"restore": NaN',1),
                    b"x"*(MAX_BYTES+1)+b"\n",b" "*(MAX_LINE_BYTES+1)+b"\n"+good,
                    b"\xff\n"+good):
            self.assert_unresolved(project(raw))
        # Line cap independent of file-size cap; valid legacy envelopes with
        # unique timestamps and IDs must not cause a tail-only acceptance.
        old_lines=[{**legacy,"transaction_id":f"00000000-0000-4000-8000-{i:012x}",
                    "at":(AT-timedelta(seconds=MAX_LINES-i)).isoformat()} for i in range(MAX_LINES)]
        self.assert_unresolved(project(encoded(old_lines+chain())))


class SameJournalTests(unittest.IsolatedAsyncioTestCase):
    async def test_existing_lock_and_no_writes_or_repair(self):
        with tempfile.TemporaryDirectory() as root:
            path=Path(root);store=PlanStore(path,AuditLog(path,100))
            journal=path/"helper_transactions.jsonl"
            def args():
                now=datetime.now(UTC)
                return dict(transaction_id=TX,expected=SCOPE,current=replace(CURRENT,observed_at=now),now=now)
            missing=await store._project_helper_receipt(**args())
            self.assertFalse(missing["historical_receipt_verified"])
            self.assertFalse(journal.exists())
            # No new writer is introduced. Use the existing fsync writer only
            # in this fixture to demonstrate its exact same envelope/lock.
            for row in chain():
                await store.helper_transaction(row["event"],row["details"],TX)
                await asyncio.sleep(.001)
            before=journal.read_bytes()
            # Existing writer timestamps are real diagnostic time; the fresh
            # caller-supplied fixture observation follows them. Use the same
            # actual PlanStore lock, with no writes by the reader.
            async with store._lock:
                pending=asyncio.create_task(store._project_helper_receipt(**args()))
                await asyncio.sleep(0)
                self.assertFalse(pending.done())
            result=await pending
            self.assertTrue(result["historical_receipt_verified"])
            self.assertTrue(result["current_identity_matches"])
            self.assertFalse(result["ownership_verified"])
            self.assertEqual(journal.read_bytes(),before)
            # A lost ACK after the first completed receipt blocks a later
            # same-name creation even with a distinct coherent UUID. Neither
            # projection rewrites the existing journal or extends permissions.
            third="33333333-3333-4333-8333-333333333333"
            replacement=replace(ACTUAL,registry_id="d"*32)
            for row in [event("prepared",4,tx=OTHER,before=[]),event("unknown",5,tx=OTHER,reason="ack_missing"),
                        event("prepared",6,tx=third,before=[]),event("acknowledged",7,tx=third,ack=asdict(WANTED)),
                        event("readback_verified",8,tx=third,readback=asdict(replacement))]:
                await store.helper_transaction(row["event"],row["details"],row["transaction_id"])
                await asyncio.sleep(.001)
            before=journal.read_bytes();now=datetime.now(UTC)
            denied=await store._project_helper_receipt(transaction_id=third,expected=SCOPE,
                current=replace(CURRENT,identity=replacement,observed_at=now),now=now)
            self.assertFalse(denied["historical_receipt_verified"]);self.assertFalse(denied["current_identity_matches"])
            self.assertFalse(denied["ownership_verified"]);self.assertFalse(denied["permissions_verified"])
            self.assertEqual(journal.read_bytes(),before)
            journal.write_bytes(before+b"unterminated")
            self.assertFalse((await store._project_helper_receipt(**args()))["historical_receipt_verified"])
            self.assertEqual(journal.read_bytes(),before+b"unterminated")
            journal.write_bytes(b"x"*(MAX_BYTES+1))
            self.assertFalse((await store._project_helper_receipt(**args()))["historical_receipt_verified"])
            self.assertEqual(journal.stat().st_size,MAX_BYTES+1)
            journal.unlink()
            unrelated=path/"unrelated.jsonl";unrelated.write_bytes(before)
            journal.symlink_to(unrelated)
            self.assertFalse((await store._project_helper_receipt(**args()))["historical_receipt_verified"])
            self.assertEqual(unrelated.read_bytes(),before)
