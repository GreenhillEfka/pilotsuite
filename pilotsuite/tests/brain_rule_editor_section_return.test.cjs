'use strict';
// Exact extracted navigation callbacks only; no HA/DOM/runtime action.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const sources=['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js'];
const a='binary_sensor.rule_zone',rule='automation.fixture';
for(const file of sources){
 const src=fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8');
 const block=(start,end)=>{const i=src.indexOf(start),j=src.indexOf(end,i);assert(i>=0&&j>i,start);return src.slice(i,j);};
 const departure=block("          const jump=mountHeading('button','Regel im Brain ansehen'","        }\n        const id=rule.editor_id");
 const header=block('  async showNativeBrain(','    this.draw(\'3D-Brain\',\'Habituszonen werden gelesen');
 const back=block("      if(requestedDetail?.rule&&preselect){","      let timer=null, capture=0");
 const empty=block("        this.draw('3D-Brain','Für diese Ansicht sind keine Habituszonen bestätigt.')","        return;");
 const retry=block("      this.draw('3D-Brain','Die Zonenübersicht konnte nicht geladen werden.')","\n    }finally{pendingMiniCamera?.stop();pendingMiniCamera=null;}");
 const helpers=src.includes('const PS_RULE_EDITOR_RETURN_MARKERS=')?block('const PS_RULE_EDITOR_RETURN_MARKERS=','class PilotSuiteAction extends HTMLElement'):'';
 const originCapture=src.split('\n').find(line=>line.includes("const rulesReturnOwner=section==='rules'"))??'';
 const build=Function('document',helpers+'return {methods:(class{'+header+'const host={append(){},prepend(){}};'+back+empty+retry+'}}).prototype,install:function(mountHeading,node,leaveEditor,anchor,rule,section,seq,actor,connection){'+originCapture+';'+departure+'}};');
 const normalize=src.match(/section=habitusReview\|\|handover\|\|requestedHelper[^;]*;/)?.[0];
 assert(normalize);
 const sectionFor=Function('section','habitusReview','handover','requestedHelper','returnRule',normalize+';return section');
 // Same actual rendering gate: the combined view mounts scenes (and may
 // request the existing managed catalog); the rules-only view cannot.
 const sceneGate=block("      const sceneIds=new Set(),rules=new Map();let sceneTitle=null;","      sceneTitle=mountHeading");
 const entersScenes=Function('section',sceneGate+'return true;}return false;');
 function fixture(section='rules',hasSocket=true){
  const calls=[],controls=[],doc={hidden:false,visibilityState:'visible',createElement(){const node={isConnected:true,ownerDocument:doc};controls.push(node);return node;}};
  const ha={user:{id:'owner',is_admin:true},connection:{connected:true,socket:{readyState:1}},panelContract:{mode:'native'}};
  if(!hasSocket)delete ha.connection.socket;
  const panel={ha,ownerDocument:doc,isConnected:true,seq:7,offline:false,nativeView:'rules',nativeSection:section,rulesAnchor:a,
   nativeHistoryRule:x=>typeof x==='string'&&/^automation\.[a-z0-9_]{1,128}$/.test(x)?x:null,
   nativeHistorySensor:()=>null,nativeZoneJumpBasis:()=>null,
   nativeHistorySection:(v,s)=>v==='rules'&&['rules','scenes'].includes(s)?s:null,
   setNativeWorkspaceView(view){this.nativeView=view;this.nativeSection=null;},setBrainWorkspaceSelection(){},
   shadowRoot:{append(){}},draw(_title,message){return (caption,fn)=>controls.push({caption,message,onclick:fn});},
   showNativeRules(anchor,helper,id,{section=null}={}){const normalized=sectionFor.call(this,section,false,null,helper,id);calls.push({type:'rules',anchor,rule:id,section:normalized,scenes:entersScenes(normalized)});}};
  const compiled=build(doc),real=compiled.methods.showNativeBrain;
  panel.showNativeBrain=(...args)=>{calls.push({type:'brain',args});return real.apply(panel,args);};
  let origin,leave=null;
  const mountHeading=()=>{origin=doc.createElement();return origin;};
  compiled.install.call(panel,mountHeading,{},(control,run)=>{assert.equal(control,origin);leave=run;},a,{entity:rule},section,panel.seq,ha.user.id,ha.connection);
  const control=caption=>controls.filter(row=>row.textContent===caption||row.caption===caption).at(-1);
  return {panel,calls,controls,doc,origin,control,real,leave:()=>leave(),open:async()=>{origin.onclick();await leave();}};
 }
 async function returned(section){
  const f=fixture(section);await f.open();
  const back=f.control('Zurück zum Automationseditor');assert(back);
  back.onclick();
  return f;
 }
 (async()=>{
  for(const section of ['rules',null]){
   const f=await returned(section);
   assert.deepEqual(f.calls.at(-1),{type:'rules',anchor:a,rule,section,scenes:section!=='rules'},file+' exact originating view');
  }
  for(const empty of [true,false]){
   const f=fixture();await f.open();
   const message=empty?'Für diese Ansicht sind keine Habituszonen bestätigt.':'Die Zonenübersicht konnte nicht geladen werden.';
   const retry=f.controls.find(row=>row.message===message);assert(retry);await retry.onclick();
   f.control('Zurück zum Automationseditor').onclick();
   assert.deepEqual(f.calls.at(-1),{type:'rules',anchor:a,rule,section:'rules',scenes:false},file+' preserves explicit return on current overview retry');
  }
  // Existing special combined workflows remain combined. A scenes-only
  // request is not a valid exact rule return.
  const norm=(section,habitus,handover,helper,id)=>sectionFor.call({nativeHistorySection:(_,s)=>['rules','scenes'].includes(s)?s:null},section,habitus,handover,helper,id);
  assert.equal(norm('rules',true,null,null,rule),null);
  assert.equal(norm('rules',false,{},null,rule),null);
  assert.equal(norm('rules',false,null,{},rule),null);
  assert.equal(norm('scenes',false,null,null,rule),null);
  assert.equal(norm('scenes',false,null,null,null),'scenes');
  // Stale origin, and stale/foreign destination or retry, must not carry a
  // presentation hint across actor/socket/document or render retirement.
  for(const mutate of [
   f=>f.panel.seq++,f=>f.panel.ha.user.id='other',f=>f.panel.ha.connection={connected:true},f=>f.panel.ha.connection.connected=false,
   f=>f.panel.ha.user.is_admin=false,f=>f.panel.nativeView='zones',f=>f.origin.isConnected=false
  ]){
   const f=fixture();f.origin.onclick();mutate(f);await f.leave();assert.equal(f.calls.length,0);
  }
  for(const mutate of [
   f=>f.panel.seq++,f=>f.panel.ha.user.id='other',f=>f.panel.ha.connection={connected:true},f=>f.panel.ha.connection.connected=false,
   f=>f.panel.ha.user.is_admin=false,f=>f.panel.nativeView='zones',f=>f.panel.ownerDocument={hidden:false},f=>f.doc.hidden=true
  ]){
   const f=fixture();await f.open();mutate(f);f.control('Zurück zum Automationseditor').onclick();
   await f.control('Zonenübersicht neu lesen').onclick();assert.equal(f.calls.length,1);
  }

  // Independent V1 false accepts: exact existing HA setter generation on
  // observed admin ABA; an unminted string; actual socket object replacement.
  const setterCheck=block('    if(this.ha&&(this.ha.user?.id!==hass.user?.id||this.ha.connection!==hass.connection||','    if(this.ha&&(this.ha.user?.is_admin!==hass.user?.is_admin||this.ha.panelContract?.legacy!==hass.panelContract?.legacy)){');
  const observe=Function('hass',setterCheck+';this.ha=hass;');
  const swapRole=f=>{
    const old=f.panel.ha,generation=f.panel.historyScopeGeneration??0;
    observe.call(f.panel,{...old,user:{...old.user,is_admin:false}});
    observe.call(f.panel,old);
    assert.equal(f.panel.historyScopeGeneration,generation+2);
  };
  const failed=[];
  {const f=fixture();f.panel.nativeView='zones';f.panel.nativeSection=null;
   await f.panel.showNativeBrain(a,null,{rule},{editorReturnSection:'rules'});
   f.control('Zurück zum Automationseditor').onclick();
   if(f.calls.at(-1).type==='rules'&&f.calls.at(-1).section==='rules')failed.push('fake-origin-string');
  }
  {const f=fixture();f.origin.onclick();swapRole(f);await f.leave();
   if(f.calls.length)failed.push('origin-role-generation-ABA');
  }
  {const f=fixture();await f.open();swapRole(f);f.control('Zurück zum Automationseditor').onclick();
   if(f.calls.length!==1)failed.push('destination-role-generation-ABA');
  }
  {const f=fixture();await f.open();f.panel.ha.connection.socket={readyState:1};
   f.control('Zurück zum Automationseditor').onclick();if(f.calls.length!==1)failed.push('different-actual-socket');
  }
  console.log(file+' independent denied-required '+JSON.stringify(failed));
  assert.deepEqual(failed,[],'exact origin and observed scope generation cannot be forged/revived');
  // Opaque markers cannot be imitated or reused. A current admitted marker
  // is consumed at entry and its immutable rule is returned exactly once.
  {const f=fixture();await f.panel.showNativeBrain(a,null,{rule},{editorReturnMarker:Object.freeze({})});
   f.control('Zurück zum Automationseditor').onclick();assert.equal(f.calls.at(-1).section,null);}
  {const f=fixture();await f.open();const original=f.calls[0].args;original[2].rule='automation.other';
   const button=f.control('Zurück zum Automationseditor');button.onclick();button.onclick();
   assert.equal(f.calls.length,2);assert.equal(f.calls.at(-1).rule,rule);
   await f.panel.showNativeBrain(...original);f.control('Zurück zum Automationseditor').onclick();
   assert.equal(f.calls.at(-1).section,null,'consumed marker cannot recover a rules-only return');
  }
  {const f=fixture();await f.open();const retry=f.control('Zonenübersicht neu lesen');await retry.onclick();await retry.onclick();
   assert.equal(f.calls.length,2,'current retry reissues once, stale original retry inert');
   const newBack=f.control('Zurück zum Automationseditor');newBack.onclick();newBack.onclick();
   assert.equal(f.calls.length,3);assert.equal(f.calls.at(-1).section,'rules');
  }
  // Owning App's private physical socket is not exposed on its per-socket
  // connection object; this relies on the existing exact connection.
  {const g=fixture('rules',false);await g.open();g.control('Zurück zum Automationseditor').onclick();
   assert.equal(g.calls.at(-1).section,'rules');
  }
  console.log('PASS '+file+' exact rules-only vs combined, guarded retries, normalization and no scene remount for exact return');
 })().catch(error=>{console.error(error);process.exitCode=1;});
}

