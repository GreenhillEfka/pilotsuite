"""Pure exact production handler/capability AST regression; service spy only."""
from pathlib import Path
import ast
import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
import runpy
import sys
from enum import IntFlag

ROOT=Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action'
ENV=runpy.run_path(str(ROOT/'media_command.py'))
# Stock HA MediaPlayerEntityFeature masks; no HA runtime or config.
stock_flags='--stock-flags' in sys.argv
if stock_flags:
    from homeassistant.components.media_player import MediaPlayerEntityFeature
    ENV['MediaPlayerEntityFeature']=MediaPlayerEntityFeature
else:
    ENV['MediaPlayerEntityFeature']=SimpleNamespace(PAUSE=1,VOLUME_SET=4,VOLUME_MUTE=8,TURN_ON=128,
        TURN_OFF=256,VOLUME_STEP=1024,SELECT_SOURCE=2048,STOP=4096,PLAY=16384)
def execute(nodes):
    exec(compile(ast.fix_missing_locations(ast.Module(body=nodes,type_ignores=[])),'exact-production-native-AST','exec'),ENV)
tree=ast.parse((ROOT/'native.py').read_text())
features=next(n for n in ast.walk(tree) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='media_features' for t in n.targets))
execute([features])
handler=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='zone_media_command')
handler.decorator_list=[]
execute([handler])
workspace=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=='workspace')
caps_body=next(n.body for n in ast.walk(workspace) if isinstance(n,ast.If) and any(isinstance(x,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='caps' for t in x.targets) for x in n.body))
start=next(i for i,n in enumerate(caps_body) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='caps' for t in n.targets))
end=next(i for i,n in enumerate(caps_body[start:],start) if isinstance(n,ast.Assign) and any(isinstance(t,ast.Subscript) and ast.unparse(t)=="listing['device_scope']['media_capabilities']" for t in n.targets))
entity='media_player.fixture_original';anchor='binary_sensor.fixture_zone'
feature_mask=sum(int(v) for v in set(ENV['media_features'].values()))
if stock_flags:feature_mask=ENV['MediaPlayerEntityFeature'](feature_mask)
state=SimpleNamespace(entity_id=entity,state='playing',last_updated=datetime.now(timezone.utc),
    attributes={'supported_features':feature_mask,'source_list':['Input A']})
entry=SimpleNamespace(entity_id=entity,platform='androidtv_remote')
user=SimpleNamespace(id='synthetic-actor',permissions=SimpleNamespace(check_entity=lambda *_:True))
class Source:
    async def _principal(self,connection):return user
calls=[]
class Services:
    def has_service(self,*_):return True
    async def async_call(self,domain,service,args,**kw):calls.append((domain,service,args,kw))
class Socket:
    def __init__(self):self.replies=[]
    def send_result(self,id,result):self.replies.append(('result',id,result))
    def send_error(self,id,code,message):self.replies.append(('error',id,code,message))
registry=SimpleNamespace(async_get=lambda key:entry if key==entity else None)
hass=SimpleNamespace(states={entity:state},services=Services())
ENV.update(source=Source(),media_scope=lambda principal,key:[entity] if principal is user and key==anchor else [],
    hass=hass,er=SimpleNamespace(async_get=lambda _:registry),POLICY_CONTROL='control',Context=lambda **kwargs:kwargs,
    registered_media_states=lambda _: [state],players=[entity],latest=user,registry=registry,registry_rows=[entry],
    player_domains={'remote':[]},msg={},media_witnesses=None)
def capabilities():
    ENV['listing']={'device_scope':{}}
    execute(caps_body[start:end+1])
    return ENV['listing']['device_scope']['media_capabilities'].get(entity,{})
async def invoke(kind,**extra):
    sock=Socket()
    await ENV['zone_media_command'](hass,sock,{'id':1,'anchor':anchor,'entity':entity,'kind':kind,
        'revision':state.last_updated.isoformat(),**extra})
    assert len(sock.replies)==1,sock.replies
    return sock.replies[0]
