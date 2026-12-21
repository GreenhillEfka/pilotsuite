import asyncio
from dataclasses import replace
import importlib
from pathlib import Path
import sys
import tempfile
import types
import unittest

package=types.ModuleType("ps_save_receipt_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components"/"pilotsuite_single_action")]
sys.modules[package.__name__]=package
receipt=importlib.import_module(package.__name__+".managed_scene_receipts")
save=importlib.import_module(package.__name__+".managed_scene_save")


class SceneSaveReceiptTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store=save.ManagedSceneStore(Path(tmp.name))
        self.now=900
        self.owner=receipt.Principal(object(),"owner","refresh")
        self.preview=save.Preview("owner","refresh","work","rev",{
            "light.a":save.ScopeBinding("registry_a","binding_1"),
        },{"light.a":{"state":"off"}})
        self.book=receipt.SceneSaveReceipts(self.store,clock=lambda:self.now)
        self.current=self.preview
        self.authorized=self.owner
        self.writes=0

    def issue(self):
        return self.book.issue(self.owner,self.preview,name="Meine Szene",selected=["light.a"]).receipt

    async def confirm(self,token,**changes):
        async def resolve(*_):return self.authorized,self.current
        async def persist(fn):
            self.writes+=1
            return fn()
        kwargs=dict(principal=self.owner,receipt=token,route=receipt._ROUTE,zone="work",
                    confirmed=True,resolve_current=resolve,run_storage=persist)
        return await self.book.confirm(**(kwargs|changes))

    async def test_exact_session_original_preview_and_concurrent_one_shot(self):
        token=self.issue()
        forbidden=replace(self.owner,connection=object())
        bad=await self.confirm(token,principal=forbidden)
        self.assertEqual(bad.status,"unavailable")
        self.preview.targets["light.a"]["state"]="on"
        original=replace(self.current,targets={"light.a":{"state":"off"}})
        self.current=original
        a,b=await asyncio.gather(self.confirm(token),self.confirm(token))
        self.assertEqual({a.status,b.status},{"stored_registration_pending","unavailable"})
        self.assertEqual(self.writes,1)
        self.assertEqual(self.store.list()[0].targets["registry_a"]["state"],{"state":"off"})

    async def test_ttl_wrong_route_and_changed_auth_consume(self):
        token=self.issue()
        self.now+=30
        self.assertEqual((await self.confirm(token)).status,"refresh_required")
        token=self.issue()
        self.assertEqual((await self.confirm(token,route="foreign")).status,"refresh_required")
        self.assertEqual((await self.confirm(token)).status,"unavailable")
        token=self.issue()
        self.authorized=replace(self.owner,refresh="different")
        self.assertEqual((await self.confirm(token)).status,"refresh_required")
        self.assertEqual(self.writes,0)

    async def test_uncertain_commit_reports_uid_never_retries(self):
        token=self.issue()
        async def fail_after_commit(fn):
            self.writes+=1;fn();raise OSError("fixture transport")
        result=await self.confirm(token,run_storage=fail_after_commit)
        self.assertEqual(result.status,"storage_unconfirmed")
        self.assertEqual(self.store.list()[0].uid,result.scene_uid)
        self.assertEqual((await self.confirm(token)).status,"unavailable")
        self.assertEqual(self.writes,1)

    async def test_replaced_or_changed_preview_never_inserts(self):
        first=self.issue()
        token=self.issue()
        self.assertEqual((await self.confirm(first)).status,"unavailable")
        self.current=replace(self.current,config_revision="other")
        self.assertEqual((await self.confirm(token)).status,"refresh_required")
        self.assertEqual(self.store.list(),())
