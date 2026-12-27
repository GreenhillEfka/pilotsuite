'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const web=path.join(__dirname,'../pilotsuite/web'),source=fs.readFileSync(path.join(web,'workspace.js'),'utf8'),zone=fs.readFileSync(path.join(web,'app-panel/zone-v27.js'),'utf8'),model=fs.readFileSync(path.join(web,'workspace-model.js'),'utf8');
const expected=Object.freeze(JSON.parse(model.match(/const PS_NATIVE_BUILD=Object.freeze\((\{[^\n]+\})\);/)[1]));
const start=source.indexOf(' async function loadAppNativePanel('),old=source.indexOf(' const loadAppNativePanel='),end=source.indexOf(' function createAppNativePanel(');
assert(end>Math.max(start,old)&&Math.max(start,old)>=0);
const helper=start>=0?source.slice(start,end):source.slice(old,end).replace(/\(\)=>import\([^\n]+\);/,'load=>load();');
const doc={hidden:false,visibilityState:'visible'};
class Host extends EventTarget{constructor(){super();this.dataset={};this.ownerDocument=doc;this.isConnected=true;}attachShadow(){this.shadowRoot=new EventTarget();}}
function registerPanel(bytes){
 let Panel;
 const box=vm.createContext({HTMLElement:Host,document:doc,window:{},customElements:{get(){},define(_,element){Panel=element;}},CustomEvent});
 vm.runInContext(bytes,box);assert(Panel);return Panel;
}
const Panel=registerPanel(zone);
function loader(cls,appExpected=localExpected){let registered=cls;const c=vm.createContext({M:{nativeBuild:expected,appPanelBuild:appExpected},customElements:{get(tag){assert.equal(tag,'ps-zone-action');return registered;}}});return {load:vm.runInContext(helper+'\nloadAppNativePanel',c),replace(v){registered=v;}};}
const good=()=>Panel;
const set=(key,value)=>class {static loadedPackageIdentity(){return {...expected,[key]:value};}};
const reject=error=>error?.code==='APP_PANEL_PACKAGE_MISMATCH';
test('exact loaded App class receipt after one import',async()=>{let imports=0;await loader(good()).load(async()=>{imports++;});assert.equal(imports,1);assert.deepEqual(JSON.parse(JSON.stringify(Panel.loadedPackageIdentity())),expected);});
for(const [name,cls] of [['old class',class{}],['missing class',null],['old version',set('version','0.1.0')],['old protocol',set('protocol',-1)],['old backend',set('backend','wrong')],['old frontend',set('frontend','wrong')],['extra property',set('unexpected',true)],['inherited method',class extends (class{static loadedPackageIdentity(){return expected;}}){}],['malformed primitive',class{static loadedPackageIdentity(){return 'old';}}]])test(name+' rejected after one import without mounting',async()=>{let imports=0;await assert.rejects(loader(cls).load(async()=>{imports++;}),reject);assert.equal(imports,1);});
test('held import validates the actual registered class only after settle',async()=>{let imports=0,resolve;const l=loader(good()),sourceReady=new Promise(r=>resolve=r),loading=l.load(()=>{imports++;return sourceReady;});l.replace(set('frontend','wrong'));resolve();await assert.rejects(loading,reject);assert.equal(imports,1);});

// The direct mode must never accept a native-only or incorrect App generation.
const packagedExpected=Object.freeze(JSON.parse(model.match(/const PS_APP_PANEL_BUILD=Object.freeze\((\{[^\n]+\})\);/)[1]));
const zoneMarker=zone.match(/const PS_APP_PANEL_BUILD=Object.freeze\((\{[^\n]+\})\);/);
assert.deepEqual(JSON.parse(JSON.stringify(Panel.loadedAppPackageIdentity())),packagedExpected);
assert.deepEqual(JSON.parse(zoneMarker[1]),packagedExpected);
// A zero source seed is intentionally not a package. Exercise the exact
// registered class method with an inert in-memory generation only, never stamp
// source or claim real asset validation. A final package uses its actual class.
const zeroExpected=Object.freeze({...packagedExpected,generation:'0'.repeat(64)});
const localExpected=/^0{64}$/.test(packagedExpected.generation)?Object.freeze({...packagedExpected,generation:'7'.repeat(64)}):packagedExpected;
const directPanel=localExpected===packagedExpected?Panel:registerPanel(zone.replace(zoneMarker[0],()=>`const PS_APP_PANEL_BUILD=Object.freeze(${JSON.stringify(localExpected)});`));
const zeroPanel=packagedExpected.generation===zeroExpected.generation?Panel:registerPanel(zone.replace(zoneMarker[0],()=>`const PS_APP_PANEL_BUILD=Object.freeze(${JSON.stringify(zeroExpected)});`));
const localSet=(key,value)=>class extends Panel {static loadedPackageIdentity(){return expected;} static loadedAppPackageIdentity(){return {...localExpected,[key]:value};}};
const ownOnly=()=>class {static loadedAppPackageIdentity(){return localExpected;}};
test('direct package uses independent exact App-only receipt, not Native tuple',async()=>{
 let imports=0;await loader(ownOnly()).load(async()=>{imports++;},true);assert.equal(imports,1);
 await loader(directPanel).load(async()=>{imports++;},true);assert.equal(imports,2);
 assert.deepEqual(JSON.parse(JSON.stringify(directPanel.loadedAppPackageIdentity())),localExpected);
});
test('direct App receipt rejects an exact matching all-zero placeholder after one import, legacy default still valid',async()=>{
 let imports=0;assert.deepEqual(JSON.parse(JSON.stringify(zeroPanel.loadedAppPackageIdentity())),zeroExpected);
 await assert.rejects(loader(zeroPanel,zeroExpected).load(async()=>{imports++;},true),reject);assert.equal(imports,1);
 await loader(zeroPanel,zeroExpected).load(async()=>{imports++;});assert.equal(imports,2);
});
for(const [name,cls] of [
 ['native-only',class {static loadedPackageIdentity(){return expected;}}],
 ['stale same version',localSet('generation','f'.repeat(64))],
 ['zero loaded generation',localSet('generation','0'.repeat(64))],
 ['wrong version',localSet('version','0.1.0-alpha.1')],
 ['extra field',localSet('backend','x')],
 ['primitive',class {static loadedPackageIdentity(){return expected;} static loadedAppPackageIdentity(){return 'old';}}],
 ['inherited method',class extends Panel {static loadedPackageIdentity(){return expected;}}],
 ['inherited data',class {static loadedPackageIdentity(){return expected;} static loadedAppPackageIdentity(){return Object.create(localExpected);}}],
 ['getter data',class {static loadedPackageIdentity(){return expected;} static loadedAppPackageIdentity(){return {get version(){throw Error('must not invoke');},generation:localExpected.generation};}}]
])test('direct App receipt rejects '+name+' after one import',async()=>{
 let imports=0;await assert.rejects(loader(cls).load(async()=>{imports++;},true),reject);assert.equal(imports,1);
});
test('direct held import validates actual settled App generation',async()=>{
 let imports=0,resolve;const l=loader(directPanel),sourceReady=new Promise(r=>resolve=r),loading=l.load(()=>{imports++;return sourceReady;},true);
 l.replace(localSet('generation','f'.repeat(64)));resolve();await assert.rejects(loading,reject);assert.equal(imports,1);
});
