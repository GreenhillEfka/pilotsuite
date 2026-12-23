from pathlib import Path
from runpy import run_path
import asyncio
from copy import deepcopy
import unittest

mod=run_path(str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/shared_anatomy_slots.py'))
Proof, Coordinator=mod['RosterProof'],mod['SharedAnatomySlots']
id_of=lambda i: 'registry:'+format(i,'032x')


class FakeStore:
    def __init__(self):
        self.data=None
        self.writes=0
        self.corrupt=False
    async def async_load(self):
        return deepcopy(self.data)
    async def async_save(self,value):
        self.writes+=1
        self.data=deepcopy(value)
        if self.corrupt:
            self.data['schema']=9


class SharedAnatomySlotsTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.store=FakeStore()
        self.slots=Coordinator(self.store,read_persisted=self.store.async_load)
        self.actor='a'*64
        self.instance='f'*64
        self.ids=(id_of(8),id_of(4))
        self.complete=True
        self.active=True
    async def authorize(self):
        return Proof(self.instance,self.actor,self.ids,self.complete) if self.active else None

    async def test_same_instance_cross_actor_cas_tombstone_and_neutral_overflow(self):
        missing=await self.slots.read(authorize=self.authorize)
        self.assertEqual(missing['revision'],'missing')
        self.assertIsNone(await self.slots.reconcile(expected_revision='missing',authorize=self.authorize))
        self.assertEqual(self.store.writes,0)
        async def other():
            return Proof(self.instance,'b'*64,tuple(reversed(self.ids)),True)
        results=await asyncio.gather(self.slots.reconcile(expected_revision='missing',authorize=self.authorize,explicitly_requested=True),
                                     self.slots.reconcile(expected_revision='missing',authorize=other,explicitly_requested=True))
        self.assertEqual(sorted(row['status'] for row in results),['conflict','ready'])
        self.assertEqual(self.store.writes,1)
        first=await self.slots.read(authorize=self.authorize)
        second=await self.slots.read(authorize=other)
        self.assertNotEqual(first['scope'],second['scope'])
        self.assertEqual(first['record'],second['record'])
        initial=first['record']['assignments']
        self.ids=(id_of(8),id_of(1),*tuple(id_of(i) for i in range(10,30)))
        added=await self.slots.reconcile(expected_revision=first['revision'],authorize=self.authorize,explicitly_requested=True)
        self.assertEqual(len(self.store.data['assignments']),13)
        self.assertIn(initial[0],self.store.data['assignments']) # tombstone, not sent
        self.assertNotIn(initial[0],added['record']['assignments'])
        self.assertIn(initial[1],added['record']['assignments'])
        self.assertIn([id_of(1),2],added['record']['assignments'])
        self.assertNotIn(id_of(29),[row[0] for row in added['record']['assignments']])

    async def test_partial_roster_and_wrong_instance_never_write_or_disclose(self):
        self.complete=False
        result=await self.slots.reconcile(expected_revision='missing',authorize=self.authorize,explicitly_requested=True)
        self.assertEqual(result['status'],'incomplete')
        self.assertEqual(self.store.writes,0)
        self.complete=True
        ready=await self.slots.reconcile(expected_revision='missing',authorize=self.authorize,explicitly_requested=True)
        self.ids=(id_of(8),);self.complete=False
        read=await self.slots.read(authorize=self.authorize)
        self.assertEqual(read['record']['assignments'],[[id_of(8),1]])
        self.instance='e'*64
        rejected=await self.slots.read(authorize=self.authorize)
        self.assertEqual(rejected['status'],'conflict')
        self.assertIsNone(rejected['record'])
        self.assertEqual(self.store.writes,1)
        self.assertIn('meshRevision',ready['record'])

    async def test_revoked_authority_before_write_and_uncertain_readback(self):
        calls=0
        async def revoked():
            nonlocal calls
            calls+=1
            return Proof(self.instance,self.actor,self.ids,True) if calls==1 else None
        self.assertIsNone(await self.slots.reconcile(expected_revision='missing',authorize=revoked,explicitly_requested=True))
        self.assertEqual(self.store.writes,0)
        self.store.corrupt=True
        failed=await self.slots.reconcile(expected_revision='missing',authorize=self.authorize,explicitly_requested=True)
        self.assertEqual(failed['status'],'uncertain')
        self.assertIsNone(failed['record'])
        self.assertEqual(self.store.writes,1)
        self.assertEqual((await self.slots.read(authorize=self.authorize))['status'],'conflict')

    async def test_role_revoked_during_save_never_returns_late_record(self):
        original=self.store.async_save
        async def save(value):
            await original(value)
            self.active=False
        self.store.async_save=save
        self.assertIsNone(await self.slots.reconcile(expected_revision='missing',authorize=self.authorize,explicitly_requested=True))
        self.assertEqual(self.store.writes,1)
        self.assertIsNone(await self.slots.read(authorize=self.authorize))
        self.assertFalse(mod['SHARED_ANATOMY_APPROVED_CORE'])
        self.assertIsNone(mod['create_native_shared_anatomy_store'](None,'2026.12.3'))
