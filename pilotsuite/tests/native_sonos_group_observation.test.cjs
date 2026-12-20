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
