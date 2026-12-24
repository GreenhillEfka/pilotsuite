const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const sources=[
 ['Native','../../custom_components/pilotsuite_single_action/zone.js'],
 ['App','../pilotsuite/web/app-panel/zone-v27.js']
];
const expected={
 unresolved_rule_scope:'Regelumfang oder Lernfreigabe nicht bestätigt.',
 not_candidate:'Keine zusätzliche Leuchte zur geprüften Regel.',
 incomplete_holdout:'Aktueller vollständiger Prüffall fehlt.',
 incomplete_day_evidence:'Nicht alle Beobachtungen sind einem UTC-Tag zugeordnet.',
 insufficient_prior_hit_days:'Weniger als zwei getrennte frühere UTC-Tage mit Einschaltung.',
 negative_holdout:'Letzter vollständiger Prüffall ohne bestätigte Einschaltung.',
 insufficient_manual_share:'Anteil bestätigter manueller Einschaltungen unter 75 %.',
 verification_pending:'Unabhängige Mehrtagesprüfung steht noch aus.'
};
for(const [surface,file] of sources){
 const source=fs.readFileSync(path.join(__dirname,file),'utf8'),context={HTMLElement:class{},customElements:{get(){},define(){}}};
 vm.runInNewContext(source+'\nthis.reasonUnderTest=nativeHabitusReadinessReason;',context);
 const render=context.reasonUnderTest;
 test(surface+' readiness explanation closed enum and neutral unknown',()=>{
  for(const [code,label] of Object.entries(expected))assert.equal(render('observed_only',code),'Grund ohne Lernhinweis: '+label);
  for(const value of [undefined,null,0,true,'constructor','__proto__','<script>untrusted</script>',{kind:'verification_pending'},
       {toString(){throw Error('must not coerce untrusted value');}}])
   assert.equal(render('observed_only',value),'Grund ohne Lernhinweis: Nicht verfügbar.');
  assert.equal(render('awaiting_complete_holdout','incomplete_holdout'),'Grund ohne Lernhinweis: '+expected.incomplete_holdout);
  for(const value of [...Object.keys(expected),undefined,'<script>untrusted</script>'])assert.equal(render('evaluated',value),null);
 });
 test(surface+' reason renderer is confined to the existing review text',()=>{
  assert.equal((source.match(/nativeHabitusReadinessReason\(/g)||[]).length,2);
  assert.match(source,/const reason=nativeHabitusReadinessReason\(review.status,row.readiness_reason\);\s*if\(reason!==null\)\{const note=document.createElement\('p'\);note.textContent=reason;li.append\(note\);\}/);
 });
}
