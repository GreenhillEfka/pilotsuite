'use strict';
// Closed private adapter for the existing Node producer; no arbitrary owner.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),p=require('../normal_unit_gate_preview/produce_node.cjs');
const panel='scripts/test_app_panel_contract.cjs',wiki='pilotsuite/tests/native_wiki_bundle.test.cjs',geometry='pilotsuite/tests/owning_domain_cluster_geometry.test.cjs';
const fixed={'legacy-panel':[panel,'dfd0cf798bc5027fb35ccb0fe8b7375307cb1dbc6ee477a0ef665e8032378946','current'],'current-panel':[panel,'dfd0cf798bc5027fb35ccb0fe8b7375307cb1dbc6ee477a0ef665e8032378946','current'],'archive-wiki':[wiki,'15af884c7eff2be6d0b8a510cd79bb51a596b2b1fc51316af385c9b0c99ecda4','archive'],'mixed-geometry':[geometry,'04cc9053c5d3541075a0ede7b125287294f4df0a1cbdd9fdc9d5c00cd9a7d32b','current']};
const need=ok=>{if(!ok)throw Error('HOLD_PILOT_NODE_OWNER');};
(async()=>{
 const [id,root,out]=process.argv.slice(2);need(process.argv.length===5&&Object.hasOwn(fixed,id)&&process.versions.node==='24.24.0'&&process.platform==='linux'&&process.arch==='x64');const [entry,pin,origin]=fixed[id];
 const s=fs.lstatSync(out);need(path.isAbsolute(out)&&fs.realpathSync(out)===out&&s.isDirectory()&&s.uid===process.getuid()&&(s.mode&0o777)===0o700);
 const scope=new p.SourceScope(root,{[entry]:pin},origin);const result=await p.executeEntry(scope,entry,{origin});const {eventLog,...data}=result;
 const resultRaw=Buffer.from(p.canonical(data)+'\n'),sha=raw=>crypto.createHash('sha256').update(raw).digest('hex');
 fs.writeFileSync(path.join(out,'result.json'),resultRaw,{flag:'wx',mode:0o600});fs.writeFileSync(path.join(out,'events.log'),eventLog,{flag:'wx',mode:0o600});
 console.log('PILOT_CHILD_TERMINAL_PROTOTYPE_ONLY result='+sha(resultRaw)+' events='+sha(eventLog));process.exitCode=result.complete&&result.outcomes.length>0&&result.outcomes.every(o=>o.outcome==='pass'&&o.subtestFailures===0)?0:1;
})().catch(()=>{console.error('HOLD_PILOT_NODE_OWNER');process.exitCode=2;});
