/**
 * Presentation-only placement preview for the existing selected zone pane.
 * The caller supplies the original, unchanged NativeHabitusLayout.plan API,
 * the actual already-composed AppReadView, and explicit slot declarations.
 * Nothing is mounted, split, re-rendered or assigned to a role by this adapter.
 */
const VERSION='pilotsuite.passive-selected-zone-layout/1';
const KEYS=['zone_id','revision','snapshot_id'];
const LIMIT='Nur ausdrücklich vorgelegte Einordnung der bestehenden ausgewählten Ansicht. Keine neue Ansicht, Anordnung von Zuständen, Verfügbarkeits- oder Ausführungsentscheidung.';
const own=(o,k)=>Object.hasOwn(o,k);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const arr=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>own(v,i));
const exact=(v,ks)=>plain(v)&&Reflect.ownKeys(v).length===ks.length&&ks.every(k=>own(v,k));
const scopeOk=v=>exact(v,KEYS)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id);
const sameScope=(a,b)=>KEYS.every(k=>a[k]===b[k]);
const fail=where=>{throw new TypeError(where);};
const detached=v=>v!==null&&typeof v==='object'&&v.parentNode===null;
const freeze=Object.freeze;

/**
 * planSelectedZoneLayout(appView,
 *   { surface:'zone'|'settings', scope:{zone_id,revision,snapshot_id},
 *     declarations:[{role,kind,scope,content}] },
 *   { plan: existing NativeHabitusLayout.plan }) -> detached placement preview.
 *
 * The unchanged planner alone determines recognized slots, duplicate-role
 * suppression, order, kind and collapsed flag. Only the resulting placements
 * are bound to explicit declarations; unknown or suppressed rows add nothing.
 * content kind needs an explicitly supplied detached object for this scope.
 * link/unavailable are purely declared kinds with null content; no target or
 * behavior is created. The complete existing selected zone element can appear
 * at most once and must never be split or assigned to a slot automatically.
 * Additional caller-supplied detached components stay opaque references.
 * Scope checks here describe presentation consistency, not origin/authority.
 */
export function planSelectedZoneLayout(appView,input,options){
  if(!exact(input,['surface','scope','declarations'])||
      !['zone','settings'].includes(input.surface)||!scopeOk(input.scope)||!arr(input.declarations))
    fail('Expected explicit selected zone presentation declarations.');
  if(!exact(options,['plan'])||typeof options.plan!=='function')
    fail('Expected existing NativeHabitusLayout.plan.');
  const {surface,scope,declarations}=input;
  if(!plain(appView)||appView.schema!=='pilotsuite.passive-app-view/2'||
      appView.snapshot_id!==scope.snapshot_id||!arr(appView.zoneViews))
    fail('Expected the composed current App V2 view.');
  const candidates=appView.zoneViews.filter(v=>v?.projection?.zone_id===scope.zone_id);
  if(candidates.length!==1||!sameScope(candidates[0].projection,scope)||
      !detached(candidates[0].element))
    fail('Expected one existing detached selected zone view.');
  const view=candidates[0];

  // Pass the exact declarations to the existing planner, including malformed
  // duplicate claims. Filtering claims before this would change its semantics.
  const planned=options.plan(surface,declarations);
  if(!arr(planned))fail('Unexpected existing layout plan.');
  const usedSlots=new Set(),usedContent=new Set(),placements=[];
  for(const slot of planned){
    if(!exact(slot,['id','kind','collapsed'])||!id(slot.id)||usedSlots.has(slot.id)||
        !['content','link','unavailable'].includes(slot.kind)||typeof slot.collapsed!=='boolean')
      fail('Unexpected existing layout slot.');
    const matches=declarations.filter(d=>d?.role===slot.id);
    const d=matches[0];
    if(matches.length!==1||!exact(d,['role','kind','scope','content'])||
        d.kind!==slot.kind||!scopeOk(d.scope)||!sameScope(d.scope,scope))
      fail('Planned slot lacks one matching explicit selected-zone declaration.');
    const content=d.content;
    if(slot.kind==='content'){
      if(!detached(content)||usedContent.has(content)||
          appView.zoneViews.some(other=>other!==view&&other?.element===content))
        fail('Missing, duplicate or foreign existing detached slot content.');
      usedContent.add(content);
    }else if(content!==null)fail('Non-content slot must not supply a content object.');
    usedSlots.add(slot.id);
    placements.push(freeze({id:slot.id,kind:slot.kind,collapsed:slot.collapsed,content}));
  }
  return freeze({schema:VERSION,surface,scope:freeze({...scope}),view,
    placements:freeze(placements),statement_limit:LIMIT});
}
