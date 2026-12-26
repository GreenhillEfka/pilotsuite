const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const root=path.resolve(__dirname,'../..'),raw=fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const start=raw.indexOf(' function borrowedPassiveOriginalRows('),end=raw.indexOf(' function borrowedOverviewOpticalReceipt(',start);assert(start>=0&&end>start);
const source=raw.slice(start,end);
const parse=new Function(source+';return borrowedPassiveOriginalRows')();
// Actual Home Assistant frontend 20261125.7 display decompressor shape:
// app.8c2f5d49c2fa0ca0.js maps hidden:a.hb for every row, even when Core omits hb.
const categories=[];
const stock=a=>({entity_id:a.ei,device_id:a.di,area_id:a.ai,next_name_part:a.np,labels:a.lb,translation_key:a.tk,platform:a.pl,entity_category:void 0!==a.ec?categories[a.ec]:void 0,has_entity_name:a.hn,name:a.en,icon:a.ic,hidden:a.hb,display_precision:a.dp});
const anchor='binary_sensor.office',visual='a'.repeat(32),label='office',rows=[['light.shared','shared_assignment','b'],['media_player.shared','shared_service','c'],['switch.shared','shared_assignment','d']];
function setup(){let owner=stock({ei:anchor,pl:'protocol_test',ai:'a',lb:['office','habitus_zone']}),registry={[anchor]:owner};
 const items=rows.map(([entity,relation,c])=>({entity,registry_id:c.repeat(32),name:entity,relation}));
 const labelRows=items.map(({entity,relation})=>({entity,label_ids:[label],relation}));
 for(const row of items)registry[row.entity]=stock({ei:row.entity,pl:'protocol_test',ai:'a',lb:[label,'other']});
 return {owner,registry,data:{visual_id:'registry:'+visual,original_inventory:{schema:'pilotsuite/workspace-originals/1',anchor,items,truncated:false},label_membership:{items:labelRows,truncated:false}}};
}
test('actual stock visible display rows with own undefined hidden are admitted passive only',()=>{const {owner,registry,data}=setup();assert(Object.hasOwn(owner,'hidden'));assert.equal(owner.hidden,undefined);const result=parse(data,anchor,new Set([anchor]),registry);assert.deepEqual([...result.keys()],rows.map(r=>r[0]));for(const [entity,entry] of result){assert(entry.current(registry[entity],owner));assert(!entry.current({...registry[entity]},owner));assert(!entry.current(registry[entity],{...owner}));}
 const admitted=parse(data,anchor,new Set([anchor,rows[0][0]]),registry);assert.deepEqual([...admitted.keys()],rows.slice(1).map(r=>r[0]));});
test('hidden true, hidden getters, inherited/nonenumerable flags are denied without reading getter',()=>{const id=rows[0][0];for(const change of [r=>r.hidden=true,r=>{delete r.hidden;Object.setPrototypeOf(r,{hidden:undefined});},r=>Object.defineProperty(r,'hidden',{enumerable:false,value:undefined}),r=>Object.defineProperty(r,'hidden',{enumerable:true,get(){throw Error('must not invoke');}}),r=>r.hidden_by='user',r=>r.disabled_by='user',r=>r.disabled=undefined]){const {registry,data}=setup();change(registry[id]);assert.equal(parse(data,anchor,new Set(),registry).has(id),false);}
 for(const flag of [true,'user',1]){const {registry,data,owner}=setup();owner.hidden=flag;assert.equal(parse(data,anchor,new Set(),registry).size,0);}
});
test('existing explicit false/null and absent hidden remain eligible, later hidden withdraws exact witness',()=>{const id=rows[0][0];for(const flag of [false,null,'absent']){const {registry,data,owner}=setup();for(const row of [registry[id],owner]){if(flag==='absent')delete row.hidden;else row.hidden=flag;}
 const result=parse(data,anchor,new Set(),registry),entry=result.get(id);assert(entry&&entry.current(registry[id],owner));registry[id].hidden=true;assert(!entry.current(registry[id],owner));}
});
