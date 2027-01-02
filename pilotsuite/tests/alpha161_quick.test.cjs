const test=require('node:test');
const assert=require('node:assert/strict');
const web='../pilotsuite/web/';
const walk=root=>[root,...root.children.flatMap(walk)];
const cls=(root,name)=>walk(root).find(e=>e.className===name);
const cards=root=>walk(root).filter(e=>e.dataset.directMember);
const names=root=>cards(root).map(c=>cls(c,'ps-z-name').title);
const part=(el,name)=>walk(el).find(e=>e.dataset.directPart===name);

// Minimal DOM with real move semantics and a detached-node check.
function documentForZone(){
  const doc={hidden:false,getElementById:()=>null,createElement(tag){
    return {tag,ownerDocument:doc,dataset:{},attrs:{},children:[],
      setAttribute(k,v){this.attrs[k]=String(v);},removeAttribute(k){delete this.attrs[k];},
      get isConnected(){return this===doc.host||!!this.parentElement?.isConnected;},
      remove(){
        const p=this.parentElement;
        if(p)p.children.splice(p.children.indexOf(this),1);
        this.parentElement=null;
      },
      append(...nodes){for(const node of nodes){node.remove();node.parentElement=this;this.children.push(node);}},
      replaceWith(node){
        const p=this.parentElement;
        node.remove();p.children[p.children.indexOf(this)]=node;node.parentElement=p;this.parentElement=null;
      },
      replaceChildren(...nodes){for(const c of [...this.children])c.remove();this.append(...nodes);},
      querySelector(s){return s.startsWith('.')?cls(this,s.slice(1)):walk(this).find(e=>e.tag===s);},
      querySelectorAll(s){
        if(s==='[data-live-caption]')return walk(this).filter(e=>e.dataset.liveCaption!==undefined);
        assert.equal(s,'[data-direct-member]');return cards(this);
      }
    };
  }};
  doc.host=doc.createElement('section');
  return doc;
}

async function mount({module='light',preferences={section:'detail',module,defaults:new Map()},
  tag='a',total,endScript,showMember,cameraFor,reviewLabels,request,refresh,ready=true,extra=[],base=true,hints,helperHints,snapshot,houseFor}={}){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const states=[],entities=[],calls=[],doc=documentForZone(),host=doc.host;
  function add(entity_id,tags,state,attributes={}){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,last_updated:'2026-12-20T10:00:00Z',attributes});
  }
  for(const z of ['a','b'])add('binary_sensor.'+z,['habitus_zone',z],'off',{device_class:'occupancy'});
  add('switch.aux',['a'],'on');
  add('scene.other',['a'],'unknown');
  add('light.dark',['a'],'unknown');
  add('light.restored',['a'],'on',{restored:true});
  add('light.remote',['b'],'on');
  add('media_player.elsewhere',['b'],'playing',{supported_features:1});
  add('media_player.quiet',['a'],'paused',{supported_features:0});
  if(base){
    add('light.one',['a'],'on',{brightness:102});
    add('light.two',['a'],'off');
    add('light.three',['a'],'on',{friendly_name:'Gesamtlicht'});
    add('media_player.player',['a'],'playing',{supported_features:5,volume_level:0});
  }
  for(const spec of extra)add(...spec);
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,...snapshot?.(entities)},'s1');
  const zone=zones.find(z=>z.scope.tag===tag),facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
  if(hints)zone.hints=hints;
  if(helperHints)zone.helperHints=helperHints;
  if(total)zone.totalLight=total(zones.flatMap(z=>z.input.deviceContent.entity_metadata));
  if(endScript)zone.endScript=endScript(zones.flatMap(z=>z.input.deviceContent.entity_metadata));
  let active=true;
  const actions={openQuick:(row,current,origin,name,data)=>calls.push([row.entity_id,name,data])};
  const activity=showZoneControls({host,house:await houseFor?.(zones),showMember,cameraFor,reviewLabels,zones,zone,ref:request?'scope-a':null,serviceRequest:request,refresh,preferences,selected:true,current:()=>active,labels:new Map(),facts,
    brain:doc.createElement('div'),format:v=>v.state,actions:ready?actions:null,
    visit:el=>{doc.focus=el;return true;}});
  return {host,doc,zone,calls,preferences,activity,zones,retire:()=>{active=false;},toggle:cls(host,'ps-quick-toggle'),
    strip:cls(host,'ps-zone-quick'),list:cls(host,'ps-quick-list'),panel:cls(host,'ps-z-panel')};
}

test('Zone end opens only the confirmed local script card, with the exact return origin and no action',async()=>{
  const shown=[],extra=[
    ['script.evening',['a'],'off',{friendly_name:'Abend'}],
    ['script.zone_end',['a'],'off',{friendly_name:'Zone beenden'}],
    ['script.other',['b'],'off',{friendly_name:'Abend'}]];
  const {host,zone,calls,retire}=await mount({extra,showMember:(id,origin)=>shown.push([id,origin]),
    snapshot:entities=>{
      const script=entities.find(e=>e.entity_id==='script.evening');
      return {zone_ends:[{zone_id:'ha-zone-'+entities[0].id,label_id:'a',
        member_id:'registry:'+script.id,entity_id:script.entity_id}]};
    }});
  const header=cls(host,'ps-zone-command'),links=walk(header).filter(n=>n.dataset.zoneEndMember);
  assert.equal(links.length,1);
  const [link]=links;
  assert.equal(link.textContent,'Zonenabschluss ansehen');
  assert.equal(link.type,'button');
  assert.equal(link.dataset.zoneEndMember,zone.endScript.member_id);
  assert.match(link.title,/script\.evening/);
  const more=walk(header).filter(n=>n.dataset.zoneScriptMember);
  assert.equal(more.length,1);
  assert.match(more[0].textContent,/script\.zone_end/);
  assert.deepEqual(shown,[]);
  link.onclick();
  assert.equal(shown.length,1);
  assert.equal(shown[0][0],zone.endScript.member_id);
  assert.equal(shown[0][1],link);
  retire();link.onclick();
  assert.equal(shown.length,1);
  assert.deepEqual(calls,[]);
});

test('Unconfirmed zone end keeps existing local scripts distinct, with no role inferred from names',async()=>{
  const extra=[
    ['script.zone_end',['a'],'off',{friendly_name:'Zone beenden'}],
    ['script.also',['a'],'unknown',{friendly_name:'Zone beenden'}],
    ['script.remote',['b'],'off',{friendly_name:'Zone beenden'}]];
  for(const kind of ['single','ambiguous','foreign','copied','scene']){
    const shown=[];
    const {host,zone,calls,retire}=await mount({extra:kind==='single'?extra.slice(0,1):extra,
      showMember:(id,origin)=>shown.push([id,origin]),endScript:rows=>{
        if(kind==='foreign')return rows.find(r=>r.entity_id==='script.remote');
        if(kind==='copied')return {...rows.find(r=>r.entity_id==='script.zone_end')};
        if(kind==='scene')return rows.find(r=>r.domain==='scene');
        return null;
      }});
    const header=cls(host,'ps-zone-command');
    assert.ok(!walk(header).some(n=>n.dataset.zoneEndMember));
    const list=walk(header).find(n=>n.dataset.zoneScripts!==undefined);
    assert.equal(list?.tag,'details');
    const local=zone.input.deviceContent.entity_metadata.filter(r=>r.domain==='script');
    const links=walk(list).filter(n=>n.dataset.zoneScriptMember);
    assert.equal(list.querySelector('summary').textContent,'Skripte · '+local.length);
    assert.deepEqual(links.map(n=>n.dataset.zoneScriptMember),local.map(r=>r.member_id));
    assert.deepEqual(shown,[]);
    links.forEach((link,i)=>{
      assert.match(link.textContent,/^Ansehen · /);
      assert.ok(link.textContent.includes(local[i].entity_id));
      link.onclick();
      assert.equal(shown[i][0],local[i].member_id);
      assert.equal(shown[i][1],link);
    });
    retire();links[0].onclick();
    assert.equal(shown.length,local.length);
    assert.deepEqual(calls,[]);
  }
  const {host}=await mount({showMember:()=>assert.fail()});
  assert.ok(!walk(host).some(n=>n.dataset.zoneScripts!==undefined||n.dataset.zoneEndMember));
});

test('Tag hints lead to the exact settings in HA and never write from the list',async()=>{
  const rule='automation.workshop';
  const hints=[{entity_id:rule,state:'off',motion:[],lights:[]}];
  const helperHints=[{automation:rule,role:'lux',entity_id:'sensor.workshop'}];
  const {panel,calls}=await mount({module:'rules',hints,helperHints});
  const links=walk(panel).filter(n=>n.tag==='a');
  assert.deepEqual(links.map(a=>a.attrs.href),[rule,'sensor.workshop'].map(id=>
    '/config/entities?more-info-entity-id='+id+'&more-info-view=settings'));
  assert.ok(links.every(a=>a.attrs.target==='_blank'&&a.attrs.rel==='noopener noreferrer'));
  assert.equal(calls.length,0);
});

test('Workshop · incomplete label checks keep proven links in both views, never a stale member',async()=>{
  const rule='automation.workshop',timer='timer.workshop',limit='input_number.workshop',motion='binary_sensor.motion';
  const extra=[[motion,['a'],'off',{device_class:'motion'}]];
  for(const module of ['rules','manage'])for(const incomplete of [false,true])for(const stale of [false,true]){
    const {panel,calls,zone,host,doc}=await mount({module,extra,snapshot:entities=>{
      const id=eid=>entities.find(r=>r.entity_id===eid).id;
      const ref=eid=>({entity_id:eid,member_id:'registry:'+id(eid)});
      const key='ha-zone-'+id('binary_sensor.a');
      const hint={entity_id:rule,member_id:'registry:'+'f'.repeat(32),revision:'a'.repeat(64),zone_id:key,
        label_id:'a',state:'on',motion:[ref(motion)],lights:[ref('light.one')]};
      if(stale)hint.motion[0].member_id=ref('light.two').member_id;
      return {hints_incomplete:incomplete,hint_limits:{count:false,time:true,read:false,config_reads:201,source_reads:3},
        automation_hints:[hint],helper_hints:[
        {zone:key,automation:rule,role:'nachlauf',entity_id:timer},
        {zone:key,automation:rule,role:'lux_grenze_entitaet',entity_id:limit}]};
    }});
    assert.deepEqual(walk(panel).filter(n=>n.tag==='a').map(n=>n.attrs.href),
      (stale?[]:[rule,timer,limit]).map(eid=>'/config/entities?more-info-entity-id='+eid+'&more-info-view=settings'));
    const warnings=walk(panel).filter(n=>/Labelprüfung unvollständig/.test(n.textContent));
    assert.equal(warnings.length,incomplete?1:0);
    if(incomplete){
      assert.match(warnings[0].textContent,/Hausweite Labelprüfung unvollständig\. Zeitgrenze erreicht\./);
      assert.equal(warnings[0].textContent.includes('Angezeigte Vorschläge bleiben gültig.'),!stale);
    }
    assert.equal(zone.programs.some(p=>p.row.entity_id===rule),false);
    if(module==='manage'&&!stale){
      const field=walk(panel).find(el=>el.tag==='select');
      cls(host,'ps-tag-open').onclick();
      assert.equal(panel.dataset.active,'manage');
      assert.ok(field.isConnected);
      assert.equal(doc.focus,cls(panel,'ps-z-item ps-tag-hint'));
    }
    assert.deepEqual(calls,[]);
  }
});

