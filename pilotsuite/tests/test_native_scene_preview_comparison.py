"""Existing deliberate native scene preview, executed from actual handler source."""
import ast,asyncio,builtins,runpy
from pathlib import Path
from types import SimpleNamespace as N
import unittest
ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'
T=ast.parse((ROOT/'native.py').read_text())
register=next(n for n in T.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='register')
node=next(n for n in register.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='scene_preview')
node.decorator_list=[]
COMPARE=runpy.run_path(str(ROOT/'zone_scene_snapshot.py'))['compare_loaded_light_scene']

class ScenePreviewComparison(unittest.TestCase):
    def setUp(self):
        self.actor=N(id='actor',is_admin=True);self.session='session'
        self.anchor='binary_sensor.demo';self.entity='scene.demo';self.calls=[];self.results=[];self.errors=[]
        self.binding=N(revision='a'*64);self.sample=N(name='Demo scene')
        self.rows=('light.one','light.two');self.found=(self.binding,self.sample,self.rows)
        def state(entity,value,**attrs):return N(entity_id=entity,state=value,attributes=attrs,name=entity)
        self.states={'light.one':state('light.one','on',color_mode='brightness',brightness=128,secret='not-exported'),
                     'light.two':state('light.two','on',color_mode='onoff',effect='unreproducible')}
        class Scene:pass
        self.scene=Scene();self.scene.scene_config=N(states={'light.one':state('light.one','off'),'light.two':state('light.two','on',color_mode='onoff')})
        self.platform=N(entities={self.entity:self.scene});self.hass=N(data={'scene-platform':self.platform},states=self.states)
        self.active=True;self.latest=self.actor;self.after=None
        self.conn=N(refresh_token_id=self.session,send_result=lambda *args:self.results.append(args),send_error=lambda *args:self.errors.append(args))
        async def principal(conn):self.calls.append('principal');return self.latest
        async def prepare(conn,binding,action,observed):self.calls.append(('prepare',binding,action,observed));return 'proof'
        async def self_admin(conn):self.calls.append('self_admin');return self.latest
        def native_scene(hass,anchor,entity,user):
            self.calls.append(('scene',anchor,entity,user));return self.found
        def importer(name,globals=None,locals=None,fromlist=(),level=0):
            if name=='homeassistant.components.homeassistant.scene':return N(DATA_PLATFORM='scene-platform',HomeAssistantScene=Scene)
            return builtins.__import__(name,globals,locals,fromlist,level)
        self.space=dict(hass=self.hass,source=N(_principal=principal,_active=lambda:self.active),executor=N(prepare=prepare),
            native_scene=native_scene,scene_aftercheck=None,self_admin=self_admin,compare_loaded_light_scene=COMPARE,
            __builtins__=dict(vars(builtins),__import__=importer))
        exec(compile(ast.fix_missing_locations(ast.Module(body=[node],type_ignores=[])),str(ROOT/'native.py'),'exec'),self.space)
    def run_preview(self,**params):
        asyncio.run(self.space['scene_preview'](self.hass,self.conn,{'id':1,'anchor':self.anchor,'entity':self.entity,'revision':'a'*64,**params}))
        return self.results[-1][1] if self.results else None
    def test_existing_one_prepare_and_bounded_current_rows(self):
        async def prepare(conn,binding,action,observed):
            self.calls.append(('prepare',binding,action,observed))
            self.states['light.one'].attributes['brightness']=64
            return 'proof'
        self.space['executor'].prepare=prepare
        result=self.run_preview(observe_aftercheck=True)
        self.assertEqual((result['proof'],result['targets'],result['name'],result['aftercheck_available']),('proof',2,'Demo scene',False))
        comp=result['comparison'];self.assertEqual((comp['entity'],comp['revision']),(self.entity,'a'*64))
        rows=comp['rows'];self.assertEqual([r['entity'] for r in rows],list(self.rows));self.assertEqual(rows[0]['current']['brightness'],64)
        self.assertEqual(rows[0]['target'],{'state':'off'});self.assertEqual(rows[0]['status'],'changed')
        self.assertIsNone(rows[1]['current']);self.assertEqual(rows[1]['status'],'unknown');self.assertNotIn('secret',str(comp))
        self.assertEqual(len([v for v in self.calls if isinstance(v,tuple) and v[0]=='prepare']),1)
    def test_no_rows_on_postawait_authority_scope_or_identity_loss(self):
        changes=[lambda:setattr(self,'latest',N(id='foreign',is_admin=True)),lambda:setattr(self.conn,'refresh_token_id','other'),lambda:setattr(self,'active',False),
                 lambda:setattr(self,'found',None),lambda:setattr(self,'found',(self.binding,N(name='Other sample'),self.rows)),
                 lambda:setattr(self,'found',(N(revision='b'*64),self.sample,self.rows)),lambda:self.platform.entities.clear(),
                 lambda:self.scene.scene_config.states.update({'light.foreign':N(entity_id='light.foreign',state='off',attributes={})})]
        for change in changes:
            self.setUp()
            async def prepare(*args,**kwargs):change();return 'proof'
            self.space['executor'].prepare=prepare
            result=self.run_preview()
            self.assertFalse(result and 'comparison' in result)
    def test_aftercheck_never_rebinds_original_session_after_prepare(self):
        armed=[]
        self.space['scene_aftercheck']=N(arm=lambda *args,**kwargs:armed.append(1) or 'observation')
        async def prepare(*args,**kwargs):
            self.conn.refresh_token_id='replacement-session'
            return 'proof'
        self.space['executor'].prepare=prepare
        result=self.run_preview(observe_aftercheck=True)
        self.assertFalse(result and 'comparison' in result)
        self.assertEqual(armed,[])

    def test_no_fabricated_rows_when_prepare_denied(self):
        async def denied(*args,**kwargs):return None
        self.space['executor'].prepare=denied
        self.assertIsNone(self.run_preview());self.assertEqual(self.errors[-1][1],'unavailable')

if __name__=='__main__':unittest.main()
