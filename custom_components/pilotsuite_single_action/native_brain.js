import {BrainScene} from './brain-scene-v2.js';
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
  stage.append(svg,regions);view.append(style,title,status,camera,stage,list);host.replaceChildren(view);
  let scene;
  if(clean.length)try{scene=new BrainScene(view,regions,()=>{stage.hidden=true;status.textContent='3D-Ansicht nicht verfügbar. Die Zonenliste bleibt nutzbar.';});scene.setScope('P',true,false,true);}
  catch{stage.hidden=true;status.textContent='3D-Ansicht nicht verfügbar. Die Zonenliste bleibt nutzbar.';}
  else{stage.hidden=true;camera.hidden=true;status.textContent='Keine bestätigten Habituszonen.';}
  return {
    showRun(anchor,live){scene?.setVerifiedRoute(anchor,live);},
    clearRun(){scene?.setVerifiedRoute(null);},
    dispose(){scene?.destroy();view.remove();},
  };
}
