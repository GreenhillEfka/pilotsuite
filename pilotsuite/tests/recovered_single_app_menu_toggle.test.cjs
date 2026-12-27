'use strict';
// Exact App sidebar control and lifecycle callbacks in an inert DOM. No HA or browser.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const raw=fs.readFileSync(path.resolve(__dirname,'../../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const clip=(first,last,start=0)=>{const a=raw.indexOf(first,start),b=raw.indexOf(last,a);assert(a>=start&&b>a);return raw.slice(a,b);};
const core=clip(" const toggle=B('Menü öffnen'"," sidebar.append(nav);");
const mount=clip(" if(canonical){\n  document.body.classList.add('ps-sidebar-navigation');","  const styx=");
const events=clip('  setMenu(!smallScreen.matches);',' }else for');
function fixture({narrow=false,canonical=true}={}){
 const created=[],doc={activeElement:null};
 class N{
  constructor(tag,text=''){this.tag=tag;this.textContent=text;this.children=[];this.parentElement=null;this._hidden=false;this.attributes=new Map();this.classes=new Set();this.moves=0;this.listeners={};
   this.classList={add:(...keys)=>keys.forEach(k=>this.classes.add(k)),toggle:(key,yes)=>{if(yes)this.classes.add(key);else this.classes.delete(key);},contains:k=>this.classes.has(k)};}
  set className(value){this.classes=new Set(value.split(/\s+/).filter(Boolean));}get className(){return [...this.classes].join(' ');}
  set hidden(value){this._hidden=value;if(value&&this.contains(doc.activeElement))doc.activeElement=doc.body;}get hidden(){return this._hidden;}
  contains(n){return n===this||this.children.some(c=>c.contains(n));}
  insert(n,first){if(n.parentElement===this){n.parentElement.children=n.parentElement.children.filter(x=>x!==n);}
   else if(n.parentElement){n.parentElement.children=n.parentElement.children.filter(x=>x!==n);if(n.contains(doc.activeElement))doc.activeElement=doc.body;}
   n.parentElement=this;n.moves++;if(first)this.children.unshift(n);else this.children.push(n);}
  prepend(n){this.insert(n,true);}append(n){this.insert(n,false);}addEventListener(k,f){this.listeners[k]=f;}
  setAttribute(k,v){this.attributes.set(k,String(v));}getAttribute(k){return this.attributes.get(k)??null;}
  focus(){for(let p=this;p;p=p.parentElement)assert(!p.hidden,'cannot focus hidden control');doc.activeElement=this;}
 }
 doc.body=new N('body');doc.activeElement=doc.body;
 const topbar=new N('header'),sidebar=new N('aside'),nav=new N('nav'),content=new N('main'),link=new N('a','Zone'),other=new N('button','Content');
 doc.body.append(sidebar);doc.body.append(topbar);doc.body.append(content);content.append(other);nav.append(link);
 const B=(text,handler)=>{const n=new N('button',text);n.click=handler;created.push(n);return n;};
 const smallScreen={matches:narrow,addEventListener(k,f){this[k]=f;},resize(value){this.matches=value;this.change();}};
 const window={addEventListener(k,f){this[k]=f;}};
 const init=new Function('B','sidebar','nav','topbar','canonical','document','smallScreen','window',core+';sidebar.append(nav);'+mount+events+'}\nreturn {toggle,setMenu}');
 const result=init(B,sidebar,nav,topbar,canonical,doc,smallScreen,window);
 const buttons=()=>created.filter(n=>!!n.parentElement);
 const menuState=open=>{
  assert.equal(buttons().length,1,'one physical sidebar control');const menu=buttons()[0];assert.equal(menu,result.toggle);
  assert.equal(menu.parentElement,open?sidebar:topbar);assert.equal(menu.textContent,open?'Menü schließen':'Menü öffnen');
  assert.equal(menu.classList.contains('ps-menu-toggle'),true);assert.equal(menu.classList.contains('ps-menu-close'),open);
  assert.equal(menu.getAttribute('aria-controls'),'ps-sidebar');assert.equal(menu.getAttribute('aria-expanded'),String(open));
  assert.equal(sidebar.hidden,!open);assert.equal(doc.body.classList.contains('ps-sidebar-collapsed'),!open);
  assert.equal((open?sidebar:topbar).children[0],menu);return menu;
 };
 return {...result,doc,created,topbar,sidebar,nav,link,other,smallScreen,window,menuState};
}
test('one stable App menu control opens inside drawer and closes to header with keyboard-return focus',()=>{
 for(const narrow of [false,true]){
  const f=fixture({narrow}),menu=f.menuState(!narrow),rememberedOpener=menu;
  if(!narrow){menu.click();assert.equal(f.menuState(false),menu);assert.equal(f.doc.activeElement,menu);}
  menu.focus();menu.click();assert.equal(f.menuState(true),menu);assert.equal(f.doc.activeElement,menu);
  assert.equal(f.sidebar.children[1],f.nav,'next DOM navigation follows the focused drawer control');
  f.link.focus();let prevented=false;
  f.sidebar.listeners.keydown({key:'Escape',preventDefault(){prevented=true;}});
  assert(prevented);assert.equal(f.menuState(false),menu);assert.equal(f.doc.activeElement,menu);
  menu.click();assert.equal(f.menuState(true),menu);menu.click();assert.equal(f.menuState(false),menu);assert.equal(f.doc.activeElement,menu);
  const moves=menu.moves;f.setMenu(false);assert.equal(menu.moves,moves,'same state never detaches a live opener');
  rememberedOpener.focus();assert.equal(f.doc.activeElement,menu,'existing utility history opener retains exact focus target');
 }
});
test('breakpoint and bfcache update one control; focused menu remains reachable, outside focus remains undisturbed',()=>{
 const f=fixture({narrow:true}),menu=f.menuState(false);
 menu.focus();f.smallScreen.resize(false);assert.equal(f.menuState(true),menu);assert.equal(f.doc.activeElement,menu);
 f.link.focus();f.smallScreen.resize(true);assert.equal(f.menuState(false),menu);assert.equal(f.doc.activeElement,menu);
 f.other.focus();f.smallScreen.resize(false);assert.equal(f.menuState(true),menu);assert.equal(f.doc.activeElement,f.other);
 f.smallScreen.resize(true);assert.equal(f.menuState(false),menu);assert.equal(f.doc.activeElement,f.other);
 menu.click();assert.equal(f.menuState(true),menu);f.link.focus();f.window.pageshow({persisted:true});
 assert.equal(f.menuState(false),menu);assert.equal(f.doc.activeElement,menu);
 menu.click();f.other.focus();f.window.pageshow({persisted:true});assert.equal(f.menuState(false),menu);assert.equal(f.doc.activeElement,f.other);
});
test('noncanonical shell does not install or toggle canonical sidebar controls',()=>{
 const f=fixture({canonical:false});
 assert.equal(f.created.filter(n=>n.parentElement).length,0);assert(!f.doc.body.classList.contains('ps-sidebar-navigation'));
 f.setMenu(false,{focus:true});assert.equal(f.doc.activeElement,f.doc.body);assert(!f.sidebar.hidden);
});