test('Workshop · an incomplete scan without hints proves no gap and leaves current controls available',async()=>{
  const {modulePlan,zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const {helperAvailability}=await import(web+'ha-rules.mjs');
  for(const module of ['rules','manage']){
    const {zone,panel,host,calls}=await mount({module,snapshot:()=>({hints_incomplete:true}),
      extra:[['input_number.local',['a'],'35',{unit_of_measurement:'lx'}]]});
    assert.equal(zone.incomplete,false);
    assert.equal(modulePlan(zone,zoneFacts(zone)).gap,false);
    assert.equal(helperAvailability(zone,'threshold'),'present');
    for(const role of ['duration','brightness'])assert.equal(helperAvailability(zone,role),'uncertain');
    const text=walk(panel).map(n=>n.textContent).join(' ');
    assert.match(text,/Labelprüfung unvollständig/);
    assert.doesNotMatch(text,/Keine Automation in dieser Zone zugeordnet/);
    walk(host).find(n=>n.dataset.module==='light').onclick();
    assert.ok(part(cards(panel).find(c=>cls(c,'ps-z-name').title==='light.one'),'switch'));
    assert.deepEqual(calls,[]);
  }
});

test('House-wide label check · reasons combine, numbers describe requests only and never imply the reason',async()=>{
  for(const module of ['rules','manage'])for(const [count,time,read,config_reads,source_reads] of [
    [true,true,true,201,55],[true,false,false,256,0],[false,true,false,0,0],[false,false,true,255,1]
  ]){
    const hint_limits={count,time,read,config_reads,source_reads};
    const {panel,calls}=await mount({module,snapshot:()=>({hints_incomplete:true,hint_limits})});
    const warning=walk(panel).find(n=>/Labelprüfung unvollständig/.test(n.textContent)).textContent;
    assert.match(warning,/Hausweite Labelprüfung unvollständig/);
    assert.equal(warning.includes('Abrufgrenze erreicht.'),count);
    assert.equal(warning.includes('Zeitgrenze erreicht.'),time);
    assert.equal(warning.includes('Einige Daten waren nicht auswertbar.'),read);
    assert.ok(warning.includes('Abrufe für Regelkonfigurationen ('+config_reads+') und gespeicherte Definitionen ('+source_reads+').'));
    assert.doesNotMatch(warning,/aktualisieren|neu laden|\d+ Regeln|\d+ Automationen/i);
    assert.deepEqual(calls,[]);
  }
});

test('Only a timed-out label scan offers one explicit, bounded review in the current zone',async()=>{
  const base={count:false,time:true,read:false,config_reads:201,source_reads:3};
  for(const module of ['manage','rules'])for(const [overrides,canReview] of [
    [{},true],[{read:true},true],[{time:false,read:true},false],[{count:true,source_reads:55},false],
    [{source_reads:55},false],[{extended:true},false],[{extended:1},false],[{source_reads:-2},false]]){
    let clicks=0;
    const {panel,calls,retire}=await mount({module,reviewLabels:()=>clicks++,
      snapshot:()=>({hints_incomplete:true,hint_limits:{...base,...overrides}})});
    const buttons=walk(panel).filter(n=>n.tag==='button'&&n.textContent==='Labelprüfung vertiefen');
    assert.equal(buttons.length,Number(canReview));
    assert.equal(clicks,0);
    if(canReview){
      buttons[0].onclick();
      assert.equal(clicks,1);
      assert.equal(buttons[0].disabled,true);
      retire();buttons[0].onclick();
      assert.equal(clicks,1);
    }
    assert.deepEqual(calls,[]);
  }
});

test('Einzelzeitlimit · vertiefte Prüfung nur für belegte Zeitüberschreitungen mit Restbudget',async()=>{
  const base={count:false,time:false,read:true,config_reads:201,source_reads:9};
  const expired=Array.from('abcde',id=>({entity_id:'automation.'+id,reason:'source_timeout'}));
  const other={entity_id:'automation.f',reason:'source_format'};
  for(const module of ['manage','rules'])for(const [overrides,issues,expected] of [
    [{},expired,true],[{},[expired[0],other],true],[{},[other],false],
    [{},[{...other,reason:'config'}],false],[{},[expired[0],expired[0]],false],
    [{read:false},expired,false],[{source_reads:0},expired,false],
    [{source_reads:55},expired,false],[{count:true,source_reads:55},expired,false],
    [{extended:true},expired,false]]){
    let clicks=0;
    const hint_diagnostics={issues,skipped_time:0,skipped_budget:0};
    const {panel,calls}=await mount({module,reviewLabels:()=>clicks++,
      snapshot:()=>({hint_limits:{...base,...overrides},hint_diagnostics,hints_incomplete:true})});
    const buttons=walk(panel).filter(n=>n.tag==='button'&&n.textContent==='Labelprüfung vertiefen');
    const message=walk(panel).map(n=>n.textContent).join(' ');
    assert.doesNotMatch(message,/Zeitgrenze erreicht|Nicht geprüft/);
    if(!Object.keys(overrides).length&&issues===expired)
      assert.match(message,/5 von 9 gespeicherten Definitionen.*Zeitlimit/);
    assert.equal(buttons.length,Number(expected),module+' '+JSON.stringify(overrides));
    assert.equal(clicks,0);
    if(expected){
      assert.match(message,/5 Sekunden pro gespeicherter Definition/);
      buttons[0].onclick();buttons[0].onclick();
      assert.equal(clicks,1);
      assert.equal(buttons[0].disabled,true);
    }
    assert.deepEqual(calls,[]);
  }
});

test('An extended review with no limit hit reports the actual counts without inferring coverage',async()=>{
  const hint_limits={count:false,time:false,read:false,config_reads:201,source_reads:28,extended:true};
  for(const module of ['manage','rules']){
    const {panel,calls}=await mount({module,reviewLabels:()=>assert.fail(),
      snapshot:()=>({hint_limits,hints_incomplete:false})});
    assert.ok(walk(panel).some(n=>/Vertiefte Labelprüfung.*201.*28/.test(n.textContent)));
    assert.ok(!walk(panel).some(n=>/unvollständig|Labelprüfung vertiefen/.test(n.textContent)));
    assert.deepEqual(calls,[]);
  }
});

test('House-wide label check · absent or inconsistent details leave only the neutral warning',async()=>{
  const base={count:false,time:true,read:false,config_reads:201,source_reads:3};
  for(const hint_limits of [undefined,null,[],Object.create(base),{time:true},{...base,count:true},
    {...base,time:false},{...base,time:1},{...base,read:null},{...base,source_reads:'3'},
    {...base,source_reads:56},{...base,source_reads:-1},{...base,config_reads:1.5},{...base,config_reads:257}]){
    const {panel}=await mount({module:'manage',snapshot:()=>({hints_incomplete:true,hint_limits})});
    const warning=walk(panel).find(n=>/Labelprüfung unvollständig/.test(n.textContent)).textContent;
    assert.equal(warning,'Hausweite Labelprüfung unvollständig. Weitere Zuordnungen sind möglich.');
  }
});

test('Compact strip precedes the segment and lends each control once without changing the module',async()=>{
  const {host,doc,calls,toggle,strip,list,panel,preferences}=await mount();
  assert.ok(strip&&toggle&&list);
  const children=cls(host,'ps-zone-detail').children;
  assert.ok(children.indexOf(strip)<children.indexOf(cls(host,'ps-zone-segment')));
  assert.equal(toggle.attrs['aria-expanded'],'false');
  assert.equal(list.hidden,true);
  const lamp=cards(panel).find(c=>cls(c,'ps-z-name').title==='light.one');
  const slider=part(lamp,'brightness'),before=names(panel);
  const old=lamp.parentElement;
  toggle.onclick();
  assert.equal(toggle.attrs['aria-expanded'],'true');
  assert.equal(list.hidden,false);
  assert.deepEqual(names(list),['light.one','light.two','media_player.player']);
  assert.equal(cards(list)[0],lamp);
  assert.equal(part(list,'brightness'),slider);
  assert.equal(new Set(names(host)).size,names(host).length);
  assert.equal(preferences.module,'light');
  cls(panel,'ps-quick-here').onclick();
  assert.equal(doc.focus,cls(lamp,'ps-z-name'));
  assert.equal(lamp.parentElement,old);
  assert.deepEqual(names(panel),before);
  assert.equal(part(lamp,'brightness'),slider);
  assert.equal(list.hidden,true);
  assert.equal(cards(list).length,0);
  assert.deepEqual(calls,[]);
});

test('Only an explicit current local total light can take priority, never an alias, foreign or copied row',async()=>{
  for(const [which,lights] of [['one',['light.three']],['foreign',['light.one','light.two']],
     ['stale',['light.one','light.two']],['unknown',['light.one','light.two']]]){
    const {list,toggle,calls}=await mount({total:rows=>{
      const row=rows.find(x=>x.entity_id===({foreign:'light.remote',unknown:'light.dark'}[which]??'light.three'));
      return which==='stale'?{...row}:row;
    }});
    toggle.onclick();
    assert.deepEqual(names(list),[...lights,'media_player.player']);
    assert.deepEqual(calls,[]);
    if(which==='one'){
      part(list,'switch').onclick();
      assert.deepEqual(calls,[['light.three','light.turn_off',{}]]);
    }
  }
});

test('Dimmer commits once on release, same-zone redraw restores the exact origin, zone change retires it',async()=>{
  const a=await mount();a.toggle.onclick();
  const slider=part(a.list,'brightness');
  slider.onpointerdown({pointerId:1});slider.value='71';slider.oninput();
  assert.deepEqual(a.calls,[]);
  slider.onpointerup({pointerId:1});slider.onchange();
  assert.deepEqual(a.calls,[['light.one','light.turn_on',{brightness_pct:71}]]);
  a.retire();part(a.list,'switch').onclick();
  assert.equal(a.calls.length,1);
  const refreshed=await mount({preferences:a.preferences});
  assert.equal(refreshed.list.hidden,false);
  assert.equal(part(cards(refreshed.list)[0],'brightness').dataset.directPart,'brightness');
  const b=await mount({tag:'b',preferences:a.preferences});
  assert.equal(b.list.hidden,true);
  b.toggle.onclick();
  assert.deepEqual(names(b.list),['light.remote','media_player.elsewhere']);
  assert.deepEqual(b.calls,[]);
});

test('Player volume 0 and draft survive borrowing. Switching modules cannot leave a second active card',async()=>{
  const {host,panel,list,toggle,calls}=await mount({module:'mood'});
  const player=cards(panel).find(c=>cls(c,'ps-z-name').title==='media_player.player');
  const input=cls(player,'ps-z-adjust').querySelector('input');
  assert.equal(input.value,'0');
  input.value='12';input.oninput();toggle.onclick();
  assert.ok(walk(list).includes(input));
  assert.deepEqual(calls,[]);
  part(player,'volume').onclick();
  assert.deepEqual(calls,[['media_player.player','media_player.volume_set',{volume_level:0.12}]]);
  walk(host).find(e=>e.dataset.module==='light').onclick();
  assert.equal(list.hidden,true);
  assert.equal(new Set(names(host)).size,names(host).length);
  assert.equal(calls.length,1);
});

test('No empty strip, unsupported shortcuts or inferred controls. A volume-only player stays usable',async()=>{
  assert.equal((await mount({base:false})).strip,undefined);
  assert.equal((await mount({ready:false})).strip,undefined);
  const {toggle,list,calls}=await mount({base:false,extra:[
    ['media_player.level',['a'],'paused',{supported_features:4,volume_level:0}],
    ['media_player.next',['a'],'playing',{supported_features:1}]]});
  toggle.onclick();
  assert.deepEqual(names(list),['media_player.level']);
  assert.equal(part(list,'switch'),undefined);
  assert.ok(part(list,'volume'));
  assert.deepEqual(calls,[]);
});

test('No hidden requests, no stale HomeKit destination after switching modules, no arbitrary URLs',async()=>{
  const pending=[];
  const request=(path,body)=>new Promise(resolve=>pending.push({path,body,resolve}));
  const {host,panel,retire}=await mount({request});
  const select=id=>walk(host).find(n=>n.dataset.module===id).onclick();
  const reply=async(i,data)=>{
    const item=pending[i];
    assert.equal(item.path,'zone-services');
    assert.equal(item.body.label_id,'a');
    item.resolve({status:'zone-services',...item.body,...data});
    await new Promise(ok=>setImmediate(ok));
  };
  const links=()=>walk(panel).filter(n=>n.tag==='a').map(a=>a.attrs.href??a.href);
  assert.equal(pending.length,0);
  select('homekit');select('light');select('communication');
  assert.equal(pending.length,2);
  await reply(0,{destination:{view:'old',configurable:true,topics:['homekit'],pool:[]}});
  assert.deepEqual(links(),[]);
  await reply(1,{pages:['outside','../bad'],destination:{view:'../bad',topics:['sprache']}});
  assert.deepEqual(links(),[]);
  select('homekit');
  await reply(2,{zone_id:'stale',destination:{view:'bad',configurable:true,topics:['homekit'],pool:[]}});
  assert.deepEqual(links(),[]);
  select('homekit');retire();
  await reply(3,{destination:{view:'old',configurable:true,topics:['homekit'],pool:[]}});
  assert.deepEqual(links(),[]);
});

test('Expired service selection offers the existing zone refresh exactly once',async()=>{
  let reads=0,refreshes=0;
  const request=async()=>{reads++;throw Error('selection_expired');};
  const {host,panel}=await mount({request,refresh:()=>++refreshes});
  walk(host).find(e=>e.dataset.module==='communication').onclick();
  await new Promise(ok=>setImmediate(ok));
  const refresh=walk(panel).find(n=>n.tag==='button'&&n.textContent==='Zonen aktualisieren');
  assert.ok(refresh);refresh.onclick();
  assert.equal(reads,1);assert.equal(refreshes,1);
});

test('Zone command centre exposes local controls and membership before any rule selection',async()=>{
  for(const tag of ['a','b','a']){
    const {host,panel,calls,preferences,retire}=await mount({tag,extra:[
      ['input_boolean.automatic',['a'],'off'],['input_boolean.other',['b'],'on']
    ]});
    const area=cls(host,'ps-zone-command');
    assert.ok(area);
    const select=id=>walk(area).find(n=>n.dataset.module===id);
    for(const id of ['more','rules','manage','light','switches']){
      assert.equal(walk(host).filter(n=>n.dataset.module===id).length,1);
      assert.ok(select(id));
    }
    assert.equal(select('rules').dataset.count,'0');
    select('switches').onclick();
    const local=tag==='a'?'input_boolean.automatic':'input_boolean.other';
    assert.deepEqual(names(panel),[local]);
    assert.equal(part(panel,'switch').textContent,tag==='a'?'Einschalten':'Ausschalten');
    select('rules').onclick();
    assert.equal(preferences.module,'rules');
    select('more').onclick();
    assert.ok(names(panel).includes(local));
    assert.deepEqual(calls,[]);
    retire();
    select('light').onclick();
    assert.equal(preferences.module,'more');
  }
  assert.equal(walk(cls((await mount()).host,'ps-zone-command')).some(b=>b.dataset.module==='switches'),false);
});

async function modulePath(split=false,tag='a',missing=false){
  const step=(kind,label,entity,fields={})=>({kind,label,entity,references:entity?[entity]:[],...fields});
  const program=(revision,steps)=>({revision:revision.repeat(64),managed:false,partial:false,
    steps,edges:steps.slice(1).map((_,i)=>[i,i+1])});
  const presence=step('trigger','state','binary_sensor.a');
  const limit=step('condition','numeric_state','sensor.workshop',{
    references:['input_number.limit','sensor.workshop'],declared:{role:'threshold',helper:'input_number.limit'}});
  const time=step('condition','time',null,{after:'22:00:00',before:'06:00:00'});
  const lamp=step('action','light.turn_on','light.one',{declared:{role:'brightness',value:65}});
  const media=step('action','media_player.select_source','media_player.player',{media_source:'SoundCloud'});
  const a='automation.lamp',b='automation.audio';
  const extra=[
    [a,['a'],'off',{friendly_name:'Abend'}],
    ['sensor.workshop',['a'],'0',{device_class:'illuminance',unit_of_measurement:'lx'}],
    ['input_number.limit',['a'],missing?'unavailable':'37',{unit_of_measurement:'lx'}],
    ['input_number.unbound',['a'],'88',{unit_of_measurement:'lx'}]
  ];
  const programs={[a]:program('a',[presence,limit,time,lamp,...(split?[]:[media])])};
  if(split){
    extra.push([b,['a'],'on',{friendly_name:'Abend'}]);
    programs[b]=program('b',[presence,media]);
  }
  const page=await mount({module:'rules',tag,extra,snapshot:()=>({programs})});
  const plan=cls(page.panel,'ps-z-item ps-module-plan');
  plan.open=true;
  const rows=walk(plan).filter(n=>n.dataset.moduleRule);
  const text=el=>walk(el).map(n=>n.textContent).join(' ');
  return {...page,plan,rows,text};
}

test('Regelpfad · Ausschnitt trennt Verzweigungen von einer tatsächlich erreichten Schrittgrenze',async()=>{
  for(const [n,flag,expected] of [[126,undefined,'Verzweigungen separat'],[189,true,'Verzweigungen separat'],
    [192,undefined,'Verzweigungen separat'],[192,'true','Verzweigungen separat'],[192,true,'auf 192 Schritte gekürzt']]){
    const steps=Array.from({length:n},(_,i)=>i===0?{kind:'action',label:'choose',references:[]}:
      {kind:'action',label:'light.turn_on',entity:'light.one',references:['light.one'],branch:['Variante 1']});
    const detail={revision:'a'.repeat(64),managed:false,partial:true,steps,step_limit_hit:flag,
      edges:steps.slice(1).map((_,i)=>[i,i+1])};
    const {panel,zone,calls}=await mount({module:'rules',extra:[['automation.choice',['a'],'on']],
      snapshot:()=>({programs:{'automation.choice':detail}})});
    const current=zone.programs.find(p=>p.row.entity_id==='automation.choice');
    assert.ok(current.graph.label.includes('Ausschnitt · '+expected),current.graph.label);
    assert.ok(walk(panel).some(n=>n.textContent==='Konfigurierter Regelpfad · automation.choice · Ausschnitt · '+expected));
    assert.equal(current.recipe,null);
    assert.deepEqual(calls,[]);
  }
});

test('Module plan · HA time windows keep only a unique incoming branch, including with a helper refresh',async()=>{
  const steps=[
    {kind:'trigger',label:'state',references:['binary_sensor.a'],entity:'binary_sensor.a'},
    {kind:'action',label:'choose',references:[]},
    {kind:'condition',label:'time',references:[],branch:['Variante 1'],after:'18:00:00'},
    {kind:'action',label:'light.turn_on',entity:'light.one',references:['light.one'],branch:['Variante 1']},
    {kind:'condition',label:'time',references:[],branch:['Variante 2'],after:'20:00:00'},
    {kind:'action',label:'media_player.select_source',media_source:'SoundCloud',entity:'media_player.player',
      references:['media_player.player'],branch:['Variante 2']},
    {kind:'condition',label:'time',references:[],branch:['Sonst'],after:'21:00:00'},
    {kind:'condition',label:'time',references:[],before:'23:00:00'}
  ];
  const detail={revision:'a'.repeat(64),managed:false,partial:true,steps,
    edges:[[0,1],[1,2],[2,3],[1,4],[4,5],[3,6],[5,6],[6,7]]};
  const {panel,calls,zone,activity}=await mount({module:'rules',extra:[
    ['automation.choice',['a'],'on'],['input_number.limit',['a'],'12',{unit_of_measurement:'lx',min:0,max:100,step:1}]
  ],snapshot:()=>({programs:{'automation.choice':detail}})});
  const entry=walk(panel).find(n=>n.dataset.moduleRule==='automation.choice');
  const times=()=>walk(entry).filter(n=>n.tag==='li').map(li=>walk(li).map(n=>n.textContent).join(''));
  const expected=['Schritt 3 · Variante 1 · HA-Ortszeit · Ab 18:00:00','Schritt 5 · Variante 2 · HA-Ortszeit · Ab 20:00:00',
    'Schritt 7 · HA-Ortszeit · Ab 21:00:00','Schritt 8 · HA-Ortszeit · Vor 23:00:00'];
  assert.deepEqual(times(),expected);
  const helper=zone.input.deviceContent.entity_metadata.find(n=>n.entity_id==='input_number.limit');
  let refreshed=false;
  panel.querySelectorAll=selector=>{
    assert.equal(selector,'[data-live-caption]');
    refreshed=true;
    return walk(panel).filter(n=>n.dataset.liveCaption!==undefined);
  };
  activity.readings(new Map([[helper.member_id,true]]));
  assert.equal(refreshed,true);
  assert.deepEqual(times(),expected);
  assert.deepEqual(calls,[]);
});

test('Module plan · one combined rule retains local conditions, exact helper and configured media without an editor',async()=>{
  const {rows,text,panel,calls}=await modulePath();
  assert.equal(rows.length,1);
  const [row]=rows;
  assert.equal(row.tag,'details');
  assert.equal(row.dataset.moduleRule,'automation.lamp');
  assert.equal(row.dataset.moduleRevision,'a'.repeat(64));
  assert.match(text(row),/Deaktiviert/);
  assert.match(text(row),/HA-Ortszeit · Ab 22:00:00 · Vor 06:00:00/);
  assert.match(text(row),/Luxgrenze über input_number\.limit · gemeldet 37 lx/);
  assert.match(text(row),/Helligkeit 65 %/);
  assert.match(text(row),/SoundCloud/);
  assert.doesNotMatch(text(row),/unbound|88 lx/);
  assert.equal(walk(row).some(n=>n.tag==='input'||n.dataset.ruleHelperId),false);
  assert.equal(walk(panel).filter(n=>n.dataset.ruleHelperId==='input_number.limit').length,1);
  assert.deepEqual(calls,[]);
  const unavailable=await modulePath(false,'a',true);
  assert.match(unavailable.text(unavailable.rows[0]),/input_number\.limit · gemeldet Wert offen/);
  assert.deepEqual((await modulePath(false,'b')).rows,[]);
});

test('Module plan · same names, separate roles and exact path return without a second selection or stale callback',async()=>{
  const {rows,text,plan,panel,calls,doc,retire}=await modulePath(true);
  assert.equal(rows.length,2);
  const light=rows.find(n=>n.dataset.moduleRule==='automation.lamp');
  const music=rows.find(n=>n.dataset.moduleRule==='automation.audio');
  assert.match(text(light),/input_number\.limit/);
  assert.doesNotMatch(text(light),/SoundCloud/);
  assert.match(text(music),/SoundCloud/);
  assert.doesNotMatch(text(music),/input_number|Luxgrenze|HA-Ortszeit|65 %/);
  const jump=walk(music).find(n=>n.tag==='button');
  assert.equal(jump.type,'button');
  const path=cls(walk(panel).find(n=>n.dataset.rule==='automation.audio'),'ps-path');
  music.open=true;
  jump.onclick();
  assert.equal(path.open,true);
  assert.equal(doc.focus,path.querySelector('summary'));
  const back=walk(path).find(n=>n.tag==='button'&&n.textContent.includes('Zurück'));
  assert.ok(back&&!back.hidden);
  back.onclick();
  assert.equal(doc.focus,jump);
  assert.equal(plan.open&&music.open,true);
  assert.equal(back.hidden,true);
  retire();doc.focus=null;jump.onclick();
  assert.equal(doc.focus,null);
  assert.deepEqual(calls,[]);
});

test('Module plan · changed rule revision or foreign graph scope cannot reopen old module details',async()=>{
  for(const stale of [p=>p.startRevision='c'.repeat(64),p=>p.graph.scope.snapshot_id='former']){
    const {host,panel,zone,rows,doc,calls}=await modulePath();
    const jump=walk(rows[0]).find(n=>n.tag==='button');
    stale(zone.programs.find(p=>p.row.entity_id==='automation.lamp'));
    walk(host).find(n=>n.dataset.module==='rules').onclick();
    assert.equal(walk(panel).filter(n=>n.dataset.moduleRule).length,0);
    const focus=doc.focus;
    jump.onclick();
    assert.equal(doc.focus,focus);
    assert.deepEqual(calls,[]);
  }
});

test('Kommunikation trennt das Profil der aktuellen Zone vom gemeinsamen Ziel ohne zusätzlichen Abruf',async()=>{
  const requests=[];
  for(const tag of ['a','b','a']){
    const request=async(path,body)=>{
      requests.push([path,body.mode,body.label_id]);
      const local=tag==='a';
      return {status:'zone-services',...body,pages:['zonen','nachrichtenstudio'],
        zone_profile:true,destination:{view:'zone-'+tag,topics:local?['sprache']:['licht']},
        settings:[{id:'input_select.habituszonen_ansageziel',label:'Ansageziel',value:'Küche'}]};
    };
    const {host,zone,panel,calls}=await mount({tag,request});
    walk(host).find(e=>e.dataset.module==='communication').onclick();
    await new Promise(ok=>setImmediate(ok));
    const local=cls(panel,'ps-communication-zone'),house=cls(panel,'ps-communication-house');
    const words=n=>walk(n).map(x=>x.textContent).join(' ');
    assert.ok(local&&house);
    assert.ok(words(local).includes(zone.title));
    assert.doesNotMatch(words(local),/Gemeinsames Zonenprofil|Küche/);
    const links=n=>walk(n).filter(item=>item.tag==='a').map(item=>item.attrs.href);
    assert.deepEqual(links(local),tag==='a'?['/habitus-zonen/zone-a#sprache']:[]);
    if(tag==='b')assert.match(words(local),/Kein eindeutiges Sprachprofil/);
    assert.match(words(house),/Gemeinsames Zonenprofil.*Ansageziel.*Küche/);
    assert.ok(links(house).includes('/dashboard-sprachausgabe/zonen#habituszonen-profil'));
    assert.equal(links(panel).length,tag==='a'?4:3);
    assert.deepEqual(calls,[]);
  }
  assert.deepEqual(requests,['a','b','a'].map(tag=>['zone-services','communication',tag]));
});

test('External HA change updates existing quick card and next intent without replaying a command',async()=>{
  const {zones,zone,activity,host,list,toggle,calls}=await mount();
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  const row=zone.input.deviceContent.entity_metadata.find(r=>r.entity_id==='light.two');
  toggle.onclick();
  const lamp=cards(list).find(c=>cls(c,'ps-z-name').title==='light.two');
  const control=part(lamp,'switch');
  assert.equal(control.textContent,'Einschalten');
  const report={member_id:row.member_id,entity_id:row.entity_id,device_id:null,state:'on',
    attributes:{brightness:102},last_updated:'2026-12-20T10:00:07Z'};
  const changes=acceptReadings(zones,[report]);
  assert.equal(changes.size,1);
  activity.readings(changes);
  assert.equal(part(lamp,'switch'),control);
  assert.equal(control.textContent,'Ausschalten');
  assert.equal(cls(lamp,'ps-z-value').textContent,'on');
  assert.equal(part(lamp,'brightness').value,'40');
  assert.equal(lamp.dataset.power,'on');
  assert.deepEqual(calls,[]);
  control.onclick();
  assert.deepEqual(calls,[['light.two','light.turn_off',{}]]);
  activity.readings(acceptReadings(zones,[{...report,last_updated:'2026-12-20T10:00:08Z',state:'unavailable',attributes:{}}]));
  assert.equal(lamp.dataset.power,'unknown');
  assert.equal(control.hidden,true);
  control.onclick();
  assert.equal(calls.length,1);
  assert.equal(cards(host).filter(c=>c.dataset.directMember===row.member_id).length,1);
});

test('Workshop · unread definitions and an unresolved blueprint remain distinct in both views',async()=>{
  const issue={entity_id:'automation.extra',reason:'blueprint'};
  for(const module of ['rules','manage'])for(const limited of [true,false]){
    const hint_limits={count:limited,time:false,read:true,config_reads:201,source_reads:limited?55:9};
    const hint_diagnostics={issues:[issue],skipped_budget:limited?3:0,skipped_time:0};
    const {panel,calls}=await mount({module,snapshot:()=>({hint_limits,hint_diagnostics,hints_incomplete:true})});
    const text=walk(panel).map(n=>n.textContent).join(' ');
    assert.match(text,/Nicht auswertbar · 1/);
    assert.match(text,/automation\.extra · Blueprint nicht auswertbar/);
    assert.doesNotMatch(text,/YAML/);
    if(limited)assert.match(text,/Nicht geprüft · Abrufgrenze · 3/);
    else assert.doesNotMatch(text,/Nicht geprüft · Abrufgrenze/);
    assert.deepEqual(calls,[]);
  }
});
test('Gespeicherte Definition · einzelner Timeout und unlesbare Antwort sind keine allgemeine Zeitgrenze',async()=>{
  const hint_limits={count:false,time:false,read:true,config_reads:201,source_reads:9};
  const issues=[{entity_id:'automation.a',reason:'source_timeout'},{entity_id:'automation.b',reason:'source_format'}];
  const hint_diagnostics={issues,skipped_budget:0,skipped_time:0};
  for(const module of ['rules','manage']){
    const {panel,calls}=await mount({module,snapshot:()=>({hint_limits,hint_diagnostics,hints_incomplete:true})});
    const lines=walk(panel).map(n=>n.textContent).filter(Boolean);
    assert.ok(lines.includes('automation.a · Zeitüberschreitung beim Lesen der gespeicherten Definition'));
    assert.ok(lines.includes('automation.b · Antwort zur gespeicherten Definition nicht lesbar'));
    assert.doesNotMatch(lines.join(' '),/YAML|Nicht geprüft|Labelprüfung vertiefen/);
    assert.deepEqual(calls,[]);
  }
});

test('Definitionen aus der HA-Oberfläche · zwei Lesehinweise teilen eine mögliche YAML-Erklärung',async()=>{
  const hint_limits={count:false,time:false,read:true,config_reads:201,source_reads:9};
  const issues=[{entity_id:'automation.sample_a',reason:'source'},
    {entity_id:'automation.sample_b',reason:'source'},{entity_id:'automation.sample_c',reason:'blueprint'}];
  const hint_diagnostics={issues,skipped_budget:0,skipped_time:0};
  for(const module of ['rules','manage']){
    const {panel,calls}=await mount({module,snapshot:()=>({hint_limits,hint_diagnostics,hints_incomplete:true})});
    const detail=walk(panel).find(n=>n.tag==='summary'&&n.textContent.includes('Nicht auswertbar · 3'))?.parentElement;
    assert.equal(detail?.tag,'details');
    const lines=walk(detail).map(n=>n.textContent).filter(Boolean);
    for(const id of ['automation.sample_a','automation.sample_b'])
      assert.ok(lines.includes(id+' · Definition über die HA-Oberfläche nicht lesbar'));
    assert.ok(lines.includes('automation.sample_c · Blueprint nicht auswertbar'));
    const notes=walk(panel).filter(n=>n.textContent?.includes('YAML'));
    assert.equal(notes.length,1);
    assert.equal(notes[0].parentElement,detail);
    assert.match(notes[0].textContent,/kann .*YAML-Paket.*weder eine fehlende Regel noch einen fehlerhaften Blueprint/);
    assert.deepEqual(calls,[]);
  }
});
test('Label diagnostics do not display raw errors and do not assign a house-wide error to a zone',async()=>{
  const hint_limits={count:false,time:true,read:true,config_reads:201,source_reads:9};
  for(const bad of [{entity_id:'automation.hidden',reason:'raw message'},{entity_id:'light.unknown',reason:'source'}]){
    const hint_diagnostics={issues:[bad],skipped_budget:0,skipped_time:2};
    const {panel}=await mount({module:'manage',snapshot:()=>({hint_limits,hint_diagnostics,hints_incomplete:true})});
    const text=walk(panel).map(n=>n.textContent).join(' ');
    assert.match(text,/Hausweite Labelprüfung unvollständig/);
    assert.doesNotMatch(text,/raw message|automation\.hidden|light\.unknown/);
    assert.doesNotMatch(text,/YAML/);
  }
});

test('A queue longer than 256 and a timeout after 201 reads do not imply exhausted requests',async()=>{
  const hint_limits={count:false,time:true,read:false,config_reads:201,source_reads:0};
  const hint_diagnostics={issues:[],skipped_budget:4,skipped_time:55};
  const {panel}=await mount({module:'manage',snapshot:()=>({hint_limits,hint_diagnostics,hints_incomplete:true})});
  const text=walk(panel).map(n=>n.textContent).join(' ');
  assert.match(text,/Nicht geprüft · außerhalb der ersten 256 Regeln · 4/);
  assert.match(text,/Nicht geprüft · Zeitgrenze · 55/);
  assert.doesNotMatch(text,/Abrufgrenze erreicht/);
});

test('Fehlendes HomeKit-Ziel behauptet keine zugeordnete Freigabeliste',async()=>{
  let calls=0;
  const request=async(_,body)=>{calls++;return {status:'zone-services',...body,destination:{}};};
  const {host,panel,retire}=await mount({request});
  walk(host).find(n=>n.dataset.module==='homekit').onclick();
  await new Promise(ok=>setImmediate(ok));
  assert.equal(calls,1);
  const text=walk(panel).map(n=>n.textContent).join(' ');
  assert.match(text,/kein eindeutiges HomeKit-Ziel/);
  assert.doesNotMatch(text,/bestehende Freigabeliste/);
  retire();
});

test('Ein reines Kopplungsziel verspricht keine Auswahl',async()=>{
  const request=async(_,body)=>({status:'zone-services',...body,destination:{
    view:'test',configurable:false,topics:['kopplung'],pool:[{entity_id:'light.test',label:'Licht'}]}});
  const {host,panel,retire}=await mount({request});
  walk(host).find(n=>n.dataset.module==='homekit').onclick();
  await new Promise(ok=>setImmediate(ok));
  const text=walk(panel).map(n=>n.textContent).join(' ');
  assert.match(text,/Kopplung öffnen/);
  assert.doesNotMatch(text,/aktuelle Auswahl|Auswahl öffnen/);
  retire();
});

test('Workshop · module overview separates proposed rule, timer and lux tags from assigned entities',async()=>{
  const rule='automation.hall',motion='binary_sensor.motion';
  const extra=[[motion,['a'],'off',{device_class:'motion'}]];
  const text=box=>walk(box).map(n=>n.textContent).join(' ');
  for(const stale of [false,true])for(const sensor of [false,true]){
    const {host,panel,zone,calls,doc}=await mount({module:'light',extra,snapshot:entities=>{
      const ref=eid=>({entity_id:eid,member_id:'registry:'+entities.find(r=>r.entity_id===eid).id});
      const key='ha-zone-'+entities[0].id;
      const hint={entity_id:rule,member_id:'registry:'+'f'.repeat(32),revision:'a'.repeat(64),zone_id:key,
        label_id:'a',state:'off',motion:[ref(motion)],lights:[ref('light.one')]};
      if(stale)hint.lights[0].member_id=ref('light.two').member_id;
      return {automation_hints:[hint],helper_hints:[
        {zone:key,automation:rule,role:'nachlauf',entity_id:'timer.after'},
        {zone:key,automation:rule,role:'lux_grenze_entitaet',entity_id:'input_number.threshold'},
        ...(sensor?[{zone:key,automation:rule,role:'lux',entity_id:'sensor.outside'}]:[])]};
    }});
    const open=id=>walk(host).find(n=>n.dataset.module===id).onclick();
    const info=()=>walk(panel).find(n=>n.className==='ps-module-hints');
    assert.equal(zone.programs.some(p=>p.row.entity_id===rule),false);
    if(stale)assert.equal(info(),undefined);
    else{
      assert.ok(info());
      assert.match(text(info()),/Präsenz und Licht · 1/);
      assert.doesNotMatch(text(info()),/Nachlauftimer|Luxgrenze/);
      assert.doesNotMatch(text(panel),/Zugehörige Automationen/);
    }
    open('presence');
    if(stale)assert.equal(info(),undefined);
    else{
      assert.match(text(info()),/Präsenz und Licht · 1.*Nachlauftimer · 1/);
      const timer=walk(info()).find(n=>n.tag==='button'&&n.textContent.includes('Nachlauftimer'));
      timer.onclick();
      assert.equal(doc.focus.textContent,'Nachlauftimer · timer.after');
      const back=walk(panel).find(n=>n.textContent==='Zurück zu Anwesenheit');
      back.onclick();
      assert.equal(panel.dataset.active,'presence');
      assert.equal(doc.focus,walk(info()).find(n=>n.tag==='button'&&n.textContent.includes('Nachlauftimer')));
      assert.notEqual(doc.focus,timer);
    }
    open('lux');
    if(stale)assert.equal(info(),undefined);
    else{
      assert.match(text(info()),/Luxgrenze · 1/);
      assert.equal(text(info()).includes('Helligkeitssensor · 1'),sensor);
      assert.doesNotMatch(text(info()),/Nachlauftimer/);
      walk(info()).find(n=>n.tag==='button').onclick();
      assert.equal(panel.dataset.active,'rules');
      assert.match(text(panel),/automation.hall · Deaktiviert/);
      const focused=sensor?'Helligkeitssensor · sensor.outside':'Luxgrenze · input_number.threshold';
      assert.equal(doc.focus.textContent,focused,'the matching target, not the first timer in the list');
      walk(panel).find(n=>n.textContent==='Zurück zu Helligkeit').onclick();
      walk(info()).find(n=>n.tag==='button'&&n.textContent.includes('Luxgrenze')).onclick();
      assert.equal(doc.focus.textContent,'Luxgrenze · input_number.threshold');
    }
    open('rules');
    const plan=cls(panel,'ps-z-item ps-module-plan');
    if(!stale&&sensor)assert.match(text(plan),/Helligkeitssensor.*Label prüfen/);
    const jump=cls(host,'ps-tag-open');
    if(stale)assert.equal(jump,undefined);
    else{
      jump.onclick();
      assert.equal(plan.open,true);
      assert.equal(doc.focus,walk(plan).find(e=>e.tag==='summary'));
      assert.equal(walk(plan).filter(e=>e.dataset.reviewTag).length,sensor?4:3);
    }
    assert.doesNotMatch(text(plan),/ohne Luxbedingung planen/);
    assert.deepEqual(calls,[]);
  }
});

// Module entry points use the existing HA helper editor. Visiting or returning
// must never request a preview, create a helper or write an automation.
const editor173={request:()=>assert.fail('unexpected request'),refresh:()=>assert.fail('unexpected refresh')};
const sensor173=(id,device_class,unit_of_measurement,state='0',label='a')=>
  ['sensor.'+id,[label],state,{device_class,unit_of_measurement,friendly_name:'Gleich'}];
const pick173=(root,text)=>walk(root).find(n=>n.tag==='button'&&n.textContent===text);
const field173=(root,name)=>walk(root).find(n=>n.name===name);
const checked173=root=>walk(root).filter(n=>n.name==='sources'&&n.checked).map(n=>n.value).sort();

test('Sammelsensor · direkte Modulauswahl trennt Einheiten, Teilmengen und Zonen. Rückkehr ohne Vorschau',async()=>{
  const extra=[];
  for(const id of ['a','b']){
    extra.push(sensor173('temp'+id,'temperature','°C','21'),sensor173('fahr'+id,'temperature','°F','68'),
      sensor173('h'+id,'humidity','%'),sensor173('l'+id,'illuminance','lx'),
      ['binary_sensor.p'+id,['a'],'off',{device_class:'motion'}]);
  }
  extra.push(sensor173('foreign','temperature','°C','23','b'),sensor173('old','temperature','°C','unavailable'));
  const {host,panel,calls,doc,retire}=await mount({...editor173,extra});
  for(const [module,title,kind,unit,prefix,back] of [
    ['climate','Temperatur','temperature','°C','sensor.temp','Raumklima'],
    ['climate','Temperatur','temperature','°F','sensor.fahr','Raumklima'],
    ['climate','Luftfeuchte','humidity','%','sensor.h','Raumklima'],
    ['lux','Helligkeit','lux','lx','sensor.l','Helligkeit'],
    ['presence','Präsenz','presence',null,'binary_sensor.p','Anwesenheit']
  ]){
    walk(host).find(n=>n.dataset.module===module).onclick();
    const label=title+(unit?' ('+unit+')':'')+' · 2 Quellen';
    const trigger=pick173(panel,label);
    assert.ok(trigger,label);
    trigger.onclick();
    assert.equal(panel.dataset.active,'manage');
    assert.equal(field173(panel,'kind').value,kind);
    assert.deepEqual(checked173(panel),[prefix+'a',prefix+'b']);
    assert.equal(doc.focus.name,unit?'method':'kind');
    assert.equal(pick173(panel,'Vorschau prüfen').disabled,!!unit);
    assert.equal(pick173(panel,'In HA anlegen').disabled,true);
    const returnButton=pick173(panel,'Zurück zu '+back);
    returnButton.onclick();
    assert.equal(panel.dataset.active,module);
    assert.equal(doc.focus,pick173(panel,label));
    assert.notEqual(doc.focus,trigger);
    assert.equal(doc.focus.isConnected,true);
    if(!unit){retire();doc.focus.onclick();assert.equal(panel.dataset.active,module);}
  }
  assert.deepEqual(calls,[]);
});

test('Sammelsensor · abgeleitete Werte bleiben einzeln prüfbar, auch bei gleicher Zahl und gleichem Namen',async()=>{
  const text=root=>walk(root).map(n=>n.textContent).join(' ');
  for(const [module,kind,title,clsName,unit] of [
    ['climate','temperature','Temperatur','temperature','°C'],
    ['climate','humidity','Luftfeuchte','humidity','%'],
    ['lux','lux','Helligkeit','illuminance','lx']
  ]){
    const mountSources=(ids,origin)=>mount({...editor173,module,extra:ids.map(id=>sensor173(id,clsName,unit)),snapshot:entities=>{
      entities.find(e=>e.entity_id==='sensor.copy').value_origin=origin;
    }});
    const label=title+' ('+unit+') · 2 Quellen';
    const choose='Sammelsensor '+title+' ('+unit+') vorschlagen';
    const one=await mountSources(['source','copy'],'template');
    assert.equal(!!pick173(one.panel,label),false);
    assert.match(text(one.panel),/Abgeleiteter Wert/);
    walk(one.host).find(n=>n.dataset.module==='rules').onclick();
    assert.equal(!!pick173(one.panel,'Sammelsensor · '+label),false);
    walk(one.host).find(n=>n.dataset.module===module).onclick();
    pick173(one.panel,'Sammelsensoren & Helfer').onclick();
    assert.equal(!!pick173(one.panel,choose),false);
    const field=field173(one.panel,'kind');
    field.value=kind;field.onchange();
    assert.deepEqual(checked173(one.panel),[]);
    assert.match(text(one.panel),/dieselbe Messung/);
    const manual=walk(one.panel).find(n=>n.name==='sources'&&n.value==='sensor.copy');
    assert.equal(manual.disabled,false);
    assert.ok(pick173(one.panel,'Vorschau prüfen').disabled);
    assert.deepEqual(one.calls,[]);
    const two=await mountSources(['source','copy','second'],'filter');
    pick173(two.panel,label).onclick();
    const expected=['sensor.second','sensor.source'];
    assert.deepEqual(checked173(two.panel),expected);
    assert.match(text(two.panel),/Abgeleiteter Wert/);
    assert.deepEqual(two.calls,[]);
    const manager=await mountSources(['source','copy','second'],'filter');
    pick173(manager.panel,'Sammelsensoren & Helfer').onclick();
    pick173(manager.panel,choose).onclick();
    assert.deepEqual(checked173(manager.panel),expected);
    assert.deepEqual(manager.calls,[]);
  }
});

test('Sammelsensor · neu gemeldete Ableitung entwertet den alten Vorschlag',async()=>{
  const {panel,zone,calls}=await mount({...editor173,module:'lux',
    extra:['first','second'].map(id=>sensor173(id,'illuminance','lx'))});
  const old=pick173(panel,'Helligkeit (lx) · 2 Quellen');
  const row=zone.input.deviceContent.entity_metadata.find(r=>r.entity_id==='sensor.second');
  zone.platforms.set(row.member_id,'statistics');
  old.onclick();
  assert.deepEqual(checked173(panel),[]);
  assert.equal(pick173(panel,'Vorschau prüfen')?.disabled??true,true);
  assert.deepEqual(calls,[]);
});

test('Sammelsensor · kein Ersatzangebot bei bestehender Gruppe oder bei veränderter Quelle',async()=>{
  const extra=[sensor173('l1','illuminance','lx'),sensor173('l2','illuminance','lx','38')];
  const label='Helligkeit (lx) · 2 Quellen';
  const {panel,host,zone}=await mount({...editor173,extra,module:'lux'});
  const stale=pick173(panel,label);
  assert.ok(stale);
  zone.aggregates.set({}, {kind:'lux',reported:2,total:2});
  stale.onclick();
  assert.deepEqual(checked173(panel),[]);
  assert.equal(pick173(panel,'Vorschau prüfen')?.disabled??true,true);
  walk(host).find(n=>n.dataset.module==='lux').onclick();
  assert.equal(pick173(panel,label),undefined);
  assert.ok(pick173(panel,'Sammelsensoren & Helfer'));
});

test('Regelpfad · fester Wert der richtigen gleichnamigen Regel inklusive 0 bleibt ein ungespeicherter Vorschlag',async()=>{
  const ids=['automation.early','automation.late'],programs={};
  for(const [i,id] of ids.entries()){
    programs[id]={revision:(i?'b':'a').repeat(64),managed:false,partial:false,steps:[
      {kind:'trigger',label:'state',entity:'binary_sensor.a',references:['binary_sensor.a'],declared:{role:'duration',value:i?0:7}},
      {kind:'action',label:'light.turn_on',entity:'light.one',references:['light.one'],declared:{role:'brightness',value:62}}
    ],edges:[[0,1]]};
  }
  const {panel,doc,calls,host}=await mount({...editor173,module:'rules',
    extra:ids.map(id=>[id,['a'],'off',{friendly_name:'Abend'}]),snapshot:()=>({programs})});
  const line=id=>walk(panel).find(n=>n.dataset.rule===id);
  const open=id=>{const path=cls(line(id),'ps-path');path.open=true;pick173(path,'Dauer als Helfer vorbereiten').onclick();};
  for(const [i,value] of [[1,0],[0,7]]){
    open(ids[i]);
    assert.equal(field173(panel,'kind').value,'duration');
    assert.equal(field173(panel,'value').value,String(value));
    assert.equal(field173(panel,'value'),doc.focus);
    assert.ok(walk(panel).some(n=>n.textContent?.includes(ids[i])&&n.textContent.includes(value+' min')));
    assert.equal(pick173(panel,'In HA anlegen').disabled,true);
    field173(panel,'value').value='15';field173(panel,'value').oninput();
    pick173(panel,'Zurück zum Regelpfad').onclick();
    assert.equal(panel.dataset.active,'rules');
    assert.equal(cls(line(ids[i]),'ps-path').open,true);
    assert.equal(doc.focus,pick173(line(ids[i]),'Dauer als Helfer vorbereiten'));
    assert.ok(!cls(line(ids[1-i]),'ps-path').open);
    assert.equal(line(ids[i]).dataset.state,'off');
  }
  walk(host).find(n=>n.dataset.module==='presence').onclick();
  open(ids[0]);
  assert.equal(field173(panel,'value').value,'7');
  pick173(panel,'Zurück zum Regelpfad').onclick();
  assert.equal(panel.dataset.active,'presence');
  assert.equal(doc.focus,pick173(line(ids[0]),'Dauer als Helfer vorbereiten'));
  walk(host).find(n=>n.dataset.module==='light').onclick();
  const single=()=>walk(panel).find(n=>n.dataset.directMember&&cls(n,'ps-z-name').title==='light.one');
  const wires=()=>pick173(single(),'Verbindungen · 2');
  wires().onclick();
  open(ids[1]);
  pick173(panel,'Zurück zum Regelpfad').onclick();
  assert.equal(doc.focus,pick173(line(ids[1]),'Dauer als Helfer vorbereiten'));
  pick173(panel,'Zurück zu Licht & Schalter').onclick();
  assert.equal(doc.focus,wires());
  assert.deepEqual(calls,[]);
});

test('Kamerakarte und Standbild-Zoom verwenden genau die gewählte Quelle ohne Folgeabruf',async()=>{
  const {cameraView}=await import(web+'ha-camera.mjs');
  const doc=documentForZone(),card=doc.host,create=doc.createElement;
  doc.createElement=tag=>{
    const el=create(tag);
    el.focus=options=>{doc.focus=el;doc.focusOptions=options;};
    if(tag==='dialog'){
      el.showModal=()=>{el.open=true;};
      el.close=()=>{el.open=false;};
    }
    if(tag==='img')el.decode=async()=>{};
    if(tag==='section'||tag==='figure')el.insertBefore=(child,before)=>{
      child.remove();child.parentElement=el;
      el.children.splice(el.children.indexOf(before),0,child);
    };
    return el;
  };
  const row={domain:'camera',member_id:'cam-A',entity_id:'camera.a',label:'Kamera'};
  card.getAttribute=name=>name==='data-member-id'?row.member_id:null;
  card.insertBefore=(child,before)=>{child.remove();child.parentElement=card;card.children.splice(card.children.indexOf(before),0,child);};
  card.querySelectorAll=()=>[card];
  const tools=doc.createElement('div');tools.className='ps-tools';card.append(tools);
  const zone={scope:{zone_id:'z',tag:'a'},input:{deviceContent:{entity_metadata:[row]}}};
  const calls=[];
  const dispose=cameraView(card,zone,{layout_ref:'ref'},()=>true,async(mode,fields)=>{
    calls.push([mode,fields.entity_id,fields.member_id]);
    return {status:'still',entity_id:row.entity_id,type:'image/png',received_ms:1700000000000,image:'AQI='};
  });
  const button=text=>walk(card).find(el=>el.tag==='button'&&el.textContent===text);
  const popup=()=>walk(card).find(el=>el.tag==='dialog'&&el.open);
  const enlarge=button('Standbild vergrößern');
  assert.ok(enlarge?.hidden);
  enlarge.onclick();
  assert.equal(popup(),undefined);
  assert.deepEqual(calls,[]);
  await button('Standbild laden').onclick();
  const shot=card.querySelector('img');
  assert.ok(shot&&shot.src);
  assert.equal(enlarge.hidden,false);
  enlarge.onclick();
  const dialog=popup(),window=cls(dialog,'ps-camera-window');
  assert.ok(dialog&&window);
  assert.equal(window.querySelector('img'),shot);
  assert.equal(window.dataset.scale,'1');
  for(let i=0;i<5;i++)button('Vergrößern').onclick();
  assert.equal(window.dataset.scale,'4');
  assert.equal(button('Vergrößern').disabled,true);
  button('Verkleinern').onclick();
  assert.equal(window.dataset.scale,'3');
  dialog.oncancel({preventDefault(){}});
  assert.equal(popup(),undefined);
  assert.equal(doc.focus,enlarge);
  assert.deepEqual(doc.focusOptions,{preventScroll:true});
  assert.equal(card.querySelector('img'),shot);
  enlarge.onclick();
  assert.equal(cls(popup(),'ps-camera-window').dataset.scale,'1');
  button('Zurück zum Standbild').onclick();
  assert.equal(doc.focus,enlarge);
  enlarge.onclick();
  dispose();
  enlarge.onclick();
  assert.equal(popup(),undefined);
  assert.equal(card.querySelector('img'),undefined);
  assert.deepEqual(calls,[['camera-still','camera.a','cam-A']]);
});

test('Gerätegruppe bietet den bewussten Einstieg zur eigenen Kamera und schaltet dabei nichts',async()=>{
  const shown=[];
  const cameraFor=row=>{
    assert.equal(row.entity_id,'camera.here');
    return {title:'Standbild & Livebild',invoke:b=>shown.push([row.member_id,b])};
  };
  const {host,calls,zone,retire}=await mount({module:'more',cameraFor,extra:[
    ['camera.here',['a'],'idle',{friendly_name:'Kamera'}],
    ['camera.remote',['b'],'idle',{friendly_name:'Kamera'}]]});
  const link=walk(host).find(e=>e.textContent==='Standbild & Livebild');
  assert.ok(link);
  assert.deepEqual(shown,[]);
  link.onclick();
  assert.deepEqual(shown,[[zone.input.deviceContent.entity_metadata.find(r=>r.entity_id==='camera.here').member_id,link]]);
  retire();link.onclick();
  assert.equal(shown.length,1);
  assert.deepEqual(calls,[]);
});

test('Player-Schnellaktion erfordert zur verfügbaren Funktion den aktuellen passenden Status',async()=>{
  const {quickIntent}=await import(web+'ha-zone-controls.mjs');
  const intent=(state,transport)=>quickIntent({row:{domain:'media_player'},value:{state},options:{transport}});
  assert.equal(intent('playing','media_pause').title,'Pause');
  assert.equal(intent('paused','media_play').title,'Fortsetzen');
  for(const [state,op] of [['paused','media_pause'],['playing','media_play'],['idle','media_play'],['off','media_pause'],['unknown','media_pause']])
    assert.equal(intent(state,op),null);
});

test('Long light modules mount closed groups only on demand and retain one card per member',async()=>{
  const extra=[
    ...Array.from({length:9},(_,i)=>['switch.additional_'+i,['a'],i===0?'unavailable':i%2?'off':'on',{friendly_name:'Licht'}]),
    ...Array.from({length:23},(_,i)=>['input_boolean.aux_'+i,['a'],'off',{friendly_name:'Freigabe'}])
  ];
  const shown=[];
  const {host,panel,calls,doc,toggle,list}=await mount({extra,showMember:(id,b)=>shown.push([id,b])});
  const groups=walk(panel).filter(n=>n.dataset.controlSet);
  assert.deepEqual(groups.map(g=>g.dataset.controlSet),['light','switch','input_boolean']);
  assert.deepEqual(groups.map(g=>g.open),[true,false,false]);
  assert.equal(names(panel).length,new Set(names(panel)).size);
  assert.ok(!names(panel).includes('light.remote'));
  assert.equal(names(groups[1]).length,0);
  assert.equal(names(groups[2]).length,0);
  assert.equal(cls(groups[1],'ps-set-count').textContent,'5 an · 4 aus · 1 offen');
  const lamp=cards(panel).find(c=>cls(c,'ps-z-name').title==='light.one');
  const slider=part(lamp,'brightness'),before=names(panel);
  assert.ok(slider);
  toggle.onclick();
  assert.equal(cards(list)[0],lamp);
  assert.equal(part(list,'brightness'),slider);
  assert.equal(new Set(names(host)).size,names(host).length);
  cls(panel,'ps-quick-here').onclick();
  assert.equal(doc.focus,cls(lamp,'ps-z-name'));
  assert.deepEqual(names(panel),before);
  groups[1].open=true;
  groups[1].ontoggle();
  assert.equal(names(groups[1]).length,10);
  assert.equal(names(groups[2]).length,0);
  const old=cards(groups[1]).find(c=>cls(c,'ps-z-name').title==='switch.additional_0');
  assert.equal(part(old,'switch'),undefined);
  groups[1].open=false;
  groups[1].ontoggle();
  groups[1].open=true;
  groups[1].ontoggle();
  assert.equal(names(groups[1]).length,10);
  assert.equal(cards(groups[1]).find(c=>cls(c,'ps-z-name').title==='switch.additional_0'),old);
  const jump=walk(host).find(n=>n.attrs['aria-label']==='Zur Gruppe Schalthelfer');
  jump.onclick();
  assert.equal(doc.focus,groups[2].querySelector('summary'));
  assert.equal(names(groups[2]).length,23);
  groups[2].ontoggle();
  assert.equal(names(groups[2]).length,23);
  assert.equal(names(panel).length,new Set(names(panel)).size);
  const target=cards(groups[1]).find(c=>cls(c,'ps-z-name').title==='switch.additional_8');
  const named=cls(target,'ps-z-name');
  named.onclick();
  assert.deepEqual(shown,[[target.dataset.directMember,named]]);
  assert.deepEqual(calls,[]);
  part(target,'switch').onclick();
  assert.deepEqual(calls,[['switch.additional_8','switch.turn_off',{}]]);
});
test('Closed group identity survives a remount but not a membership change, stale events do nothing',async()=>{
  const {controlSetKey,restoreControlSet}=await import(web+'ha-zone-controls.mjs');
  const extra=Array.from({length:10},(_,i)=>['input_boolean.room_'+i,['a'],'off']);
  const old=await mount({extra}),next=await mount({extra}),changed=await mount({extra:extra.slice(0,-1)});
  const group=f=>walk(f.panel).find(n=>n.dataset.controlSet==='input_boolean');
  const hidden=group(old),matching=group(next),mismatch=group(changed);
  assert.notEqual(controlSetKey(hidden),undefined);
  assert.equal(controlSetKey(hidden),controlSetKey(matching));
  assert.notEqual(controlSetKey(hidden),controlSetKey(mismatch));
  const saved=new Map([[controlSetKey(hidden),true]]);
  old.retire();
  hidden.open=true;hidden.ontoggle();
  assert.equal(cards(hidden).length,0);
  for(const box of [matching,mismatch])restoreControlSet(box,saved.get(controlSetKey(box)));
  assert.equal(cards(matching).length,10);
  assert.equal(matching.open,true);
  assert.equal(cards(mismatch).length,0);
  const before=cards(matching)[0];
  restoreControlSet(matching,false);
  restoreControlSet(matching,true);
  assert.equal(cards(matching)[0],before);
  assert.deepEqual([...old.calls,...next.calls,...changed.calls],[]);
});

test('Small light modules retain the direct layout and mixed helper panels stay in their own module',async()=>{
  const {moduleCollections}=await import(web+'ha-zone-controls.mjs');
  const rows=Array.from({length:9},(_,i)=>({row:{domain:'input_boolean',member_id:String(i)}}));
  assert.equal(moduleCollections({},'light',rows.slice(1)),null);
  assert.equal(moduleCollections({},'more',rows),null);
  const [section]=moduleCollections({},'switches',rows);
  assert.equal(section.title,'Schalthelfer');
  assert.deepEqual(section.rows,rows);
  assert.equal(section.rows[8],rows[8]);
});

test('Group meters follow one live local reading without opening the group or replacing the dimmer',async()=>{
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  const extra=Array.from({length:9},(_,i)=>['switch.bank_'+i,['a'],'off',{friendly_name:'Licht'}]);
  const {host,panel,doc,activity,zones,zone,calls}=await mount({extra});
  const group=walk(panel).find(n=>n.dataset.controlSet==='switch');
  const note=cls(group,'ps-set-count');
  assert.equal(note.textContent,'1 an · 9 aus');
  const row=zone.input.deviceContent.entity_metadata.find(r=>r.entity_id==='switch.bank_8');
  assert.equal(cards(group).length,0);
  const dimmer=part(panel,'brightness');
  const change=(state,n)=>activity.readings(acceptReadings(zones,[{
    member_id:row.member_id,entity_id:row.entity_id,device_id:null,state,attributes:{},
    last_updated:'2026-12-20T10:00:0'+n+'Z'
  }]));
  change('on',5);
  assert.equal(note.textContent,'2 an · 8 aus');
  assert.equal(cards(group).length,0);
  assert.equal(group.open,false);
  const jump=walk(host).find(n=>n.attrs['aria-label']==='Zur Gruppe Schalter');
  jump.onclick();
  assert.equal(doc.focus,group.querySelector('summary'));
  assert.equal(group.open,true);
  const origin=cards(group).find(c=>c.dataset.directMember===row.member_id);
  const switchButton=part(origin,'switch');
  assert.equal(switchButton.textContent,'Ausschalten');
  assert.equal(origin.dataset.power,'on');
  change('unavailable',6);
  assert.equal(note.textContent,'1 an · 8 aus · 1 offen');
  assert.equal(part(origin,'switch'),switchButton);
  assert.equal(switchButton.hidden,true);
  assert.ok(dimmer);
  assert.equal(part(panel,'brightness'),dimmer);
  assert.deepEqual(calls,[]);
});

test('Compact lighting preserves the linked rule, exact return target and separate live signal',async()=>{
  const id='automation.test_light',revision='1'.repeat(64);
  const extra=[...[1,2,3,4].map(k=>['input_boolean.aux_'+k,['a'],'on']),[id,['a'],'on']];
  const {doc,panel,activity,calls}=await mount({extra,snapshot:()=>({programs:{
    [id]:{revision,managed:false,partial:false,steps:[
      {kind:'trigger',label:'state',entity:'binary_sensor.a',references:['binary_sensor.a']},
      {kind:'action',label:'light.turn_on',entity:'light.one',references:['light.one']}
    ],edges:[[0,1]]}
  }})});
  const box=walk(panel).find(n=>n.className?.includes('ps-linked-rules'));
  assert.ok(box);
  const status=cls(box,'ps-set-count');
  assert.ok(status.hidden);
  assert.equal(walk(box).filter(n=>n.dataset.rule===id).length,1);
  activity(new Map(),new Map([[id,{revision,text:'Laufend'}]]));
  assert.equal(status.textContent,'Laufend laut HA · 1 Regel');
  assert.ok(!box.open);
  activity(new Map(),new Map([[id,{revision:'2'.repeat(64),text:'Laufend'}]]));
  assert.ok(status.hidden);
  const card=()=>cards(panel).find(c=>cls(c,'ps-z-name').title==='light.one');
  const wires=()=>pick173(card(),'Verbindungen · 1');
  assert.equal(cls(card(),'ps-entity-information').querySelector('summary').textContent,'Details · 1 Verbindung');
  wires().onclick();
  assert.equal(panel.dataset.active,'rules');
  pick173(panel,'Zurück zu Licht & Schalter').onclick();
  assert.equal(doc.focus,wires());
  assert.deepEqual(calls,[]);
});

test('Returning from a linked rule remounts the exact switch helper before restoring focus',async()=>{
  const id='automation.helper_path',revision='2'.repeat(64);
  const extra=[...[1,2,3,4].map(k=>['input_boolean.aux_'+k,['a'],'on',{friendly_name:'Freigabe'}]),[id,['a'],'on']];
  const {doc,panel,zone,calls}=await mount({extra,snapshot:()=>({programs:{
    [id]:{revision,managed:false,partial:false,steps:[
      {kind:'trigger',label:'state',entity:'input_boolean.aux_3',references:['input_boolean.aux_3']},
      {kind:'action',label:'input_boolean.turn_on',entity:'input_boolean.aux_4',references:['input_boolean.aux_4']}
    ],edges:[[0,1]]}
  }})});
  const row=zone.input.deviceContent.entity_metadata.find(r=>r.entity_id==='input_boolean.aux_4');
  const group=()=>walk(panel).find(n=>n.dataset.controlSet==='input_boolean');
  const target=()=>cards(group()).find(c=>c.dataset.directMember===row.member_id);
  const wires=()=>pick173(target(),'Verbindungen · 1');
  const first=group();
  assert.equal(first.open,false);
  assert.equal(cards(first).length,0);
  first.open=true;
  first.ontoggle();
  const original=wires();
  original.onclick();
  assert.equal(panel.dataset.active,'rules');
  assert.equal(original.isConnected,false);
  pick173(panel,'Zurück zu Licht & Schalter').onclick();
  assert.equal(panel.dataset.active,'light');
  assert.equal(cards(group()).length,4);
  assert.equal(doc.focus,wires());
  assert.equal(doc.focus.isConnected,true);
  assert.equal(walk(panel).filter(n=>n.dataset.controlSet==='switch').flatMap(cards).length,0);
  assert.deepEqual(calls,[]);
});

test('House scan in the zone head focuses one explicit review and distinguishes deadlines from other limits',async()=>{
  for(const [reason,time,extended,count] of [
    ['source_timeout',true,false,false],['source_timeout',false,false,false],
    ['source_format',false,false,false],['source_timeout',true,true,false],
    ['source_timeout',true,false,true]]){
    const issues=Array.from('abcdefg',id=>({entity_id:'automation.'+id,reason}));
    let reads=0;
    const {panel,host,doc,calls,retire}=await mount({reviewLabels:()=>reads++,snapshot:()=>({
      hints_incomplete:true,hint_limits:{count,time,...(extended?{extended:true}:{}),read:true,config_reads:201,source_reads:count?55:8},
      hint_diagnostics:{issues,skipped_time:time?1:0,skipped_budget:count?1:0}
    })});
    const jump=cls(host,'ps-tag-open');
    assert.equal(jump.textContent,'Labelprüfung im Haus offen');
    jump.onclick();
    assert.equal(panel.dataset.active,'rules');
    assert.equal(reads,0);
    assert.equal(walk(panel).some(n=>n.dataset.reviewTag),false);
    const allowed=!extended&&!count&&(time||reason==='source_timeout');
    const focus=doc.focus;
    if(allowed){
      assert.equal(focus.textContent,'Labelprüfung vertiefen');
      assert.equal(walk(host).filter(n=>n.textContent===focus.textContent).length,1);
      jump.onclick();
      assert.equal(doc.focus,focus);
      focus.onclick();focus.onclick();
      assert.equal(reads,1);
    }else{
      assert.equal(focus.dataset.labelReport,'');
      assert.ok(!walk(host).some(n=>n.textContent==='Labelprüfung vertiefen'));
    }
    assert.deepEqual(calls,[]);
    retire();jump.onclick();
    assert.equal(reads,Number(allowed));
  }
  const {host}=await mount();
  assert.equal(cls(host,'ps-tag-open'),undefined);
});

test('A label jump keeps the mounted settings and isolates local suggestions from house-wide gaps',async()=>{
  const {panel,host,doc,calls}=await mount({module:'manage',reviewLabels:()=>assert.fail('unexpected read'),
    snapshot:()=>({hints_incomplete:true,hint_limits:{count:false,time:true,read:false,config_reads:201,source_reads:2}})});
  const existing=walk(panel).find(n=>n.tag==='select');
  assert.ok(existing);
  cls(host,'ps-tag-open').onclick();
  assert.equal(panel.dataset.active,'manage');
  assert.equal(doc.focus.textContent,'Labelprüfung vertiefen');
  assert.ok(existing.isConnected);
  assert.deepEqual(calls,[]);
});

test('Restoring existing modules reads no service and falls back when the last switch helper is removed',async()=>{
  const {rememberPane,takePane}=await import(web+'ha-presentation.mjs');
  const memory=new Map(),doc={defaultView:{sessionStorage:{
    setItem:(k,v)=>memory.set(k,v),getItem:k=>memory.get(k),removeItem:k=>memory.delete(k)}}};
  const zone_id='local',view={events:{connected:true},view_keys:{local:'d'.repeat(64)},zones:[{scope:{zone_id}}]};
  let reads=0;
  const request=async()=>{reads++;};
  const extra=[['input_boolean.automatic',['a'],'off']];
  const first=await mount({request,extra});
  const options=walk(first.host).map(e=>e.dataset.module).filter(Boolean);
  for(const module of new Set([...options,'learn','dashboards'])){
    const section=['rules','mood','learn','communication','dashboards'].includes(module)?module:'detail';
    rememberPane(doc,view,zone_id,{module,section},100);
    const saved=takePane(doc,view,200);
    assert.deepEqual(saved,{zone_id,module,section});
    assert.equal(takePane(doc,view,201),null);
    const {panel,calls}=await mount({extra,request,preferences:{...saved,defaults:new Map()}});
    assert.equal(panel.dataset.active,module);
    assert.deepEqual(calls,[]);
  }
  assert.equal(reads,0);
  rememberPane(doc,view,zone_id,{section:'communication',module:'homekit'},100);
  assert.equal(memory.size,0);
  const {zone,preferences}=first;
  const key=JSON.stringify([zone.scope.zone_id,zone.scope.anchor,zone.scope.tag]);
  preferences.defaults.set(key,'switches');
  preferences.module='switches';
  const fresh=await mount({preferences,request});
  assert.equal(fresh.panel.dataset.active,'light');
  assert.equal(walk(fresh.host).find(e=>e.dataset.module==='light').attrs['aria-pressed'],'true');
  assert.equal(reads,0);
});

test('Live fan readings reach the climate control, inventory and Brain without starting a rule',async()=>{
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {brainRuleNetwork}=await import(web+'brain-scene-renderer.mjs');
  const {panel,zones,zone,activity,calls}=await mount({module:'climate',
    extra:[['fan.studio',['a','b'],'off',{}]]});
  const card=cards(panel).find(c=>cls(c,'ps-z-name').title==='fan.studio');
  const id=card.dataset.directMember,button=part(card,'switch');
  const row=zone.liveReports.get(id).row;
  const report=(s,state,extra={})=>({entity_id:row.entity_id,member_id:id,state,device_id:null,
    last_updated:'2026-12-20T10:00:0'+s+'Z',attributes:{},...extra});
  const points=['rule',id].map((member_id,j)=>({descriptor:{member_id},position:[j,0,0]}));
  const check=(state,buttonName)=>{
    for(const z of zones){
      const {row,link,report}=z.liveReports.get(id);
      assert.equal(report.record.entity.state,state);
      assert.equal(link.stock_member.state,state);
      const rule={member:'rule',row:{snapshot_id:row.snapshot_id},refs:[row],samples:new Map([[row,link.stock_member]])};
      const n=brainRuleNetwork([rule],points,new Map());
      assert.equal(n.lit.length,state==='on'?1:0);
      assert.equal(n.running.length+n.starts.length+n.runLinks.length,0);
    }
    assert.equal(card.dataset.power,buttonName?state:'unknown');
    assert.equal(cls(card,'ps-z-value').textContent,state);
    assert.equal(part(card,'switch'),button);
    if(buttonName)assert.equal(button.textContent,buttonName);
    else{assert.ok(button.hidden);button.onclick();}
    assert.deepEqual(calls,[]);
  };
  check('off','Einschalten');
  activity.readings(acceptReadings(zones,[report(1,'on')]));
  for(const sample of [report(1,'off'),report(2,'off',{device_id:'other'}),
    report(2,'off',{attributes:{percentage:99}}),report(2,'playing')])
    assert.equal(acceptReadings(zones,[sample]).size,0);
  check('on','Ausschalten');
  activity.readings(acceptReadings(zones,[report(2,'unknown')]));
  check('unknown');
  activity.readings(acceptReadings(zones,[report(3,'unavailable')]));
  check('unavailable');
  activity.readings(acceptReadings(zones,[report(4,'off')]));
  check('off','Einschalten');
});

test('A restored fan or lamp has no action until a strictly newer ordinary HA reading',async()=>{
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  for(const [eid,module] of [['fan.test','climate'],['light.test','light']]){
    const {panel,zone,zones,activity,calls}=await mount({module,
      extra:[[eid,['a'],'on',{restored:true,brightness:255}]]});
    const card=cards(panel).find(c=>cls(c,'ps-z-name').title===eid);
    const id=card.dataset.directMember;
    const sample={entity_id:eid,member_id:id,state:'on',device_id:null,attributes:{},
      last_updated:'2026-12-20T10:00:00Z'};
    assert.equal(card.dataset.power,'unknown');
    assert.ok(!part(card,'switch'));
    assert.ok(!part(card,'brightness'));
    assert.equal(acceptReadings(zones,[sample]).size,0);
    activity.readings(acceptReadings(zones,[{...sample,last_updated:'2026-12-20T10:00:01Z'}]));
    assert.equal(card.dataset.power,'on');
    assert.equal(part(card,'switch').textContent,'Ausschalten');
    assert.deepEqual(calls,[]);
  }
});

test('Direkte Ankerprüfung nur auf Abruf und mit Restbudget, ohne Labeländerung',async()=>{
  const limits={count:false,time:false,read:false,config_reads:201,source_reads:9};
  for(const [flag,overrides,visible] of [[true,{},true],[false,{},false],[1,{},false],
      [true,{source_reads:55},false],[true,{extended:true},false],[true,{config_reads:0},false],
      [true,{config_reads:0,source_reads:0},true]]){
    let reads=0;
    const {panel,calls}=await mount({module:'rules',reviewLabels:()=>reads++,
      snapshot:()=>({anchor_review_available:flag,hint_limits:{...limits,...overrides},hints_incomplete:false})});
    const links=walk(panel).filter(n=>n.tag==='button'&&n.textContent==='Labelprüfung vertiefen');
    assert.equal(reads,0);
    assert.equal(links.length,Number(visible));
    if(visible){links[0].onclick();links[0].onclick();assert.equal(reads,1);}
    assert.deepEqual(calls,[]);
  }
});

async function metricHouse(zones){
  const {prepareStockZoneHostInput}=await import(web+'stock-zone-host-input.mjs');
  const {projectNativeZoneSnapshot}=await import(web+'native-zone-snapshot.mjs');
  const {projectHouseState}=await import(web+'house-state-overview.mjs');
  const projections=zones.map(({input})=>{
    const {preparation:p,module_ids,assignments,native_observations,areaMeasurements:a}=input.scopeAliasInput;
    const {definition,snapshot}=prepareStockZoneHostInput({scope:p.scope,stock_projection:p.stock_projection,
      member_aliases:p.member_aliases,module_ids,assignments,native_observations});
    return projectNativeZoneSnapshot({...definition,area_measurements:a.declaration},
      {...snapshot,area_measurement_reporter_metadata:a.reporter_metadata});
  });
  return projectHouseState({snapshot_id:zones[0].scope.snapshot_id,zones:projections});
}

async function metricChanges(page){
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  return (time,values)=>{
    const changes=acceptReadings(page.zones,Object.entries(values).map(([entity_id,state])=>{
      const {row,unit,metric}=page.zones.flatMap(z=>[...z.liveReports.values()]).find(b=>b.row.entity_id===entity_id);
      return {entity_id,member_id:row.member_id,device_id:null,state,last_updated:'2026-12-20T10:00:0'+time+'Z',
        attributes:{device_class:metric,unit_of_measurement:unit}};
    }));
    page.activity.readings(changes);
    return changes.size;
  };
}

test('Live room reports follow the native reference in each tile and preserve the current device details',async()=>{
  const temp={device_class:'temperature',unit_of_measurement:'°C'};
  const page=await mount({module:'climate',houseFor:metricHouse,extra:[
    ['sensor.room',['a'],'0',temp],['sensor.extra',['a'],'8',temp],
    ['sensor.us',['b'],'unavailable',{...temp,unit_of_measurement:'°F'}],
    ['sensor.rh',['a'],'40',{device_class:'humidity',unit_of_measurement:'%'}]
  ],snapshot:entities=>{
    for(const row of entities)row.area_id=row.labels.includes('b')?'second':'first';
    return {areas:[{area_id:'first',temperature_entity_id:'sensor.room',humidity_entity_id:'sensor.rh'},
      {area_id:'second',temperature_entity_id:'sensor.us'}]};
  }});
  const {panel,host,doc,calls}=page;
  const send=await metricChanges(page);
  const tiles=()=>walk(host).filter(e=>e.className==='ps-z-tile').map(tile=>tile.children.find(e=>e.tag==='small').textContent);
  const head=()=>walk(host).filter(e=>e.dataset.signal==='climate').map(e=>e.textContent);
  const target=()=>cards(panel).find(c=>cls(c,'ps-z-name').title==='sensor.room');
  const card=target(),details=cls(card,'ps-entity-information');
  details.open=true;doc.focus=details;host.scrollTop=107;
  assert.deepEqual(tiles(),['0 °C · 40 %','Temperatur offen']);
  assert.deepEqual(head(),['0 °C','40 %']);
  assert.equal(send(2,{'sensor.room':'21.5','sensor.extra':'99','sensor.us':'68','sensor.rh':'0'}),4);
  assert.deepEqual(tiles(),['21.5 °C · 0 %','68 °F']);
  assert.deepEqual(head(),['21.5 °C','0 %']);
  assert.equal(cls(card,'ps-z-value').textContent,'21.5');
  assert.equal(send(1,{'sensor.room':'9'}),0);
  assert.equal(send(3,{'sensor.room':'unavailable','sensor.rh':'unknown'}),2);
  assert.deepEqual(tiles(),['Temperatur offen · Feuchte offen','68 °F']);
  assert.deepEqual(head(),['Temperatur offen','Feuchte offen']);
  assert.equal(cls(card,'ps-z-value').textContent,'unavailable');
  assert.equal(send(2,{'sensor.room':'30'}),0);
  assert.equal(send(4,{'sensor.extra':'12'}),1);
  assert.deepEqual(head(),['Temperatur offen','Feuchte offen']);
  assert.equal(target(),card);
  assert.equal(details.open,true);
  assert.equal(doc.focus,details);
  assert.equal(host.scrollTop,107);
  assert.deepEqual(calls,[]);
});

test('Live lux stays local to a single sensor, including unknown, zero and shared reports',async()=>{
  const attrs={device_class:'illuminance',unit_of_measurement:'lx'};
  const page=await mount({module:'lux',extra:[
    ['sensor.shared',['a','b'],'unavailable',attrs],['sensor.second',['b'],'10',attrs]
  ]});
  const send=await metricChanges(page);
  const {host,panel,calls}=page;
  const tiles=()=>walk(host).filter(e=>e.className==='ps-z-tile').map(tile=>tile.children.find(e=>e.tag==='small').textContent);
  const field=walk(host).find(e=>e.dataset.signal==='lux'),card=cls(panel,'ps-z-value');
  assert.equal(field.textContent,'Helligkeit offen');
  assert.equal(send(1,{'sensor.shared':'0','sensor.second':'40'}),2);
  assert.deepEqual(tiles(),['0 lx','Lux prüfen']);
  assert.equal(field.textContent,'0 lx');
  assert.equal(card.textContent,'0');
  assert.equal(send(2,{'sensor.shared':'unknown'}),1);
  assert.deepEqual(tiles(),['Lux prüfen','Lux prüfen']);
  assert.equal(field.textContent,'Helligkeit offen');
  assert.equal(card.textContent,'unknown');
  assert.deepEqual(calls,[]);
});

test('Open rule references update only the observed lux, leaving the threshold helper untouched',async()=>{
  const page=await modulePath(),send=await metricChanges(page);
  const wires=cls(page.panel,'ps-z-wires');
  const wire=wires.children.find(e=>e.textContent.includes('sensor.workshop'));
  const helper=wires.children.find(e=>e.textContent.includes('input_number.limit'));
  const threshold=helper.textContent;
  assert.match(wire.textContent,/Gemeldet · 0/);
  assert.equal(send(1,{'sensor.workshop':'11'}),1);
  assert.match(wire.textContent,/Gemeldet · 11/);
  assert.equal(send(2,{'sensor.workshop':'unknown'}),1);
  assert.doesNotMatch(wire.textContent,/Gemeldet|11/);
  assert.equal(helper.textContent,threshold);
  assert.deepEqual(page.calls,[]);
});

test('Zone heading jumps to the existing light card without touching its control or late rule return',async()=>{
  const id='automation.last_light',revision='b'.repeat(64);
  const extra=Array.from({length:64},(_,i)=>['light.additional_'+i,['a'],'off',{friendly_name:'Leuchte'}]);
  extra.push([id,['a'],'on']);
  const {host,panel,calls,doc,list,toggle,retire}=await mount({extra,snapshot:()=>({programs:{
    [id]:{revision,managed:false,partial:false,steps:[
      {kind:'trigger',label:'state',entity:'binary_sensor.a',references:['binary_sensor.a']},
      {kind:'action',label:'light.turn_on',entity:'light.additional_63',references:['light.additional_63']}
    ],edges:[[0,1]]}
  }})});
  const jump=walk(host).find(n=>n.dataset.lightJump==='');
  assert.equal(jump?.tag,'button');
  assert.equal(jump.type,'button');
  assert.equal(jump.parentElement,walk(host).find(n=>n.id==='ps-zone-title').parentElement);
  assert.equal(jump.attrs['aria-controls'],panel.id);
  assert.match(jump.textContent,/Licht & Schalter/);
  const item=id=>cards(panel).find(c=>cls(c,'ps-z-name').title===id);
  const first=item('light.one'),control=part(first,'switch'),dimmer=part(first,'brightness');
  const group=walk(panel).find(n=>n.dataset.controlSet==='light');
  const far=()=>pick173(item('light.additional_63'),'Verbindungen · 1');
  const origin=far();
  assert.ok(origin);
  toggle.onclick();
  assert.ok(cards(list).includes(first));
  group.open=false;
  jump.onclick();
  assert.equal(group.open,true);
  assert.equal(doc.focus,cls(first,'ps-z-name'));
  assert.equal(part(first,'switch'),control);
  assert.equal(part(first,'brightness'),dimmer);
  assert.equal(far(),origin);
  assert.equal(new Set(names(host)).size,names(host).length);
  assert.equal(names(panel).filter(e=>e.startsWith('light.additional_')).length,64);
  origin.onclick();
  assert.equal(panel.dataset.active,'rules');
  pick173(panel,'Zurück zu Licht & Schalter').onclick();
  assert.equal(doc.focus,far());
  assert.notEqual(doc.focus,origin);
  walk(host).find(n=>n.dataset.module==='lux').onclick();
  jump.onclick();
  assert.equal(panel.dataset.active,'light');
  assert.equal(doc.focus,cls(item('light.one'),'ps-z-name'));
  walk(host).find(n=>n.dataset.module==='more').onclick();
  retire();jump.onclick();
  assert.equal(panel.dataset.active,'more');
  assert.deepEqual(calls,[]);
});

test('Zone heading tracks the local controllable reports, including a closed switch group',async()=>{
  const find=host=>walk(host).find(n=>n.dataset.lightJump==='');
  assert.equal(find((await mount({ready:false})).host),undefined);
  const none=await mount({base:false,snapshot:entities=>{
    for(const row of entities)if(row.entity_id.startsWith('light.')||row.entity_id.startsWith('switch.'))row.labels=['b'];
  }});
  assert.equal(find(none.host),undefined);
  const extra=Array.from({length:8},(_,i)=>['switch.spare_'+i,['a'],'unavailable']);
  const page=await mount({base:false,extra});
  const {host,panel,doc,calls}=page;
  const jump=find(host);
  const {acceptReadings}=await import(web+'ha-zone-data.mjs');
  const report=(time,entity_id,state)=>{
    const {member_id}=page.zone.input.deviceContent.entity_metadata.find(row=>row.entity_id===entity_id);
    const changes=acceptReadings(page.zones,[{member_id,entity_id,device_id:null,state,attributes:{},
      last_updated:'2026-12-20T10:00:0'+time+'Z'}]);
    assert.equal(changes.size,1);
    page.activity.readings(changes);
  };
  assert.equal(jump?.hidden,false);
  const switches=walk(panel).find(n=>n.dataset.controlSet==='switch');
  assert.equal(cards(switches).length,0);
  report(1,'switch.aux','unknown');
  assert.equal(jump.hidden,true);
  const before=doc.focus;
  jump.onclick();
  assert.equal(doc.focus,before);
  assert.equal(cards(switches).length,0);
  report(2,'switch.spare_7','off');
  assert.equal(jump.hidden,false);
  jump.onclick();
  assert.equal(switches.open,true);
  assert.equal(doc.focus.title,'switch.spare_7');
  report(3,'switch.spare_7','unavailable');
  assert.equal(jump.hidden,true);
  assert.deepEqual(calls,[]);
});

async function houseTileFixture({duplicate=false,unknown=false,incomplete=false,shared=false}={}){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts,houseLightChoices}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const states=[],entities=[],doc=documentForZone(),host=doc.host;
  const calls=[],navigation=[];
  const idOf=id=>'registry:'+entities.find(e=>e.entity_id===id).id;
  function add(entity_id,tags,state,attrs={},group=false){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,hidden_by:null,disabled_by:null,...(group?{value_origin:'group'}:{})});
    states.push({entity_id,state,last_updated:'2027-01-02T10:00:00Z',attributes:attrs});
  }
  add('binary_sensor.a',['habitus_zone','a'],'on',{device_class:'occupancy'});
  add('binary_sensor.b',['habitus_zone','b'],'off',{device_class:'occupancy'});
  const leaves=Array.from({length:7},(_,i)=>'light.a_'+i);
  leaves.forEach((eid,i)=>add(eid,shared&&i===0?['a','b']:['a'],'on'));
  add('light.one_b',['b'],'on');
  add('light.group_7',['a'],'on',{friendly_name:'Testgruppe'},true);
  add('light.group_5',['a'],'on',{friendly_name:'Testgruppe'},true);
  if(duplicate)add('light.twin_7',['a'],'off',{friendly_name:'Testgruppe'},true);
  add('light.group_b',['b'],'on',{friendly_name:'Testgruppe'},true);
  add('script.end_a',['a'],'off',{friendly_name:'Abschluss'});
  add('script.unbound',['a'],'off',{friendly_name:'Abschluss'});
  add('script.end_b',['b'],'off',{friendly_name:'Abschluss'});
  const zoneId=t=>'ha-zone-'+entities.find(e=>e.entity_id==='binary_sensor.'+t).id;
  const set=(tag,groups,members)=>({zone_id:zoneId(tag),label_id:tag,total:members.length,groups:groups.map(idOf),members:members.map(idOf)});
  const light_sets=[
    ...unknown?[]:[set('a',['light.group_7',...duplicate?['light.twin_7']:[]],leaves)],
    set('a',['light.group_5'],leaves.slice(0,5)),set('b',['light.group_b'],shared?[leaves[0],'light.one_b']:['light.one_b'])
  ];
  const zone_ends=['a','b'].map(t=>({zone_id:zoneId(t),label_id:t,entity_id:'script.end_'+t,member_id:idOf('script.end_'+t)}));
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,light_sets,zone_ends,incomplete},'s1');
  const zone=zones[0],facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
  const preferences={section:'house',module:'light',defaults:new Map()};
  let active=true;
  const activity=showZoneControls({host,zones,zone,facts,selected:true,current:()=>active,labels:new Map(),
    brain:doc.createElement('div'),format:v=>v.state,preferences,ref:'fixture',
    goHouseMember:(z,row,role,b,preview)=>calls.push([z.scope.zone_id,row,role,b,preview]),
    goZone:id=>navigation.push(id),visit:el=>{doc.focus=el;return true;},actions:{
      openEntity:()=>assert.fail('only presentation owns preview binding'),openQuick:()=>assert.fail('native open is not an execution')}});
  const tile=t=>walk(host).find(n=>n.dataset.houseZone===zoneId(t));
  const original=(t,key)=>walk(tile(t)).find(n=>n.dataset.houseMember===idOf(key));
  const list=t=>walk(tile(t)).filter(n=>n.dataset.houseRole==='light');
  const preview=(t,key)=>walk(tile(t)).find(n=>n.dataset.housePreviewMember===idOf(key));
  return {zones,zone,facts,preview,choices:houseLightChoices(zone,facts.get(zone),zones),host,doc,calls,navigation,activity,
    tile,original,list,idOf,zoneId,preferences,retire:()=>{active=false;},
    change:(entity_id,state)=>activity.readings(acceptReadings(zones,[{entity_id,state,member_id:idOf(entity_id),device_id:null,
      attributes:{},last_updated:'2027-01-02T10:00:01Z'}]))};
}
test('Hauskachel vergleicht 7 statt 5 Leuchtziele, hält Auswahl und Abschluss getrennt',async()=>{
  const f=await houseTileFixture(),card=f.tile('a'),navigate=cls(card,'ps-z-tile'),fold=cls(card,'ps-z-house-light');
  assert.equal(card.tag,'article');assert.equal(navigate.tag,'button');
  assert.ok(!walk(navigate).some(n=>n!==navigate&&n.tag==='button'));
  assert.equal(fold.children[0].textContent,'Lichtgruppe ausschalten …');
  assert.deepEqual(f.choices.map(({total,full})=>[total,full]),[[7,true],[5,false]]);
  assert.equal(f.list('a').length,1);assert.equal(f.list('a')[0].dataset.houseMember,f.idOf('light.group_7'));
  assert.equal(f.original('a','light.group_5'),undefined);
  assert.ok(f.original('a','script.end_a'));assert.ok(!f.original('a','script.unbound'));
  assert.deepEqual(f.calls,[]);assert.equal(f.preferences.section,'house');
  f.original('a','light.group_7').onclick();
  f.original('b','script.end_b').onclick();
  assert.deepEqual(f.calls.map(([z,row,role])=>[z,row.entity_id,role]),
    [[f.zoneId('a'),'light.group_7','light'],[f.zoneId('b'),'script.end_b','end']]);
  assert.deepEqual(f.navigation,[]);assert.equal(f.preferences.section,'house');
  const same=f.original('a','light.group_7');
  f.change('light.group_7','unknown');
  assert.match(walk(card).map(n=>n.textContent).join(' '),/Aktuell · Zustand offen/);
  assert.equal(f.original('a','light.group_7'),same);assert.equal(f.calls.length,2);
  f.retire();f.original('b','script.end_b').onclick();assert.equal(f.calls.length,2);
});
test('Hauskachel hat keine stille Gesamtrolle bei gleichwertigen Gruppen, unvollständigen oder geteilten Angaben',async()=>{
  for(const options of [{duplicate:true},{unknown:true},{incomplete:true},{shared:true}]){
    const f=await houseTileFixture(options),text=walk(f.tile('a')).map(n=>n.textContent).join(' ');
    assert.deepEqual(f.calls,[]);
    if(options.duplicate){
      assert.deepEqual(new Set(f.list('a').map(n=>n.dataset.houseMember)),new Set([f.idOf('light.group_7'),f.idOf('light.twin_7')]));
      assert.match(text,/Keine bestätigte Gesamtrolle/);
      assert.match(text,/light\.group_7/);assert.match(text,/light\.twin_7/);
    }else if(options.shared){
      assert.match(text,/andere Zonen betroffen möglich/);
    }else{
      assert.match(text,/Keine vollständige Gesamtlichtgruppe belegt/);
      assert.equal(cls(f.tile('a'),'ps-z-house-light').children[0].textContent,'Lichter prüfen …');
    }
    assert.ok(f.list('a').every(n=>n.textContent==='Gruppe in HA öffnen'));
  }
});

