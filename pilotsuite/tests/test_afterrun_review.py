from copy import deepcopy
import importlib
from pathlib import Path
import sys
import types
import unittest

from test_afterrun_evidence import fixture, PATH

package=types.ModuleType("ps_afterrun_review_fixture")
package.__path__=[str(Path(__file__).resolve().parents[2] /
                     "custom_components/pilotsuite_single_action")]
sys.modules[package.__name__]=package
read_afterrun_review=importlib.import_module(package.__name__+".afterrun_review").read_afterrun_review


class ReviewFixture(unittest.IsolatedAsyncioTestCase):
    async def test_exact_native_scope_and_evidence(self):
        raw, kw=fixture()
        case={**kw,"raw":raw}
        bound=kw["binding"]
        proof=dict(binding=bound,baseline=10,grid=(5,30,1),config=kw["config"],native_rule_id="demo",path=PATH)
        request=dict(anchor=bound[0],rule=bound[1],helper=bound[3],path=PATH,candidate=5)
        calls=[]
        async def resolve(*_): return deepcopy(proof)
        async def reader(p): calls.append(p);return [case]
        got=await read_afterrun_review(request,resolve=resolve,read_cases=reader)
        self.assertEqual(got["replay"],dict(counts={"shorter_empty_timer":1},eligible=1,sufficient_coverage=False))
        self.assertNotIn("pairs",got["replay"])
        got=await read_afterrun_review({**request,"path":"action/1/then/0"},resolve=resolve,read_cases=reader)
        self.assertIsNone(got)
        self.assertEqual(len(calls),1)
        async def missing(p): return None
        self.assertEqual((await read_afterrun_review(request,resolve=resolve,read_cases=missing))["replay"]["eligible"],0)
        async def over_limit(p): return [case]*257
        self.assertEqual((await read_afterrun_review(request,resolve=resolve,read_cases=over_limit))["replay"]["eligible"],0)
        async def changed(p): proof["binding"]=proof["binding"][:2]+("v2",)+proof["binding"][3:];return [case]
        self.assertIsNone(await read_afterrun_review(request,resolve=resolve,read_cases=changed))

    async def test_native_session_cannot_change_during_read(self):
        module=importlib.import_module(package.__name__+".afterrun_review")
        for changed in ("refresh", "actor", "admin"):
            with self.subTest(changed=changed):
                connection=types.SimpleNamespace(refresh_token_id="original")
                user=types.SimpleNamespace(id="owner",is_admin=True)
                raw, kw=fixture()
                bound=kw["binding"]
                proof=dict(binding=bound,baseline=10,grid=(5,30,1),
                           config=kw["config"],native_rule_id="demo",path=PATH)
                request=dict(anchor=bound[0],rule=bound[1],helper=bound[3],path=PATH,candidate=5)

                async def principal(conn): return user
                async def reader(current):
                    if changed=="refresh": connection.refresh_token_id="new"
                    if changed=="actor": user.id="other"
                    if changed=="admin": user.is_admin=False
                    return [{**kw,"raw":raw}]

                resolve=await module.bind_afterrun_session(connection,principal=principal,
                    resolve_current=lambda *args:deepcopy(proof))
                self.assertIsNotNone(resolve)
                self.assertIsNone(await read_afterrun_review(request,resolve=resolve,read_cases=reader))
