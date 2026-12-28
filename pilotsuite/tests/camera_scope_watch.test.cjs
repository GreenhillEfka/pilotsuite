const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone_camera_detail.js'),'utf8');
const sandbox={module:{exports:{}}};vm.runInNewContext(source.replaceAll('export function','function')+';module.exports={cameraWatchScope,cameraScopeAffected};',sandbox);
const {cameraWatchScope:parse,cameraScopeAffected:affected}=sandbox.module.exports;
const raw={schema:'pilotsuite/camera-watch/1',entity_ids:['binary_sensor.work','camera.office'],registry_ids:['anchor-id','camera-id'],area_ids:['office'],device_ids:['camera-device'],label_ids:['habitus_zone','work']};
test('camera watch binds only exact dependency IDs, rejects invalid proof',()=>{
 const scope=parse(raw,'binary_sensor.work','camera.office');assert.ok(scope);
 assert.equal(parse(raw,'binary_sensor.other','camera.office'),null);
 assert.equal(parse({...raw,entity_ids:['binary_sensor.work','camera.office','camera.foreign']},'binary_sensor.work','camera.office'),null);
 assert.equal(parse({...raw,device_ids:['https://outside']},'binary_sensor.work','camera.office'),null);
 assert.equal(parse({...raw,area_ids:['office','office']},'binary_sensor.work','camera.office'),null);
});
test('unrelated registry events and exact display-name changes do not invalidate; exact membership loss does',()=>{
 const scope=parse(raw,'binary_sensor.work','camera.office');
 for(const [type,data] of [
  ['entity_registry_updated',{action:'update',entity_id:'camera.other',changes:{labels:['other']}}],
  ['entity_registry_updated',{action:'update',entity_id:'camera.office',changes:{name:'New name'}}],
  ['area_registry_updated',{action:'update',area_id:'different',changes:{labels:['work']}}],
  ['device_registry_updated',{action:'update',device_id:'other-device',changes:{area_id:'office'}}],
  ['label_registry_updated',{action:'remove',label_id:'other'}]
 ])assert.equal(affected(scope,type,data),false);
 for(const [type,data] of [
  ['entity_registry_updated',{action:'update',entity_id:'camera.office',changes:{labels:['work']}}],
  ['entity_registry_updated',{action:'remove',entity_id:'binary_sensor.work'}],
  ['entity_registry_updated',{action:'update',entity_id:'camera.new',old_entity_id:'camera.office'}],
  ['entity_registry_updated',{action:'update',entity_id:'binary_sensor.new',new_labels:['habitus_zone','work']}],
  ['area_registry_updated',{action:'update',area_id:'office',changes:{labels:[]}}],
  ['device_registry_updated',{action:'update',device_id:'camera-device',changes:{area_id:'new'}}],
  ['label_registry_updated',{action:'remove',label_id:'work'}]
 ])assert.equal(affected(scope,type,data),true);
});


