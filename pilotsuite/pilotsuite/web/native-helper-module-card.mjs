/**
 * Optional ordinary adjunct of the existing detached RendererV4 module card.
 * The caller supplies its exact current Composer view and moduleView object,
 * plus the already projected NativeHelperMetadata companion. There is no
 * second renderer, root, route, state source, mounted DOM or control path.
 */
import {renderNativeHelperMetadata} from './native-helper-metadata-visual.mjs';

const KEYS=['zone_id','revision','snapshot_id','module_id'];
const ROLES=['presence','light','lux'];
const id=v=>typeof v==='string'&&v.length>0&&v.trim()===v;
const rev=v=>id(v)||(Number.isSafeInteger(v)&&v>=0);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,ks)=>plain(v)&&Reflect.ownKeys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const list=v=>Array.isArray(v)&&Array.from({length:v.length},(_,i)=>i).every(i=>Object.hasOwn(v,i));
const scopeOk=v=>exact(v,KEYS)&&id(v.zone_id)&&rev(v.revision)&&id(v.snapshot_id)&&id(v.module_id);
const sameScope=(a,b)=>scopeOk(a)&&scopeOk(b)&&KEYS.every(k=>a[k]===b[k]);
const matchesZone=(p,s)=>p&&KEYS.slice(0,3).every(k=>p[k]===s[k]);

function elementOf(node,document,parent,tag,cls){
  return node!==null&&typeof node==='object'&&node.nodeType===1&&node.ownerDocument===document&&
    node.parentNode===parent&&typeof node.tagName==='string'&&node.tagName.toLowerCase()===tag&&
    node.className===cls&&typeof node.getAttribute==='function';
}
function childrenOf(node,document){
  if(!node||node.children===null||node.children===undefined)return null;
  const rows=Array.from(node.children);
  return rows.every(n=>n&&n.nodeType===1&&n.ownerDocument===document&&n.parentNode===node)?rows:null;
}
const sole=(rows,predicate)=>{
  if(rows===null)return null;
  const matches=rows.filter(predicate);
  return matches.length===1?matches[0]:null;
};
function rootScope(root,s){
  return root.getAttribute('data-zone-id')===s.zone_id&&
    root.getAttribute('data-revision')===String(s.revision)&&
    root.getAttribute('data-revision-type')===typeof s.revision&&
    root.getAttribute('data-snapshot-id')===s.snapshot_id;
}
function directCard(document,root,scope,role){
  // Exact direct markers of current RendererV4. No text search or selector
  // lookup; duplicates, missing markers or a mounted/reused root are neutral.
  if(!elementOf(root,document,null,'section','ps-module-detail')||!rootScope(root,scope))return null;
  const listSection=sole(childrenOf(root,document),n=>n.className==='ps-module-detail__modules');
  if(!elementOf(listSection,document,root,'section','ps-module-detail__modules'))return null;
  const card=sole(childrenOf(listSection,document),n=>n.className==='ps-module-detail__module'&&
    n.getAttribute?.('data-module-id')===scope.module_id);
  if(!elementOf(card,document,listSection,'article','ps-module-detail__module')||typeof card.append!=='function')return null;
  const rows=childrenOf(card,document);
  if(rows===null||rows.some(n=>n.className==='ps-native-helper-meta'))return null;
  const paramSection=sole(rows,n=>n.className==='ps-module-detail__parameter-projection'&&
    n.getAttribute?.('data-parameter-role')===role);
  return elementOf(paramSection,document,card,'section','ps-module-detail__parameter-projection')?card:null;
}

/**
 * appendNativeHelperMetadataToModuleCard(document,composedView,moduleView,attachment)
 * -> existing adjunct element after one append to the still-detached original
 * module card, or null for missing/unqualified/currently already-present data.
 *
 * The exact caller-supplied moduleView must occur once by identity inside the
 * composedView and its Parameter projection once in the original companion
 * list. Scope type, original root and its one direct current module card and
 * matching Parameter subsection are checked before calling the visual.
 * Successful placement is one ordinary DOM append only. The existing caller
 * still owns integration into its pane; this function never mounts it, and
 * does not promise rollback if an abnormal injected DOM operation throws.
 */
export function appendNativeHelperMetadataToModuleCard(document,composedView,moduleView,attachment){
  if(!document||typeof document.createElement!=='function'||!plain(composedView)||
      !plain(moduleView)||!scopeOk(moduleView.scope)||!plain(attachment)||
      !sameScope(attachment.scope,moduleView.scope)||!ROLES.includes(attachment.module_role))
    return null;
  const scope=moduleView.scope,role=attachment.module_role,projection=composedView.projection;
  if(!matchesZone(projection,scope)||!list(projection.modules)||
      projection.modules.filter(m=>m?.module_id===scope.module_id).length!==1||
      !list(composedView.moduleViews)||composedView.moduleViews.filter(m=>m===moduleView).length!==1||
      composedView.moduleViews.filter(m=>m?.scope?.module_id===scope.module_id).length!==1||
      !exact(moduleView.parameterProjections,ROLES))return null;
  const parameterProjection=moduleView.parameterProjections[role];
  if(!plain(parameterProjection)||!sameScope(parameterProjection.scope,scope)||
      parameterProjection.module_role!==role||!list(composedView.parameterProjections)||
      composedView.parameterProjections.filter(p=>p===parameterProjection).length!==1)return null;
  const card=directCard(document,composedView.element,scope,role);
  if(card===null)return null;
  const adjunct=renderNativeHelperMetadata(document,attachment,scope,{zoneProjection:projection,parameterProjection});
  if(adjunct===null)return null;
  if(!elementOf(adjunct,document,null,'section','ps-native-helper-meta')||!rootScope(adjunct,scope)||
      adjunct.getAttribute('data-module-id')!==scope.module_id||
      adjunct.getAttribute('data-parameter-role')!==role)return null;
  // Append the existing independently reviewed visual's exact returned
  // element to one existing detached module card, without a new wrapper.
  card.append(adjunct);
  return adjunct;
}
