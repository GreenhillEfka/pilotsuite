"""Read-only verified 2026.12.2/.3 cache projection; synthetic actors/IDs only."""
import ast
import asyncio
from hashlib import sha256
from pathlib import Path
import re
from types import MappingProxyType, SimpleNamespace as N
import unittest

SOURCE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'


class VisualInstanceTests(unittest.TestCase):
    def setUp(self):
        node=next(node for node in ast.parse(SOURCE.read_text()).body
                  if isinstance(node,ast.FunctionDef) and node.name=='visual_instance_metadata')
        self.ns={'CORE_VERSION':'2026.12.2','ha_instance_id':N(DATA_KEY='core.uuid'), 're':re,'sha256':sha256}
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(SOURCE),'exec'),self.ns)
        self.project=self.ns['visual_instance_metadata']
        self.actor=N(id='fixture-admin',is_admin=True,is_active=True,system_generated=False)
        self.zz='a'*32;self.yy='b'*32
        self.selected={'zone':'Fixture','visual_id':'registry:'+'c'*32}
        self.full={'zones':[{'anchor':'binary_sensor.test','visual_id':self.selected['visual_id']}]}

    def scope(self,raw,actor=None,listing=None):
        data={'core.uuid':raw}
        value=self.project(N(data=MappingProxyType(data)),actor or self.actor,listing or self.selected)
        self.assertEqual(list(data.keys()),['core.uuid'])
        self.assertIs(data['core.uuid'],raw)
        return value

    def test_selected_and_full_stability_actor_and_instance_isolation(self):
        first=self.scope(self.zz)
        self.assertEqual(first,self.scope(self.zz,listing=self.full))
        self.assertEqual(len(first['visual_instance_id']),64)
        self.assertRegex(first['visual_instance_id'],r'^[0-9a-f]{64}$')
        self.assertNotIn(self.zz,str(first))
        self.assertNotIn(self.actor.id,str(first))
        self.assertNotEqual(first,self.scope(self.yy))
        other=N(id='other-admin',is_admin=True,is_active=True,system_generated=False)
        self.assertNotEqual(first,self.scope(self.zz,actor=other))
        self.assertEqual(first,self.scope(self.zz))

    def test_neutral_without_valid_cached_identity_or_permission(self):
        self.assertEqual({},self.project(N(data=MappingProxyType({})),self.actor,self.selected))
        self.assertEqual({},self.project(N(),self.actor,self.selected))
        for raw in (None,'','wrong','A'*32,'a'*33,object(),{'uuid':self.zz}):
            self.assertEqual({},self.scope(raw))
        for change in ({'is_admin':False},{'is_active':False},{'system_generated':True},{'id':''},{'id':'bad:user'}):
            actor=N(**(vars(self.actor)|change))
            self.assertEqual({},self.scope(self.zz,actor=actor))
        self.assertEqual({},self.scope(self.zz,listing={'zone':'Legacy'}))
        self.assertEqual({},self.scope(self.zz,listing={'zones':[]}))
        self.ns['CORE_VERSION']='2026.12.3'
        self.assertEqual(len(self.scope(self.zz)['visual_instance_id']),64)
        self.ns['CORE_VERSION']='2026.12.4'
        self.assertEqual({},self.scope(self.zz))
        self.ns['CORE_VERSION']='2026.12.2';self.ns['ha_instance_id']=None
        self.assertEqual({},self.scope(self.zz))
        self.ns['ha_instance_id']=N(DATA_KEY='unexpected-cache')
        self.assertEqual({},self.scope(self.zz))

    def test_in_progress_or_finished_future_is_never_awaited_or_consumed(self):
        async def test():
            future=asyncio.get_running_loop().create_future()
            self.assertEqual({},self.scope(future))
            self.assertFalse(future.done())
            future.set_result(self.zz)
            self.assertEqual({},self.scope(future))
            self.assertTrue(future.done())
        asyncio.run(test())
