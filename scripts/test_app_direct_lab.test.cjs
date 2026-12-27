'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {inspect,browser,space,probe}=require('./check_app_direct_lab.cjs');

function fixture(mac=false) {
  const platform=mac?'darwin':'linux', arch=mac?'arm64':'x64';
  const common={platform,arch:mac?'arm64':'x86_64',implementation:'cpython',bits:64,python:mac?'3.14.9':'3.14.11'};
  const core={...common,core:'2026.12.3',frontend:'20261125.7',aiohttp:'3.14.5',recorder:true};
  const app={...common,aiohttp:'3.13.5'};
  const meta={revision:'2336',name:'webkit',revisionOverrides:{'mac14-arm64':'2251'}};
  const io={readFileSync:p=>JSON.stringify(p.endsWith('browsers.json')?{browsers:[meta]}:
    {name:p.split('/')[1],version:'1.62.1'}),realpathSync:p=>p,
    statSync:()=>({isFile:()=>true,size:5}),accessSync:()=>{}};
  return {env:{HA_PROTOCOL_PYTHON:'c',PYTHON:'a',PLAYWRIGHT_BROWSERS_PATH:'/fake'},
    host:{platform,arch,versions:{node:'24.24.0'},availableMemory:()=>2**30},
    system:{release:()=>mac?'23.0':'6.0',tmpdir:()=>'/tmp'},disk:()=>({bytes:2**29}),
    py:key=>({a:app,c:core})[key],web:(...args)=>browser(...args,io,name=>'/'+name+'/index.js'),
    core,app,meta,io};
}

test('two distinct inventories, never a run receipt',()=>{
  for (const mac of [false,true]) {
    const f=fixture(mac), r=inspect(mac,f);
    assert.equal(r.status,'INVENTORY_ONLY');
    assert.deepEqual(r.freeMiB,{temp:512,ram:1024});
    assert.equal(r.mode,mac?'mac-arm64-compat-only':'linux-x64-exact');
    assert.equal(inspect(!mac,f).status,'HOLD');
  }
});

test('each missing or wrong pin blocks independently',()=>{
  for (const change of [
    f=>f.core.python='3.14.9',f=>f.app.python='3.13.5',f=>f.app.arch='arm64',f=>f.host.versions.node='24.23.0',
    f=>f.core.core='2026.12.2',f=>f.core.frontend='missing',f=>f.core.recorder=false,
    f=>f.app.aiohttp=f.core.aiohttp,f=>f.env.PYTHONOPTIMIZE='1',f=>delete f.env.HA_PROTOCOL_PYTHON,
    f=>f.io.readFileSync=()=>'{}',f=>f.io.statSync=()=>({isFile:()=>false}),
    f=>f.env.PLAYWRIGHT_HOST_PLATFORM_OVERRIDE='linux',f=>f.meta.revision='2335',f=>f.env.PILOTSUITE_WEBKIT_PATH='/other',
    f=>f.io.realpathSync=p=>p.replace('2336','2335'),f=>f.io.accessSync=()=>{throw Error();},
    f=>f.disk=()=>({bytes:0}),f=>f.disk=()=>({bytes:2**29,reason:'temp read only'}),
    f=>f.host.availableMemory=()=>NaN,f=>f.floors={temp:'513'},f=>f.floors={ram:'1025'}
  ]) {
    const f=fixture();change(f);
    assert.equal(inspect(false,f).status,'HOLD',String(change));
  }
  const f=fixture(true);delete f.meta.revisionOverrides['mac14-arm64'];
  assert.equal(inspect(true,f).status,'HOLD');
});

test('temp uses available blocks and access metadata only',()=>{
  const io={statSync:()=>({isDirectory:()=>true}),accessSync:()=>{},
    statfsSync:()=>({bavail:2,bsize:4096,bfree:30})};
  assert.deepEqual(space('/tmp',io),{bytes:8192});
  io.accessSync=()=>{throw Object.assign(Error('private path'),{code:'EROFS'});};
  assert.deepEqual(space('/tmp',io),{bytes:8192,reason:'temp not writable/searchable EROFS'});
});

test('isolated Python metadata adapter, synthetic Recorder dependencies only',()=>{
  const fake=String.raw`
import importlib.metadata as md, pathlib, sys, types
md.distributions=lambda name,path: [types.SimpleNamespace(version='1.2')] * int(sys.argv[2])
pathlib.Path.is_file=lambda self: True
pathlib.Path.read_text=lambda self: '{"requirements":["fake==1.2"]}'
`;
  for(const n of ['0','1','2']) {
    const r=JSON.parse(execFileSync('python3',['-IBS','-c',fake+probe,'core',n],{encoding:'utf8'}));
    assert.equal(r.recorder,n==='1');
    assert.equal(r.core,['missing','1.2','duplicate'][n]);
  }
});

test('temp budget covers both Node TMP and Python TEMP unless TMPDIR wins',()=>{
  const f=fixture(),seen=[];
  Object.assign(f.env,{TMP:'/big',TEMP:'/small'});
  f.system.tmpdir=()=>f.env.TMPDIR||f.env.TMP;
  f.disk=dir=>{seen.push(dir);return {bytes:(dir==='/small'?1:512)*1048576};};
  f.floors={temp:'64'};
  const r=inspect(false,f);
  assert.equal(r.status,'HOLD');
  assert.equal(r.freeMiB.temp,1);
  assert.deepEqual(r.hold,['temp below 64 MiB']);
  assert.deepEqual(seen,['/big','/small']);
  seen.length=0;f.env.TMPDIR='/common';
  assert.equal(inspect(false,f).status,'INVENTORY_ONLY');
  assert.deepEqual(seen,['/common']);
});

test('active PWDEBUG cannot qualify a WPE-only inventory',()=>{
  for(const key of ['PWDEBUG','npm_config_pwdebug','npm_package_config_pwdebug']){
    const f=fixture();
    f.env[key]='1';
    assert.equal(inspect(false,f).status,'HOLD',key);
    f.env[key]='false';
    assert.equal(inspect(false,f).status,'INVENTORY_ONLY');
  }
  const f=fixture();
  Object.assign(f.env,{PWDEBUG:'0',npm_config_pwdebug:'1'});
  assert.equal(inspect(false,f).status,'INVENTORY_ONLY');
});

test('automatic WebKit special revision requires an explicit pinned executable',()=>{
  const f=fixture(),read=f.io.readFileSync;
  f.meta.revisionOverrides['ubuntu20.04-x64']='2092';
  let release='ID=ubuntu\nVERSION_ID="20.04"';
  f.io.readFileSync=p=>p==='/etc/os-release'?release:read(p);
  assert.equal(inspect(false,f).status,'HOLD');
  f.env.PILOTSUITE_WEBKIT_PATH='/fake/webkit-2336/pw_run.sh';
  assert.equal(inspect(false,f).status,'INVENTORY_ONLY');
  f.env.PILOTSUITE_WEBKIT_PATH='/fake/webkit_ubuntu20.04_x64_special-2092/pw_run.sh';
  assert.equal(inspect(false,f).status,'HOLD');
  delete f.env.PILOTSUITE_WEBKIT_PATH;
  release='ID=linuxmint\nVERSION_ID=20.3';
  assert.equal(inspect(false,f).status,'HOLD');
  release='ID=ubuntu\nVERSION_ID="24.04"';
  assert.equal(inspect(false,f).status,'INVENTORY_ONLY');
});
