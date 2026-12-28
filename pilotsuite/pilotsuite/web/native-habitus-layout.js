/* Presentation order only. The caller retains zone identity, data, DOM and authorization. */
(function(root) {
  'use strict';
  const orders = Object.freeze({
    overview: Object.freeze(['hero','atlas','notices','house-controls','energy','events','quality']),
    zone: Object.freeze(['hero','settings','subareas','exception','quick','media','activity','light',
      'presence','climate','special','measurements']),
    settings: Object.freeze(['hero','guide','light','presence','media','schedules','devices',
      'announcements','scenes','shutdown','safety','apple','measurements','rules','manuals']),
  });
  const foldedOverview = new Set(['house-controls','energy','events','quality']);
  const allowedKinds = new Set(['content','link','unavailable']);

  function plan(surface, declarations) {
    if (!Object.hasOwn(orders,surface) || !Array.isArray(declarations)) return [];
    const roles = new Map(), duplicates = new Set();
    for (const slot of declarations) {
      if (!slot || typeof slot.role !== 'string' || !orders[surface].includes(slot.role)) continue;
      if (roles.has(slot.role)) duplicates.add(slot.role);
      // Record all claims, including malformed ones, so ambiguity cannot choose an owner.
      roles.set(slot.role, slot.kind);
    }
    return orders[surface].filter(role => !duplicates.has(role) && allowedKinds.has(roles.get(role)))
      .map(id => ({id,kind:roles.get(id),collapsed:surface === 'overview' && foldedOverview.has(id)}));
  }

  const deviceActionOrder=Object.freeze(['light','media_player','climate','switch','fan','vacuum']);
  const deviceActionRank=entity=>{const i=deviceActionOrder.indexOf(entity.split('.')[0]);return i<0?deviceActionOrder.length:i;};

  // Order existing display entries, never split or invent a device group.
  // Each dense row is one already admitted group or one singleton. Return
  // only its index; equal ranks retain the caller's original order.
  function deviceEntryOrder(entries) {
    try {
      if(!Array.isArray(entries)||entries.length>2048||Reflect.ownKeys(entries).length!==entries.length+1)return null;
      const own=(row,key)=>{const d=Object.getOwnPropertyDescriptor(row,String(key));return d?.enumerable&&Object.hasOwn(d,'value')?d.value:undefined;};
      const found=new Set(),ranked=[];
      for(let i=0;i<entries.length;i++){
        const members=own(entries,i);
        if(!Array.isArray(members)||!members.length||members.length>128||Reflect.ownKeys(members).length!==members.length+1)return null;
        let rank=deviceActionOrder.length;
        for(let j=0;j<members.length;j++){
          const entity=own(members,j);
          if(typeof entity!=='string'||!/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(entity)||found.has(entity)||found.size>=2048)return null;
          found.add(entity);rank=Math.min(rank,deviceActionRank(entity));
        }
        ranked.push({index:i,rank});
      }
      return Object.freeze(ranked.sort((a,b)=>a.rank-b.rank||a.index-b.index).map(row=>row.index));
    }catch{return null;}
  }

  // One admitted zone in member order. Each link is null or an owner-checked
  // scalar projection: entity, recorded device, current Device Registry id, name.
  function devicePlan(ids,links) {
    if (!Array.isArray(ids)||ids.length>2048||!Array.isArray(links)||links.length!==ids.length||
        new Set(ids).size!==ids.length) return null;
    const field=(o,k)=>{const d=o&&Object.getOwnPropertyDescriptor(o,k);return d?.enumerable?d.value:undefined;};
    const groups=new Map(), used=new Set(), devices=[];
    for (const [i,entity] of ids.entries()) {
      if (typeof entity!=='string'||!/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(entity)) return null;
      const row=field(links,i),id=field(row,'id');
      if (field(row,'entity')!==entity||typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)||field(row,'device')!==id) continue;
      const name=field(row,'name');
      if (typeof name!=='string'||!name.trim()||name.length>128||/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/.test(name)) continue;
      const group=groups.get(id)??{id,name:name.trim(),entities:[]};
      if (group.name!==name.trim()) group.name=null;
      group.entities.push(entity);groups.set(id,group);
    }
    for (const group of groups.values()) {
      if (!group.name||group.entities.length<2||group.entities.length>128) continue;
      group.entities.sort((a,b)=>deviceActionRank(a)-deviceActionRank(b));
      for (const id of group.entities) used.add(id);
      Object.freeze(group.entities);devices.push(Object.freeze(group));
    }
    if (devices.length>128) return null;
    return Object.freeze({devices:Object.freeze(devices),ungrouped:Object.freeze(ids.filter(id=>!used.has(id)))});
  }

  // Only the current zone's already admitted member snapshots. Never used for access.
  function memberLabels(members) {
    const labels=new Map(), reserved=new Set(), repeated=new Set();
    if (!Array.isArray(members) || members.length>2048) return labels;
    const own=(row,k)=>{
      const d=Object.getOwnPropertyDescriptor(row??{},k);
      return d?.enumerable && Object.hasOwn(d,'value') ? d.value : undefined;
    };
    const key=name=>name.normalize('NFC').replace(/\s+/gu,' ').trim();
    for (let i=0;i<members.length;i++) {
      const row=own(members,i), id=own(row,'id'), name=own(row,'name'), state=own(row,'state');
      if (typeof id!=='string' || !/^[a-z0-9_]{1,48}\.[a-z0-9_]{1,192}$/.test(id) ||
          typeof name!=='string' || !key(name) || typeof state!=='string' || !state.trim()) continue;
      labels.set(id,labels.has(id) && labels.get(id)!==name ? null : name);
    }
    for (const [id,name] of labels) {
      if (name===null) { labels.delete(id); continue; }
      const k=key(name);
      if (reserved.has(k)) repeated.add(k);
      reserved.add(k);
    }
    for (const [id,name] of labels) {
      if (name===id || !repeated.has(key(name))) continue;
      const base=name+' ('+id+')';
      let label=base;
      for (let n=2;reserved.has(key(label));n++) label=base+' #'+n;
      reserved.add(key(label));labels.set(id,label);
    }
    return labels;
  }
  const api = Object.freeze({plan,devicePlan,memberLabels,deviceEntryOrder});
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PilotSuiteNativeHabitusLayout = api;
})(globalThis);
