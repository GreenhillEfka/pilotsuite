'use strict';
// Closed whole-owner call into the existing Node event producer. A numeric
// occurrence selects only a registered baseline owner, never caller argv.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const p=require('../normal_unit_gate_preview/produce_node.cjs');
const manifestFile=path.resolve(__dirname,'../normal_unit_gate_preview/entrypoints.json');
const sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
const MANIFEST='124f4a5f2244f106817379697b101d37e9f7b745024b3a99451e7f8abf8e4571';
const need=ok=>{if(!ok)throw Error('HOLD_BASELINE_NODE_OWNER');};
function registered(side,raw){
 need(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=16*1024*1024&&sha(raw)===MANIFEST&&['legacy','candidate'].includes(side));
 const m=JSON.parse(raw),pins=p.pinsFor(m,side==='legacy'?'legacy':'current'),entries=Object.keys(pins);
 need(entries.length===(side==='legacy'?195:201)&&entries.every((e,i)=>i===0||entries[i-1]<e));
 return {pins,entries};
}
function fixedOwner(side,ordinal,raw){
 const {pins,entries}=registered(side,raw);need(typeof ordinal==='string'&&/^(?:0|[1-9][0-9]{0,2})$/.test(ordinal));
 const i=Number(ordinal);need(i<entries.length);return {pins,entry:entries[i]};
}
async function main(args){
 need(args.length===4&&process.versions.node==='24.24.0'&&process.platform==='linux'&&process.arch==='x64');
 const [side,ordinal,root,out]=args,{pins,entry}=fixedOwner(side,ordinal,fs.readFileSync(manifestFile));
 const s=fs.lstatSync(out);
 need(path.isAbsolute(out)&&fs.realpathSync(out)===out&&s.isDirectory()&&s.uid===process.getuid()&&(s.mode&0o777)===0o700&&out!==root&&!out.startsWith(root+path.sep)&&!root.startsWith(out+path.sep));
 const scope=new p.SourceScope(root,pins,'current');
 const result=await p.executeEntry(scope,entry,{origin:'current'}),{eventLog,...data}=result;
 const resultRaw=Buffer.from(p.canonical(data)+'\n');
 need(resultRaw.length<=16*1024*1024&&eventLog.length<=64*1024*1024);
 fs.writeFileSync(path.join(out,'result.json'),resultRaw,{flag:'wx',mode:0o600});
 fs.writeFileSync(path.join(out,'events.log'),eventLog,{flag:'wx',mode:0o600});
 console.log('UNIT_BASELINE_NODE_TERMINAL result='+sha(resultRaw)+' events='+sha(eventLog));
 // Deliberate nonpass is actual RED, not a missing-registration shortcut.
 // Outer verifies the terminal and raw event records even when exit is 1.
 return result.complete&&result.outcomes.length>0&&result.outcomes.every(o=>o.outcome==='pass'&&o.subtestFailures===0)?0:1;
}
module.exports={registered,fixedOwner};
if(require.main===module)main(process.argv.slice(2)).then(rc=>{process.exitCode=rc;}).catch(()=>{console.error('HOLD_BASELINE_NODE_OWNER');process.exitCode=2;});