async def test():
    # Current exact original still supports all of its previously admitted direct controls.
    old=capabilities()
    assert old=={kind:True for kind in ENV['COMMANDS'] if kind not in ('stop','mute')},old
    for kind,extra,expected in [('pause',{},'media_pause'),('play',{},'media_play'),
        ('volume',{'value':0.42},'volume_set'),('source',{'source':'Input A'},'select_source'),
        ('volume_up',{},'volume_up'),('volume_down',{},'volume_down'),('turn_off',{},'turn_off')]:
        assert (await invoke(kind,**extra))[0]=='result'
        assert calls[-1][:2]==('media_player',expected) and calls[-1][2]['entity_id']==entity
    state.state='off'
    assert (await invoke('turn_on'))[0]=='result';state.state='playing'
    assert len(calls)==8
    # Same visible ID, actor and old capability receipt, but fresh current registry is Universal.
    entry.platform='universal'
    assert capabilities()=={'universal_read_only':True}
    for kind,extra in [('pause',{}),('play',{}),('volume',{'value':.42}),('source',{'source':'Input A'}),
        ('volume_up',{}),('volume_down',{}),('turn_on',{}),('turn_off',{}),('stop',{}),
        ('remote',{'key':'home','remote_entity':'remote.fixture','remote_registry_id':'a'*32})]:
        reply=await invoke(kind,**extra);assert reply[0]=='error' and reply[2]=='unavailable',reply
    assert len(calls)==8
    state.state='unavailable';assert capabilities()=={'universal_read_only':True}
    state.state='playing';state.attributes['assumed_state']=True;assert capabilities()=={'universal_read_only':True}
    state.attributes.pop('assumed_state')
    # No cached deny by name/platform class: a different current direct integration keeps its own scope.
    entry.platform='androidtv_remote';assert capabilities()==old
    assert (await invoke('pause'))[0]=='result' and len(calls)==9
    # Trusted type does not allow an unrelated enum/flag, bool or int subclass.
    class ForeignFlag(IntFlag):PAUSE=1
    class DerivedInt(int):pass
    for invalid in (ForeignFlag.PAUSE,True,DerivedInt(1),'1',1.0,-1,None):
        state.attributes['supported_features']=invalid
        assert capabilities()=={},invalid
        assert (await invoke('pause'))[0]=='error' and len(calls)==9
    state.attributes['supported_features']=feature_mask
    # Even same ID with missing/mismatched current registry identity cannot dispatch.
    entry.entity_id='media_player.foreign';assert (await invoke('pause'))[0]=='error' and len(calls)==9
    # Newly admitted STOP is only the exact existing direct Android TV/FireTV
    # provider, never a generic forwarding/assumed capability.
    entry.entity_id=entity;entry.platform='androidtv'
    ENV['media_remote']=lambda *args:None
    assert capabilities().get('stop') is True
    assert (await invoke('stop'))[0]=='result'
    assert calls[-1][:3]==('media_player','media_stop',{'entity_id':entity})
    assert len(calls)==10
    for status in ('off','idle','unknown'):
        state.state=status
        assert not capabilities().get('stop') and (await invoke('stop'))[0]=='error'
    state.state='playing'
    state.attributes['group_members']=[entity,'media_player.foreign']
    assert not capabilities().get('stop') and (await invoke('stop'))[0]=='error'
    state.attributes.pop('group_members')
    for platform in ('androidtv_remote','group','universal'):
        entry.platform=platform
        assert not capabilities().get('stop') and (await invoke('stop'))[0]=='error'
    assert len(calls)==10
    # New mute projection only on known current Sonos self-group and service.
    ENV['sonos_states']=lambda _: [state,*peers]
    peers=[];entry.platform='sonos';state.attributes.update(group_members=[entity],is_volume_muted=False)
    assert capabilities().get('mute') is True
    assert (await invoke('mute',muted=True))[0]=='result'
    assert calls[-1][:3]==('media_player','volume_mute',{'entity_id':entity,'is_volume_muted':True})
    for platform in ('androidtv','androidtv_remote','group','universal'):
        entry.platform=platform
        assert not capabilities().get('mute') and (await invoke('mute',muted=True))[0]=='error'
    entry.platform='sonos'
    for status in ('off','standby','unknown','unavailable'):
        state.state=status
        assert not capabilities().get('mute') and (await invoke('mute',muted=True))[0]=='error'
    state.state='playing'
    for muted in (None,0,'false'):
        state.attributes['is_volume_muted']=muted
        assert not capabilities().get('mute') and (await invoke('mute',muted=True))[0]=='error'
    state.attributes['is_volume_muted']=False
    peers.append(SimpleNamespace(entity_id='media_player.peer',attributes={'group_members':[entity]}))
    assert not capabilities().get('mute') and (await invoke('mute',muted=True))[0]=='error'
    assert len(calls)==11
    print('Exact native caps + handler: Universal direct kinds denied; Android TV STOP only exact active direct singleton; original service spies unchanged, ten previous plus one exact Sonos mute spy dispatch; no actual service')
asyncio.run(test())
