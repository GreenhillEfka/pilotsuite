const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

let Zone;
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../custom_components/pilotsuite_single_action/zone.js'),'utf8'),{
 HTMLElement:class{attachShadow(){this.shadowRoot={addEventListener(){}};}},
 customElements:{get(){},define(_,implementation){Zone=implementation;}},
});
const a='media_player.a',b='media_player.b',c='media_player.c';
const reported=(group,state='playing',extra={})=>({state,attributes:{group_members:group,...extra}});
const group=(states,id=a)=>new Zone().sonosGroupCount(states,id);

test('one coordinated group must be seen by both speakers and survives reversed inquiry',()=>{
 const pair={[a]:reported([a,b]),[b]:reported([a,b])};
 assert.equal(group(pair),2);
 assert.equal(group(pair,b),2);
 const members=new Zone().sonosGroupMembers(pair,b);
 assert.deepEqual(Array.from(members),[a,b]);
 members.reverse();
 assert.deepEqual(pair[b].attributes.group_members,[a,b]);
 assert.equal(group({...pair,[b]:reported([b,a])}),null);
 assert.equal(group({...pair,[c]:reported([c,a])}),null);
 assert.equal(group({[a]:reported([a])}),1);
 assert.equal(group({[a]:reported([])}),null);
});

test('missing, old, partial and malformed groups do not claim solo or grouped playback',()=>{
 for(const bstate of [undefined,reported([b]),reported([a,b],'unavailable'),
  reported([a,b],'playing',{restored:true}),reported([a,b],'playing',{assumed_state:true}),
  reported([a,b,b]),reported([a,b,'light.bad'])])assert.equal(group({
    [a]:reported([a,b]),[b]:bstate
  }),null);
 assert.equal(group({[a]:reported([a],'unavailable')}),null);
});

for(const file of ['../../custom_components/pilotsuite_single_action/zone.js','../pilotsuite/web/app-panel/zone-v27.js']){
 const src=fs.readFileSync(path.resolve(__dirname,file),'utf8');
 const start=src.indexOf('            const controlStatus='),end=src.indexOf('            if(note.textContent!==controlStatus)',start);
 const a=src.indexOf('            const warnings=media?['),b=src.indexOf('            text.textContent=[...(warnings.length?',a);
 assert(start>=0&&end>start&&a>=0&&b>a);
 const status=Function('media','state',src.slice(start,end)+'return controlStatus;');
 const warnings=Function('media','observed','intent',src.slice(a,b)+'return warnings;');
 const shared='Gemeinsamer SoundCloud-Schalter · kann Wiedergabe in anderen Zonen beeinflussen';
 const uncertain='Lautsprecherzuordnung oder Gruppe nicht bestätigt.';
 const groupWarning='Weitere Lautsprecher der gemeldeten Gruppe können betroffen sein.';
 test(file+' shared SoundCloud switch is not proof of a shared Sonos or safe neighboring playback',()=>{
  for(const player of [null,'media_player.known_sonos'])for(const [state,label] of [['on','Ein'],['off','Aus'],['unknown','nicht verfügbar'],[undefined,'nicht verfügbar']]){
   const media={shared:true,player};
   assert.equal(status(media,state),shared+' · Schalterstatus: '+label);
   assert.doesNotMatch(status(media,state),/Sonos|sicher|nicht betroffen/i);
   assert.equal(status({...media,shared:false},state),'SoundCloud-Schalter: '+label);
  }
 });
 test(file+' existing preview needs positive playback evidence for Sonos wording',()=>{
  for(const player of [null,'media_player.known_sonos'])for(const direction of ['turn_on','turn_off']){
   const media={shared:true,player},intent={intent:direction};
   const playing=direction==='turn_on'?'Sonos spielt bereits. SoundCloud kann die laufende Quelle wechseln.':'Sonos spielt bereits. Diese Aktion kann die Wiedergabe beenden.';
   // Only the existing current preview's positive playback observation
   // justifies the Sonos claim. The older card mapping alone does not.
   assert.deepEqual(warnings(media,{shared:true,playing:false,group_reported:null},intent),[shared+'.',uncertain]);
   assert.deepEqual(warnings(media,{shared:true,playing:true,group_reported:2},intent),[playing,shared+'.',groupWarning]);
   assert.deepEqual(warnings(media,{shared:true,playing:false,group_reported:1},intent),[shared+'.']);
   assert.deepEqual(warnings(media,{shared:false,playing:false,group_reported:null},intent),[uncertain]);
   assert.deepEqual(warnings(media,{shared:false,playing:true,group_reported:2},intent),[playing,groupWarning]);
   assert.deepEqual(warnings(media,null,intent),[uncertain]);
   assert.deepEqual(warnings(null,{shared:true,playing:true,group_reported:2},intent),[]);
  }
 });
}
