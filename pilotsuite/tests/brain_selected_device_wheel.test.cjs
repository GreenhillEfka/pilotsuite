'use strict';
// Exact shipped handlers and local selected-inventory guards in inert mocks.
// Actual browser hit geometry/physical wheel qualification is separate.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const deviceId='a'.repeat(32),deviceKey='device:'+deviceId,anchor='binary_sensor.fixture';
const cut=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert(start>=0&&end>start,a);return s.slice(start,end);};
for(const [surface,dir,sceneFile,brainFile] of [
  ['Native','../../custom_components/pilotsuite_single_action','shared_brain_scene.js','native_brain.js'],
  ['App','../pilotsuite/web/app-panel','brain-scene-v5.js','brain-v7.js']
]){
  const read=name=>fs.readFileSync(path.resolve(__dirname,dir,name),'utf8'),shared=read(sceneFile),brain=read(brainFile);
  const {BrainScene}=vm.runInNewContext(shared.replace('export {BrainScene,brainZoneColors};','')+'\n;({BrainScene})',{queueMicrotask}),proto=BrainScene.prototype;
  function fixture(){
    let active,hit,current=true,stack,allowed=true,inRegions=true,aria=null,drawHook,clicks=0,drills=0,secondDrills=0,up=0,prevented=0,transfer=null;
    const listeners=new Map(),add=(k,cb)=>{const list=listeners.get(k)??[];list.push(cb);listeners.set(k,list);};
    const marker={dataset:{brainKey:deviceKey,nodeType:'device'},hidden:false,disabled:false,isConnected:true,
      getAttribute:n=>n==='aria-hidden'?aria:null,
      getBoundingClientRect:()=>({x:100,y:50,width:44,height:44,left:100,right:144,top:50,bottom:94}),
      closest:n=>n==='button[data-brain-key]'?marker:null,contains:n=>n===marker||n===child,
      click:()=>clicks++,focus:()=>{active=marker;}};
    const second={...marker,dataset:{brainKey:'device:'+'b'.repeat(32),nodeType:'device'},closest:n=>n==='button[data-brain-key]'?second:null,contains:n=>n===second,focus:()=>{active=second;}};
    const child={closest:n=>n==='button[data-brain-key]'?marker:null};
    const blank={closest:()=>null};
    active=hit=marker;stack=[marker];
    const doc={hidden:false,visibilityState:'visible',elementFromPoint:()=>hit,defaultView:{performance:{now:()=>0}}};marker.ownerDocument=second.ownerDocument=doc;
    const stage={dataset:{cameraZoom:'anchored',cameraSemanticWheel:'true'},isConnected:true,hidden:false,ownerDocument:doc,
      contains:n=>n===stage||n===marker||n===second||n===child||n===blank,
      getRootNode:()=>({activeElement:active}),getBoundingClientRect:()=>({x:0,y:0,width:400,height:300}),
      clientHeight:300,addEventListener:add,closest:()=>null};
    const scope={spatialOverview:false,nodes:[{button:marker},{button:second}],goUp:()=>{up++;scene.scope={spatialOverview:true};}};
    const scene={stage,scope,camera:{yaw:27,pitch:14,distance:5,panX:0,panY:0},
      view:{hidden:false,isConnected:true,querySelector:()=>({addEventListener(){}})},
      regions:{contains:n=>inRegions&&(n===marker||n===second)},lifetime:{signal:{}},
      cancelFlight(){},draw(){drawHook?.();},zoom:proto.zoom,semanticZoom:proto.semanticZoom,
      clearOverviewSurfaceHover(){},queueOverviewSurfaceHover(){},installGestures(){}};
    marker.brainWheelZoomCurrent=point=>current&&allowed&&(!point||stack.length===1&&stack[0]===marker);
    marker.brainZoom=()=>{drills++;transfer=scene.zoomTransfer;scene.scope={spatialOverview:false,goUp:()=>up++};scene.zoomTransfer=null;};
    second.brainZoom=()=>{secondDrills++;scene.zoomTransfer=null;};
    proto.installControls.call(scene);
    function wheel(deltaY=-100,overrides={}){
      const event={deltaY,deltaX:0,deltaMode:0,ctrlKey:false,metaKey:false,isTrusted:true,cancelable:true,
        target:marker,clientX:122,clientY:72,composedPath:()=>[marker,stage],defaultPrevented:false,preventDefault(){this.defaultPrevented=true;prevented++;},...overrides};
      for(const cb of listeners.get('wheel'))cb(event);
    }
    function plus(){for(const cb of listeners.get('keydown'))cb({key:'+',target:marker,preventDefault(){prevented++;}});}
    const safari=(type,scale=1,target=marker)=>{const event={scale,target,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;prevented++;}};for(const cb of listeners.get(type))cb(event);return event.defaultPrevented;};
    const focusEvent=n=>{const target=active;active=n;for(const cb of listeners.get('focusout'))cb({target,relatedTarget:n});};
    return {scene,stage,doc,marker,second,child,blank,scope,wheel,plus,safari,focusEvent,secondDrills:()=>secondDrills,
      focus:n=>{active=n;},hit:n=>{hit=n;},stack:n=>{stack=n;},current:v=>{current=v;},allowed:v=>{allowed=v;},
      region:v=>{inRegions=v;},aria:v=>{aria=v;},onDraw:fn=>{drawHook=fn;},
      counts:()=>({clicks,drills,up,prevented}),transfer:()=>transfer};
  }

  test(surface+' Safari pinch retains exact original focus only; A→B/Map/A cannot open either device and does not retarget',async()=>{
    for(const mode of ['B','map','ABA','scope','disabled','detached','collapsed']){
      const f=fixture();assert(f.safari('gesturestart',1));assert.equal(f.counts().drills,0);
      if(mode==='B')f.focusEvent(f.second);
      if(mode==='map')f.focusEvent(f.stage);
      if(mode==='ABA'){f.focusEvent(f.second);f.focusEvent(f.marker);}
      if(mode==='scope')f.scene.scope={...f.scope};
      if(mode==='disabled')f.marker.disabled=true;
      if(mode==='detached')f.marker.isConnected=false;
      const rect=f.stage.getBoundingClientRect;if(mode==='collapsed')f.stage.getBoundingClientRect=()=>({x:0,y:0,width:0,height:300});
      await Promise.resolve();
      assert(f.safari('gesturechange',1.4,mode==='B'?f.second:f.marker));assert(f.scene.camera.distance<3.9);
      assert.equal(f.counts().drills,0,mode+' no old A device route');assert.equal(f.secondDrills(),0,mode+' no retargeted B route');assert.equal(f.counts().clicks,0);
      assert(f.scene.zoomTransfer==null);
      f.focusEvent(f.second);f.safari('gesturechange',.65,f.second);
      assert.equal(f.counts().up,0,'retired gesture remains camera-only on outward scale too');
      assert(f.scene.camera.distance>5.7);assert(f.safari('gestureend',.65,f.second));
      f.scene.scope=f.scope;f.marker.disabled=false;f.marker.isConnected=true;f.stage.getBoundingClientRect=rect;
      assert(f.safari('gesturestart',1,f.second));f.safari('gesturechange',2.5,f.second);assert.equal(f.secondDrills(),1,'fresh deliberate B gesture only');assert.equal(f.counts().drills,0);
    }
  });
  test(surface+' Safari pinch rechecks exact focus after camera draw and never clears new unrelated transfer',()=>{
    for(const foreign of [false,true]){
      const f=fixture();f.safari('gesturestart',1);
      const replacement={key:'other'};
      f.onDraw(()=>{f.focusEvent(f.second);if(foreign)f.scene.zoomTransfer=replacement;});
      f.safari('gesturechange',1.4);
      assert.equal(f.counts().drills,0);assert.equal(f.secondDrills(),0);assert.equal(f.counts().clicks,0);
      if(foreign)assert.equal(f.scene.zoomTransfer,replacement);else assert.equal(f.scene.zoomTransfer,null);
    }
    const inline=fixture();let detail=0;inline.marker.brainInlineDetail=true;inline.marker.brainZoom=()=>detail++;
    inline.safari('gesturestart',1);inline.onDraw(()=>inline.focusEvent(inline.second));inline.safari('gesturechange',1.4);
    assert.equal(detail,0,'inline history/camera path also cannot open after focus departure');
  });
  test(surface+' Safari unchanged exact deliberate device and original blank camera gesture remain separate',()=>{
    const f=fixture();f.safari('gesturestart',1);f.safari('gesturechange',1.4);
    assert.equal(f.counts().drills,1);assert.equal(f.secondDrills(),0);assert.equal(f.counts().clicks,0);
    const inline=fixture();let detail=0;inline.marker.dataset.brainKey='camera.fixture';inline.marker.dataset.nodeType='output';inline.marker.brainInlineDetail=true;inline.marker.brainZoom=()=>detail++;
    inline.safari('gesturestart',1);inline.safari('gesturechange',1.4);assert.equal(detail,1,'unchanged deliberate inline detail action');
    const blank=fixture();blank.focus(blank.stage);blank.safari('gesturestart',1,blank.stage);blank.safari('gesturechange',1.4,blank.stage);
    assert(blank.scene.camera.distance<3.9);assert.equal(blank.counts().drills,0);assert.equal(blank.secondDrills(),0);
  });

  test(surface+' independent Safari outward camera draw cannot navigate retired A or a replacement scope',()=>{
    const failures=[];
    for(const mode of ['focus','scope','disable','collapse']){
      const f=fixture();f.safari('gesturestart',1);
      let foreignUp=0;
      f.onDraw(()=>{
        if(mode==='focus')f.focusEvent(f.second);
        if(mode==='scope')f.scene.scope={...f.scope,goUp:()=>foreignUp++};
        if(mode==='disable')f.marker.disabled=true;
        if(mode==='collapse')f.stage.getBoundingClientRect=()=>({x:0,y:0,width:0,height:300});
      });
      f.safari('gesturechange',.75);
      assert(f.scene.camera.distance>5.7);
      if(f.counts().up+foreignUp!==0)failures.push({mode,oldUp:f.counts().up,foreignUp});
    }
    assert.deepEqual(failures,[],'no stale semantic outward navigation after camera draw');

    const other=fixture(),transfer={key:'foreign-transfer'};other.safari('gesturestart',1);
    other.onDraw(()=>{other.focusEvent(other.second);other.scene.zoomTransfer=transfer;});
    other.safari('gesturechange',.75);assert.equal(other.counts().up,0);assert.equal(other.scene.zoomTransfer,transfer,'do not clear another transfer');
    other.onDraw(null);other.safari('gesturechange',.65);assert.equal(other.counts().up,0,'remaining scale is camera-only');
    const current=fixture();current.safari('gesturestart',1);current.safari('gesturechange',.75);
    assert.equal(current.counts().up,1,'unchanged current deliberate outward gesture');
    const blank=fixture();blank.focus(blank.stage);blank.safari('gesturestart',1,blank.stage);blank.safari('gesturechange',.75,blank.stage);
    assert.equal(blank.counts().up,1,'blank stage outward behavior unchanged');
  });
  function deepCameraOnly(f){
    f.focus(f.stage);f.hit(f.blank);
    for(let i=0;i<4;i++)f.wheel(-100,{target:f.blank,composedPath:()=>[f.blank,f.stage]});
    assert.equal(f.scene.camera.distance,3.2);assert.equal(f.counts().drills,0);
    f.focus(f.marker);f.hit(f.marker);
  }
  test(surface+' fresh exact physical device at camera-only lower limit can continue deliberate semantic zoom once',()=>{
    const f=fixture();deepCameraOnly(f);
    f.wheel();assert.equal(f.counts().drills,1);
    assert.deepEqual([f.scene.camera.yaw,f.scene.camera.pitch],[27,14]);
    assert.equal(f.counts().clicks,0);assert.equal(f.scene.zoomTransfer,null);
    f.wheel();assert.equal(f.counts().drills,1);
  });
  test(surface+' already deep camera still requires current physical admission before and after drawing',()=>{
    for(const [why,change] of [['focus',f=>{f.focus(f.stage);return{};}],
      ['foreign hit',f=>{f.hit(f.blank);return{};}],['overlap',f=>{f.stack([f.marker,{}]);return{};}],
      ['retired owner',f=>{f.current(false);return{};}],['untrusted',()=>({isTrusted:false})],
      ['uncancellable',()=>({cancelable:false})],['preconsumed',()=>({defaultPrevented:true})],
      ['not cancelled',()=>({preventDefault(){}})],['scope moves after draw',f=>{f.onDraw(()=>{f.scene.scope={...f.scope};});return{};}],
      ['focus moves after draw',f=>{f.onDraw(()=>f.focus(f.stage));return{};}]]) {
      const f=fixture();deepCameraOnly(f);const options=change(f);f.wheel(-100,options);
      assert.equal(f.counts().drills,0,why);assert.equal(f.counts().clicks,0,why);
      assert(f.scene.zoomTransfer==null,why);
    }
  });
  test(surface+' intended physical device inward wheel crosses once through the existing zoom transfer, never clicks',()=>{
    for(const nested of [false,true]){
      const f=fixture();if(nested)f.hit({shadowRoot:{elementFromPoint:()=>f.child}});
      const options=nested?{target:f.child,composedPath:()=>[f.child,f.marker,f.stage]}:{};
      f.wheel(-100,options);assert(f.scene.camera.distance>3.9);assert.equal(f.counts().drills,0);
      f.wheel(-100,options);assert(f.scene.camera.distance<3.9);assert.equal(f.counts().drills,1);
      const transfer=f.transfer();assert.equal(transfer.key,deviceKey);
      assert(Math.abs(transfer.panX-(122/400-.5))<1e-10);
      assert(Math.abs(transfer.panY-(-.2))<1e-10);
      assert.equal(f.scene.camera.yaw,27);assert.equal(f.scene.camera.pitch,14);
      assert.equal(f.scene.zoomTransfer,null);assert.equal(f.counts().clicks,0);
      f.wheel(-100,options);assert.equal(f.counts().drills,1);
    }
  });
  test(surface+' shipped device scope adopts the ordinary transfer with unchanged orientation and existing Zone bookmark',()=>{
    const f=fixture(),scene=f.scene,zoneKey='zone:'+anchor,detailKey='device:'+anchor+'|'+deviceId;
    const retain=cut(brain,'function brainRetainSelectedAtlas(','\n}')+'\n}';
    const installScope=new Function('scene','stage','requestAnimationFrame','anchor',retain+
      '\nconst view={...scene.view,isConnected:true,dataset:{brainLevel:"zone"}},zone={key:anchor};'+
      'const selectedDevice=null,miniAnatomy=null,scopedDevices=[],scopedConcrete=new Set();'+
      'let cameraScope="zone:"+anchor,anatomicalArrival=null;const cameraBookmarks=new Map();'+
      cut(brain,'  function setCameraScope(','  const pulses=new Map();')+';return {setCameraScope,cameraBookmarks};');
    const installResume=new Function('pointers','span','let originalScope,pinchStart,startDistance,transitioned,target;'+
      cut(shared,'    this.resumeGesture = key=>{','    const capture = id')+';return this.resumeGesture;');
    installResume.call(scene,new Map(),()=>0);
    f.stage.classList={add(){},remove(){}};
    scene.setScope=(_label,reset,_spread,overview,_up,adopt)=>{
      scene.scope={spatialOverview:overview};
      if(adopt)assert.equal(scene.resumeGesture(adopt),true);
      else assert.equal(reset,false);
    };
    const api=installScope(scene,f.stage,()=>{},anchor);
    let opens=0;f.marker.brainZoom=()=>{opens++;api.setCameraScope(detailKey);};
    scene.camera.panX=.07;scene.camera.panY=-.04;
    f.wheel();f.wheel();
    assert.equal(opens,1);assert.equal(scene.zoomTransfer,null);
    assert.deepEqual([scene.camera.yaw,scene.camera.pitch],[27,14]);assert(scene.camera.distance<3.9);
    assert(Math.abs(scene.camera.panX-(122/400-.5))<1e-10);assert.equal(scene.camera.panY,-.2);
    const prior=api.cameraBookmarks.get(zoneKey);
    assert.deepEqual([prior.yaw,prior.pitch,prior.distance,prior.panX,prior.panY],[27,14,scene.camera.distance,.07,-.04]);
    scene.cancelGesture=()=>{scene.zoomTransfer=null;};api.setCameraScope(zoneKey);
    assert.deepEqual(scene.camera,prior);
  });
  const wheelRejects=[
    ['unauthorized',f=>f.current(false)],['row or camera guard',f=>f.allowed(false)],
    ['overlap',f=>f.stack([f.marker,{}])],['another visible marker',f=>f.stack([{}])],
    ['no current hit',f=>f.stack([])],['overlay',f=>f.hit(f.blank)],['no composed top hit',f=>f.hit(null)],
    ['unresolvable shadow',f=>f.hit({shadowRoot:{elementFromPoint:()=>null}})],
    ['failed hit walk',f=>{f.doc.elementFromPoint=()=>{throw Error('hit');};}],
    ['other focus',f=>f.focus(f.stage)],['detached',f=>{f.marker.isConnected=false;}],
    ['hidden',f=>{f.marker.hidden=true;}],['disabled',f=>{f.marker.disabled=true;}],
    ['aria hidden',f=>f.aria('true')],['removed region',f=>f.region(false)],
    ['retired scene marker',f=>{f.scope.nodes=[];}],['duplicate scene marker',f=>{f.scope.nodes.push({button:f.marker});}],
    ['hidden document',f=>{f.doc.hidden=true;}],['hidden stage',f=>{f.stage.hidden=true;}],
    ['hidden view',f=>{f.scene.view.hidden=true;}],['not Full Brain',f=>{f.stage.dataset.cameraSemanticWheel='false';}],
    ['inline detail',f=>{f.marker.brainInlineDetail=true;}],['rule',f=>{f.marker.dataset.nodeType='rule';}],
    ['entity',f=>{f.marker.dataset.nodeType='output';}],['synthetic group',f=>{f.marker.dataset.brainKey='coverage-group:1';}],
    ['standalone',f=>{f.marker.dataset.brainKey='device:fan.fixture';}],['no current callback',f=>{delete f.marker.brainWheelZoomCurrent;}],
    ['exception',f=>{f.marker.brainWheelZoomCurrent=()=>{throw Error('scope');};}],
    ['untrusted',()=>({isTrusted:false})],['uncancellable',()=>({cancelable:false})],['not actually cancelled',()=>({preventDefault(){}})],
    ['modified shift',()=>({shiftKey:true})],['modified alt',()=>({altKey:true})],
    ['horizontal',()=>({deltaX:200})],['nonfinite point',()=>({clientX:NaN})],
    ['wrong event path',f=>({composedPath:()=>[f.blank,f.stage]})],
    ['missing event path',()=>({composedPath:undefined})],
  ];
  test(surface+' rejected selected ordinary wheel targets only zoom the camera without drilling or clicks',()=>{
    for(const [why,change] of wheelRejects){
      const f=fixture();const options=change(f);f.wheel(-100,options);f.wheel(-100,options);
      assert.equal(f.counts().drills,0,why);assert.equal(f.counts().clicks,0,why);assert(f.scene.camera.distance<3.9,why);
      assert.equal(f.scene.zoomTransfer,undefined,why);
    }
  });
  test(surface+' selected ordinary wheel rechecks exact admission after drawing and does not erase unrelated transfer',()=>{
    for(const [why,change] of [
      ['revoked',f=>f.current(false)],['removed',f=>f.region(false)],['hidden after projection',f=>{f.marker.hidden=true;}],
      ['scope replaced',f=>{f.scene.scope={...f.scope};}],['focus moved',f=>f.focus(f.stage)],
      ['new transfer',f=>{f.scene.zoomTransfer={key:'other'};}]
    ]){
      const f=fixture();f.wheel();f.onDraw(()=>change(f));f.wheel();
      assert.equal(f.counts().drills,0,why);assert.equal(f.counts().clicks,0,why);assert(f.scene.camera.distance<3.9,why);
      if(why==='new transfer')assert.equal(f.scene.zoomTransfer.key,'other');
      else assert.equal(f.scene.zoomTransfer,null,why);
    }
  });
  test(surface+' the crossing must itself be a cancelled current hit, not a stale wheel transaction target',()=>{
    for(const [why,change] of [
      ['later wheel not cancellable',()=>({cancelable:false})],
      ['later cancellation ineffective',()=>({preventDefault(){}})],
      ['new projection put another point beneath the retained original target',f=>{f.hit(f.blank);}],
      ['later overlap',f=>{f.stack([f.marker,{}]);}]
    ]){
      const f=fixture();f.wheel();f.wheel(-100,change(f));assert(f.scene.camera.distance<3.9,why);
      assert.equal(f.counts().drills,0,why);assert.equal(f.counts().clicks,0,why);
    }
  });
  test(surface+' a preconsumed crossing is never authority for a new ordinary wheel drill',()=>{
    for(const override of [{defaultPrevented:true,preventDefault(){}},{defaultPrevented:true}]){
      const f=fixture();f.wheel();assert(f.scene.camera.distance>3.9);
      f.wheel(-100,override);assert(f.scene.camera.distance<3.9);
      assert.equal(f.counts().drills,0);assert.equal(f.counts().clicks,0);
      assert.equal(f.scene.zoomTransfer,undefined);
    }
  });
  test(surface+' a selected callback without synchronous adoption retires only its own transfer',()=>{
    for(const result of [undefined,false]){
      const f=fixture();f.marker.brainZoom=()=>result;f.wheel();f.wheel();
      assert.equal(f.scene.zoomTransfer,null);assert.equal(f.counts().clicks,0);
      assert(f.scene.camera.distance<3.9);
    }
    const failed=fixture();failed.marker.brainZoom=()=>{throw Error('declined after admission');};failed.wheel();
    assert.throws(()=>failed.wheel(),/declined after admission/);assert.equal(failed.scene.zoomTransfer,null);
    const replacement=fixture(),other={key:'other-scope'};
    replacement.marker.brainZoom=()=>{replacement.scene.zoomTransfer=other;};
    replacement.wheel();replacement.wheel();assert.equal(replacement.scene.zoomTransfer,other);
  });
  test(surface+' unchanged ctrl wheel, keyboard plus, outward and native page scroll controls',()=>{
    const pinch=fixture();pinch.allowed(false);pinch.wheel(-100,{ctrlKey:true});pinch.wheel(-100,{ctrlKey:true});assert.equal(pinch.counts().drills,1);
    const key=fixture();key.allowed(false);key.plus();assert.equal(key.counts().drills,1);
    const outward=fixture();outward.scene.camera.distance=5.5;outward.wheel(100);assert.equal(outward.counts().up,1);assert.equal(outward.counts().drills,0);
    const native=fixture();native.focus({});native.wheel();assert.deepEqual(native.counts(),{clicks:0,drills:0,up:0,prevented:0});
    assert.equal(native.scene.camera.distance,5);
  });
  test(surface+' exact production normal-device guard is restricted to current complete noncamera physical group',()=>{
    const source=cut(brain,'        const wheelCurrent=()=>{','        const open=()=>');
    const guard=new Function('ctx','with(ctx){'+source+'return wheelCurrent;}');
    function build(){
      const row={id:deviceId,entities:['light.one','sensor.two'],reportedEntityTotal:2},zone={key:anchor};
      const ctx={embedded:false,hitAuthorized:()=>true,denseScopeCurrent:()=>true,denseWithdrawn:false,
        zone,wheelZone:zone,wheelDevice:row.id,wheelMembers:row.entities.join(','),selected:null,selectedDevice:null,selectedSensor:null,
        cameraScope:'zone:'+anchor,view:{dataset:{brainLevel:'zone'}},
        inventoryCoverage:{deviceScopeIncomplete:false},scopedDevices:[row],row,
        scopedConcrete:new Set(row.entities),scopedCameras:[],stage:{hasAttribute:()=>false}};
      return {ctx,row,current:guard(ctx)};
    }
    assert.equal(build().current(),true);
    for(const [why,change] of [
      ['embedded',c=>{c.embedded=true;}],['scope revoked',c=>{c.hitAuthorized=()=>false;}],
      ['dense authority revoked',c=>{c.denseScopeCurrent=()=>false;}],['dense withdrawal',c=>{c.denseWithdrawn=true;}],
      ['same-name replaced zone',c=>{c.zone={key:anchor};}],['zone absent',c=>{c.zone=null;}],
      ['selected rule',c=>{c.selected={};}],['selected device',c=>{c.selectedDevice={};}],['selected sensor',c=>{c.selectedSensor={};}],
      ['nonzone camera scope',c=>{c.cameraScope='device:'+anchor+'|'+deviceId;}],['nonzone view',c=>{c.view.dataset.brainLevel='rule';}],
      ['coverage map',c=>{c.stage.hasAttribute=()=>true;}],['nonphysical id',c=>{c.row.id='light.one';}],
      ['same row changed ID',c=>{c.row.id='b'.repeat(32);}],['incomplete scope',c=>{c.inventoryCoverage.deviceScopeIncomplete=true;}],
      ['changed row',c=>{c.scopedDevices=[{...c.row}];}],['duplicate ID',c=>{c.scopedDevices.push({...c.row});}],
      ['empty group',c=>{c.row.entities=[];}],['unknown concrete entity',c=>{c.scopedConcrete.delete('sensor.two');}],
      ['truncated group',c=>{c.row.reportedEntityTotal=3;}],['same row mutation',c=>{c.row.entities[0]='light.other';c.scopedConcrete.add('light.other');}],['camera domain',c=>{c.row.entities=['camera.one','sensor.two'];c.scopedConcrete.add('camera.one');}],
      ['camera set',c=>{c.scopedCameras=['light.one'];}],['stale guard throws',c=>{c.hitAuthorized=()=>{throw Error('retired');};}]
    ]){
      const {ctx,current}=build();change(ctx);assert.equal(current(),false,why);
    }
  });
  test(surface+' production marker callback admits only exact unique current hit and still-visible bound row',()=>{
    const start="    if(typeof node.wheelCurrent==='function'&&typeof m.brainZoom==='function')m.brainWheelZoomCurrent=point=>{";
    const end="    // A configured trigger can be an already admitted light/switch. Its\n";
    assert.equal(brain.split(start).length,2,'one exact marker callback');
    assert.equal(brain.split(end).length,2,'one exact following glyph boundary');
    const src=cut(brain,start,end);
    assert(src.endsWith('    };\n'),'extract only the complete callback before the device glyph');
    const install=new Function('node','m','hitVisible','hitStack',src);
    let allowed=true,visible=true,hits=[];const m={brainZoom(){}};
    install({wheelCurrent:()=>allowed},m,()=>visible,()=>hits);
    assert.equal(typeof m.brainWheelZoomCurrent,'function');assert.equal(m.brainWheelZoomCurrent(),true);
    for(const list of [[],[{}],[m,{}],[m,m]]){hits=list;assert.equal(m.brainWheelZoomCurrent({x:1,y:2}),false);}
    hits=[m];assert.equal(m.brainWheelZoomCurrent({x:1,y:2}),true);visible=false;
    assert.equal(m.brainWheelZoomCurrent(),false);visible=true;allowed=false;
    assert.equal(m.brainWheelZoomCurrent({x:1,y:2}),false);
  });
}
