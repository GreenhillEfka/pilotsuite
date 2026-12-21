/* Native shell: only the existing HA callApi supplies the session bearer. */
const base='/pilotsuite-single-action/swagger';
const api='pilotsuite_single_action/light/';
class NativeSwagger extends HTMLElement {
  generation=0;
  set hass(value){
    const changed=this.ha&&(this.ha.user?.id!==value.user?.id||this.ha.connection!==value.connection);
    this.ha=value;if(changed)this.mount();
  }
  connectedCallback(){this.mount();}
  disconnectedCallback(){this.generation++;}
  mount(){
    if(!this.isConnected)return;
    const generation=++this.generation;
    this.innerHTML=`<link rel="stylesheet" href="${base}/swagger-ui.css">
      <main class="swagger-ui"><div class="wrapper"><h1>PilotSuite · Swagger</h1>
      <p><a href="/pilotsuite-zone">Zurück zu PilotSuite</a></p>
      <p>Einzelne freigegebene Leuchte prüfen und schalten.</p>
      <form><label>Habituszonen-Anker <input name="zone" required pattern="binary_sensor[.][a-z0-9_]{1,128}"></label>
      <label>Licht-Entität <input name="entity" required pattern="light[.][a-z0-9_]{1,128}"></label>
      <button class="btn" type="submit">Zustand lesen</button>
      <button class="btn" type="button" data-preview disabled>Vorschau</button>
      <button class="btn" type="button" data-confirm disabled>Schaltung bestätigen</button>
      <p role="status" aria-live="polite"></p></form>
      <h2>API-Referenz</h2><div data-swagger></div></div></main>`;
    const form=this.querySelector('form'), reading=form.querySelector('button[type=submit]');
    const preview=form.querySelector('[data-preview]'),confirm=form.querySelector('[data-confirm]');
    const status=form.querySelector('[role=status]');
    let inspected=null,pending=null,busy=false,sequence=0;
    const scope=()=>({zone:form.elements.zone.value,entity:form.elements.entity.value});
    const same=(left,right)=>left.zone===right.zone&&left.entity===right.entity;
    const sync=()=>{reading.disabled=busy;preview.disabled=busy||!inspected;confirm.disabled=busy||!pending;};
    form.addEventListener('input',()=>{
      sequence++;inspected=pending=null;busy=false;status.textContent='';sync();
    });
    const run=async(operation,body,handle,error)=>{
      if(busy||typeof this.ha?.callApi!=='function')return;
      const request=++sequence,owner=this.ha.user?.id,connection=this.ha.connection;
      const valid=()=>request===sequence&&generation===this.generation&&this.isConnected&&
        this.ha?.user?.id===owner&&this.ha?.connection===connection&&same(scope(),body);
      busy=true;sync();
      try{
        const result=await this.ha.callApi('POST',api+operation,body);
        if(valid())handle(result);
      }catch{if(valid())status.textContent=error;}
      finally{if(valid()){busy=false;sync();}}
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
    const catalog=this.querySelector('[data-swagger]');
    const load=()=>fetch('/api/'+api+'openapi.json',{credentials:'same-origin',redirect:'error',cache:'no-store'})
      .then(result=>{if(!result.ok)throw Error('catalog');return result.json();})
      .then(spec=>{
        if(this.generation!==generation||!this.isConnected)return;
        // Generic docs never get a bearer. The exact ordered flow above is
        // the only executable surface and uses HA's own authenticated client.
        delete spec.components?.securitySchemes;delete spec.security;
        window.SwaggerUIBundle({spec,domNode:catalog,validatorUrl:null,queryConfigEnabled:false,
          persistAuthorization:false,supportedSubmitMethods:[],tryItOutEnabled:false});
      }).catch(()=>{if(this.generation===generation)catalog.textContent='API-Referenz nicht verfügbar.';});
    if(typeof window.SwaggerUIBundle==='function')load();
    else {
      const script=document.createElement('script');
      script.src=base+'/swagger-ui-bundle.js';script.onload=load;
      script.onerror=()=>{if(this.generation===generation)catalog.textContent='Swagger konnte nicht geladen werden.';};
      this.append(script);
    }
  }
}
if(!customElements.get('ps-native-swagger'))customElements.define('ps-native-swagger',NativeSwagger);
