'use strict';
// Source/inert metadata and import-boundary canary only; no browser is loaded.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {resolvePinnedPlaywright}=require('./check_app_direct_lab.cjs');
const entry='/qualified/playwright/index.js',core='/qualified/playwright-core/index.js';
function fixture(overrides={}){
 const calls=[],metadata=[];
 const io={readFileSync(file){metadata.push(file);return JSON.stringify(file===path.join(path.dirname(entry),'package.json')?{name:'playwright',version:'1.62.1',...overrides.entry}:{name:'playwright-core',version:'1.62.1',...overrides.core});}};
 const resolve=(spec,from)=>{calls.push([spec,from]);if(overrides.missing===spec)throw Error('missing');
  if(spec==='playwright-core')return overrides.coreFile||core;
  if(spec==='playwright'||spec===entry)return overrides.entryFile||entry;
  throw Error('foreign');};
 return {calls,metadata,lookup:env=>resolvePinnedPlaywright(env,io,resolve)};
}
test('same existing exact external package and core, no WebKit metadata or import',()=>{
 for(const env of [{},{PILOTSUITE_PLAYWRIGHT:entry}]){
  const f=fixture(),r=f.lookup(env);
  assert.deepEqual(r,{entry,core,problem:null});
  assert.deepEqual(f.calls,[[env.PILOTSUITE_PLAYWRIGHT||'playwright',undefined],['playwright-core',entry]]);
  assert.deepEqual(f.metadata,[path.join(path.dirname(entry),'package.json'),path.join(path.dirname(core),'package.json')]);
 }
});
test('missing explicit, foreign or mismatched package/core cannot fall back',()=>{
 const negatives=[
  [{missing:entry},{PILOTSUITE_PLAYWRIGHT:entry},'playwright not resolved from runner'],
  [{missing:'playwright-core'},{PILOTSUITE_PLAYWRIGHT:entry},'playwright-core not resolved from playwright'],
  [{},{PILOTSUITE_PLAYWRIGHT:'/foreign/index.js'},'playwright not resolved from runner'],
  [{entry:{version:'1.62.0'}},{},'playwright requires 1.62.1'],
  [{entry:{name:'unrelated'}},{},'playwright requires 1.62.1'],
  [{core:{version:'1.61.0'}},{},'playwright-core requires 1.62.1'],
  [{core:{name:'foreign'}},{},'playwright-core requires 1.62.1'],
  [{coreFile:'/qualified/playwright-core/not-index.js'},{},'playwright-core requires 1.62.1']
 ];
 for(const [overrides,env,problem] of negatives){const f=fixture(overrides),r=f.lookup(env);assert.equal(r.problem,problem);assert.equal(r.entry,undefined);}
 const f=fixture({missing:entry});f.lookup({PILOTSUITE_PLAYWRIGHT:entry});assert.deepEqual(f.calls,[[entry,undefined]]);
});
test('actual selection import uses only checked entry and fails before fixture body',()=>{
 const source=fs.readFileSync(path.join(__dirname,'test_selection_browser.cjs'),'utf8');
 const prefix=source.slice(0,source.indexOf("const fs = require('node:fs/promises');"));
 assert(prefix.includes('const {chromium} = selectionPlaywright();'));
 const load=new Function('require','process',prefix+'\nreturn chromium;');
 const f=fixture(),token={syntheticChromium:true},imports=[];
 const scopedRequire=spec=>{imports.push(spec);if(spec==='./check_app_direct_lab.cjs')return {resolvePinnedPlaywright:f.lookup};
  if(spec===entry)return {chromium:token};throw Error('foreign import');};
 assert.equal(load(scopedRequire,{env:{PILOTSUITE_PLAYWRIGHT:entry,PLAYWRIGHT:'/unrelated'}}),token);
 assert.deepEqual(imports,['./check_app_direct_lab.cjs',entry]);
 const missing=fixture({missing:entry}),blocked=[];
 assert.throws(()=>load(spec=>{blocked.push(spec);if(spec==='./check_app_direct_lab.cjs')return {resolvePinnedPlaywright:missing.lookup};throw Error('must not import');},{env:{PILOTSUITE_PLAYWRIGHT:entry}}),/HOLD: exact Playwright 1.62.1/);
 assert.deepEqual(blocked,['./check_app_direct_lab.cjs']);
});
