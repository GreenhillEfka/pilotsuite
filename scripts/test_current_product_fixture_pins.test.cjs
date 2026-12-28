'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
// Exercise actual fixture pin producers only; never start browser/Core or
// admit a request. Old reference modes remain outside the selected guard.
const source=fs.readFileSync(path.join(__dirname,'test_app_direct_stock_cockpit_browser.cjs'),'utf8');
const packageDir=path.join(__dirname,'../pilotsuite/pilotsuite'),raw=fs.readFileSync(path.join(packageDir,'app_asset_identity.json'));
const slice=(a,b)=>{const start=source.indexOf(a),end=source.indexOf(b,start);assert(start>=0&&end>start);return source.slice(start,end);};
const literalLine=name=>{const line=source.split('\n').filter(l=>l.startsWith('const '+name+'='));assert.equal(line.length,1);return line[0];};
const toPlain=value=>JSON.parse(JSON.stringify(value));
const gate=vm.runInNewContext([literalLine('styxModulePin'),slice('const currentFixtureAssetIdentity=','const miniMode='),literalLine('journeyAssetPins'),literalLine('currentMiniPinSource'),slice('const houseSharedPinSource=','function houseSharedReceipt('),literalLine('rolePhase')].join('\n')+'\n;({styxModulePin,currentFixtureAssetIdentity,exactCurrentFixtureMetadata,journeyAssetPins,currentMiniPinSource,houseSharedPinSource,roleGeneration})',{assert,Buffer,require});
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
test('current fixture metadata binds the complete exact product digest and all 137 asset bytes',()=>{
 const meta=toPlain(gate.exactCurrentFixtureMetadata(raw)),id=toPlain(gate.currentFixtureAssetIdentity);
 assert.equal(digest(raw),id.sha256);assert.equal(meta.sha256,id.manifest);assert.equal(meta.panel_sha256,id.panel);assert.equal(gate.roleGeneration,id.generation);
 assert.equal(meta.files.length,137);for(const row of meta.files){const bytes=fs.readFileSync(path.join(packageDir,'web',row.path));assert.equal(bytes.length,row.bytes,row.path);assert.equal(digest(bytes),row.sha256,row.path);}
});
test('actual selected Styx, journey, Mini and House named map pins match current manifest and payload exactly',()=>{
 const meta=toPlain(gate.exactCurrentFixtureMetadata(raw)),matches=(name,pin)=>{
  const value=toPlain(pin);assert.deepEqual(meta.files.filter(row=>row.path===name),[{path:name,...value}]);const bytes=fs.readFileSync(path.join(packageDir,'web',name));assert.deepEqual({bytes:bytes.length,sha256:digest(bytes)},value);};
 matches('app-panel/styx_conversation_workspace.js',gate.styxModulePin);
 for(const [name,pin] of gate.journeyAssetPins)matches(name.slice('assets/'.length),pin);
 for(const [name,pin] of Object.entries(gate.currentMiniPinSource))matches(name,pin);
 for(const [name,pin] of Object.entries(gate.houseSharedPinSource))matches(name,pin);
});
test('altered bytes, identical-length stale generation and fabricated manifest metadata never qualify current fixture',()=>{
 const old=toPlain(gate.exactCurrentFixtureMetadata(raw));
 for(const bad of [Buffer.concat([raw,Buffer.from(' ')]),Buffer.from(raw.toString().replace(gate.currentFixtureAssetIdentity.generation,'0'.repeat(64))),
  Buffer.from(raw.toString().replace(gate.currentFixtureAssetIdentity.manifest,'f'.repeat(64))),Buffer.from(raw.toString().replace('workspace.js','workspacE.js')),
  Buffer.from(JSON.stringify(old)),raw.toString(),null])assert.throws(()=>gate.exactCurrentFixtureMetadata(bad));
 assert.equal(source.match(/exactCurrentFixtureMetadata\(fs\.readFileSync\(path\.join\(/g)?.length,6);
 // The two old dynamic observation/ownerless readers are not remapped.
 assert(source.includes("JSON.parse(fs.readFileSync(path.join(packageDir,'app_asset_identity.json'),'utf8'))"));
 assert(source.includes("JSON.parse(fs.readFileSync(path.join(root,'pilotsuite/pilotsuite/app_asset_identity.json'),'utf8'))"));
});