test('Hausvorschau verlangt bewusstes Ziel, bekannte Gruppe ein oder gebundenes Skript aus',async()=>{
  const f=await houseTileFixture();
  const a=f.preview('a','light.group_7'),script=f.preview('b','script.end_b');
  assert.ok(a&&!a.disabled);assert.ok(script&&!script.disabled);
  assert.ok(!f.preview('a','light.group_5'));assert.ok(!f.preview('a','script.unbound'));
  assert.deepEqual(f.calls,[]);
  a.onclick();script.onclick();
  assert.deepEqual(f.calls.map(([z,row,role,,preview])=>[z,row.entity_id,role,preview]),
    [[f.zoneId('a'),'light.group_7','light',true],[f.zoneId('b'),'script.end_b','end',true]]);
  f.change('light.group_7','off');f.change('script.end_b','on');
  assert.ok(a.disabled);assert.ok(script.disabled);
  a.onclick();script.onclick();assert.equal(f.calls.length,2);
  assert.equal(f.preview('a','light.group_7'),a);
  const uncertain=await houseTileFixture({unknown:true});
  assert.equal(uncertain.preview('a','light.group_7'),undefined);
  assert.ok(uncertain.original('a','light.group_7'));
});

// A and B are separate lights, while the two HA groups can legitimately
// disagree (any/all semantics). Group observations never prove leaf state.
async function houseCountFixture({bState='off',groupOnly=false,noLeaves=false,unresolved=false,shared=false,incomplete=false,empty=false}={}){
  const {prepareHaZones,acceptReadings}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts,houseSummary}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const entities=[],states=[],doc=documentForZone(),host=doc.host;
  function add(entity_id,tags,state,attributes={},isGroup=false){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,hidden_by:null,disabled_by:null,
      ...(entity_id.startsWith('light.')?{light_kind:isGroup?'group':'leaf'}:{}) ,...(isGroup?{value_origin:'group'}:{})});
    states.push({entity_id,state,last_updated:'2027-01-02T10:00:00Z',attributes});
  }
  add('binary_sensor.a',['habitus_zone','a'],'on',{device_class:'occupancy'});
  add('binary_sensor.b',['habitus_zone','b'],'off',{device_class:'occupancy'});
  if(!empty){
    // The groups' labels are identical to the lights', or their leaves
    // only belong to the other zone and cannot establish local coverage.
    const tags=shared?['a','b']:['a'];
    const leafTags=groupOnly?['b']:tags;
    if(!noLeaves){add('light.a',leafTags,'on');add('light.b',leafTags,bState);}
    add('light.any',tags,'on',{friendly_name:'Gruppe'},true);
    add('light.all',tags,'off',{friendly_name:'Gruppe'},true);
    add('switch.aux',['a'],'on');
  }
  const nativeId=id=>entities.find(e=>e.entity_id===id)?.id;
  const member=id=>'registry:'+nativeId(id);
  const zoneId=t=>'ha-zone-'+nativeId('binary_sensor.'+t);
  const light_sets=!empty&&!groupOnly&&!noLeaves&&!unresolved&&bState==='off'?(shared?['a','b']:['a']).map(t=>({
    zone_id:zoneId(t),label_id:t,groups:['light.any','light.all'].map(member),members:['light.a','light.b'].map(member),total:2
  })):[];
  const {zones}=prepareHaZones({labels,entities,areas:[],devices:[],states,light_sets,incomplete},'s1');
  const zone=zones[0],facts=new Map(zones.map(z=>[z,zoneFacts(z)]));
  const calls=[];
  const activity=showZoneControls({host,zones,zone,facts,selected:true,current:()=>true,labels:new Map(),
    brain:doc.createElement('div'),format:v=>v.state,preferences:{section:'house',module:'light',defaults:new Map()},
    ref:'fixture',goHouseMember:(...args)=>calls.push(args),visit:()=>true,actions:{
      openEntity:()=>assert.fail('no action from summary'),openQuick:()=>assert.fail('no action from summary')}});
  let stamp=0;
  return {host,zones,facts,calls,summary:()=>houseSummary(zones,facts),
    tile:t=>walk(host).find(n=>n.dataset.houseZone===zoneId(t)),
    total:()=>cls(host,'ps-z-house').children[1].textContent,
    uncertainty:()=>cls(host,'ps-z-house').children[2].textContent,
    count:t=>cls(walk(host).find(n=>n.dataset.houseZone===zoneId(t)),'ps-z-light-count').textContent,
    update:(entity_id,state)=>activity.readings(acceptReadings(zones,[{entity_id,state,member_id:member(entity_id),device_id:null,
      attributes:{},last_updated:'2027-01-02T10:00:'+String(++stamp).padStart(2,'0')+'Z'}]))};
}

