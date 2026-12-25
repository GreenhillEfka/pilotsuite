'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),entity='media_player.fixture',other='media_player.other';
const valid=(id=entity,patch={})=>({entity_id:id,state:'playing',attributes:{...patch}});
const own=row=>({[entity]:row});
const report='Wiedergabe gemeldet';
const cases=[
 ['exact-plain',own(valid()),report],['exact-title',own(valid(entity,{media_title:' Titel '})),report+' · Titel'],
 ['movie',own(valid(entity,{media_content_type:'movie',media_title:'Film'})),report+' · Film'],
 ['unknown-type',own(valid(entity,{media_content_type:'unknown'})),report],['paused',own({...valid(),state:'paused'}),''],
 ['unknown',own({...valid(),state:'unknown'}),''],['unavailable',own({...valid(),state:'unavailable'}),''],['absent',{},''],
 ['foreign-identity',own(valid(other,{media_title:'Fremd'})),''],['missing-identity',own({state:'playing',attributes:{}}),''],
 ['inherited-key',Object.create(own(valid())),''],['inherited-id',own(Object.assign(Object.create({entity_id:entity}),{state:'playing',attributes:{}})),''],
 ['inherited-state',own(Object.assign(Object.create({state:'playing'}),{entity_id:entity,attributes:{}})),''],
 ['inherited-attributes',own(Object.assign(Object.create({attributes:{}}),{entity_id:entity,state:'playing'})),''],
 ['array-attributes',own({...valid(),attributes:[] }),''],['missing-attributes',own({entity_id:entity,state:'playing'}),''],
 ['null-attributes',own({...valid(),attributes:null}),''],['string-attributes',own({...valid(),attributes:'x'}),''],
 ['array-row',own(Object.assign([],valid())),''],['array-map',Object.assign([],own(valid())),''],
 ['null-row',own(null),''],['restored',own(valid(entity,{restored:true})),''],['assumed',own(valid(entity,{assumed_state:true})),''],
 ['malformed-restored-zero',own(valid(entity,{restored:0})),''],['malformed-assumed-null',own(valid(entity,{assumed_state:null})),''],
 ['inherited-flag',own({...valid(),attributes:Object.create({assumed_state:false})}),''],
 ['explicit-current',own(valid(entity,{restored:false,assumed_state:false})),report],
 ['inherited-title',own({...valid(),attributes:Object.create({media_title:'Fremd'})}),report],
 ['unadmitted-map-entry',{'media_player.unadmitted':valid('media_player.unadmitted')},''],
 ['two-exact',{[entity]:valid(entity,{media_title:'Eins'}),[other]:valid(other,{media_title:'Zwei'})},report+' · 2 Lautsprecher']
];
let failures=0;
for(const file of ['custom_components/pilotsuite_single_action/zone.js','pilotsuite/pilotsuite/web/app-panel/zone-v27.js']){
 const source=fs.readFileSync(path.join(root,file),'utf8'),first='        playback.syncState=states=>{',last='        card.append(playback);';
 const start=source.indexOf(first),end=source.indexOf(last,start);assert(start>=0&&end>start&&source.indexOf(first,start+1)===-1);
 const block=source.slice(start,end),playback={textContent:'',hidden:true},host={offline:false},players=[entity,other];
 vm.runInNewContext('(function(){'+block+'}).call(host)',{playback,host,players});
 const bad=[];for(const [name,states,text] of cases){playback.textContent='prior positive';playback.hidden=false;playback.syncState(states);if(playback.textContent!==text||playback.hidden!==!text)bad.push(name);}
 host.offline=true;playback.syncState(own(valid()));assert.equal(playback.hidden,true);assert.equal(playback.textContent,'');
 for(const [name,copy] of [['filter','Nur Zonen mit Wiedergabe'],['one','1 Zone meldet Wiedergabe'],['many',' Zonen melden Wiedergabe'],['result','mit gemeldeter Wiedergabe'],['combination','und gemeldeter Wiedergabe']])if(!source.includes(copy))bad.push('copy-'+name);
 console.log(file,JSON.stringify({cases:cases.length,failed:bad,offlineHidden:true}));failures+=bad.length;
}
assert.equal(failures,0,'only exact current positive roster playback may display a reported playback badge');