// A selected compact rule may remain physically mounted after its Full
// selected projection retired. The deliberate helper jump must not navigate
// or start the editor's fresh read on that old link.
{
 const test=require('node:test');
 for(const [surface,zoneFile,brainFile] of [
  ['Native','custom_components/pilotsuite_single_action/zone.js','custom_components/pilotsuite_single_action/native_brain.js'],
  ['App','pilotsuite/pilotsuite/web/app-panel/zone-v27.js','pilotsuite/pilotsuite/web/app-panel/brain-v7.js']
 ]){
  const read=file=>fs.readFileSync(path.resolve(__dirname,'../..',file),'utf8'),owner=read(zoneFile),brain=read(brainFile);
  const cut=(s,start,end)=>{const i=s.indexOf(start),j=s.indexOf(end,i);assert(i>=0&&j>i,start);return s.slice(i,j);};
  const callback=cut(owner,'        onRuleParameter:','        observePaths:');
  const nativeVisibility=cut(owner,'      const helperOriginCurrent=origin=>','      const canEntityDetails=');
  const buildOwner=Function('initial','host','seq','requestedDrillCurrent',nativeVisibility+
   'let originalDrill=initial.ticket,ruleComparisonScope=initial.scope;const invoke=({'+callback+'}).onRuleParameter;'+
   'return {invoke,replace(ticket,scope){originalDrill=ticket;ruleComparisonScope=scope;}};');
  function fixture({legacy=false}={}){
   const anchor='binary_sensor.fixture_zone',rule={entity:'automation.fixture',steps:[{path:'action/0'}]};
   const row={entity:'input_number.afterrun',rule:rule.entity,...(legacy?{}:{kind:'afterrun_minutes',minutes:10,step_paths:['action/0']})};
   const doc={hidden:false,visibilityState:'visible',defaultView:{getComputedStyle:node=>({visibility:node.visibility??'visible'})}},root={},calls=[];
   const origin={isConnected:true,ownerDocument:doc,hidden:false,visibility:'visible',inside:true,closest(){return this.hidden?{}:null;},getAttribute(){return this.hidden?'true':null;},getClientRects(){return this.hidden?[]:[{}];}};
   const host={isConnected:true,parentNode:root,ownerDocument:doc,contains:node=>node===origin&&node.inside};
   const panel={seq:7,offline:false,nativeView:'brain',shadowRoot:root,ownerDocument:doc,currentAnchor:anchor,
    workspaceLocation(){return {anchor:this.currentAnchor,room:null};},showNativeRules(...args){calls.push(args);}};
   let active=true,ownerCurrent=true,selected=true;
   const ticket={anchor,selectionCurrent:()=>active},scope={anchor,rows:[row]};
   const binding=buildOwner.call(panel,{ticket,scope},host,7,id=>ownerCurrent&&id===anchor&&!panel.offline&&panel.seq===7);
   const invoke=()=>binding.invoke(anchor,row,legacy?null:'action/0',origin,{yaw:12},{legacy,selected:()=>selected});
   return {anchor,rule,row,doc,root,origin,host,panel,calls,ticket,scope,binding,invoke,retire(){active=false;binding.replace(null,scope);panel.currentAnchor=null;},
    loseTicket(){active=false;},loseOwner(){ownerCurrent=false;},loseSelected(){selected=false;}};
  }
  test(surface+' compact Full Brain retired Afterrun shortcut cannot start editor navigation/read',()=>{
   for(const legacy of [false,true]){
    const f=fixture({legacy});f.invoke();assert.equal(f.calls.length,1);
    assert.deepEqual(f.calls[0],[f.anchor,{entity:f.row.entity,rule:f.row.rule,path:legacy?null:'action/0',camera:{yaw:12},legacy,source:'brain'},f.row.rule]);
   }
   for(const [name,mutate] of [
    ['retired original A',f=>f.retire()],
    ['observed selected ticket loss',f=>f.loseTicket()],
    ['same anchor replacement receipt',f=>f.binding.replace({anchor:f.anchor,selectionCurrent:()=>true},{anchor:f.anchor,rows:[{...f.row}]} )],
    ['other anchor',f=>f.panel.currentAnchor='binary_sensor.other'],
    ['lost owner',f=>f.loseOwner()],
    ['different selected rule',f=>f.loseSelected()],
    ['removed path',f=>f.row.step_paths=[]],
    ['ambiguous path',f=>f.scope.rows.push({...f.row,entity:'input_number.other'})],
    ['detached origin',f=>f.origin.isConnected=false],
    ['origin reparented',f=>f.origin.inside=false],
    ['hidden origin',f=>f.origin.hidden=true],
    ['CSS invisible origin',f=>f.origin.visibility='hidden'],
    ['foreign document',f=>f.origin.ownerDocument={}],
    ['detached host',f=>f.host.parentNode=null],
    ['view retired',f=>f.panel.seq++]
   ]){
    const f=fixture();mutate(f);f.invoke();assert.deepEqual(f.calls,[],name);
   }
   const legacy=fixture({legacy:true});legacy.retire();legacy.invoke();assert.deepEqual(legacy.calls,[]);
  });
  // Actual renderer shortcut callbacks, not a second navigator. Legacy test
  // is exercised through exact owner callback above.
  const helpers=cut(brain,'  function legacyAfterrun(','  // HA State.as_dict');
  const shortcut=cut(brain,'    if(!embedded&&selected&&onRuleParameter){','    const deviceNodes=[];');
  const step=cut(brain,"          const path=node.key.slice('branch:'.length);","          const note=elem('strong','brain-step-proof');");
  const render=Function('f',
   "let zone={key:f.anchor},selected=f.rule,rules=[f.rule],latestStates={},afterrunParameters=[f.row],legacyParameters=[],embedded=false,doc=f.doc,"+
   "view={isConnected:true,contains:node=>node===f.origin},scene={camera:{yaw:12}},mapActions={},li={},node={key:'branch:action/0'};"+
   "const selectionScopeCurrent=()=>f.scopeCurrent;const onRuleParameter=(...args)=>f.calls.push(args);"+
   "const button=(container,label,action)=>{f.origin.action=action;return f.origin;};"+helpers+
   "if(f.step){"+step+"}else{"+shortcut+"}"+
   "return {invoke:()=>f.origin.action(),replaceRule:()=>{selected={...selected};rules=[selected];},replaceRow:()=>{afterrunParameters=[{...f.row}];},replaceZone:()=>{zone={key:'binary_sensor.other'};}};");
  test(surface+' actual Full Brain map and rule-step shortcut reject stale selected row/path/physical origin',()=>{
   const make=step=>{
    const f=fixture();f.scopeCurrent=true;f.step=step;f.origin.dataset={};
    const callback=render(f);return {f,callback};
   };
   for(const step of [false,true]){
    const fresh=make(step);fresh.callback.invoke();assert.equal(fresh.f.calls.length,1);
    for(const [name,mutate] of [
     ['retired selected projection',x=>x.f.scopeCurrent=false],['different rule instance',x=>x.callback.replaceRule()],
     ['replacement row',x=>x.callback.replaceRow()],['different zone',x=>x.callback.replaceZone()],
     ['detached origin',x=>x.f.origin.isConnected=false],['hidden origin',x=>x.f.origin.hidden=true],
     ['CSS invisible origin',x=>x.f.origin.visibility='hidden']
    ]){const x=make(step);mutate(x);x.callback.invoke();assert.deepEqual(x.f.calls,[],name);}
   }
   // Actual legacy shortcut callback preserves the current visible helper
   // and applies the same retirement gate without changing its state policy.
   const legacyRender=Function('f',
    "let zone={key:f.anchor},selected=f.rule,rules=[f.rule],latestStates={[f.row.entity]:{state:'10',attributes:{unit_of_measurement:'min',min:0,max:20,step:1}}},afterrunParameters=[],legacyParameters=[f.row],embedded=false,doc=f.doc,"+
    "view={isConnected:true,contains:node=>node===f.origin},scene={camera:{yaw:12}},note={},mapActions={querySelector:()=>null,append(){}};"+
    "const selectionScopeCurrent=()=>f.scopeCurrent;const onRuleParameter=(...args)=>f.calls.push(args);"+
    "const button=(container,label,action)=>{f.origin.action=action;return f.origin;};const elem=()=>({dataset:{},append(){},querySelector:()=>note});"+helpers+
    "updateLegacyShortcut();return {invoke:()=>f.origin.action()};");
   const legacy=fixture({legacy:true});legacy.scopeCurrent=true;
   const legacyClick=legacyRender(legacy);legacyClick.invoke();assert.equal(legacy.calls.length,1);
   legacy.calls.length=0;legacy.scopeCurrent=false;legacyClick.invoke();assert.deepEqual(legacy.calls,[],'retired legacy renderer projection');

  });
 }
}
