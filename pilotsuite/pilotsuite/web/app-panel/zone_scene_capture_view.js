/** Snapshot chooser. With no authorized callback this is a read-only export. */
export function drawZoneSceneCapture(host,{rows=[],excluded=0}={}, {selectionChanged}={}){
  const doc=host.ownerDocument;
  const make=(tag,text)=>{const el=doc.createElement(tag);el.textContent=text;return el;};
  const form=doc.createElement('fieldset');
  form.append(make('legend','Lichtzustände für die Vorschau auswählen'));
  const managed=typeof selectionChanged==='function';
  const info=make('p',managed
    ?'Wähle die Leuchten aus. Das Speichern der Szene schaltet nichts.'
    :'PilotSuite speichert oder startet hier keine Szene. Du kannst einen Entwurf für den YAML-Editor in Home Assistant übernehmen.');
  const result=make('p','');result.setAttribute('role','status');
  const draft=doc.createElement('details');
  draft.append(make('summary','YAML-Entwurf anzeigen'));
  const name=doc.createElement('input');
  name.type='text';name.maxLength=120;name.value='Lichtszene';
  const nameLabel=make('label','Szenenname ');nameLabel.append(name);
  const output=doc.createElement('textarea');
  output.readOnly=true;output.rows=8;output.style.width='100%';output.style.boxSizing='border-box';
  output.setAttribute('aria-label','Szenenentwurf für Home Assistant');
  const help=make('p','Für eine neue Szene im YAML-Editor. „Live Edit“ brauchst du dafür nicht.');
  draft.append(...(managed?[]:[nameLabel]),help,output);
  const controls=[],seen=new Set();
  const keys=['color_mode','brightness','color_temp_kelvin','hs_color','xy_color','rgb_color','rgbw_color','rgbww_color'];
  for(const row of rows.slice(0,128)){
    if(!/^light\.[a-z0-9_]+$/.test(row?.entity)||seen.has(row.entity)||
        !['on','off'].includes(row.state?.state)||typeof row.name!=='string')continue;
    seen.add(row.entity);
    const input=doc.createElement('input');input.type='checkbox';input.checked=true;
    const percent=Number.isInteger(row.state.brightness)?' · '+Math.round(row.state.brightness*100/255)+' %':'';
    const label=make('label','');label.append(input,' '+row.name+' · '+(row.state.state==='off'?'Aus':'Ein'+percent));
    const item=make('p','');item.append(label);form.append(item);
    const state={state:row.state.state};
    if(state.state==='on')for(const key of keys){
      const value=row.state[key];
      if(typeof value==='number'&&Number.isFinite(value)||key==='color_mode'&&typeof value==='string'||
         Array.isArray(value)&&value.length>=2&&value.length<=5&&value.every(Number.isFinite))state[key]=value;
    }
    controls.push({input,entity:row.entity,state});
  }
  const update=()=>{result.textContent=controls.length?
    controls.filter(row=>row.input.checked).length+' von '+controls.length+' Leuchten ausgewählt.':
    'Keine zuverlässig wiederherstellbaren Leuchten verfügbar.';
    const selected=controls.filter(row=>row.input.checked);
    const title=name.value.trim();
    output.value=selected.length&&title?JSON.stringify({
      name:title,entities:Object.fromEntries(selected.map(row=>[row.entity,row.state]))
    },null,2):'';
    if(managed)selectionChanged({name:title,selected:selected.map(row=>row.entity)});};
  form.addEventListener('change',update);update();
  if(Number.isSafeInteger(excluded)&&excluded>0)form.append(make('p',excluded+' Leuchte(n) nicht sicher wiederherstellbar.'));
  name.addEventListener('input',update);
  host.replaceChildren(info,...(managed?[nameLabel]:[]),form,result,draft);
}
