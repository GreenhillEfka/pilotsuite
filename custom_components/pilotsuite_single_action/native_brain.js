import {BrainScene} from './brain-scene-v3.js';
/* Native-panel adapter. Read-only workspace projection; no HA/service object. */
export function mountNativeBrain(host, rows, onSelect) {
  const svgNS='http://www.w3.org/2000/svg', doc=host.ownerDocument;
  const elem=(tag,classes,text)=>{const e=doc.createElement(tag);e.className=classes;if(text)e.textContent=text;return e;};
  const clean=[];const seen=new Set();
  for(const row of Array.isArray(rows)?rows:[]){
    if(clean.length>=100)break;
    if(typeof row?.anchor!=='string'||!/^binary_sensor\.[a-z0-9_]{1,160}$/.test(row.anchor)||
      typeof row.name!=='string'||!row.name.trim()||seen.has(row.anchor))continue;
    seen.add(row.anchor);clean.push({key:row.anchor,label:row.name.trim().slice(0,160)});
  }
  const view=elem('section','brain-galaxy brain-panel'), title=elem('h2','','3D-Brain · Habituszonen');
  const status=elem('p','','Habituszonen aus Home Assistant');
  const camera=elem('div','brain-camera');camera.setAttribute('aria-label','Kamera bedienen');
  for(const [action,label] of [['ArrowLeft','Links drehen'],['ArrowRight','Rechts drehen'],['+','Heranzoomen'],['-','Herauszoomen'],['reset','Ansicht zurücksetzen']]){
    const button=elem('button','secondary',label);button.type='button';button.dataset.camera=action;camera.append(button);
  }
  const stage=elem('div','brain-figure');stage.tabIndex=0;stage.setAttribute('aria-label','Räumliche Ansicht der Habituszonen');
  const svg=doc.createElementNS(svgNS,'svg');svg.setAttribute('class','brain-drawing');svg.setAttribute('aria-hidden','true');
  const objects=doc.createElementNS(svgNS,'g');objects.setAttribute('class','brain-objects');svg.append(objects);
  const regions=elem('div','native-brain-markers'), list=elem('ul','native-brain-list');
  for(const [index,row] of clean.entries()){
    const select=()=>{if(view.isConnected)onSelect(row.key);};
    const marker=elem('button','brain-region',row.label);marker.type='button';marker.title=row.label;marker.dataset.brainKey=row.key;marker.dataset.brainMarker=String(index+1);marker.onclick=select;
    regions.append(marker);
    const item=elem('li',''), fallback=elem('button','',row.label);fallback.type='button';fallback.onclick=select;item.append(fallback);list.append(item);
  }
  regions.style.cssText='position:absolute;inset:0;pointer-events:none';
  const style=doc.createElement('style');
  style.textContent='.brain-figure{position:relative;height:clamp(250px,60vw,430px);background:#101e32;border-radius:1rem;overflow:hidden;touch-action:none;margin:.7rem 0}.brain-drawing{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}.brain-camera{display:flex;flex-wrap:wrap;gap:.2rem}.brain-camera button{min-height:44px;font-size:.85rem;padding:.4rem .5rem}.brain-panel .brain-region{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;min-width:44px;min-height:44px;margin:0;padding:0;background:transparent;color:transparent;font-size:0;box-shadow:none}.brain-region:after{content:attr(data-brain-marker);position:absolute;inset:50% auto auto 50%;transform:translate(-50%,-50%);border:1px solid #c6e5ff;border-radius:50%;height:22px;width:22px;display:grid;place-items:center;background:#284464;color:white;font-size:.72rem}.brain-cortex{fill:#294361;fill-opacity:.82;stroke:#8daccc;stroke-width:1.55}.brain-cortex-rim{fill:#294361;stroke:#7594b3;stroke-width:.7}.brain-cerebellum{fill:#182b45;stroke:#7897b8}.brain-fold{fill:none;stroke:#7897b8;stroke-opacity:.65}.native-brain-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr));gap:.25rem;list-style:none;padding:0}.native-brain-list button{font-size:.9rem;padding:.45rem .6rem;margin:0;min-height:44px}';
  style.textContent+='.brain-verified-edge{fill:none;stroke:#77f4a1;stroke-width:3}.brain-verified-input{fill:#63b7ff;stroke:#e1f4ff;stroke-width:1.5}.brain-verified-rule{fill:#77f4a1;stroke:#dcffe7;stroke-width:1.5}.brain-verified-live{filter:drop-shadow(0 0 6px #75efaa)}@media(prefers-reduced-motion:no-preference){.brain-verified-live .brain-verified-edge{animation:ps-confirmed-pulse 1.15s ease-out 3}@keyframes ps-confirmed-pulse{0%,100%{opacity:1}50%{opacity:.55}}}';
  style.textContent+='.brain-configured-edge{fill:none;stroke:#b1bfdb;stroke-width:1.75;stroke-dasharray:3 2}.brain-configured-rule,.brain-configured-input,.brain-configured-output{fill:#4c6088;stroke:#dbe5ff;stroke-width:1.25}';
  stage.append(svg,regions);view.append(style,title,status,camera,stage,list);host.replaceChildren(view);
  let scene;
  if(clean.length)try{scene=new BrainScene(view,regions,()=>{stage.hidden=true;status.textContent='3D-Ansicht nicht verfügbar. Die Zonenliste bleibt nutzbar.';});scene.setScope('P',true,false,true);}
  catch{stage.hidden=true;status.textContent='3D-Ansicht nicht verfügbar. Die Zonenliste bleibt nutzbar.';}
  else{stage.hidden=true;camera.hidden=true;status.textContent='Keine bestätigten Habituszonen.';}
  return {
    showRun(anchor,live){scene?.setVerifiedRoute(anchor,live);},
    clearRun(){scene?.setVerifiedRoute(null);},
    showTopology(anchor,sources,targets){scene?.setConfiguredRoute(anchor,sources,targets);},
    clearTopology(){scene?.setConfiguredRoute(null);},
    dispose(){scene?.destroy();view.remove();},
  };
}

