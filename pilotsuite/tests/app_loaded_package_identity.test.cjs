'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const web=path.join(__dirname,'../pilotsuite/web'),source=fs.readFileSync(path.join(web,'workspace.js'),'utf8'),zone=fs.readFileSync(path.join(web,'app-panel/zone-v27.js'),'utf8'),model=fs.readFileSync(path.join(web,'workspace-model.js'),'utf8');
const expected=Object.freeze(JSON.parse(model.match(/const PS_NATIVE_BUILD=Object.freeze\((\{[^\n]+\})\);/)[1]));
const start=source.indexOf(' async function loadAppNativePanel('),old=source.indexOf(' const loadAppNativePanel='),end=source.indexOf(' function createAppNativePanel(');
assert(end>Math.max(start,old)&&Math.max(start,old)>=0);
const helper=start>=0?source.slice(start,end):source.slice(old,end).replace(/\(\)=>import\([^\n]+\);/,'load=>load();');
const doc={hidden:false,visibilityState:'visible'};let Panel;
class Host extends EventTarget{constructor(){super();this.dataset={};this.ownerDocument=doc;this.isConnected=true;}attachShadow(){this.shadowRoot=new EventTarget();}}
const box=vm.createContext({HTMLElement:Host,document:doc,window:{},customElements:{get(){},define(_,element){Panel=element;}},CustomEvent});
vm.runInContext(zone,box);
function loader(cls){let registered=cls;const c=vm.createContext({M:{nativeBuild:expected},customElements:{get(tag){assert.equal(tag,'ps-zone-action');return registered;}}});return {load:vm.runInContext(helper+'\nloadAppNativePanel',c),replace(v){registered=v;}};}
const good=()=>Panel;
const set=(key,value)=>class {static loadedPackageIdentity(){return {...expected,[key]:value};}};
const reject=error=>error?.code==='APP_PANEL_PACKAGE_MISMATCH';
test('exact loaded App class receipt after one import',async()=>{let imports=0;await loader(good()).load(async()=>{imports++;});assert.equal(imports,1);assert.deepEqual(JSON.parse(JSON.stringify(Panel.loadedPackageIdentity())),expected);});
for(const [name,cls] of [['old class',class{}],['missing class',null],['old version',set('version','0.1.0')],['old protocol',set('protocol',-1)],['old backend',set('backend','wrong')],['old frontend',set('frontend','wrong')],['extra property',set('unexpected',true)],['inherited method',class extends (class{static loadedPackageIdentity(){return expected;}}){}],['malformed primitive',class{static loadedPackageIdentity(){return 'old';}}]])test(name+' rejected after one import without mounting',async()=>{let imports=0;await assert.rejects(loader(cls).load(async()=>{imports++;}),reject);assert.equal(imports,1);});
test('held import validates the actual registered class only after settle',async()=>{let imports=0,resolve;const l=loader(good()),sourceReady=new Promise(r=>resolve=r),loading=l.load(()=>{imports++;return sourceReady;});l.replace(set('frontend','wrong'));resolve();await assert.rejects(loading,reject);assert.equal(imports,1);});
