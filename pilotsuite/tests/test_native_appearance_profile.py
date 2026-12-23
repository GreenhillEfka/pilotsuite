import importlib
from copy import deepcopy
from unittest import IsolatedAsyncioTestCase
from types import SimpleNamespace
from unittest.mock import AsyncMock,patch
from test_afterrun_review import package
profile=importlib.import_module(package.__name__+'.native_appearance_profile')
A='a'*32;B='b'*32

class AppearanceTest(IsolatedAsyncioTestCase):
    def setUp(self):
        self.storage=None;self.writes=0;self.allowed=True;self.fail=False
        async def read():return deepcopy(self.storage)
        async def save(value):
            self.writes+=1
            if not self.fail:self.storage=deepcopy(value)
        async def current():return self.allowed
        self.current=current;self.owner=profile.AppearanceProfiles(SimpleNamespace(async_load=read,async_save=save),read)
    async def get(self,actor=A,save=None):return await self.owner.resolve(actor,save=save,still_authorized=self.current)
    async def test_same_user_persists_and_other_user_never_reads_it(self):
        self.assertEqual(await self.get(),{'schema':profile.SCHEMA,**profile.default()});self.assertEqual(self.writes,0)
        self.assertEqual(await self.get(save={'theme':'dark','density':'compact','expected_revision':0}),
                         {'schema':profile.SCHEMA,'theme':'dark','density':'compact','revision':1})
        self.assertEqual(await self.get(B),{'schema':profile.SCHEMA,**profile.default()})
        self.assertEqual((await self.get())['theme'],'dark')
        self.assertIsNone(await self.get(save={'theme':'light','density':'compact','expected_revision':0}))
        self.assertEqual(self.writes,1)
    async def test_no_write_unconfirmed_or_corrupt_or_revoked(self):
        self.allowed=False;self.assertIsNone(await self.get(save={'theme':'dark','density':'compact','expected_revision':0}))
        self.allowed=True;self.storage={'schema':'unknown','profiles':{}};self.assertIsNone(await self.get())
        self.assertEqual(self.writes,0);self.assertEqual(self.storage['schema'],'unknown')
    async def test_readback_failure_not_reported_saved(self):
        self.fail=True;self.assertIsNone(await self.get(save={'theme':'dark','density':'compact','expected_revision':0}))
        self.assertIsNone(self.storage);self.assertEqual(self.writes,1)
    async def test_revocation_after_load_and_concurrent_revision(self):
        self.current=AsyncMock(side_effect=[True,False]);self.assertIsNone(await self.get(save={'theme':'dark','density':'compact','expected_revision':0}))
        self.assertEqual(self.writes,0)

    async def test_private_savepoint_preview_restore_and_single_use(self):
        session=object();other=object()
        async def point(op,receipt=None,actor=A,conn=session):
            return await self.owner.savepoint(actor,conn,operation=op,receipt=receipt,still_authorized=self.current)
        self.assertIsNone(await point('create',{'expected_revision':0}))
        await self.get(save={'theme':'dark','density':'compact','expected_revision':0})
        first=await point('create',{'expected_revision':1});key=first['created'];self.assertEqual(len(first['points']),1)
        await self.get(save={'theme':'light','density':'comfortable','expected_revision':1})
        preview=await point('preview',{'expected_revision':2,'point':key});token=preview['preview']['token']
        self.assertEqual(preview['preview']['from'],{'theme':'light','density':'comfortable'});self.assertEqual(self.writes,3)
        self.assertEqual((await point('list',actor=B))['points'],[])
        receipt={'expected_revision':2,'point':key,'token':token,'confirmed':True}
        self.assertIsNone(await point('restore',receipt,conn=other));self.assertIsNone(await point('restore',receipt|{'confirmed':False}))
        restored=await point('restore',receipt);self.assertEqual(restored['profile']['theme'],'dark');self.assertEqual(restored['profile']['revision'],3)
        self.assertIsNone(await point('restore',receipt));self.assertEqual(self.writes,4)
        self.assertEqual((await self.get())['density'],'compact');self.assertEqual(len((await point('list'))['points']),1)
    async def test_stale_preview_and_failed_persistence_never_restore(self):
        session=object()
        async def point(op,receipt=None):return await self.owner.savepoint(A,session,operation=op,receipt=receipt,still_authorized=self.current)
        await self.get(save={'theme':'dark','density':'compact','expected_revision':0})
        first=await point('create',{'expected_revision':1});key=first['created']
        await self.get(save={'theme':'light','density':'comfortable','expected_revision':1})
        preview=await point('preview',{'expected_revision':2,'point':key});token=preview['preview']['token']
        await self.get(save={'theme':'auto','density':'comfortable','expected_revision':2})
        self.assertIsNone(await point('restore',{'expected_revision':3,'point':key,'token':token,'confirmed':True}))
        latest=await point('preview',{'expected_revision':3,'point':key});self.fail=True
        self.assertIsNone(await point('restore',{'expected_revision':3,'point':key,'token':latest['preview']['token'],'confirmed':True}))
        self.assertEqual((await self.get())['theme'],'auto')

    async def test_preview_expiry_and_limit_preserve_existing_points(self):
        session=object()
        async def point(op,receipt=None):return await self.owner.savepoint(A,session,operation=op,receipt=receipt,still_authorized=self.current)
        await self.get(save={'theme':'dark','density':'compact','expected_revision':0})
        for _ in range(profile.MAX_SAVEPOINTS):await point('create',{'expected_revision':1})
        self.assertIsNone(await point('create',{'expected_revision':1}));self.assertEqual(len((await point('list'))['points']),profile.MAX_SAVEPOINTS)
        key=(await point('list'))['points'][0]['id'];await self.get(save={'theme':'auto','density':'comfortable','expected_revision':1})
        with patch.object(profile,'monotonic',return_value=10):
            preview=await point('preview',{'expected_revision':2,'point':key})
        with patch.object(profile,'monotonic',return_value=131):
            self.assertIsNone(await point('restore',{'expected_revision':2,'point':key,'token':preview['preview']['token'],'confirmed':True}))
        self.assertEqual((await self.get())['theme'],'auto')
