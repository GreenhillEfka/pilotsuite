"""Pure narrow input/identity guards; no HA runtime or filesystem resolution."""
from pathlib import Path
from types import SimpleNamespace
import runpy
m=runpy.run_path(str(Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action/brain_topology.py'))
path=m['blueprint_reference_path'];project=m['loaded_blueprint_reference']
for good in ('motion.yaml','author/motion-light.yaml','_local/a.b.yaml','a/b/c/d/e/f/g/h.yaml'):
    assert path(good)==good
for bad in (None,False,[],{},'/etc/file.yaml','../file.yaml','a/../file.yaml','a/./file.yaml','a//file.yaml','a\\file.yaml','https://host/file.yaml','a:%2f.yaml','a/file.yaml\n','a/secret name.yaml','a/.secret.yaml','a/b.yml','a/'+'x'*65+'.yaml','a/b/c/d/e/f/g/h/i.yaml','/'.join(['a'*50]*5)+'.yaml', 'a/file.yaml?x=3'):
    assert path(bad) is None,bad
class Stock:
    reads=0
    @property
    def referenced_blueprint(self):
        self.reads+=1
        return self.reference
class Foreign(Stock):pass
hass=object();row=SimpleNamespace(entity_id='automation.demo',domain='automation',platform='automation',hidden_by=None,disabled=False,unique_id='demo')
state=SimpleNamespace(entity_id=row.entity_id,state='on',attributes={'id':'demo'})
def runtime(cls=Stock):
    obj=cls();obj.hass=hass;obj.entity_id=row.entity_id;obj.registry_entry=row;obj.unique_id=row.unique_id;obj.is_on=True;obj.reference='author/motion.yaml';return obj
obj=runtime()
def check(obj=obj):return project(obj,row,state,hass=hass,automation_type=Stock)
assert check()=='author/motion.yaml' and obj.reads==1
obj.is_on=False;state.state='off';assert check()=='author/motion.yaml';obj.is_on=True;state.state='on'
for target,attr,bad in ((obj,'hass',object()),(obj,'entity_id','automation.other'),(obj,'registry_entry',SimpleNamespace(**vars(row))),(obj,'unique_id','other'),(obj,'is_on',False),(row,'platform','other'),(row,'hidden_by','user'),(row,'disabled',True),(row,'unique_id','other'),(state,'entity_id','automation.other'),(state,'state','unavailable'),(state,'attributes',{'id':'other'}),(state,'attributes',{'id':'demo','restored':True}),(state,'attributes',{'id':'demo','assumed_state':True})):
    before=obj.reads;prior=getattr(target,attr);setattr(target,attr,bad);assert check() is None and obj.reads==before,(attr,bad);setattr(target,attr,prior)
other=runtime(Foreign);assert check(other) is None and other.reads==0
obj.reference='../secret.yaml';assert check() is None
print('Blueprint reference bounded relative paths only; exact loaded identity/type, own current state, disabled/hidden/unavailable/restored/foreign rejected before property read')
