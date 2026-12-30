import {startActions} from './ha-actions.mjs';
import {startHaPresentation} from './ha-presentation.mjs';

const get=id=>document.getElementById(id);
const status=get('pilotsuite-start-status');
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
