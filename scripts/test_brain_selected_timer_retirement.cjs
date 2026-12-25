'use strict';
// Executes the actual selected-scope retirement and live timer scheduling
// source in a minimal isolated harness. The genuine stock App r9 fixture
// separately proves exact current registry event and physical socket traffic.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const file='custom_components/pilotsuite_single_action/zone.js';
const source=process.env.PROBE_BASE_SOURCE?execFileSync('git',['show',process.env.PROBE_BASE_SOURCE+':'+file],{cwd:path.resolve(__dirname,'..'),encoding:'utf8'}):fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
const extract=(start,finish)=>{const a=source.indexOf(start),b=source.indexOf(finish,a);assert(a>=0&&b>a);return source.slice(a,b)};
const invalidate=extract('      const invalidateOriginal=()=>{','      const drill=async');
const scan=extract('        const scan=async(watch)=>{','        selectHistoricalZone=anchor=>{');
const anchor='binary_sensor.fixture_zone',other='binary_sensor.other';
const build=()=>new Function('assert','anchor','other',`let originalDrill={anchor},nativeOriginalScope={},originalScope={},mediaScope={},sensorImpactScope={},timerScope={anchor,timers:['timer.fixture'],ticket:null,current:()=>true};timerScope.ticket=originalDrill;
 const host={isConnected:true,querySelectorAll:()=>[]},originalStatus={},seq=1;let retired=0,stopped=0,reads=0,cleared=0,scheduled=0,manual=0,viewAnchor=anchor;
 const clearOperation=()=>{},stopDrillRegistry=()=>stopped++,closeEntityDetails=()=>{},allowRead=()=>retired++,snapshots=new Map(),startupGeneration=0;
 let capture=0,timer=null,timerFeed=null,pendingRefresh=null,readingRuns=false;
 const doc={hidden:false},document=doc,region={isConnected:true},read={disabled:false},live={setAttribute(){},getAttribute(){return 'true'}},select={value:anchor},caption={},result={replaceChildren(){},append(){}},setJump=()=>{};
 const brain={beginActivePaths(){},clearActivePaths(){},clearRun(){cleared++},showRecentRuns(){},showRun(){},showActivePaths(){}};
 const reset=()=>{capture++;clearTimeout(timer);timer=null;timerFeed=null;pendingRefresh=null;brain.clearRun()};
 const pauseSelectedObservation=value=>{if(viewAnchor!==value)return false;reset();return true;};
 const runAuthority=()=>true,readSnapshot=async()=>{reads++;return {runs:[],activePaths:[]};};
 const fixture={seq,offline:false,ha:{states:{}},workspaceRunObservation:()=>({hasBaseline:true,observe:()=> 'empty',lost(){}}),currentBrainActivePaths:()=>[],brainTimerEventMarkers:(_timers,states)=>new Map(states.marker?[['timer.fixture',states.marker]]:[])};
 const inAppShell=true;
 return (function(){${invalidate}
 ${scan}
 return {start:()=>scan(true),manual:()=>scan(false),retire:()=>invalidateOriginal(),feed:marker=>timerFeed?.({marker}),replace:()=>{const old=timerScope;timerScope={anchor,timers:old.timers,ticket:{anchor},current:()=>true};},setOther:()=>{viewAnchor=other;select.value=other;},stats:()=>({retired,stopped,reads,cleared,scope:!!timerScope,feed:!!timerFeed}),reset};}).call(fixture);`);
(async()=>{
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 const dead=build()(assert,anchor,other);await dead.start();assert.equal(dead.stats().reads,1);dead.feed('old');dead.retire();dead.feed('new');await wait(1500);
 assert.equal(dead.stats().retired,1);assert.equal(dead.stats().stopped,1);
 assert.equal(dead.stats().reads,1,'withdrawn selected drill never wakes a stale read');assert.equal(dead.stats().scope,false);assert.equal(dead.stats().feed,false);
 const live=build()(assert,anchor,other);await live.start();live.feed('base');live.feed('new');await wait(1500);assert.equal(live.stats().reads,2,'current exact timer wakes once');live.feed('new');await wait(350);assert.equal(live.stats().reads,2);live.reset();
 const replaced=build()(assert,anchor,other);await replaced.start();replaced.feed('base');replaced.feed('queued');replaced.replace();await wait(1500);assert.equal(replaced.stats().reads,1,'queued old timer scope never wakes after replacement');replaced.reset();
 const standalone=build()(assert,anchor,other);standalone.setOther();await standalone.manual();standalone.retire();assert.equal(standalone.stats().reads,1,'independent deliberate manual read remains independent');standalone.reset();
 console.log('Extracted current selected timer: retirement clears scope/feed, one exact current timer wake, duplicate none, queued old scope discarded, independent manual scan preserved');
})().catch(err=>{console.error(err);process.exitCode=1;});