test('direct stock camera adapter uses the existing renderer and exact owning stock operations',async t=>{
 const $=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const mount=$.mountDirectStockCameraDetail;
 const anchor='binary_sensor.office',entity='camera.office',origin='https://ha.example',path='/api/camera_proxy/'+entity,
  streamPath='/api/hls/'+'a'.repeat(64)+'/master_playlist.m3u8';
 const drain=async()=>{for(let i=0;i<80;i++)await Promise.resolve();};
 const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
 class Node {
  constructor(doc,tag){this.ownerDocument=doc;this.localName=tag;this.children=[];this.parentNode=null;this.hidden=false;this.textContent='';this.attrs={};this.style={};this.naturalWidth=16;this.naturalHeight=12;this.pauseCount=0;this.loadCount=0;this._src=null;}
  get isConnected(){return !!this.parentNode?.isConnected;}
  getRootNode(){let n=this;while(n.parentNode)n=n.parentNode;return n;}
  append(...nodes){for(const node of nodes){node.remove();node.parentNode=this;this.children.push(node);}}
  remove(){if(!this.parentNode)return;const p=this.parentNode;this.parentNode=null;p.children=p.children.filter(n=>n!==this);}
  replaceChildren(...nodes){for(const c of [...this.children])c.remove();this.append(...nodes);}
  closest(){for(let n=this;n instanceof Node;n=n.parentNode)if(n.hidden||n.attrs['aria-hidden']==='true')return n;return null;}
  getBoundingClientRect(){return {width:this.hidden?0:100,height:this.hidden?0:50};}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];if(k==='src')this._src=null;}
  getAttribute(k){return k==='src'?this._src:Object.hasOwn(this.attrs,k)?this.attrs[k]:null;}
  set src(v){this._src=v;if(this.localName==='video')this.ownerDocument.videoAssignments.push(v);}
  get src(){return this._src;}
  decode(){return Promise.resolve();}
  canPlayType(){return this.ownerDocument.nativeHls?'maybe':'';}
  play(){return this.ownerDocument.playWait?.promise??Promise.resolve();}
  pause(){this.pauseCount++;}
  load(){this.loadCount++;}
 }
 const document=(nativeHls=true)=>{
  const d={isConnected:true,children:[],hidden:false,visibilityState:'visible',baseURI:origin+'/ingress/fixture',nativeHls,videoAssignments:[],created:[],urls:[],revoked:[],playWait:null};
  d.createElement=tag=>{const el=new Node(d,tag);d.created.push(el);return el;};
  d.defaultView={location:{origin},Blob,getComputedStyle:n=>({display:n?.hidden?'none':'block',visibility:'visible'}),
   URL:{createObjectURL(blob){const url='blob:fixture-'+d.urls.length;d.urls.push({url,blob});return url;},revokeObjectURL(url){d.revoked.push(url);}}};
  return d;
 };
 function response(opts={}){
  const state={cancel:0,release:0,bodyCancel:0,reads:0},rows=opts.chunks??[new Uint8Array([1,2,3])];let i=0;
  const reader={async read(){state.reads++;return i<rows.length?{done:false,value:rows[i++]}:{done:true};},cancel(){state.cancel++;return Promise.resolve();},releaseLock(){state.release++;}};
  const value={ok:opts.ok??true,status:opts.status??200,redirected:opts.redirected??false,url:opts.url??origin+path,
   headers:{get(k){return k==='content-type'?opts.type??'image/jpeg':k==='content-length'?opts.length??null:null;}},
   body:{getReader:()=>reader,cancel(){state.bodyCancel++;return Promise.resolve();}}};
  return {value,state};
 }
 function fixture(opts={}){
  const d=document(opts.nativeHls!==false),outer=new Node(d,'section'),host=new Node(d,'div'),opener=new Node(d,'button');
  outer.parentNode=d;d.children.push(outer);outer.append(host,opener);
  let live=true,allow=true,reader=null,capReader=null,streamReader=null,allowHook=null,currentHook=null;
  let registry={entity_id:entity,platform:'generic',hidden_by:null,disabled_by:null,entity_category:null},sample={entity_id:entity,state:'idle',attributes:{supported_features:2}},lease={};
  if(opts.mutate)opts.mutate(registry,sample,d);
  if(opts.noCurrent)live=false;
  const calls=[],responses=[],intents=[];
  const caps={frontend_stream_types:['hls'],two_way_audio:false};
  const api=mount?.(host,{anchor,entity,name:'Office',haOrigin:opts.haOrigin??origin,
   readCurrent:()=>({anchor,entity,registry,sample,lease}),isCurrent:()=>{currentHook?.();return live;},
   fetchSnapshot:args=>{calls.push(['still',args]);if(reader)return reader(args);const r=response();responses.push(r);return Promise.resolve(r.value);},
   readCapabilities:args=>{calls.push(['capabilities',args]);return capReader?capReader(args):Promise.resolve(caps);},
   requestStream:args=>{calls.push(['stream',args]);return streamReader?streamReader(args):Promise.resolve({url:streamPath});},
   allowLive:args=>{intents.push(args);allowHook?.();return allow;},onSnapshotSettled:opts.onSnapshotSettled});
  return {d,outer,host,opener,calls,responses,intents,api,
   current:x=>{live=x;},currentHook:f=>{currentHook=f;},allow:x=>{allow=x;},allowHook:f=>{allowHook=f;},fetch:f=>{reader=f;},cap:f=>{capReader=f;},stream:f=>{streamReader=f;},
   get registry(){return registry;},get sample(){return sample;},replaceRegistry:()=>{registry={...registry};},replaceLease:()=>{lease={};},
   changeSample:state=>{sample={...sample,state};},event:(over={})=>({isTrusted:true,type:'click',currentTarget:opener,...over}),
   video:()=>d.created.find(n=>n.localName==='video'&&n.isConnected),image:()=>d.created.find(n=>n.localName==='img'&&n.isConnected),
   status:()=>host.children[0]?.children.find(n=>n.attrs.role==='status')?.textContent,
   kinds:()=>calls.map(c=>c[0])};
 }
 await t.test('Current selected preview one bounded same-origin stock proxy, never a capability or live request',async()=>{
  const f=fixture();assert(f.api);assert.deepEqual(f.calls,[]);assert(f.api.preview());await drain();assert.deepEqual(f.kinds(),['still']);
  const a=f.calls[0][1];assert.deepEqual(Object.keys(a),['path','signal','method','redirect','cache','credentials']);assert.equal(a.path,path);assert.equal(a.method,'GET');assert.equal(a.redirect,'error');assert.equal(a.cache,'no-store');assert.equal(a.credentials,'same-origin');assert(!a.signal.aborted);
  assert(f.image());assert.match(f.status(),/Standbild \(kein Livebild\).*Aufnahmezeit unbekannt/);assert.equal(f.d.urls.length,1);assert.equal(f.api.preview(),false);assert.equal(f.calls.length,1);f.api.destroy();assert(a.signal.aborted);assert(!f.image());assert.deepEqual(f.d.revoked,[f.d.urls[0].url]);
 });
 await t.test('Only explicit owning trusted live intent requests capability and exact HLS, then back releases exact old video',async()=>{
  const f=fixture();f.api.preview();await drain();
  for(const event of [undefined,f.event({isTrusted:false}),f.event({currentTarget:f.host}),f.event({type:'mouseover'})])assert.equal(f.api.live(event,f.opener),false);
  assert.equal(f.intents.length,0);f.allow(false);assert.equal(f.api.live(f.event(),f.opener),false);assert.equal(f.calls.length,1);f.allow(true);
  assert(f.api.live(f.event(),f.opener));assert.equal(f.api.live(f.event(),f.opener),false);await drain();
  assert.deepEqual(f.kinds(),['still','still','capabilities','stream']);assert.deepEqual(Object.keys(f.calls[2][1]),['entity','signal']);assert.equal(f.calls[2][1].entity,entity);
  assert.deepEqual(Object.keys(f.calls[3][1]),['entity','format','signal']);assert.equal(f.calls[3][1].entity,entity);assert.equal(f.calls[3][1].format,'hls');
  const old=f.video();assert(old);assert.equal(old.src,streamPath);assert.deepEqual(f.d.videoAssignments,[streamPath]);assert.match(f.status(),/Keine Aufzeichnung durch PilotSuite/);
  assert(f.api.preview());assert.equal(old.src,null);assert.equal(old.pauseCount,1);assert.equal(old.loadCount,1);assert(!old.isConnected);assert(f.calls[3][1].signal.aborted);await drain();
  assert.deepEqual(f.kinds(),['still','still','capabilities','stream','still']);assert(f.image());assert(!f.video());f.api.destroy();
 });
 await t.test('Off/unknown/foreign/malformed/hidden/assumed/restored identity never begins a camera read',()=>{
  const bad=[
   {noCurrent:true},{haOrigin:'https://outside.example'},{mutate:(r,s,d)=>{d.baseURI='https://outside.example/';}},
   ...['off','unavailable','unknown','on'].map(state=>({mutate:(r,s)=>{s.state=state;}})),
   {mutate:r=>{r.entity_id='camera.foreign';}},{mutate:r=>{r.hidden_by='user';}},{mutate:r=>{r.disabled_by='user';}},
   {mutate:(r,s)=>{s.entity_id='camera.foreign';}},{mutate:(r,s)=>{s.attributes.restored=true;}},{mutate:(r,s)=>{s.attributes.assumed_state=true;}},
   {mutate:(r,s)=>{s.attributes.supported_features='2';}},{mutate:(r,s)=>{Object.defineProperty(s.attributes,'supported_features',{enumerable:true,get(){assert.fail('never invoke camera feature getter');}});}}
  ];
  for(const opts of bad){const f=fixture(opts);assert.equal(f.api,null);assert.deepEqual(f.calls,[]);}
 });
 await t.test('Still without reported STREAM or native HLS does not request a stream, even on click',async()=>{
  for(const attrs of [{supported_features:0},{}]){const f=fixture({mutate:(r,s)=>{s.attributes=attrs;}});assert(f.api.preview());await drain();assert(f.image());assert.equal(f.api.live(f.event(),f.opener),false);assert.deepEqual(f.kinds(),['still']);f.api.destroy();}
  const f=fixture({nativeHls:false});f.api.preview();await drain();assert(f.api.live(f.event(),f.opener));await drain();assert.deepEqual(f.kinds(),['still','still']);assert(f.image());assert(!f.video());f.api.destroy();
 });
 await t.test('Capability exact stock HLS report only; no WebRTC, duplicate, malformed or getter grant',async()=>{
  const getter={two_way_audio:false};Object.defineProperty(getter,'frontend_stream_types',{enumerable:true,get(){assert.fail('never invoke capability getter');}});
  for(const caps of [{frontend_stream_types:['web_rtc'],two_way_audio:false},{frontend_stream_types:['hls','hls'],two_way_audio:false},{frontend_stream_types:['hls','foreign'],two_way_audio:false},{frontend_stream_types:['hls']},{frontend_stream_types:['hls'],two_way_audio:'false'},getter]){
   const f=fixture();f.cap(()=>Promise.resolve(caps));f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();assert.deepEqual(f.kinds(),['still','still','capabilities']);assert(!f.video());f.api.destroy();
  }
  const f=fixture();f.cap(()=>Promise.resolve({frontend_stream_types:['web_rtc','hls'],two_way_audio:true}));f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();assert(f.video());f.api.destroy();
 });
 await t.test('Proxy wrong origin, redirect, non-200, wrong image type or byte budget cannot admit still/live',async()=>{
  for(const opts of [{url:'https://outside.example'+path},{redirected:true},{status:403,ok:false},{type:'text/html'},{length:'8000001'},
    {chunks:[new Uint8Array(8_000_001)]},{chunks:[]},{chunks:[new Uint16Array([1,2])]}]){
   const f=fixture(),all=[];f.fetch(()=>{const r=response(opts);all.push(r);return Promise.resolve(r.value);});
   f.api.preview();await drain();assert(!f.image());f.api.live(f.event(),f.opener);await drain();assert(!f.image());assert(!f.video());assert.deepEqual(f.kinds(),['still','still']);
   assert(all.every(r=>r.state.cancel+r.state.bodyCancel>=1));f.api.destroy();
  }
 });
 await t.test('HLS exact same-origin stock master path only; never full URL, query, foreign or extra result',async()=>{
  for(const result of [{url:'https://outside.example'+streamPath},{url:streamPath+'?token=x'},{url:'/api/hls/../master_playlist.m3u8'},{url:streamPath,extra:true}]){
   const f=fixture();f.stream(()=>Promise.resolve(result));f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();assert.equal(f.calls.length,4);assert(!f.video());assert.deepEqual(f.d.videoAssignments,[]);f.api.destroy();
  }
 });
 await t.test('Held snapshot after hide, and held stream/capability after return, cannot revive a retired generation',async()=>{
  const s=fixture(),d=deferred(),r=response();s.fetch(()=>d.promise);s.api.preview();await drain();s.api.hide();assert(s.calls[0][1].signal.aborted);d.resolve(r.value);await drain();assert(!s.image());assert.equal(r.state.bodyCancel,1);s.fetch(()=>Promise.resolve(response().value));assert(s.api.preview());await drain();assert(s.image());s.api.destroy();
  for(const kind of ['capabilities','stream']){
   const f=fixture(),hold=deferred();if(kind==='capabilities')f.cap(()=>hold.promise);else f.stream(()=>hold.promise);
   f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();assert(f.kinds().includes(kind));f.api.preview();await drain();hold.resolve(kind==='capabilities'?{frontend_stream_types:['hls'],two_way_audio:false}:{url:streamPath});await drain();
   assert(!f.video());assert.deepEqual(f.d.videoAssignments,[]);assert(f.image());assert.equal(f.kinds().filter(x=>x==='stream').length,kind==='stream'?1:0);f.api.destroy();
  }
 });
 await t.test('Back immediately cancels an acquired still reader even with a pending chunk',async()=>{
  const f=fixture(),hold=deferred();let cancels=0,released=0,reads=0;const r=response();r.value.body.getReader=()=>({read(){reads++;return hold.promise;},cancel(){cancels++;return Promise.resolve();},releaseLock(){released++;}});
  f.fetch(()=>Promise.resolve(r.value));assert(f.api.preview());await drain();assert.equal(reads,1);f.api.hide();assert.equal(cancels,1);hold.resolve({done:false,value:new Uint8Array([1])});await drain();assert.equal(cancels,1);assert.equal(released,1);assert(!f.image());f.api.destroy();
 });
 await t.test('Rights, registry, exact lease, physical host or STREAM loss retires own live video without another operation',async()=>{
  for(const kind of ['role','registry','lease','mount','hidden','feature','unavailable','base']){
   const f=fixture();f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();const old=f.video();assert(old);const count=f.calls.length;
   if(kind==='role')f.current(false);if(kind==='registry')f.replaceRegistry();if(kind==='lease')f.replaceLease();
   if(kind==='mount'){const foreign=new Node(f.d,'section');f.outer.append(foreign);foreign.append(f.host);}
   if(kind==='hidden')f.d.hidden=true;if(kind==='base')f.d.baseURI='https://outside.example/';if(kind==='feature')f.sample.attributes.supported_features=0;if(kind==='unavailable')f.changeSample('unavailable');
   assert.equal(f.api.sync(),false);assert.equal(old.src,null);assert.equal(old.pauseCount,1);assert.equal(old.loadCount,1);assert(!old.isConnected);assert.equal(f.calls.length,count);
   f.current(true);f.d.hidden=false;f.outer.append(f.host);f.sample.attributes.supported_features=2;f.changeSample('idle');assert.equal(f.api.preview(),false);assert.equal(f.calls.length,count);
  }
 });
 await t.test('Exact owner state refresh idle to streaming survives, old held play cannot overwrite newer still',async()=>{
  const f=fixture(),play=deferred();f.d.playWait=play;f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();const old=f.video();assert(old);
  f.changeSample('streaming');assert(f.api.sync());assert.equal(f.video(),old);assert(f.api.preview());await drain();const status=f.status();play.resolve();await drain();assert.equal(f.status(),status);assert.match(status,/Standbild \(kein Livebild\)/);assert.equal(old.src,null);assert(!old.isConnected);f.api.destroy();
 });
 await t.test('Transplanted exact renderer region/media/visible still cannot be current or request a new HLS grant',async()=>{
  for(const kind of ['region','media','still']){const f=fixture();f.api.preview();await drain();const region=f.host.children[0],media=region.children.find(n=>n.localName==='div'),owned=kind==='region'?region:kind==='media'?media:f.image();assert(owned);
   const foreign=new Node(f.d,'section'),sentinel=new Node(f.d,'p');f.outer.append(foreign);foreign.append(sentinel,owned);
   assert.equal(f.api.sync(),false,kind);assert.equal(f.api.live(f.event(),f.opener),false);await drain();assert.deepEqual(f.kinds(),['still']);assert(!f.video());assert(!owned.isConnected);assert.equal(sentinel.parentNode,foreign);assert.equal(f.d.revoked.length,1);
   f.host.append(region);assert.equal(f.api.preview(),false);assert.equal(f.calls.length,1);region.remove();
  }
 });
 await t.test('Move during held capability or stream reply retires before a late grant or any foreign video attachment',async()=>{
  for(const kind of ['capabilities','stream']){const f=fixture(),hold=deferred();if(kind==='capabilities')f.cap(()=>hold.promise);else f.stream(()=>hold.promise);
   f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();assert(f.kinds().includes(kind));
   const region=f.host.children[0],foreign=new Node(f.d,'section'),sentinel=new Node(f.d,'p');f.outer.append(foreign);foreign.append(sentinel,region);
   hold.resolve(kind==='capabilities'?{frontend_stream_types:['hls'],two_way_audio:false}:{url:streamPath});await drain();
   assert.deepEqual(f.d.videoAssignments,[]);assert(!f.video());assert.equal(f.kinds().filter(x=>x==='stream').length,kind==='stream'?1:0);assert(!region.isConnected);assert.equal(sentinel.parentNode,foreign);assert.equal(f.api.sync(),false);
  }
 });
 await t.test('Exact active video transplanted into foreign connected container is stopped and removed, only that owned node',async()=>{
  const f=fixture();f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();const video=f.video();assert(video);const count=f.calls.length,foreign=new Node(f.d,'section'),sentinel=new Node(f.d,'p');f.outer.append(foreign);foreign.append(sentinel,video);
  assert.equal(f.api.sync(),false);assert.equal(video.src,null);assert.equal(video.pauseCount,1);assert.equal(video.loadCount,1);assert(!video.isConnected);assert.deepEqual(foreign.children,[sentinel]);assert.equal(f.calls.length,count);
  f.api.destroy();assert.equal(video.pauseCount,1);assert.equal(f.api.preview(),false);
 });
 await t.test('Owned internal move is observed on deliberate hide as well as existing delivery; composed host ancestor cannot transplant',async()=>{
  const f=fixture();f.api.preview();await drain();f.api.live(f.event(),f.opener);await drain();const video=f.video(),region=f.host.children[0],foreign=new Node(f.d,'section');f.outer.append(foreign);foreign.append(region);f.api.hide();assert.equal(video.src,null);assert(!video.isConnected);assert(!region.isConnected);assert.equal(f.api.preview(),false);
  const g=fixture();g.api.preview();await drain();g.api.live(g.event(),g.opener);await drain();const old=g.video(),other=new Node(g.d,'section');other.parentNode=g.d;g.d.children.push(other);other.append(g.outer);assert(g.host.isConnected);assert.equal(g.api.sync(),false);assert.equal(old.src,null);assert(!old.isConnected);
  const h=fixture();h.api.preview();await drain();const owned=h.host.children[0],dest=new Node(h.d,'section');h.outer.append(dest);let checks=0;h.currentHook(()=>{if(++checks===2)dest.append(owned);});assert.equal(h.api.sync(),false);assert(!owned.isConnected);assert.equal(h.api.preview(),false);
 });
 await t.test('Existing legacy renderer keeps original API and normal still/live/hide behavior without direct mount mode',async()=>{
  const d=document(),outer=new Node(d,'section'),host=new Node(d,'div');outer.parentNode=d;d.children.push(outer);outer.append(host);
  const view=$.mountZoneCameraDetail(host,{anchor,entity,loadSnapshot:async a=>({...a,authorized:true,blob:new Blob([new Uint8Array([1,2,3])],{type:'image/jpeg'}),receivedAt:Date.now()}),loadStream:async a=>({...a,authorized:true,path:streamPath})});
  assert.deepEqual(Object.keys(view),['show','hide','destroy']);await view.show({depth:'camera-preview',authorized:true,revision:'one'});assert(d.created.some(n=>n.localName==='img'&&n.isConnected));await view.show({depth:'camera-detail',authorized:true,revision:'two',canStream:true});await drain();const video=d.created.find(n=>n.localName==='video'&&n.isConnected);assert(video);assert.equal(video.src,streamPath);view.hide();assert.equal(video.src,null);assert(!video.isConnected);view.destroy();
 });
 await t.test('Exact opener movement inside synchronous intent cannot reveal live URL',async()=>{
  const f=fixture();f.api.preview();await drain();const other=new Node(f.d,'div');f.outer.append(other);f.allowHook(()=>other.append(f.opener));
  assert.equal(f.api.live(f.event(),f.opener),false);assert.deepEqual(f.kinds(),['still']);assert(!f.video());f.api.destroy();
 });
 await t.test('Direct-only destroy confirms exact local normal cleanup once, not remote stream shutdown',async()=>{
  const f=fixture();assert(f.api.preview());await drain();assert(f.api.live(f.event(),f.opener));await drain();
  const video=f.video(),image=f.image(),region=f.host.children[0],count=f.calls.length;assert(video&&image&&region);
  assert.equal(f.api.destroy(),true);assert.equal(f.api.destroy(),true);
  assert.equal(video.src,null);assert.equal(video.pauseCount,1);assert.equal(video.loadCount,1);assert.equal(video.isConnected,false);
  assert.equal(image.src,null);assert.equal(image.isConnected,false);assert.equal(region.isConnected,false);
  assert.equal(f.d.revoked.length,f.d.urls.length);assert.equal(f.calls.length,count);assert.equal(f.api.preview(),false);
 });
 await t.test('Observed foreign-video move with a throwing local cleanup must still attempt every other owned step and fail sticky',async()=>{
  for(const method of ['pause','load','removeAttribute','remove']){
   const f=fixture();assert(f.api.preview());await drain();assert(f.api.live(f.event(),f.opener));await drain();
   const video=f.video(),image=f.image(),region=f.host.children[0],foreign=new Node(f.d,'section'),sentinel=new Node(f.d,'p'),count=f.calls.length;
   f.outer.append(foreign);foreign.append(sentinel,video);
   let throws=0;video[method]=()=>{throws++;throw Error('fixture cleanup failure');};
   assert.equal(f.api.sync(),false);assert.equal(f.api.destroy(),false);assert.equal(f.api.destroy(),false);assert.equal(throws,1);
   assert.equal(video.src,method==='removeAttribute'?streamPath:null);assert.equal(video.pauseCount,method==='pause'?0:1);assert.equal(video.loadCount,method==='load'?0:1);
   assert.equal(video.isConnected,method==='remove');assert.equal(video.parentNode,method==='remove'?foreign:null);
   assert.deepEqual(foreign.children,method==='remove'?[sentinel,video]:[sentinel]);
   assert.equal(image.src,null);assert.equal(image.isConnected,false);assert.equal(region.isConnected,false);
   assert.equal(f.d.revoked.length,f.d.urls.length);assert.equal(f.calls.length,count);assert.equal(f.api.preview(),false);
  }
  for(const method of ['removeAttribute','remove']){
   const f=fixture();assert(f.api.preview());await drain();assert(f.api.live(f.event(),f.opener));await drain();
   const video=f.video(),foreign=new Node(f.d,'section');f.outer.append(foreign);foreign.append(video);
   video[method]=()=>undefined;
   assert.equal(f.api.sync(),false);assert.equal(f.api.destroy(),false);assert.equal(f.api.destroy(),false);
   assert.equal(video.src,method==='removeAttribute'?streamPath:null);assert.equal(video.isConnected,method==='remove');
   assert.deepEqual(f.kinds(),['still','still','capabilities','stream']);assert.equal(f.api.preview(),false);
  }
 });
 await t.test('Failed local cleanup on still-to-live transition or hide cannot start another camera cycle',async()=>{
  const f=fixture();assert(f.api.preview());await drain();
  const image=f.image(),region=f.host.children[0];f.d.defaultView.URL.revokeObjectURL=()=>{throw Error('fixture revoke failure');};
  assert.equal(f.api.live(f.event(),f.opener),false);await drain();assert.deepEqual(f.kinds(),['still']);
  assert.equal(image.src,null);assert.equal(image.isConnected,false);assert.equal(region.isConnected,false);assert.equal(f.api.destroy(),false);assert.equal(f.api.preview(),false);
  const g=fixture();assert(g.api.preview());await drain();assert(g.api.live(g.event(),g.opener));await drain();
  const video=g.video(),oldImage=g.image(),oldRegion=g.host.children[0],count=g.calls.length;
  video.pause=()=>{throw Error('fixture pause failure');};g.api.hide();await drain();
  assert.equal(g.api.destroy(),false);assert.equal(g.api.sync(),false);assert.equal(g.api.preview(),false);assert.equal(g.calls.length,count);
  assert.equal(video.src,null);assert.equal(video.loadCount,1);assert.equal(video.isConnected,false);assert.equal(oldImage.isConnected,false);assert.equal(oldRegion.isConnected,false);
 });
 await t.test('Native video error cleanup failure retires instead of reviving an old grant',async()=>{
  const f=fixture();assert(f.api.preview());await drain();assert(f.api.live(f.event(),f.opener));await drain();
  const video=f.video(),image=f.image(),region=f.host.children[0],count=f.calls.length;
  video.load=()=>{throw Error('fixture load failure');};try{video.onerror();}catch{assert.fail('Owned local media error cleanup escaped');}
  assert.equal(f.api.destroy(),false);assert.equal(f.api.sync(),false);assert.equal(f.api.preview(),false);assert.equal(f.calls.length,count);
  assert.equal(video.src,null);assert.equal(video.pauseCount,1);assert.equal(video.isConnected,false);assert.equal(image.isConnected,false);assert.equal(region.isConnected,false);
 });

 await t.test('Direct camera exact retained still cleanup non-confirmation stays false and denies a new cycle',async()=>{
  for(const method of ['removeAttribute','remove']){
   const f=fixture();assert(f.api.preview());await drain();const image=f.image(),region=f.host.children[0],foreign=new Node(f.d,'section');f.outer.append(foreign);foreign.append(image);
   image[method]=()=>undefined;
   assert.equal(f.api.sync(),false);assert.equal(f.api.destroy(),false);assert.equal(f.api.destroy(),false);assert.equal(f.api.preview(),false);
   assert.equal(image.src,method==='removeAttribute'?f.d.urls[0].url:null);assert.equal(image.isConnected,method==='remove');assert(!region.isConnected);assert.deepEqual(f.kinds(),['still']);
  }
 });
 await t.test('Direct camera reentrant retirement during actual Abort dispatch cannot report false then later true',async()=>{
  const f=fixture();assert(f.api.preview());await drain();assert(f.image());const signal=f.calls[0][1].signal,results=[];
  signal.addEventListener('abort',()=>{results.push(f.api.destroy());},{once:true});
  results.push(f.api.destroy());results.push(f.api.destroy());
  console.log('REENTRANT_CAMERA '+JSON.stringify(results));assert.equal(f.api.preview(),false);
  assert.deepEqual(results,[false,false,false]);
 });
 await t.test('Owned renderer reentrant destroy observes unconfirmed cleanup once and still detaches exact local media',async()=>{
  const d=document(),outer=new Node(d,'section'),host=new Node(d,'div');outer.parentNode=d;d.children.push(outer);outer.append(host);
  let signal;
  const view=$.mountZoneCameraDetail(host,{anchor,entity,ownedMount:true,scopeCurrent:()=>true,
   loadSnapshot:async a=>{signal=a.signal;return {...a,authorized:true,blob:new Blob([new Uint8Array([1,2,3])],{type:'image/jpeg'}),receivedAt:Date.now()};}});
  await view.show({depth:'camera-preview',authorized:true,revision:'one'});
  const region=host.children[0],image=d.created.find(n=>n.localName==='img'&&n.isConnected),results=[];
  assert(image&&signal);
  signal.addEventListener('abort',()=>{results.push(view.destroy());},{once:true});
  results.push(view.destroy());results.push(view.destroy());
  assert.deepEqual(results,[false,false,false]);assert(signal.aborted);assert(!image.isConnected&&!region.isConnected);assert.equal(image.src,null);
  assert.equal(d.revoked.length,d.urls.length);assert.equal(view.mountCurrent(),false);
 });

 // The owner holds its exact signal-token flight independently of local
 // renderer destruction. Use controlled body promises (no network).
 function settlementFixture(){
  const receipts=[],f=fixture({onSnapshotSettled:r=>receipts.push(r)});
  const expect=(i,confirmed)=>{
   const receipt=receipts[i];
   assert(receipt);assert(Object.isFrozen(receipt));
   assert.deepEqual(Object.keys(receipt),['signal','confirmed']);
   assert.equal(receipt.signal,f.calls.filter(c=>c[0]==='still')[i][1].signal);
   assert.equal(receipt.confirmed,confirmed);
  };
  return {...f,receipts,expect};
 }
 function terminalResponse(opts={}){
  const r=response(opts),body=r.value.body,oldGet=body.getReader,oldCancel=body.cancel;
  let locked=false,opens=0;
  Object.defineProperty(body,'locked',{get(){return opts.lockWitness===false?undefined:locked;}});
  body.getReader=()=>{
   opens++;locked=true;const input=opts.reader?opts.reader:oldGet();
   return {read:()=>input.read(),cancel:()=>input.cancel(),releaseLock(){
    input.releaseLock();if(!opts.releaseNoop)locked=false;
   }};
  };
  body.cancel=()=>opts.bodyCancel?opts.bodyCancel():oldCancel();
  return {...r,body,opens:()=>opens};
 }
 await t.test('Signal-bound transport receipt is once per normal body terminal, no added operations or raw fields',async()=>{
  const f=settlementFixture(),bodies=[];
  f.fetch(()=>{
   const r=response(),body=new ReadableStream({start(c){c.enqueue(new Uint8Array([1,2,3]));c.close();}});
   r.value.body=body;bodies.push(body);return Promise.resolve(r.value);
  });
  assert(f.api.preview());await drain();assert(f.image());assert.equal(f.receipts.length,1);f.expect(0,true);assert.equal(bodies[0].locked,false);
  assert(f.api.live(f.event(),f.opener));await drain();assert(f.video());assert.equal(f.receipts.length,2);f.expect(1,true);
  assert.notEqual(f.receipts[0].signal,f.receipts[1].signal);assert.deepEqual(f.kinds(),['still','still','capabilities','stream']);
  assert(bodies.every(b=>b.locked===false));assert.equal(f.api.destroy(),true);assert.equal(f.api.destroy(),true);await drain();assert.equal(f.receipts.length,2);
 });
 await t.test('A held reader and its held cancel both settle before the exact signal receipt, in either order',async()=>{
  for(const first of ['read','cancel']){
   const f=settlementFixture(),read=deferred(),cancel=deferred(),state={reads:0,cancels:0,releases:0};
   const r=terminalResponse({reader:{read(){state.reads++;return read.promise;},cancel(){state.cancels++;return cancel.promise;},releaseLock(){state.releases++;}}});
   f.fetch(()=>Promise.resolve(r.value));assert(f.api.preview());await drain();assert.equal(state.reads,1);assert.equal(f.receipts.length,0);
   assert.equal(f.api.destroy(),true);assert.equal(f.api.destroy(),true);assert.equal(f.calls[0][1].signal.aborted,true);assert.equal(state.cancels,1);assert.equal(f.receipts.length,0);
   if(first==='read')read.resolve({done:false,value:new Uint8Array([1])});else cancel.resolve();
   await drain();assert.equal(f.receipts.length,0);assert.equal(state.releases,0);
   if(first==='read')cancel.resolve();else read.resolve({done:true});
   await drain();assert.equal(f.receipts.length,1);f.expect(0,true);assert.deepEqual(state,{reads:1,cancels:1,releases:1});
   assert.equal(r.body.locked,false);assert(!f.image());assert(!f.video());assert.deepEqual(f.kinds(),['still']);
  }
 });
 await t.test('Real local ReadableStream abort settles the read but waits its underlying cancellation Promise',async()=>{
  const f=settlementFixture(),cancel=deferred();let calls=0;
  const r=response(),body=new ReadableStream({pull(){},cancel(){calls++;return cancel.promise;}});
  r.value.body=body;f.fetch(()=>Promise.resolve(r.value));assert(f.api.preview());await drain();assert.equal(body.locked,true);
  assert(f.api.destroy());await drain();assert.equal(calls,1);assert.equal(f.receipts.length,0);
  cancel.resolve();await drain();assert.equal(f.receipts.length,1);f.expect(0,true);assert.equal(body.locked,false);assert(!f.image());
 });
 await t.test('Late Response after local retirement is discarded; held body.cancel keeps receipt absent',async()=>{
  const f=settlementFixture(),fetch=deferred(),cancel=deferred();let cancels=0;
  const r=terminalResponse({bodyCancel:()=>{cancels++;return cancel.promise;}});
  f.fetch(()=>fetch.promise);assert(f.api.preview());await drain();assert(f.api.destroy());assert.equal(f.receipts.length,0);
  fetch.resolve(r.value);await drain();assert.equal(cancels,1);assert.equal(r.opens(),0);assert.equal(f.receipts.length,0);
  cancel.resolve();await drain();assert.equal(f.receipts.length,1);f.expect(0,true);assert.equal(r.body.locked,false);assert(!f.image());assert.deepEqual(f.kinds(),['still']);
 });
 await t.test('Rejected HTTP/image metadata and no-body responses are transport terminal only after exact discard',async()=>{
  for(const opts of [{status:403,ok:false},{url:'https://outside.example'+path},{type:'text/html'},{emptyBody:true}]){
   const f=settlementFixture(),r=terminalResponse(opts);
   if(opts.emptyBody)r.value.body=null;
   f.fetch(()=>Promise.resolve(r.value));assert(f.api.preview());await drain();assert(!f.image());assert.equal(f.receipts.length,1);f.expect(0,true);
   assert.equal(r.opens(),0);assert.equal(r.state.bodyCancel,opts.emptyBody?0:1);assert.deepEqual(f.kinds(),['still']);f.api.destroy();
  }
 });
 await t.test('Throw, rejection, missing actual cancellation promise and unconfirmed lock cannot release a flight',async()=>{
  for(const mode of ['fetch-throw','fetch-reject','body-throw','body-reject','body-no-promise','body-missing','body-lock','reader-throw','reader-reject','reader-no-promise','release-noop','release-throw']){
   const f=settlementFixture(),failure=()=>{throw Error('fixture terminal failure');},reject=()=>Promise.reject(Error('fixture terminal rejection'));
   let r;
   if(mode==='fetch-throw'||mode==='fetch-reject')f.fetch(mode==='fetch-throw'?failure:reject);
   else if(mode.startsWith('body-')){
    r=terminalResponse({status:403,ok:false,lockWitness:mode!=='body-lock',bodyCancel:mode==='body-throw'?failure:mode==='body-reject'?reject:mode==='body-no-promise'?()=>undefined:()=>Promise.resolve()});
    if(mode==='body-missing')r.value.body=undefined;
    f.fetch(()=>Promise.resolve(r.value));
   }else if(mode.startsWith('reader-')){
    r=terminalResponse({reader:{read:()=>Promise.resolve({done:false,value:new Uint16Array([1])}),cancel:mode==='reader-throw'?failure:mode==='reader-reject'?reject:()=>undefined,releaseLock(){}}});
    f.fetch(()=>Promise.resolve(r.value));
   }else{
    r=terminalResponse({releaseNoop:mode==='release-noop',reader:mode==='release-throw'?{read:()=>Promise.resolve({done:true}),cancel:()=>Promise.resolve(),releaseLock:failure}:undefined});
    f.fetch(()=>Promise.resolve(r.value));
   }
   assert(f.api.preview());await drain();assert.equal(f.receipts.length,1,mode);f.expect(0,false);
   assert(!f.image(),mode);f.api.destroy();await drain();assert.equal(f.receipts.length,1,mode);assert.deepEqual(f.kinds(),['still']);
  }
 });
 await t.test('Rejected read is terminal only with confirmed cancellation; malformed sync read remains unconfirmed and waits cancel',async()=>{
  for(const malformed of [false,true]){
   const f=settlementFixture(),cancel=deferred();let cancels=0,releases=0;
   const r=terminalResponse({reader:{read(){if(malformed)throw Error('missing read Promise');return Promise.reject(Error('read rejected'));},cancel(){cancels++;return cancel.promise;},releaseLock(){releases++;}}});
   f.fetch(()=>Promise.resolve(r.value));assert(f.api.preview());await drain();assert.equal(cancels,1);assert.equal(f.receipts.length,0);
   cancel.resolve();await drain();assert.equal(releases,1);assert.equal(f.receipts.length,1);f.expect(0,!malformed);assert(!f.image());f.api.destroy();
  }
 });
 await t.test('Reentrant local disposal false stays sticky, separate later transport terminal receipt does not rearm',async()=>{
  const f=settlementFixture(),read=deferred(),cancel=deferred(),local=[],r=terminalResponse({reader:{read:()=>read.promise,cancel(){local.push(f.api.destroy());return cancel.promise;},releaseLock(){}}});
  f.fetch(()=>Promise.resolve(r.value));assert(f.api.preview());await drain();local.push(f.api.destroy());local.push(f.api.destroy());assert.deepEqual(local,[false,false,false]);assert.equal(f.receipts.length,0);
  cancel.resolve();read.resolve({done:true});await drain();assert.equal(f.receipts.length,1);f.expect(0,true);assert.equal(f.api.destroy(),false);assert.equal(f.api.preview(),false);assert(!f.image());assert.deepEqual(f.kinds(),['still']);
 });
 await t.test('An absent optional receipt retains V4 behavior, malformed supplied receipt denies mount; thrown recipient cannot double-notify',async()=>{
  for(const invalid of [null,1,{}]){const f=fixture({onSnapshotSettled:invalid});assert.equal(f.api,null);assert.deepEqual(f.calls,[]);}
  const seen=[],f=fixture({onSnapshotSettled:r=>{seen.push(r);throw Error('fixture receiver failure');}});
  f.fetch(()=>Promise.resolve(terminalResponse().value));assert(f.api.preview());await drain();assert.equal(seen.length,1);assert.equal(seen[0].confirmed,true);assert.equal(seen[0].signal,f.calls[0][1].signal);
  f.api.destroy();await drain();assert.equal(seen.length,1);assert.deepEqual(f.kinds(),['still']);
 });

 await t.test('A malformed acquisition cannot certify a substituted body while the originally obtained reader remains locked and pending',async()=>{
  const results=[];
  for(const mode of ['throw-null','throw-other','missing-null','missing-other']){
   const f=settlementFixture(),r=response(),original=new ReadableStream({pull(){}}),replacement=mode.endsWith('null')?null:new ReadableStream({pull(){}});
   let reader=null,held=null;const get=original.getReader.bind(original);
   original.getReader=()=>{
    reader=get();held=reader.read();r.value.body=replacement;
    if(mode.startsWith('throw'))throw Error('fixture acquisition failed after obtaining reader');
    return undefined;
   };
   r.value.body=original;f.fetch(()=>Promise.resolve(r.value));
   try{
    assert(f.api.preview());await drain();assert(reader&&original.locked);
    assert(!f.image());const receipt=f.receipts[0];
    results.push({mode,receipts:f.receipts.length,confirmed:receipt?.confirmed,locked:original.locked,sameSignal:receipt?.signal===f.calls[0][1].signal});
   }finally{
    f.api.destroy();if(reader){await reader.cancel();await held;reader.releaseLock();}
   }
  }
  console.log('BODY_ACQUIRE_AMBIGUITY '+JSON.stringify(results));
  assert.deepEqual(results.map(x=>[x.receipts,x.confirmed,x.locked,x.sameSignal]),Array(4).fill([1,false,true,true]));
 });

 await t.test('Ambiguous same-body reader acquisition does not confirm even after first-body cancel fulfills',async()=>{
  for(const kind of ['throw','missing']){
   const f=settlementFixture(),r=response();let cancels=0,opens=0;
   const body=new ReadableStream({pull(){},cancel(){cancels++;}});
   body.getReader=()=>{opens++;if(kind==='throw')throw Error('fixture ambiguous acquisition');return undefined;};
   r.value.body=body;f.fetch(()=>Promise.resolve(r.value));
   try{
    assert(f.api.preview());await drain();
    assert.equal(f.receipts.length,1);f.expect(0,false);assert.equal(opens,1);assert.equal(cancels,1);assert.equal(body.locked,false);assert(!f.image());
   }finally{f.api.destroy();await drain();}
  }
 });
 await t.test('First-body substitution before or after actual acquisition is sticky and never cancels replacement',async()=>{
  for(const mode of ['before','after','invalid']){
   const f=settlementFixture(),r=response();let firstCancels=0,otherCancels=0,opens=0,reads=0;
   const other=new ReadableStream({pull(){},cancel(){otherCancels++;}});
   const first=new ReadableStream({pull(){},cancel(){firstCancels++;r.value.body=first;}}); // exact observed ABA during cancellation
   const get=first.getReader.bind(first);
   first.getReader=()=>{
    opens++;const reader=get(),read=reader.read.bind(reader);
    reader.read=()=>{reads++;return read();};
    if(mode==='after')r.value.body=other;
    return reader;
   };
   const head=r.value.headers.get;
   r.value.headers.get=k=>{if(k==='content-type'&&mode!=='after'){r.value.body=other;return mode==='invalid'?'text/html':head(k);}return head(k);};
   r.value.body=first;f.fetch(()=>Promise.resolve(r.value));
   try{
    assert(f.api.preview());await drain();
    assert.equal(f.receipts.length,1);f.expect(0,false);assert.equal(firstCancels,1);assert.equal(otherCancels,0);
    assert.equal(opens,mode==='after'?1:0);assert.equal(reads,0);assert.equal(first.locked,false);assert.equal(r.value.body,first);
    assert(!f.image());assert.deepEqual(f.kinds(),['still']);
   }finally{
    f.api.destroy();await drain();
    if(!first.locked)await first.cancel();
    if(!other.locked)await other.cancel(); // fixture-only cleanup, outside adapter measurement
   }
  }
 });

 await t.test('Foreign actual reader cannot certify the first unacquired body',async()=>{
  const results=[];
  for(const mode of ['empty','bytes']){
   const f=settlementFixture(),r=response();let firstCancels=0,otherCancels=0,whichReader;
   const first=new ReadableStream({pull(){},cancel(){firstCancels++;}}),
    other=new ReadableStream({start(c){if(mode==='bytes')c.enqueue(new Uint8Array([1,2,3]));c.close();},cancel(){otherCancels++;}});
   first.getReader=()=>{whichReader=other.getReader();return whichReader;};
   r.value.body=first;f.fetch(()=>Promise.resolve(r.value));
   try{
    assert(f.api.preview());await drain();assert.equal(f.receipts.length,1);
    results.push({mode,confirmed:f.receipts[0].confirmed,sameSignal:f.receipts[0].signal===f.calls[0][1].signal,
     firstLocked:first.locked,firstCancels,otherCancels,image:!!f.image(),returnedReader:!!whichReader});
   }finally{
    f.api.destroy();await drain();
    if(!first.locked)await first.cancel();
    // Fixture-only release after exact measurement. The adapter must not
    // touch the returned foreign reader when the first body never locked.
    if(whichReader&&other.locked){await whichReader.cancel();whichReader.releaseLock();}
    if(!other.locked)await other.cancel();
   }
  }
  console.log('FOREIGN_ACTUAL_READER '+JSON.stringify(results));
  assert.deepEqual(results.map(x=>[x.confirmed,x.sameSignal,x.image]),[[false,true,false],[false,true,false]]);
 });
 await t.test('Body substitution present through acquired read cannot be concealed by restoring during release',async()=>{
  const f=settlementFixture(),r=response();let reads=0,releases=0;
  const first=new ReadableStream({start(c){c.enqueue(new Uint8Array([1,2,3]));c.close();}}),
   other=new ReadableStream({pull(){}});
  const get=first.getReader.bind(first);
  first.getReader=()=>{const reader=get(),read=reader.read.bind(reader),release=reader.releaseLock.bind(reader);
   reader.read=()=>{reads++;r.value.body=other;return read();};
   reader.releaseLock=()=>{releases++;assert.equal(r.value.body,other);r.value.body=first;return release();};
   return reader;
  };
  r.value.body=first;f.fetch(()=>Promise.resolve(r.value));
  try{
   assert(f.api.preview());await drain();assert.equal(f.receipts.length,1);
   console.log('BODY_READ_RELEASE_ABA '+JSON.stringify({confirmed:f.receipts[0].confirmed,reads,releases,image:!!f.image(),sameSignal:f.receipts[0].signal===f.calls[0][1].signal}));
   f.expect(0,false);assert(!f.image());
  }finally{f.api.destroy();await drain();if(!other.locked)await other.cancel();}
 });

 await t.test('Unknown or already-owned initial body lock cannot acquire or release a foreign reader',async()=>{
  for(const mode of ['already-locked','unknown-lock','foreign-return']){
   const f=settlementFixture(),r=response(),calls={opens:0,reads:0,cancels:0,releases:0,firstCancels:0};
   const first=new ReadableStream({pull(){},cancel(){calls.firstCancels++;}}),other=new ReadableStream({pull(){}});
   let reader=null,actual=null;
   if(mode==='already-locked')reader=first.getReader();
   if(mode==='unknown-lock')Object.defineProperty(first,'locked',{get(){return undefined;}});
   first.getReader=()=>{
    calls.opens++;reader=other.getReader();
    actual={read:reader.read.bind(reader),cancel:reader.cancel.bind(reader),release:reader.releaseLock.bind(reader)};
    reader.read=()=>{calls.reads++;return actual.read();};
    reader.cancel=()=>{calls.cancels++;return actual.cancel();};
    reader.releaseLock=()=>{calls.releases++;return actual.release();};
    return reader;
   };
   r.value.body=first;f.fetch(()=>Promise.resolve(r.value));
   try{
    assert(f.api.preview());await drain();assert.equal(f.receipts.length,1);f.expect(0,false);
    assert.deepEqual(calls,{opens:mode==='foreign-return'?1:0,reads:0,cancels:0,releases:0,firstCancels:mode==='already-locked'?0:1});
    if(mode==='foreign-return')assert.equal(other.locked,true);
    assert(!f.image());assert.deepEqual(f.kinds(),['still']);
   }finally{
    f.api.destroy();await drain();
    if(reader){if(actual){await actual.cancel();actual.release();}else{await reader.cancel();reader.releaseLock();}}
    if(!other.locked)await other.cancel();
   }
  }
 });
 await t.test('Observed substitution immediately before real reader cancel stays false even when cancel restores first body',async()=>{
  const f=settlementFixture(),r=response();let firstCancels=0,otherCancels=0;
  const first=new ReadableStream({pull(){},cancel(){firstCancels++;r.value.body=first;}}),
   other=new ReadableStream({pull(){},cancel(){otherCancels++;}});
  r.value.body=first;f.fetch(()=>Promise.resolve(r.value));
  try{
   assert(f.api.preview());await drain();assert.equal(first.locked,true);assert.equal(f.receipts.length,0);
   r.value.body=other;assert.equal(f.api.destroy(),true);
   await drain();assert.equal(f.receipts.length,1);f.expect(0,false);assert.equal(r.value.body,first);
   assert.equal(firstCancels,1);assert.equal(otherCancels,0);assert.equal(first.locked,false);assert(!f.image());
  }finally{f.api.destroy();await drain();if(!other.locked)await other.cancel();}
 });
});