test('Haus und Zone zählen nur eindeutige Einzellichter; Any/All-Gruppen bleiben separat, auch bei Live-Wechsel',async()=>{
  const f=await houseCountFixture();
  assert.equal(f.summary().lights,1);
  assert.equal(f.summary().missing,0);
  assert.equal(f.summary().groups,2);
  assert.match(f.total(),/1 Einzellicht an/);
  assert.match(f.count('a'),/Einzellichter · 1 an · 1 aus.*2 Gruppen separat/);
  const buttons=walk(f.tile('a')).filter(n=>n.dataset.houseRole||n.dataset.housePreviewRole);
  assert.ok(buttons.length);
  f.update('light.all','on');f.update('light.any','off');
  assert.equal(f.summary().lights,1);
  assert.match(f.count('a'),/Einzellichter · 1 an · 1 aus/);
  f.update('light.b','unavailable');
  assert.equal(f.summary().lights,1);assert.equal(f.summary().missing,1);
  assert.match(f.count('a'),/Einzellichter · 1 an · 1 offen/);
  assert.match(f.uncertainty(),/Einzellichtzustand offen bei 1/);
  f.update('light.a','off');f.update('light.b','on');
  assert.equal(f.summary().lights,1);assert.equal(f.summary().missing,0);
  assert.match(f.count('a'),/Einzellichter · 1 an · 1 aus/);
  f.update('light.any','unknown');
  assert.match(f.count('a'),/Gruppenstatus offen bei 1/);
  assert.deepEqual(walk(f.tile('a')).filter(n=>n.dataset.houseRole||n.dataset.housePreviewRole),buttons);
  assert.deepEqual(f.calls,[]);
});

