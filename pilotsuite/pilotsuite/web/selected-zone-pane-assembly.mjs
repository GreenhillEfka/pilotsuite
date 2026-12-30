/**
 * Assemble one selected zone's already composed detached presentation.
 * The existing NativeHabitusLayout plan owns the slot roster and ordering;
 * the caller owns the selected scope and any additional admitted sections.
 * The existing pane/controller retains replacement and navigation.
 */
import {planSelectedZoneLayout} from './selected-zone-layout-preview.mjs';

const fail=message=>{throw new TypeError(message);};
const detachedElement=(element,document)=>element!==null&&
  typeof element==='object'&&element.nodeType===1&&
  element.ownerDocument===document&&element.parentNode===null;

/**
 * assembleSelectedZonePane(document,appView,input,{plan})
 *
 * Returns one detached element and the exact existing placement preview.
 * Each explicitly declared content slot contributes its original element
 * once, in the existing plan order. Link/unavailable slots remain descriptors
 * only; this component renders no link, action, placeholder or availability
 * decision. The actual selected zone element must be explicitly present once.
 * Optional sections are caller-supplied same-document elements, not inferred
 * from role/device data. No product pane is looked up, replaced or focused.
 * A successful assembly consumes the already detached content elements; a
 * later assembly needs newly detached inputs. All normal consistency checks
 * precede DOM creation/attachment; DOM operation failures propagate, without
 * any promise of rollback by this component or a second lifecycle.
 */
export function assembleSelectedZonePane(document,appView,input,options){
  if(!document||typeof document.createElement!=='function')
    fail('Expected the existing injected document.');
  const preview=planSelectedZoneLayout(appView,input,options);
  const elements=preview.placements.filter(slot=>slot.kind==='content').map(slot=>slot.content);
  if(!detachedElement(preview.view.element,document)||
    elements.filter(element=>element===preview.view.element).length!==1)
    fail('Expected the original selected zone element in one explicit content slot.');
  if(new Set(elements).size!==elements.length||
    elements.some(element=>!detachedElement(element,document)))
    fail('Expected distinct same-document detached content elements.');

  // The actual module renderer already carries the declared presentation context.
  // Reject a detached root left over from a different zone/revision/snapshot.
  const selected=preview.view.element, scope=preview.scope;
  if(typeof selected.getAttribute!=='function'||
    selected.getAttribute('data-zone-id')!==scope.zone_id||
    selected.getAttribute('data-revision')!==String(scope.revision)||
    selected.getAttribute('data-revision-type')!==typeof scope.revision||
    selected.getAttribute('data-snapshot-id')!==scope.snapshot_id)
    fail('Selected rendered zone context does not match the declared scope.');

  // Content and scope are fully validated before creating the detached pane.
  const element=document.createElement('section');
  if(!detachedElement(element,document)||elements.includes(element)||
    typeof element.setAttribute!=='function'||typeof element.append!=='function'||
    !element.children||element.children.length!==0)
    fail('Expected one new empty detached pane element.');
  element.className='ps-selected-zone-pane';
  element.setAttribute('data-zone-id',preview.scope.zone_id);
  element.setAttribute('data-layout-surface',preview.surface);
  // One attachment call, no copy, split or re-render of supplied content.
  element.append(...elements);
  if(!detachedElement(element,document)||element.children.length!==elements.length||
    elements.some((child,index)=>element.children[index]!==child||child.parentNode!==element))
    fail('Detached pane assembly did not retain the exact planned content.');
  return Object.freeze({schema:'pilotsuite.passive-selected-zone-pane/1',preview,element});
}
