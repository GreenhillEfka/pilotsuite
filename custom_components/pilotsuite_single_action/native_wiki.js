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
/* A static, same-origin product Wiki. No new session, add-on calls or HA service calls. */
const WIKI='/pilotsuite-single-action/project-wiki-v1.json';
const TAGS=new Set(['A','BR','DD','DL','DT','FIGCAPTION','FIGURE','FOOTER','H1','H2','HEADER','LI','NAV','OL','P','SECTION','SMALL','STRONG','UL']);
const HOUSE='/pilotsuite-zone';
const SWAGGER='/pilotsuite-swagger';
class PilotSuiteNativeWiki extends HTMLElement {
  constructor(){super();this.attachShadow({mode:'open'});this.generation=0;}
  retirementObserved(hass){const marked=ha=>ha?.panels?.['pilotsuite-dokumentation']?.config?.pilotsuite_workspace_retired===true||ha?.panels?.['pilotsuite-zone']?.config?.pilotsuite_workspace_retired===true;return this.retired===true||marked(hass)||marked(this.ownerDocument?.querySelector('home-assistant')?.hass);}
  retire(){if(this.retired)return;this.retired=true;this.generation++;this.bundle=null;const note=this.element('p','PilotSuite ist deaktiviert.');note.setAttribute('role','status');this.shadowRoot.replaceChildren(note);}
  set hass(value){
    if(this.retirementObserved(value)){this.retire();return;}
    const showSwagger=value?.user?.is_admin===true&&value.panels?.['pilotsuite-swagger']?.url_path==='pilotsuite-swagger';
    const changed=this.showSwagger!==showSwagger;
    this.showSwagger=showSwagger;
    if(changed&&this.bundle)this.render(this.bundle);
  }
  connectedCallback(){
    if(this.retirementObserved()){this.retire();return;}
    if(this.bundle){this.render(this.bundle);return;}
    const run=++this.generation;
    this.status('Dokumentation wird geladen …');
    fetch(WIKI,{credentials:'same-origin',redirect:'error',cache:'no-store'}).then(response=>{
      if(!response.ok)throw Error('wiki');
      return response.json();
    }).then(data=>{
      if(this.retirementObserved()){this.retire();return;}
      if(run!==this.generation||!this.isConnected)return;
      if(typeof data.html!=='string'||data.html.length>300000||!/^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/.test(data.edition))throw Error('wiki');
      this.render(data);this.bundle=data;
    }).catch(()=>{if(this.retirementObserved()){this.retire();return;}if(run===this.generation&&this.isConnected)this.status('Dokumentation derzeit nicht verfügbar.',true);});
  }
  disconnectedCallback(){this.generation++;}
  element(tag,text=''){const e=this.ownerDocument.createElement(tag);e.textContent=text;return e;}
  destination(path){
    const search=this.ownerDocument.defaultView?.location.search??'';
    return path+(/^\?ps-return=[a-f0-9]{32}$/.test(search)?search:'');
  }
  home(text='Zurück zu PilotSuite'){const a=this.element('a',text);a.href=this.destination(HOUSE);return a;}
  status(message,failed=false){
    const main=this.element('main'),note=this.element('p',message);
    note.setAttribute('role','status');
    main.append(this.home(),this.element('h1','PilotSuite · Dokumentation'),note);
    if(failed){const retry=this.element('button','Erneut laden');retry.type='button';retry.onclick=()=>this.connectedCallback();main.append(retry);}
    this.shadowRoot.replaceChildren(this.style(),main);
  }
  style(){
    return this.element('style',`:host{display:block;color:var(--primary-text-color,#153135);padding:clamp(16px,5vw,36px);line-height:1.55}main{max-width:70rem;margin:auto;overflow-wrap:anywhere}header,nav,section{margin:0 0 1rem;padding:clamp(14px,4vw,25px);background:var(--card-background-color,#fff);border:1px solid var(--divider-color,#a9bbbd);border-radius:1rem}footer{padding:.6rem 0}h1,h2{line-height:1.2}nav a,header a{display:inline-flex;min-height:44px;align-items:center}a{color:var(--primary-color,#006c61)}a:focus-visible,button:focus-visible{outline:2px solid currentColor;outline-offset:3px}figure{margin:1rem 0}summary{min-height:44px;line-height:1.55;cursor:pointer}summary:focus-visible{outline:2px solid currentColor;outline-offset:3px}pre{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5}dt,figcaption{font-weight:650}dd{margin:0 0 .45rem}ul,ol{padding-inline-start:1.25rem}button{font:inherit;min-height:44px;margin-inline-start:.5rem}header{background:linear-gradient(90deg,#17617e,#6747ae) top/100% 2px no-repeat,var(--card-background-color,#fff)}.ps-reference-brand{color:var(--primary-color,#17617e);font-weight:750;letter-spacing:.04em}.ps-reference-brand small{color:var(--secondary-text-color,#4c5f7b);font-weight:400}.ps-wiki-lead{font-size:clamp(1rem,2.1vw,1.22rem);max-width:65ch;color:var(--secondary-text-color,#4c5f7b)}nav ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.5rem;list-style:none;padding:0}nav a{box-sizing:border-box;width:100%;max-width:100%;padding:.45rem .75rem;background:var(--secondary-background-color,#e9eff9);border-radius:.7rem;color:var(--primary-text-color,#162238)}section h2{border-inline-start:3px solid #6747ae;padding-inline-start:.65rem}figure{padding:.75rem;background:var(--secondary-background-color,#e9eff9);border-radius:.7rem}section dl{display:grid;grid-template-columns:minmax(0,1fr);gap:.35rem 1rem}section dt{color:var(--primary-color,#17617e);padding:.5rem .65rem;background:var(--secondary-background-color,#e9eff9);border-radius:.7rem}section dd{margin:0 0 .65rem;padding:0 .65rem .5rem;border-bottom:1px solid var(--divider-color,#a9bbbd)}
.ps-release-reader{--ps-release-bg:var(--card-background-color,#fff);--ps-release-soft:var(--secondary-background-color,#e9eff9);--ps-release-line:var(--divider-color,#a9bbbd);--ps-release-muted:var(--secondary-text-color,#4c5f7b)}
/* BEGIN SHARED WIKI RELEASE STYLE */
.ps-release-reader{margin:1rem 0 1.25rem}
.ps-release-reader label{display:block;font-weight:650;margin-bottom:.3rem}
.ps-release-reader select{box-sizing:border-box;min-height:44px;width:min(100%,21rem);padding:.45rem .65rem;font:inherit;color:inherit;background:var(--ps-release-bg,#fff);border:1px solid var(--ps-release-line,#a9bbbd);border-radius:var(--ps-release-radius,.7rem)}
.ps-release-reader select:focus-visible{outline:2px solid currentColor;outline-offset:3px}
.ps-release-date{margin:.65rem 0;color:var(--ps-release-muted,#4c5f7b);font-size:.92em}
.ps-release-reader [data-ps-release-notes]{white-space:pre-wrap;overflow-wrap:anywhere;max-width:76ch;padding:clamp(.65rem,2vw,1.15rem);background:var(--ps-release-soft,#e9eff9);border-radius:var(--ps-release-radius,.7rem)}
/* END SHARED WIKI RELEASE STYLE */
@media(min-width:700px){section dl{grid-template-columns:minmax(8rem,1fr) minmax(0,2.5fr);align-items:start}section dd{padding:.5rem .65rem}}`);
  }
  render(data){
    const parsed=new DOMParser().parseFromString(data.html,'text/html');
    if(!parsed.querySelector('main > header h1'))throw Error('wiki');
    const main=this.element('main');main.id='inhalt';
    const text=value=>value.replaceAll('%%RUNTIME_VERSION%%',data.edition).replaceAll('%%DOC_TARGET%%',data.edition)
      .replaceAll('%%EDITION_NOTE%%','Dokumentationsausgabe des gebündelten Stands, kein Nachweis des Live-Zustands oder einer Abnahme.')
      .replaceAll('App-Version:','Zugehöriges App-Build:');
    const copy=node=>{
      if(node.nodeType===3)return this.ownerDocument.createTextNode(text(node.textContent));
      if(!TAGS.has(node.tagName))return null;
      // The bundled App Wiki describes its own host. Its "try" copy must not
      // become a promise that the native panel calls arbitrary App APIs.
      if(node.tagName==='P'&&node.parentElement?.id==='schnittstellen'&&
         node.querySelector(':scope > a[href="swagger"]')){
        const panel=this.element('p');
        if(this.showSwagger){
          const link=this.element('a','Swagger UI öffnen');link.href=this.destination(SWAGGER);
          panel.append(link,this.ownerDocument.createTextNode(' Die App-REST-Referenz ist nur zum Nachschlagen. Nur im separat eingerichteten Abschnitt „Native Licht-API“ kannst du eine freigegebene Leuchte prüfen: Zustand lesen, Vorschau öffnen und erst dann ausdrücklich schalten.'));
        }else panel.textContent='Der native Swagger-Einstieg ist in dieser Installation nicht registriert. Die Angaben zum App-Build bleiben Dokumentation.';
        return panel;
      }
      const href=node.getAttribute('href');
      const el=this.element(node.tagName==='A'&&href==='swagger'&&!this.showSwagger?'span':node.tagName.toLowerCase());
      if(/^[a-z][a-z0-9-]*$/.test(node.id))el.id=node.id;
      if(node.tagName==='P'&&['ps-reference-brand','ps-wiki-lead'].includes(node.className))el.className=node.className;
      if(node.tagName==='NAV')el.setAttribute('aria-label','Dokumentation-Inhaltsverzeichnis');
      if(node.tagName==='A'){
        if(href==='./')el.href=this.destination(HOUSE);
        else if(href==='swagger'&&this.showSwagger)el.href=this.destination(SWAGGER);
        else if(/^#[a-z][a-z0-9-]*$/.test(href??'')){
          el.href=href;
          el.onclick=event=>{
            event.preventDefault();
            const target=this.shadowRoot.getElementById(href.slice(1));
            if(target){target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
          };
        }
      }
      for(const child of node.childNodes){const item=copy(child);if(item)el.append(item);}
      return el;
    };
    for(const node of parsed.body.children){
      if(node.tagName==='MAIN'){
        for(const child of node.childNodes){const item=copy(child);if(item)main.append(item);}
      }else{
        const item=copy(node);if(item)main.append(item);
      }
    }
    if(typeof data.changelog==='string'&&data.changelog.trim()&&data.changelog.length<=300000){
      const section=this.element('section'),title=this.element('h2','Änderungsverlauf');
      const more=this.element('details'),summary=this.element('summary','Vollständigen Changelog anzeigen');
      const entries=this.element('pre');
      section.id='aenderungsverlauf';more.append(summary,entries);section.append(title,this.element('p','Mitgelieferte Versionsnotizen des Pakets, keine Installationshistorie.'),more);
      // The exact Markdown source is text, never inserted as HTML or fetched from another surface.
      more.ontoggle=()=>{if(more.open&&!entries.textContent)entries.textContent=data.changelog;};
      const reader=createReleaseReader(this.ownerDocument,data.changelog);
      if(reader)more.before(reader);
      const index=main.querySelector('nav');
      if(index){
        const list=index.querySelector('ul,ol'),link=this.element('a','Änderungsverlauf');
        link.href='#aenderungsverlauf';link.onclick=event=>{
          event.preventDefault();title.tabIndex=-1;title.focus({preventScroll:true});section.scrollIntoView({block:'start'});
        };
        if(list){const item=this.element('li');item.append(link);list.append(item);}
        else index.append(link);
      }
      const footer=main.querySelector('footer');
      if(footer)footer.before(section);else main.append(section);
    }
    this.shadowRoot.replaceChildren(this.style(),main);
    if(this.initialSection==='aenderungsverlauf'||this.ownerDocument.defaultView?.location.hash==='#aenderungsverlauf'){
      const section=this.shadowRoot.getElementById('aenderungsverlauf'),title=section?.querySelector('h2'),more=section?.querySelector('details');
      if(more){more.open=true;more.querySelector('pre').textContent=data.changelog;}
      if(title){title.tabIndex=-1;title.focus({preventScroll:true});section.scrollIntoView({block:'start'});}
    }
  }
}
if(!customElements.get('ps-native-wiki'))customElements.define('ps-native-wiki',PilotSuiteNativeWiki);
