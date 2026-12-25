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
 test(surface+' covered finite light explanation does not deny confirmed rule scope',()=>{
  const start=source.indexOf('const explanation={unresolved_scope:');
  const end=source.indexOf('li.append(quality);',start);
  assert(start>=0&&end>start);
  const render=vm.runInNewContext('(review,row)=>{const quality={},q=row.pattern_quality;'+source.slice(start,end)+';return quality.textContent;}');
  const covered={eligible_for_review:false,readiness_reason:'not_candidate',pattern_quality:{status:'unresolved_scope',score:null}};
  const notApplicable='Musterhäufigkeit: nicht bewertbar. Im bestätigten Regelumfang bereits berücksichtigt; keine zusätzliche Leuchte.';
  const unresolved='Musterhäufigkeit: nicht bewertbar. Regelumfang oder Einwilligung nicht bestätigt.';
  for(const status of ['observed_only','awaiting_complete_holdout'])assert.equal(render({status},covered),notApplicable);
  assert.equal(render({status:'unresolved_rule_scope'},covered),unresolved);
  assert.equal(render({status:'observed_only'},{...covered,readiness_reason:'unresolved_rule_scope'}),unresolved);
  assert.equal(render({status:'observed_only'},{...covered,eligible_for_review:true}),unresolved);
  assert.equal(render({status:'evaluated'},covered),unresolved);
  assert.equal(render({status:'observed_only'},{...covered,pattern_quality:{status:'unresolved_scope',score:4}}),unresolved);
  assert.equal(render({status:'observed_only'},{...covered,readiness_reason:'insufficient_prior_hit_days',eligible_for_review:true,pattern_quality:{status:'insufficient_evidence',score:null}}),'Musterhäufigkeit: nicht bewertbar. Mindestens zwei Trainings-Tage und ein separater Prüftag nötig.');
  assert.equal(render({status:'observed_only'},{...covered,pattern_quality:undefined}),'Musterhäufigkeit: nicht bewertbar. Die Anbindung liefert keine bewertbare Evidenz.');
 });

}