/* Native Recorder response is rendered locally; explicit missing values split the path. */
export function drawNativeSensorHistory(host, rows, entry, start, end) {
  const doc=host.ownerDocument, svg=(tag,attrs)=>{
    const node=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    return node;
  };
  if(!Array.isArray(rows)||rows.length>10000){
    host.textContent='Verlauf nicht verfügbar oder zu viele Werte für diese Ansicht.';return;
  }
  const points=rows.filter(row=>row&&Number.isFinite(row.lu)&&row.lu>=start&&row.lu<=end).map(row=>{
    const value=typeof row.s==='string'&&row.s.trim()?Number(row.s):NaN;
    return [row.lu, Number.isFinite(value)&&row.a?.unit_of_measurement===entry.unit?value:null];
  }).sort((a,b)=>a[0]-b[0]);
  const values=points.map(row=>row[1]).filter(value=>value!==null);
  if(!values.length){host.textContent='Keine Messwerte mit passender Einheit aufgezeichnet.';return;}
  const lo=Math.min(...values),hi=Math.max(...values), pad=Math.max((hi-lo)*.10,.01);
  const x=t=>14+292*(t-start)/(end-start),y=v=>94-74*(v-lo+pad)/(hi-lo+2*pad);
  const chart=svg('svg',{viewBox:'0 0 320 118',role:'img','aria-label':entry.name+' · Verlauf der letzten 24 Stunden',width:'100%'});
  let previous=false,d='';
  for(const [t,value] of points){
    if(value===null){previous=false;continue;}
    d+=(previous?'L':'M')+x(t)+' '+y(value)+' ';previous=true;
    const dot=svg('circle',{cx:x(t),cy:y(value),r:2.6,fill:'currentColor'});
    const title=svg('title',{});title.textContent=new Date(t*1000).toLocaleString('de-DE')+' · '+value+' '+entry.unit;
    dot.append(title);chart.append(dot);
  }
  chart.append(svg('path',{class:'brain-native-history-curve',d,fill:'none',stroke:'#299487','stroke-width':2.5}));
  const valuesText=doc.createElement('p');
  valuesText.textContent='Aufgezeichnete Spanne: '+lo+' bis '+hi+' '+entry.unit+' · fehlende Werte bleiben offen.';
  host.replaceChildren(chart,valuesText);
}
