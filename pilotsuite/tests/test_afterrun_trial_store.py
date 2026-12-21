import importlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import types
import unittest

package=types.ModuleType('fixture_afterrun_trial_store')
package.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components'/'pilotsuite_single_action')]
sys.modules[package.__name__]=package
TrialStore=importlib.import_module(package.__name__+'.afterrun_trial_store').TrialStore
A=('binary_sensor.a','automation.rule','r1','input_number.h','timer.t')
B=('binary_sensor.b','automation.other','r1','input_number.i','timer.u')


class Storage:
    saved=None
    writes=0

    async def async_load(self):
        return self.saved

    async def async_save(self,value):
        self.saved=value
        self.writes+=1


class TrialStoreTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.now=datetime(2026,1,1,tzinfo=timezone.utc)
        self.storage=Storage()
        self.store=TrialStore(self.storage,lambda:self.now,cap=3)

    def authorize(self,binding,allow=True):
        async def auth(actor):
            return dict(binding=binding,baseline=10,grid=(5,30,1),helper_reported='initial') if allow else None
        return auth

    async def test_parallel_zones_actors_and_restore(self):
        a,b=self.authorize(A),self.authorize(B)
        one=await self.store.start(actor='one',candidate=5,days=2,authorize=a)
        two=await self.store.start(actor='one',candidate=6,days=2,authorize=b)
        other=await self.store.start(actor='two',candidate=7,days=2,authorize=a)
        self.assertEqual((one.candidate,two.candidate,other.candidate),(5,6,7))
        store=TrialStore(self.storage,lambda:self.now,cap=3)
        self.assertEqual(await store.open(actor='one',authorize=a),one)
        self.assertEqual(await store.open(actor='two',authorize=a),other)
        self.assertIsNone(await store.open(actor='two',authorize=b))

    async def test_revision_and_authorization_noop_repetition(self):
        a=self.authorize(A)
        trial=await self.store.start(actor='one',candidate=5,days=2,authorize=a)
        self.now+=timedelta(days=1)
        self.assertEqual(await self.store.start(actor='one',candidate=5,days=14,authorize=a),trial)
        self.assertIsNone(await self.store.open(actor='one',authorize=self.authorize(A,False)))
        changed=self.authorize(A[:2]+('r2',)+A[3:])
        self.assertIsNone(await self.store.open(actor='one',authorize=changed))
        self.assertIsNone(await self.store.start(actor='one',candidate=5,days=2,authorize=changed))
        self.assertEqual(self.storage.writes,1)

    async def test_cap_preserves_active_rows(self):
        a=self.authorize(A)
        for actor in ('one','two','three'):
            self.assertIsNotNone(await self.store.start(actor=actor,candidate=5,days=1,authorize=a))
        self.assertIsNone(await self.store.start(actor='four',candidate=5,days=1,authorize=a))
        self.now+=timedelta(days=15)
        self.assertIsNotNone(await self.store.start(actor='four',candidate=5,days=1,authorize=a))
        self.assertEqual(len(self.storage.saved['rows']),1)

    async def test_invalid_stored_times(self):
        authorize=self.authorize(A)
        self.assertIsNotNone(await self.store.start(actor='one',candidate=5,days=2,authorize=authorize))
        row=next(iter(self.storage.saved['rows'].values()))
        for field in ('starts','expires'):
            original=row[field]
            for bad in ('2026-01-01T04:20:00','not an ISO time'):
                row[field]=bad
                self.assertIsNone(await self.store.open(actor='one',authorize=authorize))
                self.assertIsNone(await self.store.start(actor='one',candidate=5,days=2,authorize=authorize))
            row[field]=original
        self.assertEqual(self.storage.writes,1)

    async def test_authorization_changed_during_storage_save(self):
        original=self.authorize(A)
        changed=self.authorize(A[:2]+('r2',)+A[3:])
        async def auth(actor):
            return await (changed if self.storage.writes else original)(actor)
        self.assertIsNone(await self.store.start(actor='one',candidate=5,days=2,authorize=auth))
        self.assertEqual(self.storage.writes,1)
        self.assertIsNone(await self.store.open(actor='one',authorize=auth))

    async def test_native_request_is_private_explicit_and_never_reports_effect(self):
        module=importlib.import_module(package.__name__+'.afterrun_trial_store')
        request={'operation':'open','anchor':A[0],'rule':A[1],'helper':A[3],
                 'path':'action/1/then/0'}

        async def resolve(anchor,rule,helper,path):
            if (anchor,rule,helper,path)!=(A[0],A[1],A[3],request['path']):
                return None
            return await self.authorize(A)('one')

        async def call(data,actor='one'):
            return await module.afterrun_trial_request(data,actor=actor,resolve=resolve,
                trials=self.store,now=lambda:self.now)

        self.assertEqual(await call(request),{'available':False})
        self.assertIsNone(await call(dict(request,days=2)))
        self.assertIsNone(await call(dict(request,operation='start',candidate=5,days=2,path='action/0')))
        self.assertEqual(self.storage.writes,0)
        started=await call(dict(request,operation='start',candidate=5,days=2))
        self.assertEqual(started['state'],'metadata_only')
        self.assertFalse(started['applied'])
        self.assertEqual(started['observed_count'],0)
        self.assertNotIn('binding',started)
        self.assertEqual(await call(request),started)
        self.assertEqual(await call(request,actor='two'),{'available':False})
        self.assertEqual(self.storage.writes,1)
