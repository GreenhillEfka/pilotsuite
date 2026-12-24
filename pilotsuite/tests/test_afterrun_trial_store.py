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
            return dict(binding=binding,baseline=10,grid=(5,30,1),helper_reported='2026-01-01T00:00:00+00:00',
                        config={'id':'fixture'},native_rule_id='fixture',path='action/1/then/0') if allow else None
        return auth

    async def start(self,*,actor,candidate,days,authorize,session='session'):
        opened=await self.store.open(actor=actor,session=session,authorize=authorize)
        if opened is None:return None
        return await self.store.start(actor=actor,session=session,candidate=candidate,days=days,
                                      expected_basis=opened[1]['digest'],authorize=authorize)

    async def open_trial(self,store,*,actor,authorize):
        opened=await store.open(actor=actor,session='session',authorize=authorize)
        return opened[0] if opened is not None else None

    async def test_parallel_zones_actors_and_restore(self):
        a,b=self.authorize(A),self.authorize(B)
        one=await self.start(actor='one',candidate=5,days=2,authorize=a)
        two=await self.start(actor='one',candidate=6,days=2,authorize=b)
        other=await self.start(actor='two',candidate=7,days=2,authorize=a)
        self.assertEqual((one.candidate,two.candidate,other.candidate),(5,6,7))
        store=TrialStore(self.storage,lambda:self.now,cap=3)
        self.assertEqual(await self.open_trial(store,actor='one',authorize=a),one)
        self.assertEqual(await self.open_trial(store,actor='two',authorize=a),other)
        self.assertIsNone(await self.open_trial(store,actor='two',authorize=b))

    async def test_revision_and_authorization_noop_repetition(self):
        a=self.authorize(A)
        trial=await self.start(actor='one',candidate=5,days=2,authorize=a)
        self.now+=timedelta(days=1)
        self.assertEqual(await self.start(actor='one',candidate=5,days=2,authorize=a),trial)
        self.assertIsNone(await self.start(actor='one',candidate=5,days=14,authorize=a))
        self.assertIsNone(await self.open_trial(self.store,actor='one',authorize=self.authorize(A,False)))
        changed=self.authorize(A[:2]+('r2',)+A[3:])
        self.assertIsNone(await self.open_trial(self.store,actor='one',authorize=changed))
        self.assertIsNone(await self.start(actor='one',candidate=5,days=2,authorize=changed))
        self.assertEqual(self.storage.writes,1)

    async def test_cap_preserves_active_rows(self):
        a=self.authorize(A)
        for actor in ('one','two','three'):
            self.assertIsNotNone(await self.start(actor=actor,candidate=5,days=1,authorize=a))
        self.assertIsNone(await self.start(actor='four',candidate=5,days=1,authorize=a))
        self.now+=timedelta(days=15)
        self.assertIsNotNone(await self.start(actor='four',candidate=5,days=1,authorize=a))
        self.assertEqual(len(self.storage.saved['rows']),1)

    async def test_invalid_stored_times(self):
        authorize=self.authorize(A)
        self.assertIsNotNone(await self.start(actor='one',candidate=5,days=2,authorize=authorize))
        row=next(iter(self.storage.saved['rows'].values()))
        for field in ('starts','expires'):
            original=row[field]
            for bad in ('2026-01-01T04:20:00','not an ISO time'):
                row[field]=bad
                self.assertIsNone(await self.open_trial(self.store,actor='one',authorize=authorize))
                self.assertIsNone(await self.start(actor='one',candidate=5,days=2,authorize=authorize))
            row[field]=original
        self.assertEqual(self.storage.writes,1)

    async def test_authorization_changed_during_storage_save(self):
        original=self.authorize(A)
        changed=self.authorize(A[:2]+('r2',)+A[3:])
        async def auth(actor):
            return await (changed if self.storage.writes else original)(actor)
        self.assertIsNone(await self.start(actor='one',candidate=5,days=2,authorize=auth))
        self.assertEqual(self.storage.writes,1)
        self.assertIsNone(await self.open_trial(self.store,actor='one',authorize=auth))

    async def test_native_request_is_private_explicit_and_never_reports_effect(self):
        module=importlib.import_module(package.__name__+'.afterrun_trial_store')
        request={'operation':'open','anchor':A[0],'rule':A[1],'helper':A[3],
                 'path':'action/1/then/0'}

        async def resolve(anchor,rule,helper,path):
            if (anchor,rule,helper,path)!=(A[0],A[1],A[3],request['path']):
                return None
            return await self.authorize(A)('one')

        async def call(data,actor='one'):
            return await module.afterrun_trial_request(data,actor=actor,session='session',resolve=resolve,
                trials=self.store,now=lambda:self.now)

        self.assertEqual(await call(request),{'state':'basis_capability_required'})
        marked=dict(request,basis_protocol=1)
        opened=await call(marked);self.assertFalse(opened['available']);self.assertEqual(opened['basis_protocol'],1)
        basis=opened['basis']['digest']
        legacy_start=dict(request,operation='start',candidate=5,days=2,expected_basis=basis)
        import asyncio
        async with self.store.lock:
            self.assertIsNone(await asyncio.wait_for(call(legacy_start),timeout=1))
            self.assertIsNone(await asyncio.wait_for(call(dict(legacy_start,basis_protocol=True)),timeout=1))
        for protocol in (True,False,0,2,'1',None):
            self.assertIsNone(await call(dict(request,basis_protocol=protocol)))
            self.assertIsNone(await call(dict(legacy_start,basis_protocol=protocol)))
        self.assertIsNone(await call(dict(marked,days=2)))
        self.assertIsNone(await call(dict(marked,operation='start',candidate=5,days=2,path='action/0')))
        self.assertEqual(self.storage.writes,0)
        started=await call(dict(legacy_start,basis_protocol=1))
        self.assertEqual(started['state'],'metadata_only')
        self.assertFalse(started['applied'])
        self.assertEqual(started['observed_count'],0)
        self.assertNotIn('binding',started)
        self.assertEqual({k:v for k,v in (await call(marked)).items() if k!='basis'},started)
        active=await call(request);self.assertEqual(active,{k:v for k,v in started.items() if k!='basis_protocol'})
        self.assertEqual(await call(request,actor='two'),{'state':'basis_capability_required'})
        self.assertFalse((await call(marked,actor='two'))['available'])
        self.assertEqual(self.storage.writes,1)
        self.now+=timedelta(days=2)
        expired=await call(request)
        self.assertEqual(expired,{**active,'state':'read_only_history','reason':'basis_capability_required'})
        current=await call(marked)
        self.assertEqual(current['state'],'expired');self.assertEqual(current['basis_protocol'],1);self.assertIn('basis',current)
        self.assertIsNone(await call(legacy_start))
        self.assertEqual(self.storage.writes,1)

    async def test_expected_basis_is_exact_session_current_loaded_binding_and_timestamp(self):
        scope=await self.authorize(A)('one')
        async def live(_actor):return scope
        opened=await self.store.open(actor='one',session='session',authorize=live)
        digest=opened[1]['digest']
        self.assertEqual(opened[1],{'digest':digest,'minutes':10,'grid':[5,30,1],'reported':'2026-01-01T00:00:00+00:00'})
        async def try_start(**changes):
            return await self.store.start(**(dict(actor='one',session='session',candidate=5,days=2,
                expected_basis=digest,authorize=live)|changes))
        self.assertIsNone(await try_start(expected_basis='0'*64))
        self.assertIsNone(await try_start(actor='two'))
        self.assertIsNone(await try_start(session='new-session'))
        original=scope.copy()
        for change in ({'baseline':12},{'helper_reported':'2026-01-01T00:00:00.000001+00:00'},
                       {'binding':A[:2]+('r2',)+A[3:]},{'grid':(5,31,1)},
                       {'config':{'id':'changed'}}):
            scope.update(change);self.assertIsNone(await try_start());scope.clear();scope.update(original)
        self.assertEqual(self.storage.writes,0)
        first=await try_start();self.assertIsNotNone(first)
        self.assertEqual(await try_start(),first)
        self.assertIsNone(await try_start(days=3))
        self.assertIsNone(await try_start(candidate=6))
        self.assertEqual(self.storage.writes,1)
