/* Native Home Assistant panel: only hass.callWS, never app/service credentials. */
class PilotSuiteAction extends HTMLElement {
  constructor(){super(); this.attachShadow({mode:'open'}); this.seq=0;}
  set hass(hass){this.ha=hass;this.start()}
  set route(route){this.start()}
  connectedCallback(){this.start()}
  disconnectedCallback(){this.seq++;this.key=null}
  start(){
    if(!this.isConnected||!this.ha)return;
    const q=new URLSearchParams(location.search),anchor=q.get('zone'),entity=q.get('device');
    const key=JSON.stringify([anchor,entity,this.ha.user?.id]);
    if(this.key===key)return;
    this.key=key;this.scope={anchor,entity};this.read();
  }
  draw(title,text){
    const root=this.shadowRoot;root.replaceChildren();
    const add=(tag,v)=>{const e=document.createElement(tag);e.textContent=v;root.append(e);return e};
    add('style',`:host{display:block;color:var(--primary-text-color,#153135);padding:clamp(18px,5vw,64px);max-width:640px;margin:auto;font:16px/1.5 system-ui;overflow-wrap:anywhere}small{color:var(--primary-color,#007869);letter-spacing:.08em;font-weight:700}h1{font-size:26px;line-height:1.2}button{background:#006c61;color:white;border:0;border-radius:12px;padding:14px 18px;font:inherit;font-weight:600;cursor:pointer;margin:8px 10px 0 0}button+button{background:transparent;color:inherit;box-shadow:inset 0 0 0 1px #809a99}button:focus-visible{outline:3px solid #e6a439}`);
    add('small','PILOTSUITE  /  EINZELGERÄT');add('h1',title);add('p',text).setAttribute('role','status');
    return (caption,fn)=>{const b=add('button',caption);b.onclick=()=>{if(!b.isConnected||b.disabled)return;b.disabled=true;fn()}};
  }
  async call(op,data){let t;try{return await Promise.race([this.ha.callWS({type:'pilotsuite_single_action/'+op,...data}),new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('timeout')),13000)})])}finally{clearTimeout(t)}}
  async read(receipt,prior){
    const seq=++this.seq;this.draw('Gerätestatus',receipt?'Auftrag übergeben. Zustand wird separat gelesen …':'Zustand und Rechte werden geprüft …');
    try{
      const d=await this.call('inspect',this.scope);if(seq!==this.seq)return;
      const state=({on:'Ein',off:'Aus',playing:'Wiedergabe',paused:'Pausiert',idle:'Bereit'})[d.value]||d.value;
      const matched=receipt&&receipt.status==='submitted'&&receipt.context&&d.context===receipt.context&&d.revision===prior.revision&&d.value===(prior.action==='turn_on'?'on':'off');
      const msg=receipt?(matched?'Zustand im Auftragskontext bestätigt. ':'Wirkung nicht bestätigt. Kein erneuter Befehl. '):'';
      const btn=this.draw(d.name,`${d.zone} · ${d.entity} · ${state}. ${msg}${d.action?'':'Keine Freigabe oder passende Funktion für diese Aktion.'}`);
      if(d.action&&!receipt)btn(d.action==='turn_on'?'Einschalten prüfen':'Ausschalten prüfen',()=>this.preview(d));
      btn('Zustand neu lesen',()=>this.read());
    }catch{if(seq===this.seq)this.failure(receipt?'Wirkung unklar.':'Gerät offline, nicht zugeordnet oder nicht lesbar.')}
  }
  failure(text){this.draw('Keine Bestätigung',text+' Es wird nichts automatisch wiederholt.')('Zustand neu lesen',()=>this.read())}
  async preview(d){
    const seq=++this.seq;const {action,revision,reported}=d;
    try{
      const {proof}=await this.call('preview',{...this.scope,action,revision,reported});if(seq!==this.seq)return;
      const btn=this.draw('Aktion bestätigen',`${d.zone} · ${d.name} (${d.entity}) · ${action==='turn_on'?'Einschalten':'Ausschalten'}? Nur dieses Gerät. Gültig für 10 Sekunden.`);
      btn('Jetzt bestätigen',async()=>{
        if(seq!==this.seq)return;const send=++this.seq;this.draw(d.name,'Bestätigung wird geprüft …');
        try{const receipt=await this.call('confirm',{proof});if(send===this.seq)await this.read(receipt,d)}
        catch(err){if(send===this.seq)this.failure(err.code==='refused'?'Abgelehnt oder veraltet.':'Auftragsstatus unklar.')}
      });
      btn('Abbrechen',()=>this.read());
      setTimeout(()=>{if(seq===this.seq){this.seq++;this.failure('Vorschau abgelaufen.')}},10000);
    }catch{if(seq===this.seq)this.failure('Zuordnung, Zustand oder Freigabe geändert.')}
  }
}
if(!customElements.get('ps-zone-action'))customElements.define('ps-zone-action',PilotSuiteAction);