test('Gruppen allein belegen keine Einzellichter, fehlende Gruppenziele und unvollständiges Inventar bleiben offen',async()=>{
  const only=await houseCountFixture({groupOnly:true});
  assert.equal(only.summary().lights,1);
  assert.match(only.count('a'),/Keine Einzellichtmeldung.*2 Gruppen separat.*Gruppenziele beim Abruf offen bei 2/);
  assert.match(only.count('b'),/Einzellichter · 1 an · 1 aus/);
  assert.match(only.uncertainty(),/Gruppenziele beim Abruf offen bei 2/);
  const none=await houseCountFixture({noLeaves:true});
  assert.match(none.total(),/Keine Einzellichtmeldung.*2 Gruppen separat/);
  assert.match(none.count('a'),/Keine Einzellichtmeldung.*Gruppenziele beim Abruf offen bei 2/);
  assert.equal(none.summary().lights,0);assert.equal(none.summary().missing,0);
  const missing=await houseCountFixture({bState:'unavailable'});
  assert.equal(missing.summary().lights,1);assert.equal(missing.summary().missing,1);
  assert.match(missing.count('a'),/1 an · 1 offen.*Gruppenziele beim Abruf offen bei 2/);
  const unresolved=await houseCountFixture({unresolved:true});
  assert.match(unresolved.count('a'),/1 an · 1 aus.*Gruppenziele beim Abruf offen bei 2/);
  const empty=await houseCountFixture({empty:true,incomplete:true});
  assert.match(empty.total(),/Keine Einzellichtmeldung/);
  assert.match(empty.count('a'),/Keine Einzellichtmeldung.*Lichtdaten unvollständig/);
  assert.match(empty.uncertainty(),/Lichtdaten unvollständig/);
  for(const f of [only,none,missing,unresolved,empty])assert.deepEqual(f.calls,[]);
});

