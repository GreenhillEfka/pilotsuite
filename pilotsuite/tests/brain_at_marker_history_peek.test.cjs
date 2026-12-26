'use strict';
// Exact source methods in inert DOM/state/queue mocks. Browser layout and
// real Recorder acceptance remain separate; no HA or new history requests.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const cut=(s,a,b)=>{const start=s.indexOf(a),end=s.indexOf(b,start+1);assert(start>=0&&end>start,a);return s.slice(start,end);};
const box=(left,top,right,bottom)=>({left,top,right,bottom,width:right-left,height:bottom-top});
for(const [surface,file] of [
  ['Native','../../custom_components/pilotsuite_single_action/native_brain.js'],
  ['App mirror','../pilotsuite/web/app-panel/brain-v7.js']
]){
  const src=fs.readFileSync(path.resolve(__dirname,file),'utf8');
  test(surface+' unpinned peek uses bounded adjacent regions at 320/1280, not bottom or offscreen',()=>{
    const api=new Function(cut(src,'function brainQuickPeekRegions(','export function mountNativeBrain(')+'return {brainQuickPeekRegions,brainQuickPeekPosition};')();
    for(const width of [320,1280]){
      const clip=box(0,0,width,width===320?250:480),marker=box(width/2-22,clip.height/2-22,width/2+22,clip.height/2+22);
      const regions=api.brainQuickPeekRegions(clip,marker);assert(regions.length>=2);
      const region=regions.find(r=>api.brainQuickPeekPosition(r,Math.min(r.width,220),120));assert(region);
      const w=Math.min(region.width,220),p=api.brainQuickPeekPosition(region,w,120);
      assert(p.x>=4&&p.y>=4&&p.x+w<=width-4&&p.y+120<=clip.bottom-4);
      assert(p.x+w<=marker.left-8||p.x>=marker.right+8||p.y+120<=marker.top-8||p.y>=marker.bottom+8);
      const edge=api.brainQuickPeekRegions(box(40,20,width-40,230),box(30,40,74,84));
      assert(edge.length>0);const e=edge.find(r=>api.brainQuickPeekPosition(r,Math.min(r.width,200),90));assert(e);
      const ew=Math.min(e.width,200),ep=api.brainQuickPeekPosition(e,ew,90);
      assert(ep.x>=44&&ep.x+ew<=width-44&&ep.y>=24&&ep.y+90<=226);
    }
    assert.deepEqual(api.brainQuickPeekRegions(box(0,0,320,250),box(400,0,444,44)),[]);
    assert.deepEqual(api.brainQuickPeekRegions(box(0,0,320,250),box(NaN,0,44,44)),[]);
    assert.deepEqual(api.brainQuickPeekRegions(box(0,0,80,80),box(20,20,64,64)),[]);
    const one=api.brainQuickPeekRegions(box(0,0,320,250),box(130,100,174,144))[0];
    assert.equal(api.brainQuickPeekPosition(one,500,40),null);
    assert.equal(api.brainQuickPeekPosition(one,120,500),null);
  });
  const makeContext=()=>{
    const owner={isConnected:true,hidden:false,dataset:{brainKey:'sensor.fixture'},matches:()=>true};
    const item={entity:'sensor.fixture',unit:'lx'},zone={key:'binary_sensor.fixture'},scene={scope:{}};
    const clip=box(0,0,320,250),marker=box(130,100,174,144);
    const ctx={nativeQuickPeek:true,quickPinned:false,quickOwner:owner,quickItem:item,zone,scene,cameraScope:'zone:'+zone.key,
      quickAdmission:null,view:{hidden:false},scope:{activeElement:owner},stage:{contains:n=>n===owner},
      doc:{hidden:false,elementFromPoint:()=>owner},scopedConcrete:new Set([item.entity]),sensors:[item],
      hitAuthorized:()=>true,hitVisible:()=>true,quickMetadataCurrent:()=>true,latestStates:{},
      quickPeekGeometry:()=>({clip,marker,origin:{x:0,y:0}}),hitStack:()=>[owner],
      owner,item,clip,marker};
    owner.contains=n=>n===owner;owner.closest=()=>owner;
    ctx.quickAdmission={owner,item,zone,sceneScope:scene.scope,cameraScope:ctx.cameraScope,point:null};
    return ctx;
  };
  test(surface+' exact current quick ticket admits focus or unique real hover, rejects stale/detached/revoked/ambiguous',()=>{
    const make=new Function('ctx','with(ctx){'+cut(src,'  function quickPeekCurrent(','  function clearQuickPlacement(')+';return quickPeekCurrent;}');
    const c=makeContext(),current=make(c);assert.equal(current(c.quickAdmission),true);
    for(const [why,change] of [
      ['old ticket',c=>{c.quickAdmission={...c.quickAdmission};}],['detached',c=>{c.owner.isConnected=false;}],
      ['owner replaced',c=>{c.quickOwner={};}],['row replaced',c=>{c.quickItem={...c.item};}],
      ['zone changed',c=>{c.zone={key:c.zone.key};}],['scene changed',c=>{c.scene.scope={};}],
      ['camera scope changed',c=>{c.cameraScope='other';}],['source revoked',c=>{c.hitAuthorized=()=>false;}],
      ['not visible',c=>{c.hitVisible=()=>false;}],['focused but covered',c=>{c.doc.elementFromPoint=()=>({});}],['map view hidden',c=>{c.view.hidden=true;}],
      ['row no longer unique',c=>{c.sensors.push({...c.item});}],['not admitted',c=>{c.scopedConcrete.clear();}],
      ['metadata changed',c=>{c.quickMetadataCurrent=()=>false;}],['geometry clipped',c=>{c.quickPeekGeometry=()=>null;}],
      ['lost focus/no hover',c=>{c.scope.activeElement=null;}],
      ['not actual hover',c=>{c.scope.activeElement=null;c.quickAdmission.point={x:150,y:120};c.owner.matches=()=>false;}],
      ['clipped hover point',c=>{c.scope.activeElement=null;c.quickAdmission.point={x:1000,y:120};}],
      ['overlap',c=>{c.scope.activeElement=null;c.quickAdmission.point={x:150,y:120};c.hitStack=()=>[c.owner,{}];}],
      ['occluded',c=>{c.scope.activeElement=null;c.quickAdmission.point={x:150,y:120};c.doc.elementFromPoint=()=>({});}],
    ]){
      const ctx=makeContext(),guard=make(ctx),ticket=ctx.quickAdmission;change(ctx);assert.equal(guard(ticket),false,why);
    }
    const hover=makeContext();hover.scope.activeElement=null;hover.quickAdmission.point={x:150,y:120};
    assert.equal(make(hover)(hover.quickAdmission),true);
  });
  test(surface+' actual composed stage clip and existing placement callback follow visible marker motion, not pinned detail',()=>{
    const helper=cut(src,'function brainQuickPeekRegions(','export function mountNativeBrain(');
    const geometry=new Function('ctx','with(ctx){'+cut(src,'  function quickPeekGeometry(','  function quickPeekCurrent(')+';return quickPeekGeometry;}');
    const sync=new Function('ctx',helper+'with(ctx){'+cut(src,'  function clearQuickPlacement(','  const closePinned=')+';return {syncQuickPeek,clearQuickPlacement};}');
    for(const width of [320,1280]){
      const root={host:null},container={clientLeft:0,clientTop:0,clientWidth:width-20,clientHeight:250,
        getBoundingClientRect:()=>box(10,0,width-10,250),getRootNode:()=>root};
      const stage={clientLeft:0,clientTop:0,clientWidth:width,clientHeight:300,offsetWidth:width,offsetHeight:300,
        scrollLeft:0,scrollTop:0,parentElement:container,getBoundingClientRect:()=>box(0,0,width,300)};
      const doc={defaultView:{innerWidth:width,innerHeight:300,visualViewport:{offsetLeft:0,offsetTop:10,width,height:280},
        getComputedStyle:()=>({overflowX:'hidden',overflowY:'auto'})}};
      let marker=box(width/2-22,100,width/2+22,144),closes=0;
      const owner={getBoundingClientRect:()=>marker};
      const c={nativeQuickPeek:true,quickPinned:false,quickOwner:owner,quickAdmission:{},quickPlacement:null,doc,stage,quickPeekCurrent:()=>true};
      c.quickPeekGeometry=geometry(c);
      assert.deepEqual(c.quickPeekGeometry(owner).clip,{left:10,top:10,right:width-10,bottom:250});
      const style=new Map();let writes=0,peekHeight=120;
      c.quickHistory={hidden:false,dataset:{},style:{setProperty:(k,v)=>{writes++;style.set(k,v);},removeProperty:k=>style.delete(k)},
        getBoundingClientRect(){const x=parseFloat(style.get('--ps-peek-x')||0),y=parseFloat(style.get('--ps-peek-y')||0),w=parseFloat(style.get('--ps-peek-width')||200);return box(x,y,x+w,y+peekHeight);}};
      c.closeQuick=()=>{closes++;c.quickOwner=null;};
      const api=sync(c);assert.equal(api.syncQuickPeek(),true);
      assert.equal(c.quickHistory.dataset.quickPeek,'ready');const old=c.quickHistory.getBoundingClientRect(),initialWrites=writes;
      assert.equal(api.syncQuickPeek(),true);assert.equal(writes,initialWrites,'unchanged draw should not refit');
      peekHeight=110;assert.equal(api.syncQuickPeek(),true);assert(writes>initialWrites,'recorded chart height changes refit');
      marker=box(width/2-22,35,width/2+22,79);assert.equal(api.syncQuickPeek(),true);
      const next=c.quickHistory.getBoundingClientRect();assert.notDeepEqual(next,old);
      assert(next.left>=13.5&&next.right<=width-13.5&&next.top>=13.5&&next.bottom<=246.5);
      assert(next.right<=marker.left-7.5||next.left>=marker.right+7.5||next.bottom<=marker.top-7.5||next.top>=marker.bottom+7.5);
      c.quickPinned=true;api.clearQuickPlacement();assert.equal(c.quickHistory.dataset.quickPeek,undefined);assert.equal(style.size,0);
      marker=box(width+10,100,width+54,144);assert.equal(api.syncQuickPeek(),true);assert.equal(closes,0);
      c.quickPinned=false;assert.equal(api.syncQuickPeek(),false);assert.equal(closes,1);
      // The optional presentation may not throw into BrainScene.draw().
      c.quickOwner=owner;marker=box(width/2-22,100,width/2+22,144);
      c.quickHistory.getBoundingClientRect=()=>{throw Error('layout');};
      assert.equal(api.syncQuickPeek(),false);assert.equal(closes,2);assert.equal(c.quickHistory.hidden,true);
    }
  });
  test(surface+' actual paint-containment clips both axes, rounded bounds inset and ambiguous graphics retire peek before read',()=>{
    const helper=cut(src,'function brainQuickPeekRegions(','export function mountNativeBrain(');
    const geometry=new Function('ctx','with(ctx){'+cut(src,'  function quickPeekGeometry(','  function quickPeekCurrent(')+';return quickPeekGeometry;}');
    const sync=new Function('ctx',helper+'with(ctx){'+cut(src,'  function clearQuickPlacement(','  const closePinned=')+';return syncQuickPeek;}');
    const normal={overflowX:'visible',overflowY:'visible',contain:'none',visibility:'visible',opacity:'1',
      borderTopLeftRadius:'0px',borderTopRightRadius:'0px',borderBottomLeftRadius:'0px',borderBottomRightRadius:'0px'};
    function make({ancestorStyle={},stageStyle={},short=false,narrow=false}={}){
      const root={host:null},container={clientLeft:0,clientTop:0,clientWidth:narrow?100:320,clientHeight:short?100:300,
        getBoundingClientRect:()=>box(0,0,narrow?100:320,short?100:300),getRootNode:()=>root};
      const stage={clientLeft:0,clientTop:0,clientWidth:320,clientHeight:300,offsetWidth:320,offsetHeight:300,
        scrollLeft:0,scrollTop:0,parentElement:container,getBoundingClientRect:()=>box(0,0,320,300)};
      const owner={getBoundingClientRect:()=>narrow?box(30,138,74,182):box(138,30,182,74)};
      const styles=new Map([[stage,{...normal,overflowX:'hidden',overflowY:'hidden',...stageStyle}],[container,{...normal,...ancestorStyle}]]);
      const doc={defaultView:{innerWidth:320,innerHeight:300,getComputedStyle:node=>styles.get(node)}};
      const c={nativeQuickPeek:true,quickPinned:false,quickOwner:owner,quickAdmission:{},quickPlacement:null,doc,stage,quickPeekCurrent:()=>true};
      let closed=0;c.closeQuick=()=>{closed++;c.quickOwner=null;c.quickHistory.hidden=true;};
      const style=new Map();c.quickHistory={hidden:false,dataset:{},style:{setProperty:(k,v)=>style.set(k,v),removeProperty:k=>style.delete(k)},
        getBoundingClientRect(){const x=parseFloat(style.get('--ps-peek-x')||0),y=parseFloat(style.get('--ps-peek-y')||0),w=parseFloat(style.get('--ps-peek-width')||280);return box(x,y,x+w,y+120);}};
      c.quickPeekGeometry=geometry(c);return {c,owner,place:sync(c),closed:()=>closed};
    }
    const base=make();assert.deepEqual(base.c.quickPeekGeometry(base.owner).clip,{left:0,top:0,right:320,bottom:300});
    assert.equal(base.place(),true);assert.equal(base.c.quickHistory.dataset.quickPeek,'ready');
    for(const contain of ['paint','strict','content','layout paint']){
      for(const axis of ['bottom','right']){
        const f=make({short:axis==='bottom',narrow:axis==='right',ancestorStyle:{contain}});
        const actual={edge:f.c.quickPeekGeometry(f.owner).clip[axis],placed:f.place(),closed:f.closed(),hidden:f.c.quickHistory.hidden};
        assert.deepEqual(actual,{edge:100,placed:false,closed:1,hidden:true},contain+' '+axis);
      }
    }
    const identity=make({ancestorStyle:{transform:'matrix(1, 0, 0, 1, 0, 0)'},stageStyle:{transform:'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)'}});
    assert.equal(identity.place(),true);
    const rounded=make({stageStyle:{borderTopLeftRadius:'20px 10px',borderBottomRightRadius:'10% 12px'}});
    assert.deepEqual(rounded.c.quickPeekGeometry(rounded.owner).clip,{left:6,top:3,right:310,bottom:296});
    assert.equal(rounded.place(),true);
    const outerRounded=make({ancestorStyle:{contain:'paint',borderTopLeftRadius:'20px 10px',borderBottomRightRadius:'10% 12px'}});
    assert.deepEqual(outerRounded.c.quickPeekGeometry(outerRounded.owner).clip,{left:6,top:3,right:310,bottom:296});
    assert.equal(outerRounded.place(),true);
    for(const style of [
      {clipPath:'inset(5px)'},{webkitClipPath:'circle(50%)'},{clip:'rect(0px,20px,20px,0px)'},
      {maskImage:'linear-gradient(black,transparent)'},{webkitMaskImage:'url(#shape)'},{maskBorderSource:'url(#shape)'},
      {filter:'blur(1px)'},{backdropFilter:'blur(1px)'},{transform:'matrix(1,0,0,1,1,0)'},{scale:'2'},
      {visibility:'hidden'},{opacity:'0'},{contentVisibility:'auto'},{borderTopLeftRadius:'calc(10px + 1%)',contain:'paint'}
    ]){
      for(const field of ['stageStyle','ancestorStyle']){
        const f=make({[field]:style});assert.equal(f.c.quickPeekGeometry(f.owner),null,JSON.stringify(style));
        assert.equal(f.place(),false);assert.equal(f.closed(),1);
      }
    }
  });
  test(surface+' existing single physical flight keeps latest B while discarding detached A and revoked queued C',async()=>{
    const make=new Function('ctx','with(ctx){'+cut(src,'  async function loadQuickHistory(','  function quickMetadataCurrent(')+';return loadQuickHistory;}');
    const calls=[],pending=[],c={nativeQuickPeek:true,quickPinned:false,quickOwner:null,quickItem:null,quickAdmission:null,
      quickBusy:false,quickWaiting:null,zone:{key:'binary_sensor.fixture'},allowed:true,closed:0,
      quickPeekCurrent:()=>c.allowed,syncQuickPeek:()=>true,refreshQuickMode(){},
      elem(){return {setAttribute(){}};},onSensorDetail(_zone,item,reading){calls.push(item.entity);return new Promise(resolve=>pending.push(()=>{reading.textContent=item.entity;resolve();}));},
      closeQuick(){c.closed++;c.quickOwner=null;c.quickWaiting=null;}};
    const load=make(c);
    function select(id){
      const owner={},item={entity:'sensor.'+id},reading={isConnected:true,textContent:'',replaceChildren(){this.textContent='';}};
      c.quickOwner=owner;c.quickItem=item;c.quickAdmission={owner,item};
      return {owner,item,reading,flight:load(item,owner,reading)};
    }
    const a=select('a');assert.deepEqual(calls,['sensor.a']);a.reading.isConnected=false;
    const b=select('b');await b.flight;assert.deepEqual(calls,['sensor.a']);b.reading.isConnected=false;
    const latest=select('latest');await latest.flight;assert.deepEqual(calls,['sensor.a']);
    pending.shift()();await a.flight;
    assert.deepEqual(calls,['sensor.a','sensor.latest']);assert.equal(a.reading.isConnected,false);
    assert.equal(latest.reading.textContent,'');pending.shift()();await Promise.resolve();await Promise.resolve();
    assert.equal(latest.reading.textContent,'sensor.latest');
    const next=select('next');assert.deepEqual(calls,['sensor.a','sensor.latest','sensor.next']);next.reading.isConnected=false;
    const cRow=select('revoked');await cRow.flight;c.allowed=false;pending.shift()();await next.flight;
    assert.deepEqual(calls,['sensor.a','sensor.latest','sensor.next']);assert.equal(c.closed,1);
  });
  test(surface+' existing quick dwell and queued read reject retired unpinned ticket without new triggers',async()=>{
    // Use actual product functions; all transport work is a local deferred.
    const make=new Function('ctx','with(ctx){'+cut(src,'  async function loadQuickHistory(','  function quickMetadataCurrent(')+
      cut(src,'  function previewSensor(','  view.addEventListener(\'keydown\'')+';return {loadQuickHistory,previewSensor};}');
    let calls=0,closes=0,pending=null;
    const c=makeContext();
    const reading={isConnected:true,textContent:'',replaceChildren(){}};
    Object.assign(c,{quickWaiting:null,quickBusy:false,quickFocus:false,quickTimer:null,dismissedQuickOwner:null,quickBinaryClass:null,
      quickPeekCurrent:()=>true,closeQuick(){closes++;c.quickOwner=null;c.quickItem=null;c.quickAdmission=null;},
      setTimeout:fn=>{pending=fn;return 1;},psBinaryHistoryKind:()=>null,
      elem(){return {append(){},setAttribute(){},replaceChildren(){}};},button(){throw Error('not requested');},
      inlineDetailAvailable:()=>false,quickHistory:{hidden:true,replaceChildren(){}},expandPinned:{},closePinned:{},
      refreshQuickMode(){},syncQuickPeek:()=>true,quickEntityButton:null,
      onSensorDetail(){calls++;return Promise.resolve();}});
    const fn=make(c);
    // Negative at queued-read dispatch, not simply later paint.
    c.quickPeekCurrent=()=>false;
    await fn.loadQuickHistory(c.item,c.owner,reading);assert.equal(calls,0);assert(closes>=1);
    // Native gate doesn't alter pinned or borrowed existing read path.
    c.quickOwner=c.owner;c.quickItem=c.item;c.quickPeekCurrent=()=>true;c.syncQuickPeek=()=>false;
    await fn.loadQuickHistory(c.item,c.owner,reading);assert.equal(calls,0,'no visible fit must stop before Recorder');
    c.syncQuickPeek=()=>true;c.quickOwner=c.owner;c.quickItem=c.item;c.quickPinned=true;
    await fn.loadQuickHistory(c.item,c.owner,reading);assert.equal(calls,1);
    c.quickOwner=c.owner;c.quickPinned=false;c.nativeQuickPeek=false;
    await fn.loadQuickHistory(c.item,c.owner,reading);assert.equal(calls,2);
    // Dwell admitted at initiation, but revoked before 450ms -> no read.
    c.nativeQuickPeek=true;c.quickOwner=null;c.quickItem=null;c.quickPinned=false;c.quickPeekCurrent=()=>true;
    fn.previewSensor(c.item,c.owner);assert.equal(typeof pending,'function');
    c.quickPeekCurrent=()=>false;await pending();assert.equal(calls,2);
    // A canceled old dwell may not publish against a newly selected ticket,
    // even if the same physical marker/row becomes focused again.
    c.quickPeekCurrent=()=>true;c.quickOwner=null;c.quickItem=null;c.quickPinned=false;
    fn.previewSensor(c.item,c.owner);const oldDwell=pending,oldTicket=c.quickAdmission;
    c.closeQuick();fn.previewSensor(c.item,c.owner);
    assert.notEqual(c.quickAdmission,oldTicket);
    await oldDwell();assert.equal(calls,2);assert.equal(c.quickHistory.hidden,true);
    c.quickPeekCurrent=()=>false;await pending();assert.equal(calls,2);
  });
}
