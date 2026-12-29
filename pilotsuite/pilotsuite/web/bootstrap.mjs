import {startHaPresentation} from './ha-presentation.mjs';

const get=id=>document.getElementById(id);
const status=get('pilotsuite-start-status');
try{
  startHaPresentation({root:get('pilotsuite-root'),status,picker:get('picker'),
    connect:get('connect'),disconnect:get('disconnect'),refresh:get('refresh'),
    editor:{box:get('brain-options'),fields:get('brain-fields'),suggest:get('brain-suggest'),
      save:get('brain-save'),note:get('brain-note')},
    plan:globalThis.PilotSuiteNativeHabitusLayout.plan});
}catch{
  status.textContent='PilotSuite konnte nicht geladen werden. Keine Daten bereitgestellt.';
}