test('Geteilte Licht-ID und geteilte Gruppe im Haus nur einmal, live in beiden Zonen',async()=>{
  const f=await houseCountFixture({shared:true});
  assert.equal(f.summary().lights,1);assert.equal(f.summary().groups,2);
  for(const t of ['a','b'])assert.match(f.count(t),/Einzellichter · 1 an · 1 aus.*2 Gruppen separat/);
  f.update('light.a','off');
  assert.equal(f.summary().lights,0);assert.equal(f.summary().missing,0);
  for(const t of ['a','b'])assert.match(f.count(t),/Einzellichter · 0 an · 2 aus/);
  f.update('light.b','on');
  assert.equal(f.summary().lights,1);
  for(const t of ['a','b'])assert.match(f.count(t),/Einzellichter · 1 an · 1 aus/);
  assert.deepEqual(f.calls,[]);
});

test('Existing unlabelled blueprints open the same exact label review from zone module and Brain',async()=>{
  const {panel,zone,doc,calls,activity,retire}=await mount({module:'light',
    extra:[['binary_sensor.motion',['a'],'off',{device_class:'motion'}]],
    snapshot:entities=>{
      const ref=eid=>({entity_id:eid,member_id:'registry:'+entities.find(r=>r.entity_id===eid).id});
      const hint={zone_id:'ha-zone-'+entities[0].id,label_id:'a',state:'on',
        revision:'a'.repeat(64),motion:[ref('binary_sensor.motion')],lights:[ref('light.one')]};
      return {automation_hints:['one','two'].map((suffix,i)=>({...hint,entity_id:'automation.'+suffix,
        member_id:'registry:'+String(8+i).repeat(32)}))};
    }});
  assert.equal(zone.hints.length,2);
  assert.ok(zone.programs.every(rule=>!zone.hints.some(h=>h.entity_id===rule.row.entity_id)));
  const target=zone.hints[1],other=zone.hints[0];
  const button=walk(panel).find(n=>n.dataset.existingRuleHint===target.entity_id);
  assert.ok(button);
  button.onclick();
  assert.equal(panel.dataset.active,'rules');
  const review=doc.focus;
  assert.ok(walk(review).some(n=>n.textContent.includes(target.entity_id)));
  assert.ok(!walk(review).some(n=>n.textContent.includes(other.entity_id)));
  assert.ok(walk(review).some(n=>n.tag==='a'&&n.attrs.href?.includes(encodeURIComponent(target.entity_id))));
  const back=walk(review).find(n=>n.dataset.ruleHintReturn!==undefined);
  assert.ok(back);
  const updates=[],stop=activity.watchRuleHints(()=>updates.push(activity.ruleHintLabel(target)));
  const toggle=walk(review).find(n=>n.dataset.keepHint===target.entity_id);
  assert.ok(toggle);toggle.onclick();
  assert.deepEqual(updates,[target.entity_id+' · Bewusst belassen · Erneut prüfen']);
  assert.match(activity.ruleHintLabel(other),/Zonenlabel prüfen/);
  assert.equal(activity.ruleHintLabel({...target}),null);
  stop();back.onclick();
  assert.equal(panel.dataset.active,'light');
  const origin=walk(panel).find(n=>n.dataset.existingRuleHint===target.entity_id);
  assert.equal(doc.focus,origin);
  assert.equal(origin.textContent,updates[0]);
  assert.equal(activity.openExistingRuleHint({...target},origin),false,'fresh identity is not a copied hint');
  assert.equal(activity.openExistingRuleHint(target,origin),true,'Brain uses same qualified object');
  walk(doc.focus).find(n=>n.dataset.keepHint===target.entity_id).onclick();
  assert.equal(updates.length,1,'detached listener does not receive further reports');
  assert.match(activity.ruleHintLabel(target),/Zonenlabel prüfen/);
  assert.ok(walk(doc.focus).some(n=>n.textContent.includes(target.entity_id)));
  assert.deepEqual(calls,[]);
  retire();
  assert.equal(activity.openExistingRuleHint(target,origin),false,'retired snapshot cannot navigate');
});
