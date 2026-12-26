/* Native shell: only the existing HA callApi supplies the session bearer. */
const base='/pilotsuite-single-action/swagger';
const api='pilotsuite_single_action/light/';
class NativeSwagger extends HTMLElement {
  generation=0;
  retirementObserved(hass=this.ha){const marked=ha=>ha?.panels?.['pilotsuite-swagger']?.config?.pilotsuite_workspace_retired===true||ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_workspace_retired===true;return this.retired===true||marked(hass)||marked(this.ownerDocument?.querySelector('home-assistant')?.hass);}
  retire(){if(this.retired)return;this.retired=true;this.generation++;this.ha=null;const note=this.ownerDocument.createElement('p');note.setAttribute('role','status');note.textContent='PilotSuite ist deaktiviert.';this.replaceChildren(note);}
  set panel(value){
    if(value?.config?.pilotsuite_workspace_retired===true||this.retirementObserved()){this.retire();return;}
    const enabled=value?.config?.pilotsuite_native_light_http===true;
    if(!this.panelReady||enabled!==(this.nativeLightHttp===true)){
      this.panelReady=true;this.nativeLightHttp=enabled;this.mount();
    }
  }
  set hass(value){
    if(this.retirementObserved(value)){this.retire();return;}
    const changed=this.ha&&(this.ha.user?.id!==value.user?.id||this.ha.connection!==value.connection);
    this.ha=value;if(changed)this.mount();
  }
  connectedCallback(){this.mount();}
  disconnectedCallback(){this.generation++;}
  mount(){
    if(this.retirementObserved()){this.retire();return;}
    if(!this.isConnected||!this.panelReady)return;
    const generation=++this.generation;
    const interactive=this.nativeLightHttp===true;
    const search=this.ownerDocument.defaultView?.location.search??'';
    const house='/pilotsuite-zone'+(/^\?ps-return=[a-f0-9]{32}$/.test(search)?search:'');
    this.innerHTML=`<link rel="stylesheet" href="${base}/swagger-ui.css">
      <main class="swagger-ui"><div class="wrapper"><h1>PilotSuite · Swagger</h1>
      <p><a href="${house}">Zurück zu PilotSuite</a></p>
      <div role="group" aria-label="API-Bereich">
        <button class="btn" type="button" data-api-view="native" aria-pressed="${interactive}" ${interactive?'':'disabled'}>Native Licht-API</button>
        <button class="btn" type="button" data-api-view="app" aria-pressed="${!interactive}">PilotSuite-App REST · Referenz</button>
      </div>
      ${interactive?'':'<p role="note">Die interaktive Licht-API ist auf diesem Home Assistant nicht eingerichtet.</p>'}
      <section data-api-section="native" ${interactive?'':'hidden'}>
      <h2 tabindex="-1">Native Licht-API</h2>
      <p>Hier kannst du eine einzelne Leuchte prüfen, die für diese Zone freigegeben ist.</p>
      <ol aria-label="Schritte der Lichtprüfung">
        <li>Zonenanker und Licht-Entität eingeben und <strong>Zustand lesen</strong> wählen. Dabei wird nichts geschaltet.</li>
        <li><strong>Vorschau</strong> zeigt den konkreten Ein- oder Ausschaltbefehl.</li>
        <li>Nur <strong>Schaltung bestätigen</strong> sendet den Befehl an Home Assistant.</li>
      </ol>
      <form><label>Habituszonen-Anker <input name="zone" required placeholder="binary_sensor.beispielzone" pattern="binary_sensor[.][a-z0-9_]{1,128}"></label>
      <label>Licht-Entität <input name="entity" required placeholder="light.beispiel" pattern="light[.][a-z0-9_]{1,128}"></label>
      <button class="btn" type="submit">Zustand lesen</button>
      <button class="btn" type="button" data-preview disabled>Vorschau</button>
      <button class="btn" type="button" data-confirm disabled>Schaltung bestätigen</button>
      <p role="status" aria-live="polite"></p></form>
      <h3>Nativer API-Vertrag · Referenz</h3><p>Die Endpunkte darunter sind Dokumentation. Ausgeführt wird nur über die Lichtprüfung oben.</p><div data-swagger></div></section>
      <section data-api-section="app" ${interactive?'hidden':''}>
      <h2>PilotSuite-App REST · Referenz</h2>
      <p>Nur zum Nachschlagen: Chat, Konfiguration, Zonen und die weiteren REST-Endpunkte des dokumentierten App-Builds. Hier wird kein Endpunkt ausgeführt und nichts über die aktuelle Installation bestätigt.</p>
      ${interactive?'<button class="btn" type="button" data-light-workflow>Zur Lichtprüfung</button>':'<p>Die Lichtprüfung ist nur verfügbar, wenn die native Licht-API für diese Installation eingerichtet ist. Die Referenz bleibt lesbar.</p>'}
      <div data-app-swagger></div></section></div></main>`;
    const form=this.querySelector('form'), reading=form.querySelector('button[type=submit]');
    const preview=form.querySelector('[data-preview]'),confirm=form.querySelector('[data-confirm]');
    const status=form.querySelector('[role=status]');
    let inspected=null,pending=null,busy=false,sequence=0,view=interactive?'native':'app';
    const scope=()=>({zone:form.elements.zone.value,entity:form.elements.entity.value});
    const same=(left,right)=>left.zone===right.zone&&left.entity===right.entity;
    const sync=()=>{reading.disabled=busy;preview.disabled=busy||!inspected;confirm.disabled=busy||!pending;};
    form.addEventListener('input',()=>{
      sequence++;inspected=pending=null;status.textContent='';sync();
    });
    const run=async(operation,body,handle,error)=>{
      if(this.retirementObserved()){this.retire();return;}
      if(!interactive||view!=='native'||busy||typeof this.ha?.callApi!=='function')return;
      const request=++sequence,owner=this.ha.user?.id,connection=this.ha.connection;
      const valid=()=>!this.retirementObserved()&&request===sequence&&generation===this.generation&&this.isConnected&&
        this.ha?.user?.id===owner&&this.ha?.connection===connection&&same(scope(),body);
      busy=true;sync();
      try{
        const result=await this.ha.callApi('POST',api+operation,body);
        if(this.retirementObserved()){this.retire();return;}
        if(valid())handle(result);
      }catch{if(this.retirementObserved()){this.retire();return;}if(valid())status.textContent=error;}
      finally{
        if(this.generation===generation&&this.isConnected){busy=false;sync();}
      }
    };
    form.addEventListener('submit',event=>{
      event.preventDefault();if(busy)return;inspected=pending=null;
      run('inspect',scope(),result=>{
        if(result?.status!=='read'||!same(scope(),result)||
          !['turn_on','turn_off'].includes(result.action))throw Error('response');
        inspected=Object.fromEntries(['zone','entity','action','revision','reported'].map(k=>[k,result[k]]));
        status.textContent=`${result.entity}: ${result.action==='turn_on'?'Aus':'Ein'}.`;
      },'Lesen nicht möglich. Prüfe Entität, Zone und Freigabe.');
    });
    preview.onclick=()=>{
      if(!inspected||busy||!same(scope(),inspected))return;
      const expected=inspected;inspected=pending=null;
      run('preview',expected,result=>{
        if(result?.status!=='preview'||!same(expected,result)||result.action!==expected.action||
          typeof result.receipt!=='string')throw Error('response');
        pending={zone:expected.zone,entity:expected.entity,receipt:result.receipt};
        status.textContent=`Vorschau: ${expected.entity} ${expected.action==='turn_on'?'einschalten':'ausschalten'}.`;
      },'Vorschau abgelehnt oder veraltet. Zustand neu lesen.');
    };
    confirm.onclick=()=>{
      if(!pending||busy||!same(scope(),pending))return;
      const proof=pending;pending=null;
      run('confirm',{...proof,confirmed:true},result=>{
        status.textContent=result?.status==='submitted'
          ?'Befehl übergeben. Zum Prüfen Zustand neu lesen.'
          :'Ergebnis nicht bestätigt. Nur Zustand neu lesen; nicht erneut senden.';
      },'Ergebnis nicht bestätigt. Nur Zustand neu lesen; nicht erneut senden.');
    };
    const views=Object.fromEntries(['native','app'].map(id=>[id,this.querySelector('[data-api-view="'+id+'"]')]));
    const sections=Object.fromEntries(['native','app'].map(id=>[id,this.querySelector('[data-api-section="'+id+'"]')]));
    const catalogs={native:this.querySelector('[data-swagger]'),app:this.querySelector('[data-app-swagger]')};
    const locations={native:'/api/'+api+'openapi.json',app:base+'/app-openapi.json'};
    const loaded=new Set();
    const load=id=>{
      if(this.retirementObserved()){this.retire();return;}
      if(this.generation!==generation||!this.isConnected||(!interactive&&id==='native')||
        loaded.has(id)||typeof window.SwaggerUIBundle!=='function')return;
      loaded.add(id);
      fetch(locations[id],{credentials:'same-origin',redirect:'error',cache:'no-store'})
        .then(result=>{if(!result.ok)throw Error('catalog');return result.json();})
        .then(spec=>{
          if(this.retirementObserved()){this.retire();return;}
          if(this.generation!==generation||!this.isConnected)return;
          // Neither catalog receives a bearer or an executable generic request.
          delete spec.components?.securitySchemes;delete spec.security;delete spec.servers;
          window.SwaggerUIBundle({spec,domNode:catalogs[id],validatorUrl:null,queryConfigEnabled:false,
            persistAuthorization:false,supportedSubmitMethods:[],tryItOutEnabled:false,
            requestInterceptor(){throw Error('API-Referenz ist nicht ausführbar.');}});
        }).catch(()=>{if(this.retirementObserved()){this.retire();return;}if(this.generation===generation){loaded.delete(id);catalogs[id].textContent='API-Referenz nicht verfügbar.';}});
    };
    const show=(id,{focus=false}={})=>{
      if(id==='native'&&!interactive)return;
      if(view!==id){
        view=id;
        // Switching away never preserves a native inspection or write receipt.
        sequence++;inspected=pending=null;status.textContent='';sync();
        for(const target of ['native','app']){
          views[target].setAttribute('aria-pressed',String(target===view));
          sections[target].hidden=target!==view;
        }
      }
      load(view);
      if(focus)sections[id].querySelector('h2')?.focus();
    };
    for(const id of ['native','app'])views[id].onclick=()=>show(id);
    const workflow=this.querySelector('[data-light-workflow]');
    if(workflow)workflow.onclick=()=>show('native',{focus:true});
    if(typeof window.SwaggerUIBundle==='function')load(view);
    else {
      const script=document.createElement('script');
      script.src=base+'/swagger-ui-bundle.js';script.onload=()=>load(view);
      script.onerror=()=>{if(this.generation===generation)catalogs[view].textContent='Swagger konnte nicht geladen werden.';};
      this.append(script);
    }
  }
}
if(!customElements.get('ps-native-swagger'))customElements.define('ps-native-swagger',NativeSwagger);
