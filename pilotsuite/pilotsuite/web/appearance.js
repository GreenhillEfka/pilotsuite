/* Shared presentation preferences only. No household data or network access. */
(() => {
  'use strict';
// BEGIN SHARED WIKI RELEASE READER
function createReleaseReader(owner, source){
  // Leave the original bundled Markdown available in full. This picker only
  // indexes canonical version headings and presents one exact section at a time.
  const headings=[...source.matchAll(/^## \[([^\]\r\n]{1,60})\](?: - (\d{4}-\d{2}-\d{2}))?[ \t]*\r?$/gm)];
  const versions=headings.map((item,index)=>({
    version:item[1],date:item[2],
    body:source.slice(item.index+item[0].length,headings[index+1]?.index??source.length).trim()
  })).filter(item=>/^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/.test(item.version)&&item.date);
  if(!versions.length)return null;
  const element=(tag,text='')=>{const node=owner.createElement(tag);node.textContent=text;return node;};
  const reader=element('div'),label=element('label','Version auswählen');
  const select=element('select'),date=element('p'),notes=element('div');
  reader.className='ps-release-reader';
  select.id='ps-wiki-release-version';label.htmlFor=select.id;
  date.className='ps-release-date';date.setAttribute('role','status');
  notes.setAttribute('data-ps-release-notes','');
  for(const entry of versions){
    const option=element('option',entry.version);option.value=entry.version;select.append(option);
  }
  const show=()=>{
    const entry=versions[select.selectedIndex];
    if(!entry)return;
    const [year,month,day]=entry.date.split('-');
    date.textContent='Versionsnotizen vom '+day+'.'+month+'.'+year;
    notes.textContent=entry.body;
  };
  select.addEventListener('change',show);show();
  reader.append(label,select,date,notes);
  return reader;
}
// END SHARED WIKI RELEASE READER

  const archive=document.querySelector('.ps-reference-page #aenderungsverlauf details');
  const bundled=archive?.querySelector('pre')?.textContent;
  if(bundled){const release=createReleaseReader(document,bundled);if(release)archive.before(release);}
  const model=window.PilotSuiteWorkspaceModel;
  if(!model) return;
  const storageKey='pilotsuite.workspace.v1';
  let prefs=model.preferences(null);
  try { prefs=model.preferences(JSON.parse(localStorage.getItem(storageKey)||'null')); } catch {}
  const query=window.matchMedia('(prefers-color-scheme: dark)');
  function apply(){
    document.documentElement.dataset.psTheme=prefs.theme==='auto'?(query.matches?'dark':'light'):prefs.theme;
    document.documentElement.dataset.psDensity=prefs.density;
    document.documentElement.dataset.psIds=String(prefs.ids);
    for(const key of ['theme','density']){
      const control=document.getElementById('maintenance-'+key);
      if(control) control.value=prefs[key];
    }
  }
  for(const key of ['theme','density']){
    const control=document.getElementById('maintenance-'+key);
    control?.addEventListener('change',()=>{
      // Merge the latest allowed values so another open workspace's view is retained.
      try { prefs=model.preferences(JSON.parse(localStorage.getItem(storageKey)||'null')); } catch {}
      prefs=model.preferences({...prefs,[key]:control.value});apply();
      try {localStorage.setItem(storageKey,JSON.stringify(prefs));} catch {
        const message=document.getElementById('maintenance-message');
        if(message)message.textContent='Darstellung geändert; Browser-Speicherung nicht verfügbar. Gilt nur für diese Sitzung.';
      }
    });
  }
  window.addEventListener('storage',event=>{
    if(event.key===storageKey){try{prefs=model.preferences(JSON.parse(event.newValue||'null'));apply();}catch{}}
  });
  query.addEventListener('change',apply);apply();
})();
