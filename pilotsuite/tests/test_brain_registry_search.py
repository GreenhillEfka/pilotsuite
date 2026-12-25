"""One direct-label registry search projection. No state/history/control mocks needed."""
from pathlib import Path
from types import SimpleNamespace as N
import runpy
import ast
import unittest

P=runpy.run_path(str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/zone_label_membership.py'))['project_brain_search']


def row(entity, labels, area=None, device=None, **kw):
    fields=dict(entity_id=entity,domain=entity.partition('.')[0],labels=set(labels),area_id=area,device_id=device,disabled=False,hidden_by=None,name=entity,original_name=None)
    fields.update(kw)
    return N(**fields)


class BrainRegistrySearch(unittest.TestCase):
    def run_projection(self, rows, readable=None):
        devices={'dev':N(id='dev',name='Shared Device',name_by_user=None,disabled_by=None,area_id='work'), 'disabled':N(id='disabled',disabled_by='user')}
        return P(rows, anchors={'binary_sensor.work','binary_sensor.bath'},area_lookup=lambda a:N(labels={a}),device_lookup=devices.get,
                 valid_label=lambda tag:tag in {'work','bath','habitus_zone'},can_read=lambda e:readable is None or e in readable)

    def test_exact_shared_read_only_membership(self):
        a=row('binary_sensor.work',{'habitus_zone','work'},'work')
        b=row('binary_sensor.bath',{'habitus_zone','bath'},'bath')
        e=row('sensor.one',{'work','bath'},device='dev',name='Gleicher Name')
        f=row('sensor.two',{'work'},name='Gleicher Name')
        foreign=row('sensor.foreign',set(),device='dev')
        denied=row('sensor.denied',{'work'})
        disabled=row('sensor.disabled',{'work'},device='disabled')
        report=self.run_projection([a,b,e,f,foreign,denied,disabled],{a.entity_id,b.entity_id,e.entity_id,f.entity_id,disabled.entity_id})
        self.assertFalse(report['partial']);scopes={r['anchor']:r for r in report['scopes']}
        self.assertEqual([x['entity'] for x in scopes[a.entity_id]['members']],[e.entity_id,f.entity_id])
        self.assertEqual([x['entity'] for x in scopes[b.entity_id]['members']],[e.entity_id])
        self.assertEqual(scopes[a.entity_id]['devices'],[{'id':'dev','name':'Shared Device','entities':[e.entity_id]}])
        self.assertEqual(scopes[b.entity_id]['devices'],scopes[a.entity_id]['devices'])
        duplicate=row('binary_sensor.duplicate',{'habitus_zone','work'},'work')
        report=self.run_projection([a,b,e,f,duplicate]);self.assertEqual([r['anchor'] for r in report['scopes']],[b.entity_id])

    def test_limit_and_ambiguity_are_honest(self):
        a=row('binary_sensor.work',{'habitus_zone','work'},'work')
        rows=[a]+[row('sensor.e'+str(i),{'work'}) for i in range(1025)]
        result=self.run_projection(rows);self.assertTrue(result['partial']);self.assertEqual(len(result['scopes'][0]['members']),1024)
        duplicate=self.run_projection([a,rows[1],rows[1]]);self.assertEqual(duplicate,{'scopes':[],'partial':True})


class BrainRegistryEndpoint(unittest.IsolatedAsyncioTestCase):
    async def test_one_explicit_projection_and_no_mixed_scope(self):
        root=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
        tree=ast.parse((root/'native.py').read_text())
        node=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='workspace')
        capability=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='admin_discovery_capability')
        self.assertIn('ADMIN_ZONE_DISCOVERY_READY = False',(root/'native.py').read_text())
        self.assertIn('NATIVE_MANAGEMENT_WATCH_READY = False',(root/'native.py').read_text())
        node.decorator_list=[]
        seen=[];replies=[]
        async def principal(conn):
            return N(id='actor',is_admin=False,permissions=N(check_entity=lambda entity,policy:policy=='read'))
        source=N(_principal=principal,_active=lambda:True)
        adapt=lambda api:N(async_get=lambda h:api)
        registry=N(entities={'x':row('binary_sensor.work',{'habitus_zone','work'},'work')})
        def listing(h,r,u,a):
            seen.append(('overview',a));return {'zones':[{'anchor':'binary_sensor.work'}]}
        def project(rows,**kw):
            seen.append(('registry',kw['anchors']));self.assertTrue(kw['can_read']('sensor.example'));return {'scopes':[],'partial':False}
        context=dict(source=source,hass=object(),er=adapt(registry),ar=adapt(N(async_get_area=lambda a:None)),
            dr=adapt(N(async_get=lambda d:None)),lr=adapt(N(async_get_label=lambda l:None)),
            workspace_listing=listing,project_brain_search=project,POLICY_READ='read',
            ADMIN_ZONE_DISCOVERY_READY=False,NATIVE_MANAGEMENT_WATCH_READY=False,native_management_watches=None)
        exec(compile(ast.Module(body=[capability,node],type_ignores=[]),str(root/'native.py'),'exec'),context)
        conn=N(send_result=lambda *args:replies.append(('result',args)),send_error=lambda *args:replies.append(('error',args)))
        await context['workspace'](context['hass'],conn,{'id':1,'include_brain_search':True})
        self.assertEqual(seen,[('overview',None),('registry',{'binary_sensor.work'})]);self.assertEqual(replies[-1],('result',(1,{'brain_search':{'scopes':[],'partial':False}})))
        for extra in ({'anchor':'binary_sensor.work'},{'include_device_scope':True}):
            await context['workspace'](context['hass'],conn,{'id':2,'include_brain_search':True,**extra})
            self.assertEqual(replies[-1][0],'error')
        self.assertEqual(sum(name=='registry' for name,_ in seen),1)
