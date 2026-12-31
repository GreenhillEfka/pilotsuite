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
      querySelectorAll(s){assert.equal(s,'[data-direct-member]');return cards(this);}
    };
  }};
  doc.host=doc.createElement('section');
  return doc;
}

async function mount({module='light',preferences={section:'detail',module,defaults:new Map()},
  tag='a',total,endScript,showMember,reviewLabels,request,refresh,ready=true,extra=[],base=true,hints,helperHints,snapshot}={}){
  const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
  const {showZoneControls,zoneFacts}=await import(web+'ha-zone-controls.mjs');
  const labels=['habitus_zone','a','b'].map(label_id=>({label_id,name:label_id}));
  const states=[],entities=[],calls=[],doc=documentForZone(),host=doc.host;
  function add(entity_id,tags,state,attributes={}){
    const id=(entities.length+1).toString(16).padStart(32,'0');
    entities.push({entity_id,id,labels:tags,hidden_by:null,disabled_by:null});
    states.push({entity_id,state,attributes});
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
  showZoneControls({host,showMember,reviewLabels,zones,zone,ref:request?'scope-a':null,serviceRequest:request,refresh,preferences,selected:true,current:()=>active,labels:new Map(),facts,
    brain:doc.createElement('div'),format:v=>v.state,actions:ready?actions:null,
    visit:el=>{doc.focus=el;return true;}});
  return {host,doc,zone,calls,preferences,retire:()=>{active=false;},toggle:cls(host,'ps-quick-toggle'),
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
    const {panel,calls,zone}=await mount({module,extra,snapshot:entities=>{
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
