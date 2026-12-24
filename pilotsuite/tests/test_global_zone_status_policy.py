"""Exact policy lifecycle; real native automation is separately staged."""
import asyncio
import copy
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace as N
import unittest

P=run_path(str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/global_zone_status_policy.py'))
Policy=P['GlobalZoneStatusPolicy']


class Store:
    def __init__(self):
        self.data=None
        self.fail=False
        self.on_save=None

    async def async_load(self):return copy.deepcopy(self.data)
    async def async_save(self,value):
        if self.on_save:self.on_save()
        if self.fail:raise OSError('fixture')
        self.data=copy.deepcopy(value)


class PolicyTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.anchor='binary_sensor.anchor'
        self.other='binary_sensor.other'
        self.admin=N(id='admin',valid=True)
        self.reader=N(id='reader',valid=False)
        self.users={'admin':self.admin,'reader':self.reader}
        self.scope_rev={self.anchor:'a'*64,self.other:'b'*64}
        self.states={self.anchor:'on',self.other:'off'}
        self.running=True
        self.store=Store()
        self.make()

    def make(self):
        async def principal(connection):return self.users.get(connection.user)
        async def owner(actor):return self.users.get(actor)
        self.policy=Policy(self.store,principal=principal,owner=owner,scope=lambda actor,anchor:self.scope_rev.get(anchor),
            serving=lambda:self.running,valid_user=lambda actor:bool(actor and actor.valid),presence=self.states.get)
        self.conn=N(user='admin')

    async def command(self,operation,revision=None,confirmed=False,anchor=None,**kwargs):
        return await self.policy.command(self.conn,anchor or self.anchor,operation,revision,confirmed,**kwargs)

    async def enroll(self):
        status=await self.command('status')
        result=await self.command('enroll',status['revision'],True)
        self.assertEqual(result['status'],'active')
        return result

    async def read(self,anchor=None,user=None,parent=None):
        return await self.policy.read(anchor or self.anchor,N(user_id=user,parent_id=parent))

    async def test_exact_global_opt_in_direct_acl_and_unknown(self):
        self.assertIsNone(await self.read())
        status=await self.command('status')
        self.assertTrue(status['global_system_access'])
        self.assertIsNone(await self.command('enroll',status['revision'],False))
        self.assertIsNone(await self.command('enroll','a'*64,True))
        ready=await self.enroll()
        for parent in (None,'automation-context'):
            self.assertEqual(await self.read(parent=parent),{'scope_valid':True,'presence':'on'})
        self.assertEqual(await self.read(user='admin'),{'scope_valid':True,'presence':'on'})
        self.assertIsNone(await self.read(user='reader'));self.assertIsNone(await self.read(user='admin',parent='inherited'))
        self.assertIsNone(await self.read(anchor=self.other))
        self.states[self.anchor]='unavailable'
        self.assertEqual(await self.read(),{'scope_valid':True,'presence':'unknown'})
        self.assertEqual(set(self.store.data['policies'][self.anchor]),{'owner','scope_revision','nonce'})
        revoked=await self.command('revoke',ready['revision'],True)
        self.assertEqual(revoked['status'],'not_enrolled')
        self.assertIsNone(await self.read())

    async def test_scope_and_owner_revocation_no_resurrection(self):
        await self.enroll()
        self.scope_rev[self.anchor]='c'*64
        self.assertIsNone(await self.read())
        self.scope_rev[self.anchor]='a'*64
        self.assertIsNone(await self.read())
        await self.enroll()
        self.policy.invalidate_owner('admin')
        self.assertIsNone(await self.read())
        await self.enroll()
        self.policy.invalidate_scope(self.scope_rev.get,changed_anchor=self.anchor)
        self.assertIsNone(await self.read())
        await self.enroll()
        self.admin.valid=False
        self.assertIsNone(await self.read())
        self.admin.valid=True
        self.assertIsNone(await self.read())

    async def test_direct_caller_replacement_during_owner_lookup(self):
        await self.enroll()
        original=self.policy.owner;entered=asyncio.Event();resume=asyncio.Event()
        reads=[];self.policy.presence=lambda anchor:(reads.append(anchor),self.states.get(anchor))[1]
        for changed in ('direct','unrelated'):
            self.users['direct']=N(id='direct',valid=True)
            entered.clear();resume.clear()
            async def owner(actor):
                if actor=='admin':entered.set();await resume.wait()
                return await original(actor)
            self.policy.owner=owner
            pending=asyncio.create_task(self.read(user='direct'))
            await asyncio.wait_for(entered.wait(),1)
            if changed=='direct':self.users['direct']=N(id='direct',valid=False)
            self.policy.invalidate_owner(changed)
            resume.set();self.assertIsNone(await pending,changed)
            self.assertEqual(reads,[],'no presence observation on stale generation')
            self.policy.owner=original
            # Another user's update is not a revocation of the enrolled owner.
            self.assertEqual(await self.read(user='admin'),{'scope_valid':True,'presence':'on'})
            self.assertEqual(reads,[self.anchor]);reads.clear()
            if changed=='direct':
                self.assertIsNone(await self.read(user='direct'));self.assertEqual(reads,[])
            else:
                self.assertEqual(await self.read(user='direct'),{'scope_valid':True,'presence':'on'});reads.clear()

    async def test_store_failure_and_boot_default_deny(self):
        ready=await self.enroll()
        self.store.fail=True
        self.assertIsNone(await self.command('revoke',ready['revision'],True))
        self.assertIsNone(await self.read())
        self.store.fail=False
        self.make() # persisted prior record must not reactivate
        self.assertIsNone(await self.read())
        self.assertEqual((await self.command('status'))['status'],'reconfirm')
        await self.enroll();self.policy.stop();self.assertIsNone(await self.read())

    async def test_late_enrollment_save_and_invalidated_generation(self):
        status=await self.command('status');live=True
        def closed():
            nonlocal live
            live=False
        self.store.on_save=closed
        self.assertIsNone(await self.command('enroll',status['revision'],True,live=lambda:live))
        self.assertIsNone(await self.read())
        live=True;self.store.on_save=lambda:self.policy.invalidate_owner('admin')
        status=await self.command('status')
        self.assertIsNone(await self.command('enroll',status['revision'],True,live=lambda:live))
        self.assertIsNone(await self.read())

    async def test_corrupt_storage_denied(self):
        self.store.data={'schema':1,'policies':{self.anchor:{'owner':'admin','scope_revision':'not-hex','nonce':'abc'}}}
        self.assertIsNone(await self.command('status'))
        self.assertIsNone(await self.read())
