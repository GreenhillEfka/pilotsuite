import {startActions} from './ha-actions.mjs';
import {startHaPresentation} from './ha-presentation.mjs';

const get=id=>document.getElementById(id);
const status=get('pilotsuite-start-status');
const picker=get('picker');
const pickerLabel=picker.closest('label');
const showPicker=()=>{pickerLabel.hidden=picker.disabled||!picker.options.length;};
new MutationObserver(showPicker).observe(picker,{attributes:true,attributeFilter:['disabled'],childList:true});
showPicker();
get('refresh').disabled=false;
let actions,app;
try{actions=startActions(document,undefined,()=>app?.refresh());}catch{get('ha-info').textContent='Aktionsansicht nicht geladen.';}
try{
  app=startHaPresentation({actions,root:get('pilotsuite-root'),status,picker:get('picker'),
    refresh:get('refresh'),
    editor:{box:get('brain-options'),fields:get('brain-fields'),suggest:get('brain-suggest'),
      save:get('brain-save'),note:get('brain-note')},
    plan:globalThis.PilotSuiteNativeHabitusLayout.plan});
}catch{
  status.textContent='PilotSuite konnte nicht geladen werden. Keine Daten bereitgestellt.';
}
