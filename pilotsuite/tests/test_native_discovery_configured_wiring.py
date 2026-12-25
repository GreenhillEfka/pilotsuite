"""Actual dormant native wiring, extracted with inert stock-shaped imports."""
import ast,asyncio,builtins
from pathlib import Path
from types import SimpleNamespace as N
import unittest
ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'
TEXT=ROOT.read_text();TREE=ast.parse(TEXT)
def extract(node,space):
    node.decorator_list=[];exec(compile(ast.fix_missing_locations(ast.Module(body=[node],type_ignores=[])),str(ROOT),'exec'),space);return space[node.name]
class NativeConfiguredWiring(unittest.TestCase):
    def test_exact_pinned_stock_wrapper(self):
        class State:pass
        class Automation:pass
        class Scene:pass
        calls=[];snapshot=(object(),);readable=lambda _:True;device=lambda _:None
        registry=N(async_get=lambda _:None);automations=N(get_entity=lambda _:None);scenes=N(entities={});states=N(get=lambda _:None);hass=N(data={'scene-platform':scenes},states=states)
        def join(rows,allowed,devices,**kw):calls.append((rows,allowed,devices,kw));return {'fixture':True}
        def component(actual,domain):self.assertIs(actual,hass);self.assertEqual(domain,'automation');return automations
        modules={'homeassistant.core':N(State=State),'homeassistant.components.automation.entity':N(AutomationEntity=Automation),'homeassistant.components.homeassistant.scene':N(DATA_PLATFORM='scene-platform',HomeAssistantScene=Scene),'parameters':N(native_component=component),'brain_topology':N(loaded_discovery_reference_facts=join)}
        def importer(name,globals=None,locals=None,fromlist=(),level=0):return modules[name]
        node=next((n for n in TREE.body if isinstance(n,ast.FunctionDef) and n.name=='native_discovery_configured_facts'),None);self.assertIsNotNone(node,'native configured source hook missing')
        space={'CORE_VERSION':'2026.12.2','__builtins__':dict(vars(builtins),__import__=importer)};fn=extract(node,space)
        for version in ('2026.12.2','2026.12.3'):
            space['CORE_VERSION']=version;self.assertEqual(fn(hass,registry,snapshot,readable,device),{'fixture':True});rows,allowed,devices,kw=calls[-1];self.assertIs(rows,snapshot);self.assertIs(allowed,readable);self.assertIs(devices,device)
            self.assertIs(kw['hass'],hass);self.assertIs(kw['registry_get'],registry.async_get);self.assertIs(kw['state_get'],states.get);self.assertIs(kw['automation_get'],automations.get_entity);self.assertEqual(kw['scene_get'],scenes.entities.get);self.assertIs(kw['automation_type'],Automation);self.assertIs(kw['scene_type'],Scene);self.assertIs(kw['state_type'],State)
        space['CORE_VERSION']='2026.12.4';self.assertIsNone(fn(hass,registry,snapshot,readable,device));self.assertEqual(len(calls),2)
        space['CORE_VERSION']='2026.12.3';hass.data.clear();self.assertIsNone(fn(hass,registry,snapshot,readable,device));self.assertEqual(len(calls),2)
    def test_existing_deliberate_page_only(self):
        anchor='binary_sensor.office';row=N(entity_id=anchor,domain='binary_sensor',labels={'habitus_zone','office_tag'});registry=N(entities={anchor:row},async_get=lambda key:row if key==anchor else None)
        area=N(id='office',labels={'office_tag'});areas=N(async_list_areas=lambda:[area]);devices=N(async_get=lambda _:None);labels=N(async_get_label=lambda _:object());sample=N(entity_id=anchor);hass=object()
        allowed=[];actor=N(id='actor',is_admin=True,permissions=N(check_entity=lambda entity,policy:allowed.append((entity,policy)) or True))
        async def principal(conn):return actor
        source=N(_principal=principal,_active=lambda:True);lease=N(take=lambda *a:None);calls=[];errors=[];results=[]
        conn=N(refresh_token_id='session',send_error=lambda *args:errors.append(args),send_result=lambda *args:results.append(args))
        def visibility(*args):return [],[],[('Office',row,'office_tag',sample)]
        def importer(name,globals=None,locals=None,fromlist=(),level=0):
            if name=='dialog':return N(visible_rooms=visibility)
            return builtins.__import__(name,globals,locals,fromlist,level)
        def join(actual,reg,snapshot,readable,device):calls.append((actual,reg,snapshot));return {}
        def page(**kw):
            self.assertIs(kw['connection'],conn);self.assertEqual(kw['actor'],'actor');self.assertEqual(kw['session'],'session');self.assertTrue(kw['zone_visible'](anchor));self.assertEqual(kw['anchor'],anchor)
            callback=kw.get('configured_reference_reader');self.assertTrue(callable(callback),'existing deliberate page missing callback');self.assertEqual(calls,[]);self.assertEqual(callback(tuple(kw['rows']),kw['can_read'],kw['device_lookup']),{});return {'status':'available','items':[]}
        register=next(n for n in TREE.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='register');fn=next(n for n in register.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='workspace');idx=next(i for i,n in enumerate(fn.body) if isinstance(n,ast.If) and ast.unparse(n.test)=="'admin_zone_discovery' in msg");fn.body=fn.body[:idx+1]
        space=dict(hass=hass,source=source,ADMIN_ZONE_DISCOVERY_READY=True,NATIVE_MANAGEMENT_WATCH_READY=False,native_management_watches=None,admin_discovery_leases=lease,er=N(async_get=lambda _:registry),ar=N(async_get=lambda _:areas),dr=N(async_get=lambda _:devices),lr=N(async_get=lambda _:labels),re=__import__('re'),POLICY_READ='read',admin_discovery_page=page,native_discovery_configured_facts=join,__builtins__=dict(vars(builtins),__import__=importer));run=extract(fn,space)
        msg={'id':1,'type':'pilotsuite_single_action/workspace','anchor':anchor,'admin_zone_discovery':{}}
        space['admin_discovery_leases']=None;asyncio.run(run(hass,conn,msg));self.assertEqual(calls,[]);self.assertEqual(errors[-1][1],'unavailable');space['admin_discovery_leases']=lease
        actor.is_admin=False;asyncio.run(run(hass,conn,msg));self.assertEqual(calls,[]);actor.is_admin=True
        asyncio.run(run(hass,conn,{'id':2,'type':msg['type']}));self.assertEqual(calls,[])
        asyncio.run(run(hass,conn,msg));self.assertEqual(calls,[(hass,registry,(row,))]);self.assertEqual(results,[(1,{'admin_zone_discovery':{'status':'available','items':[]}})]);self.assertTrue(all(policy=='read' for _,policy in allowed))
        self.assertIn('ADMIN_ZONE_DISCOVERY_READY = False',TEXT);self.assertIn('NATIVE_MANAGEMENT_WATCH_READY = False',TEXT)
    def test_combined_anchor_ack_and_registry_retirement(self):
        from math import isfinite
        from test_admin_zone_discovery_adapter import M, LEASE, Loop, row as fixture_row
        from test_native_management_watch_prototype import Clock
        anchor='binary_sensor.office';other='binary_sensor.hall'
        rows=[fixture_row(anchor,1,labels={'habitus_zone','office_tag'}),fixture_row(other,2,area='hall',labels={'habitus_zone','hall_tag'}),fixture_row('light.local',3),fixture_row('light.second',4),fixture_row('automation.rule',5,area=None)]
        by_id={r.entity_id:r for r in rows};registry=N(entities=by_id,async_get=by_id.get);areas=N(async_list_areas=lambda:[N(id='office',labels={'office_tag'}),N(id='hall',labels={'hall_tag'})]);devices=N(async_get=lambda _:None);labels=N(async_get_label=lambda key:object() if key in {'habitus_zone','office_tag','hall_tag'} else None);hass=object()
        allowed=[];actor=N(id='actor',is_admin=True,is_active=True,system_generated=False,permissions=N(check_entity=lambda entity,policy:allowed.append((entity,policy)) or True));calls=[];errors=[];results=[];notices=[];acks=[];mode=[None];hooks={};clock=Clock()
        conn=N(user=actor,refresh_token_id='session',subscriptions={'auth':lambda:None},send_error=lambda *args:errors.append(args),send_result=lambda *args:results.append(args))
        async def principal(c):return actor
        source=N(_principal=principal,_active=lambda:True);lease=LEASE(Loop())
        def visibility(*args):return [],[],[(key,by_id[key],tag,N(entity_id=key)) for key,tag in ((anchor,'office_tag'),(other,'hall_tag'))]
        def importer(name,globals=None,locals=None,fromlist=(),level=0):
            if name=='dialog':return N(visible_rooms=visibility)
            return builtins.__import__(name,globals,locals,fromlist,level)
        def join(actual,reg,snapshot,readable,device):
            self.assertIs(actual,hass);self.assertIs(reg,registry);self.assertEqual(tuple(rows),snapshot);self.assertTrue(readable('automation.rule'));calls.append(1)
            if mode[0]=='during':hooks['registry']()
            return {'automation.rule':{'refs':(('target','light.local'),),'incomplete':False}}
        def page(**kw):
            self.assertIs(kw['watch_witness'],watch.current(conn,require_registry=True));self.assertIs(kw['connection'],conn);self.assertTrue(callable(kw.get('configured_reference_reader')))
            if mode[0]=='before':hooks['registry']()
            return M.admin_discovery_page(**kw)
        tree=ast.parse(TEXT);register=next(n for n in tree.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='register');fn=next(n for n in register.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='workspace');idx=next(i for i,n in enumerate(fn.body) if isinstance(n,ast.If) and ast.unparse(n.test)=="'admin_zone_discovery' in msg");fn.body=fn.body[:idx+1]
        space=dict(hass=hass,source=source,ADMIN_ZONE_DISCOVERY_READY=True,NATIVE_MANAGEMENT_WATCH_READY=True,CORE_VERSION='2026.12.3',admin_discovery_leases=lease,er=N(async_get=lambda _:registry),ar=N(async_get=lambda _:areas),dr=N(async_get=lambda _:devices),lr=N(async_get=lambda _:labels),re=__import__('re'),POLICY_READ='read',admin_discovery_page=page,native_discovery_configured_facts=join,isfinite=isfinite,__builtins__=dict(vars(builtins),__import__=importer))
        cls=next(n for n in tree.body if isinstance(n,ast.ClassDef) and n.name=='NativeManagementWatchLeases');Watch=extract(cls,space);watch=Watch(lambda:clock.now,lambda delay,fire:clock.schedule(delay,fire).cancel);space['native_management_watches']=watch
        witness_fn=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='admin_discovery_watch_witness');extract(witness_fn,space);run=extract(fn,space)
        def open_watch():
            ident=len(acks)+1
            def observe(invalidate,registry_changed):
                hooks['registry']=registry_changed;yield lambda:hooks.pop('registry',None)
            self.assertTrue(watch.open(conn,ident,clock.now+120,lambda:actor.is_admin,observe,lambda *a:notices.append(a),lambda i:acks.append(i),registry_enabled=True));self.assertEqual(acks[-1],ident)
            return watch.current(conn,require_registry=True)
        def call(options=None,selected=anchor):
            before=(len(errors),len(results));asyncio.run(run(hass,conn,{'id':99,'type':'pilotsuite_single_action/workspace','anchor':selected,'admin_zone_discovery':options or {'limit':1}}));self.assertEqual(len(errors)+len(results),sum(before)+1)
            return results[-1][1]['admin_zone_discovery'] if len(results)>before[1] else None
        def continuation(page):return {'limit':1,'offset':1,'revision':page['revision']}
        self.assertIsNone(call());self.assertEqual(calls,[]) # no ACK
        first_watch=open_watch();hooks['registry']();self.assertIs(watch.current(conn,require_registry=True),first_watch);self.assertEqual(notices,[]) # unbound management has no discovery data
        first=call();self.assertEqual(len(calls),1);self.assertEqual(first['status'],'available');self.assertIsNotNone(first['revision']);self.assertIs(watch.current(conn,anchor,require_registry=True),first_watch)
        self.assertIsNone(call(selected='binary_sensor.unavailable'));self.assertEqual(len(calls),1);self.assertIs(watch.current(conn,anchor,require_registry=True),first_watch);self.assertEqual(notices,[]) # never bind an unadmitted anchor
        self.assertIsNone(call(selected=other));self.assertEqual(len(calls),1);self.assertIsNone(watch.current(conn));self.assertEqual(notices,[(1,{'invalidated':True})]) # different verified fresh anchor retires
        self.assertIsNone(call(continuation(first)));self.assertEqual(len(calls),1) # no ACK
        second_watch=open_watch();self.assertIsNot(second_watch,first_watch);self.assertIsNone(call(continuation(first)));self.assertEqual(len(calls),1) # old page cannot revive under new witness
        second=call();self.assertEqual(len(calls),2);self.assertIsNone(call(continuation(second),other));self.assertEqual(len(calls),2);self.assertIsNone(watch.current(conn));self.assertEqual(notices[-1],(2,{'invalidated':True})) # different verified continuation anchor also retires
        open_watch();third=call();self.assertEqual(len(calls),3);old_registry=hooks['registry'];old_registry();old_registry();self.assertEqual(notices[-1],(3,{'invalidated':True}));self.assertEqual(len(notices),3);self.assertIsNone(call(continuation(third)));self.assertEqual(len(calls),3)
        open_watch();mode[0]='before';self.assertIsNone(call());self.assertEqual(len(calls),3);self.assertEqual(errors[-1][1],'changed') # old admitted watch retired before callback, no config join or payload
        open_watch();mode[0]='during';self.assertIsNone(call());self.assertEqual(len(calls),4);self.assertEqual(errors[-1][1],'changed') # retire during join, no response
        self.assertEqual(len(notices),5);self.assertFalse(hooks);self.assertEqual(clock.timers,[]);self.assertEqual(set(conn.subscriptions),{'auth'})
        mode[0]=None;space['NATIVE_MANAGEMENT_WATCH_READY']=False;self.assertIsNotNone(call());self.assertEqual(len(calls),5) # backend-only staged compatibility
        self.assertTrue(all(policy=='read' for _,policy in allowed));self.assertIn('ADMIN_ZONE_DISCOVERY_READY = False',TEXT);self.assertIn('NATIVE_MANAGEMENT_WATCH_READY = False',TEXT)

if __name__=='__main__':unittest.main()
