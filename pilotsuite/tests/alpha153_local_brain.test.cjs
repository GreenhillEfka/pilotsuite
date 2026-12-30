'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {createHash}=require('node:crypto');

test('local WebKit verifies all brain assets using native Fetch integrity without SubtleCrypto',async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'crypto');
  t.after(()=>Object.defineProperty(globalThis,'crypto',original));
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:{}});
  const seen=new Set();
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const data=readFileSync(new URL('./app-panel/'+url.pathname.split('/').pop(),url));
    assert.equal(options.integrity,'sha256-'+createHash('sha256').update(data).digest('base64'));
    assert.equal(options.mode,'same-origin');
    assert.equal(options.redirect,'error');
    seen.add(url.href);
    return new Response(data);
  });
  const {anatomicalRegions}=await import('../pilotsuite/web/brain-atlas.mjs?local');
  const shapes=(await anatomicalRegions()).filter(row=>row.shape).map(row=>row.shape);
  assert.equal(new Set(shapes).size,13);
  assert.equal(seen.size,3);
});

test('brain stays closed without a supported file verifier',async t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'crypto');
  t.after(()=>Object.defineProperty(globalThis,'crypto',original));
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:{}});
  const request=Object.getOwnPropertyDescriptor(globalThis,'Request');
  t.after(()=>Object.defineProperty(globalThis,'Request',request));
  Object.defineProperty(globalThis,'Request',{configurable:true,value:class {}});
  const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail('unverified request'));
  const {anatomicalRegions}=await import('../pilotsuite/web/brain-atlas.mjs?noVerifier');
  await assert.rejects(anatomicalRegions(),/geometry verifier/);
  assert.equal(fetch.mock.callCount(),0);
});
