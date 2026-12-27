'use strict';
// Genuine loaded inert media originals, stock actual frontend/App host.
const assert=require('node:assert/strict');
module.exports=async({page,view,panel,packaged,width,actor,data,mediaFixture,brainWire,mediaEvidence,writes,context,mock})=>{
 const d=data.media_siblings,first=d.first.entity,second=d.second.entity,other=d.other.entity,foreign=d.foreign.entity;
 assert.equal(d.first.device_id,d.second.device_id);assert.notEqual(d.first.device_id,d.other.device_id);
 assert.notEqual(d.first.device_id,d.foreign.device_id);
 assert.equal(new Set([d.first,d.second,d.other,d.foreign].map(row=>row.friendly_name)).size,1);
 assert.equal(new Set([d.first,d.second,d.other,d.foreign].map(row=>row.registry_name)).size,1);
 const zoneButton=()=>view.getByRole('button',{name:/^native presence 5(?:\s|$)/}).first();
 await zoneButton().click();
 await panel.getByRole('heading',{name:'native presence 5',exact:true}).waitFor();
 const card=entity=>panel.locator('[data-ps-zone-media-card='+JSON.stringify(entity)+']');
 const a=card(first),b=card(second),c=card(other),group=panel.locator('.ps-media-siblings');
 await a.getByText('Wiedergabe · Fixture playback title',{exact:true}).waitFor();
 await a.getByRole('button',{name:'Pause',exact:true}).waitFor();
 await b.getByRole('slider',{name:'Lautstärke'}).waitFor();
 await c.getByText('Wiedergabe · Fixture other device title',{exact:true}).waitFor();
 await c.getByRole('button',{name:'Pause',exact:true}).waitFor();
 assert.equal(await card(foreign).count(),0);
 const proof=mediaEvidence.find(x=>x.success&&[first,second,other].every(id=>x.players?.includes(id)));
 assert(proof&&!proof.players.includes(foreign),'actual scoped backend response missing');
 const names=[first,second,other].map(id=>{const rows=proof.members.filter(row=>row.entity===id);assert.equal(rows.length,1);return rows[0].name;});
 assert.equal(new Set(names).size,1,'genuine same-name originals, including distinct physical device');
 assert([d.first.friendly_name,d.first.registry_name].includes(names[0]));
 const shared=proof.devices.filter(row=>row.id===d.first.device_id);
 assert.equal(shared.length,1);assert(shared[0].entities.includes(first)&&shared[0].entities.includes(second)&&!shared[0].entities.includes(other));
 assert(proof.capabilities[first].pause===true&&proof.capabilities[second].volume===true&&proof.capabilities[other].pause===true);
 assert.equal(proof.capabilities[first].volume,undefined);assert.equal(proof.capabilities[second].pause,undefined);
 const registry=await panel.evaluate((node,{actor,ids})=>{
  const h=node.ha;return {actor:h.user?.id,admin:h.user?.is_admin,connected:h.connection?.connected,hasMap:!!h.entities,
   rows:ids.map(id=>{const row=h.entities?.[id];return row?{entity_id:row.entity_id,device_id:row.device_id,area_id:row.area_id,
     platform:row.platform,labels:row.labels,hidden:row.hidden,hidden_by:row.hidden_by}:null;})};
 },{actor,ids:[first,second,other,foreign]});
 assert.equal(registry.actor,actor);assert.equal(registry.admin,true);assert.equal(registry.connected,true);
 console.log('Actual stock fixture display registry',JSON.stringify({surface:packaged?'App-host':'Native',width,...registry}));
 // No grouping from an absent registry map (actual App facade); the same
 // genuine current original statuses and independent controls remain.
 // Let normal selected-zone initial reads settle before observing the
 // purely presentational user gesture; no additional read is requested.
 async function settleExisting(){let n=brainWire.length,quiet=0;const deadline=Date.now()+5000;
  while(quiet<2&&Date.now()<deadline){await page.waitForTimeout(250);if(brainWire.length===n)quiet++;else{n=brainWire.length;quiet=0;}}
  assert(quiet>=2,'initial expected zone reads not settled');
 }
 await settleExisting();const before=JSON.stringify(brainWire);
 if(packaged){
   assert(mock.includes('supervisor/ingress/info'));assert.equal(registry.hasMap,false);
   assert.equal(await group.count(),0);assert(await a.getByRole('button',{name:'Pause'}).isEnabled());
   assert(await b.getByRole('slider').isEnabled());assert.equal(await b.getByRole('button',{name:'Pause'}).count(),0);
   assert.equal(JSON.stringify(brainWire),before);assert.deepEqual(writes,[]);assert.equal(context.pages().length,1);
   const audit=await mediaFixture('audit');assert.equal(audit.service_calls,0);assert.equal(audit.entity_calls,0);
   console.log(data.version,'App-host',width,'PASS actual facade absent map => ordinary original cards only, independently admitted controls/status, no extra query/action');
   return;
 }
 assert.equal(registry.hasMap,true);
 for(const [index,role] of ['first','second','other','foreign'].entries()){
   const row=registry.rows[index];assert(row&&row.entity_id===d[role].entity&&row.device_id===d[role].device_id);
 }
 await group.waitFor();assert.equal(await group.count(),1);
 assert.deepEqual(await group.locator('[data-media-sibling]').evaluateAll(nodes=>nodes.map(el=>el.dataset.mediaSibling)),[first,second].sort());
 assert.equal(await group.locator('[data-media-sibling]').count(),2);
 assert.deepEqual((await group.locator('code').allTextContents()).sort(),[first,second].sort());
 const firstRow=group.locator('[data-media-sibling='+JSON.stringify(first)+']'),secondRow=group.locator('[data-media-sibling='+JSON.stringify(second)+']');
 assert.equal(await firstRow.locator('strong').textContent(),names[0]);
 assert.equal(await secondRow.locator('strong').textContent(),names[0]);
 assert.equal(await firstRow.locator('[data-media-sibling-status]').textContent(),'Wiedergabe · Fixture playback title · Gemeldet: Wiedergabe/Pause');
 assert.equal(await secondRow.locator('[data-media-sibling-status]').textContent(),'Bereit · Gemeldet: Lautstärke-Wert');
 assert.equal(await group.locator('[data-media-sibling='+JSON.stringify(other)+'],[data-media-sibling='+JSON.stringify(foreign)+']').count(),0);
 assert.equal(await a.getByRole('slider').count(),0);assert.equal(await b.getByRole('button',{name:'Pause'}).count(),0);
 const focus=group.getByRole('button',{name:'Zur Originalkarte: '+second,exact:true});
 await focus.click();assert(await b.locator('.ps-media-detail h3').evaluate(el=>el.getRootNode().activeElement===el));
 await page.keyboard.press('Tab');
 assert(await b.getByRole('slider',{name:'Lautstärke'}).evaluate(el=>el.getRootNode().activeElement===el));
 assert.equal(JSON.stringify(brainWire),before);assert.deepEqual(writes,[]);
 console.log(data.version,'Native',width,'PASS genuine same-device loaded originals exact IDs/status and individual controls; same-name different device excluded; exact focus no extra query/action');
 const old=await focus.elementHandle();
 await a.getByRole('button',{name:'Pause'}).focus();
 // A genuine title update retires the old command witness. Only the focused
 // heading must survive. Never click a player control or refresh its grant.
 await firstRow.getByRole('button',{name:'Zur Originalkarte: '+first,exact:true}).click();
 const heading=a.locator('.ps-media-detail h3'),original=await heading.elementHandle();
 const stillFocused=()=>heading.evaluate((el,prior)=>el===prior&&el.isConnected&&el.getRootNode().activeElement===el,original);
 assert(await stillFocused());
 const changed=await mediaFixture('next_title');
 assert.equal(changed.service_calls,0);assert.equal(changed.entity_calls,0);
 await a.locator('.ps-media-detail').getByText('Wiedergabe · Fixture next title',{exact:true}).waitFor();
 assert(await stillFocused(),'title refresh replaced or blurred the selected player heading');
 await original.dispose();
 assert(await focus.evaluate((el,prior)=>el===prior&&el.isConnected,old));
 assert.equal(JSON.stringify(brainWire),before);assert.deepEqual(writes,[]);
 console.log(data.version,'Native',width,'PASS second player Tab to volume and first player heading retained through title update');
 const moved=await mediaFixture('move_area');assert.equal(moved.area_id,d.foreign_area_id);assert(!moved.admitted.includes(second));
 assert.equal(moved.service_calls,0);assert.equal(moved.entity_calls,0);
 await group.waitFor({state:'detached'});
 await old.evaluate(el=>el.click());
 assert.equal(await b.locator('.ps-media-detail h3').evaluate(el=>el.getRootNode().activeElement===el).catch(()=>false),false);
 assert.equal(JSON.stringify(brainWire),before,'observed area move should not issue a grouped-display query');
 assert.deepEqual(writes,[]);
 console.log('PASS actual HA entity registry area move withdraws grouped display and stale selection cannot focus, no new query/action');
 const restored=await mediaFixture('restore');assert.equal(restored.area_id,d.area_id);assert(restored.admitted.includes(second));
 assert.equal(await group.count(),0,'old group must not revive without deliberate current scope');
 assert.equal(restored.service_calls,0);assert.equal(restored.entity_calls,0);
};
