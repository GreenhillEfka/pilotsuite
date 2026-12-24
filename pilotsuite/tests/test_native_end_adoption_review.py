"""Use the actual native WebSocket handler with synthetic principals and bindings."""
import ast
import asyncio
from pathlib import Path
from types import SimpleNamespace as N
import unittest

source=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'


class EndAdoption(unittest.TestCase):
    def setUp(self):
        tree=ast.parse(source.read_text())
        self.handler=next(node for node in ast.walk(tree)
                          if isinstance(node,ast.AsyncFunctionDef) and node.name=='review_end_adoption')
        self.handler.decorator_list=[]
        self.names=[f'binary_sensor.test{i}' for i in range(13)]
        self.actor=N(id='admin',is_admin=True,permissions=N(check_entity=lambda *_:True))
        self.scoped={}; self.states={}
        self.calls=[]
        for i,anchor in enumerate(self.names):
            entity=f'script.target{i}'; state=N(entity_id=entity,name=f'Zone {i}')
            self.states[anchor]=state
            self.scoped[anchor]=(N(member_id=entity,zone_id=anchor,registry_id=f'reg{i}',revision=f'rev{i}'),state)

    def invoke(self,anchors):
        async def principal(_):
            return self.actor
        async def dashboard(_,anchor):
            return self.states.get(anchor)
        async def prepare(_c,binding,action):
            self.calls.append((binding.member_id,action))
            return binding.member_id=='script.target0'
        reply={}
        conn=N(send_error=lambda _id,code,_msg:reply.update(error=code),
               send_result=lambda _id,result:reply.update(result=result))
        source_fixture=N(_principal=principal,_active=lambda:True,prepare=prepare)
        ns=dict(source=source_fixture,hass=None,load_dashboard_end=dashboard,
                shutdown=lambda _,anchor:self.scoped.get(anchor),POLICY_READ='read',POLICY_CONTROL='control',
                er=N(async_get=lambda _:N(async_get=lambda entity:N(entity_id=entity,id='registry:'+entity,labels={'pilotsuite_control'}))),
                END_LABEL='pilotsuite_zone_end',CONTROL_LABEL='pilotsuite_control',
                dashboard_end_scope=lambda _,registry,user,anchor,entity:('tag','proof',self.states.get(anchor)))
        exec(compile(ast.Module(body=[self.handler],type_ignores=[]),str(source),'exec'),ns)
        asyncio.run(ns['review_end_adoption'](None,conn,{'id':1,'anchors':anchors}))
        return reply

    def test_exact_13_with_no_grant_creation(self):
        del self.scoped[self.names[1]]
        self.scoped[self.names[2]]=self.scoped[self.names[3]]
        del self.states[self.names[4]]
        snapshot=self.invoke(self.names)['result']
        self.assertTrue(snapshot['read_only'])
        rows=snapshot['rows']
        self.assertEqual(len(rows),13)
        self.assertEqual([row['status'] for row in rows[:6]],
                         ['grant_present','explicit_role_not_verified','dashboard_and_native_role_differ',
                          'explicit_grant_required','dashboard_action_not_verified','explicit_grant_required'])
        self.assertEqual(rows[3]['binding']['member_id'],'script.target3')
        self.assertEqual(rows[1]['missing_roles'],['pilotsuite_zone_end'])
        self.assertEqual(rows[1]['registry_id'],'registry:script.target1')
        self.assertNotIn('binding',rows[2])
        self.assertEqual(len(self.calls),10)
        self.assertTrue(all(action=='end_zone' for _,action in self.calls))

    def test_nonadmin_duplicate_bad_anchor_and_budget_rejected(self):
        self.actor.is_admin=False
        self.assertIn('error',self.invoke(self.names))
        self.actor.is_admin=True
        for anchors in ([self.names[0]]*2, ['script.fake'], self.names+['binary_sensor.other']):
            self.assertIn('error',self.invoke(anchors))
        self.assertFalse(self.calls)


if __name__=='__main__':unittest.main()
