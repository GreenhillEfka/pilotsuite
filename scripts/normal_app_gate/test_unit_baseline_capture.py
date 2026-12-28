"""Finite inert source/custody canaries; never run actual product owners."""
from pathlib import Path
import hashlib
import os
import subprocess
import tempfile
import unittest
import sys
from unittest.mock import patch

import unit_baseline_capture as b

v=b.v
pilot=b.pilot

class BaselineCallerTests(unittest.TestCase):
    def test_exact_two_roles_registered_rosters_and_no_opaque_methods(self):
        raw=b.MANIFEST.read_bytes();m=v.decode(raw)
        roles=[b.descriptor(m,side) for side in b.SIDES]
        self.assertEqual([x['physicalCustodyKind'] for x in roles],['protected-legacy-full-paired','mixed-comparator'])
        self.assertEqual([(len(x['python']['entries']),len(x['node']['entries'])) for x in roles],[(337,195),(337,201)])
        opaque={r['path'] for r in m['rows'] if r['kind']=='node-command'};self.assertEqual(len(opaque),4)
        for r in roles:self.assertTrue(r['python']['discoverAll']);self.assertFalse(r['python']['methodExecution']);self.assertFalse(opaque&set(r['node']['entries']))
        with self.assertRaises(ValueError):b.descriptor(m,'archive')
        m['rows'].pop()
        with self.assertRaises(ValueError):b.descriptor(m,'candidate')

    def test_node_fixed_index_closed_exact_manifest(self):
        code="""const assert=require('node:assert/strict'),fs=require('node:fs');const a=require(process.argv[1]),raw=fs.readFileSync(process.argv[2]);
for(const [side,n] of [['legacy',195],['candidate',201]]){const r=a.registered(side,raw);assert.equal(r.entries.length,n);assert.equal(a.fixedOwner(side,String(n-1),raw).entry,r.entries[n-1]);for(const x of ['-1','00','x',String(n),'../../x'])assert.throws(()=>a.fixedOwner(side,x,raw));}
assert.throws(()=>a.registered('archive',raw));assert.throws(()=>a.registered('legacy',Buffer.concat([raw,Buffer.from(' ')])));"""
        r=subprocess.run(['node','-e',code,str(b.NODE),str(b.MANIFEST)],check=False,capture_output=True,timeout=10)
        self.assertEqual(r.returncode,0,r.stderr.decode())

    def test_python_discovery_does_not_execute_method(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve();work=root/'work';tests=work/'pilotsuite/tests';tests.mkdir(parents=True);out=root/'out';out.mkdir(mode=0o700)
            path='pilotsuite/tests/test_fixed_baseline_inert_discovery.py';raw=b'import unittest\nclass BaselineInert(unittest.TestCase):\n def test_no_execution(self): raise AssertionError("must not execute")\n';(work/path).write_bytes(raw)
            scope=b.producer.SourceScope(work,{path:v.sha(raw)},'current');prepared=b.producer.prepare(scope,[path],discover_all=True)
            cases=[x.case for x in prepared];self.assertEqual(len(cases),1)
            result={'cases':cases,'methodExecution':False,'side':'legacy'};digest=b.canonical_save(out/'discovery.json',result)
            process=b.PYTHON_MARK+b'result='+digest.encode()+b' methodExecution=false\n';(out/'process.log').write_bytes(process)
            capture={'exitCode':0,'signal':None,'timedOut':False,'outputTruncated':False,'residualGroupDetected':False,'cleanupConfirmed':True,'rawProcessLogBytes':len(process),'rawProcessLogSha256':v.sha(process)}
            self.assertEqual(b.python_result(out,capture,'legacy',[path]),cases)
            with self.assertRaises(ValueError):b.python_result(out,capture,'candidate',[path])
            with self.assertRaises(ValueError):b.python_result(out,capture,'legacy',[path,'pilotsuite/tests/test_absent.py'])
            with self.assertRaises(ValueError):b.python_result(out,{**capture,'exitCode':1},'legacy',[path])
            sys.modules.pop('test_fixed_baseline_inert_discovery',None)

    def test_actual_inert_node_nonpass_and_raw_linkage(self):
        # Real Node events, a real process exit and private raw output; NOT a
        # PilotSuite owner or actual normal baseline. One pass + one fail.
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve();work=root/'work';entry='scripts/test_fixed_baseline_inert.test.cjs';(work/'scripts').mkdir(parents=True);src=work/entry
            raw=b"const {test}=require('node:test');test('inert pass',()=>{});test('inert fail',()=>{throw Error('inert synthetic');});\n";src.write_bytes(raw)
            out=root/'out';out.mkdir(mode=0o700);caller=root/'inert.cjs';caller.write_text("""const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),p=require(process.argv[2]);const [root,out,entry,pin]=process.argv.slice(3);const sha=x=>crypto.createHash('sha256').update(x).digest('hex');(async()=>{const r=await p.executeEntry(new p.SourceScope(root,{[entry]:pin},'current'),entry,{origin:'current'});const {eventLog,...data}=r;const bytes=Buffer.from(p.canonical(data)+'\\n');fs.writeFileSync(path.join(out,'result.json'),bytes,{flag:'wx',mode:0o600});fs.writeFileSync(path.join(out,'events.log'),eventLog,{flag:'wx',mode:0o600});console.log('UNIT_BASELINE_NODE_TERMINAL result='+sha(bytes)+' events='+sha(eventLog));process.exitCode=r.outcomes.every(o=>o.outcome==='pass')?0:1;})().catch(()=>process.exitCode=2);""")
            node=Path(subprocess.check_output(['which','node'],text=True).strip()).resolve();producer=b.ROOT/'scripts/normal_unit_gate_preview/produce_node.cjs'
            cap=pilot.process_capture(str(node),[str(caller),str(producer),str(work),str(out),entry,v.sha(raw)],work,out)
            self.assertEqual(cap['exitCode'],1);self.assertTrue(cap['cleanupConfirmed'])
            cases,outcomes,events,red,digest=b.node_result(out,cap,entry,v.sha(raw));self.assertEqual(len(cases),2);self.assertEqual(red,1);self.assertEqual([o['outcome'] for o in outcomes],['pass','fail'])
            for changed in ({'exitCode':0},{'timedOut':True},{'cleanupConfirmed':False},{'rawProcessLogSha256':'0'*64}):
                with self.assertRaises(ValueError):b.node_result(out,{**cap,**changed},entry,v.sha(raw))
            with self.assertRaises(ValueError):b.node_result(out,cap,'scripts/test_not_this_owner.test.cjs',v.sha(raw))
            with self.assertRaises(ValueError):b.node_result(out,cap,entry,'0'*64)
            # Exact physical final sentinel, not duplicate or earlier output.
            process=(out/'process.log').read_bytes();dup=process+process;(out/'process.log').write_bytes(dup)
            with self.assertRaises(ValueError):b.node_result(out,{**cap,'rawProcessLogSha256':v.sha(dup),'rawProcessLogBytes':len(dup)},entry,v.sha(raw))
            (out/'process.log').write_bytes(process);(out/'events.log').write_bytes(events+b'\n')
            with self.assertRaises(ValueError):b.node_result(out,cap,entry,v.sha(raw))

    def test_ten_ledger_names_exact_not_forged_dual_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve();logs=root/'baseline-logs';logs.mkdir(mode=0o700)
            ids=[r['id'] for r in v.load_transition_policy()['paths']];self.assertEqual(ids,['layout','styx','stock','borrowed','temperature'])
            for side in b.SIDES:
                for name in ids:(logs/f'{side}-{name}.log').write_bytes((side+name).encode())
            self.assertEqual(len(b.logs_for(root)),10)
            (logs/'candidate-styx.log').unlink()
            with self.assertRaises(ValueError):b.logs_for(root)
            (logs/'foreign-styx.log').write_bytes(b'foreign')
            with self.assertRaises(ValueError):b.logs_for(root)

    def test_support_dependency_mismatch_and_explicit_python_slot(self):
        with tempfile.TemporaryDirectory() as tmp:
            work=Path(tmp).resolve();p=work/'scripts';p.mkdir();file=p/'fixture.py';file.write_bytes(b'fixture');pins={'scripts/fixture.py':v.sha(b'fixture')}
            d={'node':{'currentSupportEntries':{'owner':{'currentSupportSourcePins':pins}},'changedOwnerDependencyPins':{}}}
            self.assertEqual(b.pin_dependencies(work,'candidate','owner',d),pins);file.write_bytes(b'changed')
            with self.assertRaises(ValueError):b.pin_dependencies(work,'candidate','owner',d)
        node=Path(subprocess.check_output(['which','node'],text=True).strip()).resolve();tools={'python':pilot.file_identity(sys.executable),'node':pilot.file_identity(node)}
        env=b.capture_env(tools);self.assertEqual(env['PYTHON'],str(Path(sys.executable).resolve()));self.assertIn(str(Path(env['PYTHON']).parent),env['PATH'].split(os.pathsep));self.assertEqual(set(env),{'PATH','PYTHON'})

    def test_unconfirmed_or_missing_actual_capture_keeps_source_and_stops_role(self):
        # Disposable synthetic role only. Exercise the real baseline finally
        # around returned unclean or missing actual process capture.
        for missing in (False,True):
            with tempfile.TemporaryDirectory(prefix='ps-inert-baseline-unsafe-') as name:
                root=Path(name).resolve();holder=root/'pilotsuite-normal-source-inert';holder.mkdir(mode=0o700);receipt=holder/'source-custody.json';receipt.write_bytes(b'actual synthetic');bundle=root/'bundle';bundle.mkdir();m=v.decode(b.MANIFEST.read_bytes());d={'physicalCustodyKind':'protected-legacy-full-paired','pinField':'legacySha256','python':{'entries':['pilotsuite/tests/test_inert.py']},'node':{'entries':['scripts/never-run.cjs']}};before={'inventorySHA256':'a'*64};safety={'processCleanupConfirmed':True,'sourceCleanupConfirmed':True}
                tool=pilot.file_identity(sys.executable)
                def actual(*args):
                    if missing:raise OSError('inert capture unknown')
                    out=args[4];raw=b'inert unconfirmed cleanup\n';pilot.save(out/'process.log',raw);return {'executable':tool,'environmentSha256':'b'*64,'rawProcessLogSha256':v.sha(raw),'rawProcessLogBytes':len(raw),'exitCode':1,'signal':None,'timedOut':False,'outputTruncated':False,'residualGroupDetected':True,'cleanupConfirmed':False,'durationMs':1,'normalGateAuthorized':False}
                progress=b.new_progress();progress['safety']=safety
                with patch.object(b,'descriptor',return_value=d),patch.object(pilot,'prepare_context',return_value=receipt),patch.object(pilot,'verify_context',return_value=before) as verify,patch.object(b,'capture',side_effect=actual) as capture,patch.object(b.custody,'remove_owned') as remove:
                    with self.assertRaises((ValueError,OSError)):b.role_baseline({},'a'*40,m,{},'legacy',root,bundle,0,{},[0],safety,progress=progress)
                    capture.assert_called_once();verify.assert_called_once();remove.assert_not_called();self.assertTrue(receipt.exists());self.assertEqual(safety,{'processCleanupConfirmed':False,'sourceCleanupConfirmed':False})
                    capture_state='NO_VALIDATED_RETURN' if missing else 'RESIDUAL'
                    self.assertEqual(b.hold_line(progress),f'UNIT_ROSTER_BASELINE_HOLD_STAGE PY_DISCOVERY_CAPTURE role=LEGACY legacyPython=0 candidatePython=0 legacyNodes=0 candidateNodes=0 lastCapture={capture_state} processCleanup=UNCONFIRMED sourceCleanup=UNCONFIRMED')

    def test_unknown_toolchain_cleanup_stops_before_canary_or_source_role(self):
        with tempfile.TemporaryDirectory(prefix='ps-inert-baseline-probe-') as name:
            root=Path(name).resolve()
            from contextlib import redirect_stderr
            from io import StringIO
            log=StringIO();first=OSError('inert unknown toolchain /tmp/private secret')
            with patch.object(pilot,'qualified_python'),patch.object(b.contract,'load',return_value={}),patch.object(b,'exact_source',return_value=('a'*40,{})),patch.object(pilot,'qualify_tools',side_effect=first),patch.object(b,'capture') as capture,patch.object(b,'role_baseline') as role,redirect_stderr(log):
                with self.assertRaises(OSError) as exc:b.capture_baselines(root)
                self.assertIs(exc.exception,first)
                capture.assert_not_called();role.assert_not_called();self.assertTrue((root/'source-scratch').is_dir());self.assertFalse((root/'baseline-capture.json').exists())
            self.assertEqual(log.getvalue(),'UNIT_ROSTER_BASELINE_HOLD_STAGE TOOLCHAIN role=NONE legacyPython=0 candidatePython=0 legacyNodes=0 candidateNodes=0 lastCapture=NO_VALIDATED_RETURN processCleanup=UNCONFIRMED sourceCleanup=UNCONFIRMED\n')

    def test_confirmed_clean_failed_terminal_can_recheck_and_remove_owned_source(self):
        with tempfile.TemporaryDirectory(prefix='ps-inert-baseline-clean-') as name:
            root=Path(name).resolve();holder=root/'pilotsuite-normal-source-inert';holder.mkdir(mode=0o700);receipt=holder/'source-custody.json';receipt.write_bytes(b'actual synthetic');bundle=root/'bundle';bundle.mkdir();m=v.decode(b.MANIFEST.read_bytes());d={'physicalCustodyKind':'protected-legacy-full-paired','pinField':'legacySha256','python':{'entries':['pilotsuite/tests/test_inert.py']},'node':{'entries':[]}};before={'inventorySHA256':'a'*64};safety={'processCleanupConfirmed':True,'sourceCleanupConfirmed':True}
            tool=pilot.file_identity(sys.executable);raw=b'inert terminal error\n';cap={'executable':tool,'environmentSha256':'b'*64,'rawProcessLogSha256':v.sha(raw),'rawProcessLogBytes':len(raw),'exitCode':1,'signal':None,'timedOut':False,'outputTruncated':False,'residualGroupDetected':False,'cleanupConfirmed':True,'durationMs':1,'normalGateAuthorized':False}
            progress=b.new_progress();progress['safety']=safety
            with patch.object(b,'descriptor',return_value=d),patch.object(pilot,'prepare_context',return_value=receipt),patch.object(pilot,'verify_context',return_value=before) as verify,patch.object(b,'capture',return_value=cap),patch.object(b,'python_result',side_effect=ValueError('inert terminal invalid')):
                with self.assertRaisesRegex(ValueError,'inert terminal invalid'):b.role_baseline({},'a'*40,m,{},'legacy',root,bundle,0,{},[0],safety,progress=progress)
                self.assertEqual(verify.call_count,2);self.assertFalse(holder.exists());self.assertEqual(safety,{'processCleanupConfirmed':True,'sourceCleanupConfirmed':True})
                self.assertEqual(b.hold_line(progress),'UNIT_ROSTER_BASELINE_HOLD_STAGE PY_DISCOVERY_VALIDATE role=LEGACY legacyPython=0 candidatePython=0 legacyNodes=0 candidateNodes=0 lastCapture=NONZERO processCleanup=CONFIRMED sourceCleanup=CONFIRMED')

    def test_acquisition_marker_counts_only_completed_owner_and_keeps_first_failure(self):
        # Same tiny inert role and real parent sequencing; all owner capture/
        # result and materialization calls are mocked. No test owner executes.
        with tempfile.TemporaryDirectory(prefix='ps-inert-baseline-progress-') as name:
            root=Path(name).resolve();holder=root/'pilotsuite-normal-source-inert';holder.mkdir(mode=0o700)
            receipt=holder/'source-custody.json';receipt.write_bytes(b'actual synthetic');bundle=root/'bundle';bundle.mkdir()
            m=v.decode(b.MANIFEST.read_bytes());changed=set(v.CHANGED_ENTRIES)
            entries=[r['path'] for r in m['rows'] if r['kind']=='node-test' and r['legacySha256'] is not None and r['path'] not in changed][:2]
            self.assertEqual(len(entries),2)
            d={'physicalCustodyKind':'protected-legacy-full-paired','pinField':'legacySha256','python':{'entries':['pilotsuite/tests/test_inert.py']},'node':{'entries':entries}}
            safety={'processCleanupConfirmed':True,'sourceCleanupConfirmed':True};progress=b.new_progress();progress['safety']=safety
            before={'inventorySHA256':'a'*64};tool=pilot.file_identity(sys.executable);raw=b'inert receipt\n'
            cap={'executable':tool,'environmentSha256':'b'*64,'rawProcessLogSha256':v.sha(raw),'rawProcessLogBytes':len(raw),'exitCode':0,'signal':None,'timedOut':False,'outputTruncated':False,'residualGroupDetected':False,'cleanupConfirmed':True,'durationMs':1,'normalGateAuthorized':False}
            def returned(tools,kind,args,workspace,out,deadline):
                b.canonical_save(out/'capture.json',cap);pilot.save(out/('discovery.json' if kind=='python' else 'result.json'),b'{}\n');return cap
            first=ValueError('inert secret /tmp/never-echo')
            first_owner=([{'inert':1}],[{'inert':1}],b'inert events\n',0,'c'*64)
            with patch.object(b,'descriptor',return_value=d),patch.object(pilot,'prepare_context',return_value=receipt),patch.object(pilot,'verify_context',return_value=before) as verify,patch.object(b,'capture',side_effect=returned) as capture,patch.object(b,'python_result',return_value=[{'inert':0}]),patch.object(b,'pin_dependencies',return_value={}),patch.object(b,'node_result',side_effect=[first_owner,first]) as result:
                with self.assertRaises(ValueError) as exc:b.role_baseline({},'a'*40,m,{},'legacy',root,bundle,0,{},[0],safety,progress=progress)
                self.assertIs(exc.exception,first);self.assertEqual(capture.call_count,3);self.assertEqual(result.call_count,2);self.assertEqual(verify.call_count,2);self.assertFalse(holder.exists())
            self.assertEqual(b.hold_line(progress),'UNIT_ROSTER_BASELINE_HOLD_STAGE NODE_VALIDATE role=LEGACY legacyPython=1 candidatePython=0 legacyNodes=1 candidateNodes=0 lastCapture=ZERO processCleanup=CONFIRMED sourceCleanup=CONFIRMED')

    def test_acquisition_marker_closed_values_and_write_failure_preserve_original(self):
        private='inert secret /tmp/never-echo'
        progress=b.new_progress();progress.update(phase=private,role=private,capture=private)
        progress['completed'].update(legacy=196,candidate=private);progress['discovered'].update(legacy=1,candidate=private)
        progress['safety']={'processCleanupConfirmed':private,'sourceCleanupConfirmed':1}
        self.assertEqual(b.hold_line(progress),'UNIT_ROSTER_BASELINE_HOLD_STAGE UNKNOWN role=UNKNOWN legacyPython=0 candidatePython=0 legacyNodes=0 candidateNodes=0 lastCapture=UNKNOWN processCleanup=UNKNOWN sourceCleanup=UNKNOWN')
        # Closed categories are derived only from the actual existing
        # validated capture shape; no signal name or numeric exit is printed.
        cap={'executable':{'path':'/tmp/inert-never-open','sha256':'a'*64,'bytes':1},'environmentSha256':'b'*64,
             'rawProcessLogSha256':'c'*64,'rawProcessLogBytes':1,'exitCode':0,'signal':None,'timedOut':False,
             'outputTruncated':False,'residualGroupDetected':False,'cleanupConfirmed':True,'durationMs':1,'normalGateAuthorized':False}
        for change,category in (({},'ZERO'),({'exitCode':9},'NONZERO'),({'exitCode':None,'signal':'SIGTERM'},'SIGNAL'),
             ({'timedOut':True},'TIMEOUT'),({'outputTruncated':True},'TRUNCATED'),({'residualGroupDetected':True},'RESIDUAL'),({'cleanupConfirmed':False},'UNCLEAN')):
            with self.subTest(category=category):
                actual={**cap,**change};pilot.public_process(actual);progress=b.new_progress();b.observed_capture(progress,actual)
                self.assertEqual(progress['capture'],category);self.assertNotIn('/tmp/inert-never-open',b.hold_line(progress))
        first=OSError(private)
        with patch.object(b,'_capture_baselines',side_effect=first),patch('builtins.print',side_effect=OSError('inert log unavailable')):
            with self.assertRaises(OSError) as exc:b.capture_baselines('/tmp/inert-never-open')
        self.assertIs(exc.exception,first)
        summary=object()
        with patch.object(b,'_capture_baselines',return_value=summary),patch('builtins.print') as printing:
            self.assertIs(b.capture_baselines('/tmp/inert-never-open'),summary);printing.assert_not_called()

    def test_outer_scratch_cleanup_preserves_first_failure_and_confirmed_absence(self):
        from contextlib import ExitStack,redirect_stderr
        from io import StringIO
        cap={'executable':{'path':'/tmp/inert-never-open','sha256':'a'*64,'bytes':1},'environmentSha256':'b'*64,
             'rawProcessLogSha256':'c'*64,'rawProcessLogBytes':1,'exitCode':0,'signal':None,'timedOut':False,
             'outputTruncated':False,'residualGroupDetected':False,'cleanupConfirmed':True,'durationMs':1,'normalGateAuthorized':False}
        tools={'pythonProbe':cap,'nodeProbe':cap,'pythonVersion':'inert','nodeVersion':'inert','python':cap['executable'],'node':cap['executable'],'dependencies':{}}
        # Every qualified tool, child and role here is inert. Real parent
        # sequencing, filesystem checks and output are the subject under test.
        for body_fails,cleanup in ((fails,case) for fails in (True,False) for case in ('metadata-before','metadata-after','iterdir','rmdir','residual','ok')):
            with self.subTest(body_fails=body_fails,cleanup=cleanup),tempfile.TemporaryDirectory(prefix='ps-inert-outer-scratch-') as name:
                root=Path(name).resolve();sources=root/'source-scratch';log=StringIO();first=ValueError('inert first body /tmp/private');second=OSError('inert cleanup /tmp/private');denied=PermissionError('inert denied metadata /tmp/private');calls=[]
                original_lstat=Path.lstat;original_iterdir=Path.iterdir;original_rmdir=Path.rmdir;old_tempdir=tempfile.tempdir
                def lstat(path):
                    if path==sources:
                        calls.append('lstat')
                        if cleanup=='metadata-before' or (cleanup=='metadata-after' and 'rmdir' in calls):raise denied
                    return original_lstat(path)
                def iterdir(path):
                    if path==sources:
                        calls.append('iterdir')
                        if cleanup=='iterdir':raise second
                    return original_iterdir(path)
                def rmdir(path):
                    if path==sources:
                        calls.append('rmdir')
                        if cleanup=='rmdir':raise second
                    return original_rmdir(path)
                def environment(_):
                    if cleanup=='residual':(sources/'inert-retained').write_text('inert')
                    if body_fails:raise first
                    return {}
                def role(p,candidate,m,tools,side,out,bundle,deadline,toolchain,budget,safety,*,progress=None):
                    role_out=out/side;role_out.mkdir();(role_out/'role-capture.json').write_bytes(b'{}\n');(bundle/(side+'.json')).write_bytes(b'{}\n')
                    return {},{'side':side,'before':{'inventorySHA256':'d'*64},'nodeOwners':[]}
                with ExitStack() as stack:
                    for owner,attr,replacement in ((pilot,'qualified_python',{}),(b.contract,'load',{}),(b,'exact_source',('a'*40,{})),
                           (pilot,'qualify_tools',tools),(b,'capture_with_cleanup',cap),(b,'verify_baseline_logs',{'knownHistoricalDiagnosticRed':0,'unexpectedChangedBaselineNonpasses':0}),
                           (pilot,'closed_commit_tree','e'*40)):
                        stack.enter_context(patch.object(owner,attr,return_value=replacement))
                    stack.enter_context(patch.object(b,'capture_env',side_effect=environment));stack.enter_context(patch.object(b,'role_baseline',side_effect=role));stack.enter_context(patch.object(Path,'lstat',lstat));stack.enter_context(patch.object(Path,'iterdir',iterdir));stack.enter_context(patch.object(Path,'rmdir',rmdir));stack.enter_context(redirect_stderr(log))
                    if body_fails:
                        with self.assertRaises(ValueError) as exc:b.capture_baselines(root)
                        self.assertIs(exc.exception,first)
                    elif cleanup in ('metadata-before','metadata-after','iterdir','rmdir'):
                        with self.assertRaises(OSError) as exc:b.capture_baselines(root)
                        self.assertIs(exc.exception,denied if cleanup.startswith('metadata-') else second)
                    elif cleanup=='residual':
                        with self.assertRaisesRegex(ValueError,'HOLD_BASELINE_SOURCE_CLEANUP'):b.capture_baselines(root)
                    else:
                        receipt=b.capture_baselines(root)
                        self.assertIs(receipt['sourceCleanupConfirmed'],True);self.assertIs(receipt['sourceScratchRemoved'],True);self.assertIs(receipt['normalGateAuthorized'],False)
                expected_calls={'metadata-before':['lstat'],'metadata-after':['lstat','iterdir','rmdir','lstat'],
                                'iterdir':['lstat','iterdir'],'rmdir':['lstat','iterdir','rmdir'],'residual':['lstat','iterdir'],'ok':['lstat','iterdir','rmdir','lstat']}
                self.assertEqual(tempfile.tempdir,old_tempdir);self.assertEqual(calls,expected_calls[cleanup])
                self.assertEqual(sources.exists(),cleanup not in ('ok','metadata-after'));self.assertEqual((root/'baseline-capture.json').exists(),not body_fails and cleanup=='ok');self.assertTrue((root/'bundle/entrypoints.json').is_file())
                if body_fails or cleanup!='ok':
                    phase='TOOLCHAIN_BIND' if body_fails else 'SOURCE_SCRATCH'
                    confirmed='CONFIRMED' if cleanup=='ok' else 'UNCONFIRMED'
                    self.assertEqual(log.getvalue(),f'UNIT_ROSTER_BASELINE_HOLD_STAGE {phase} role=NONE legacyPython=0 candidatePython=0 legacyNodes=0 candidateNodes=0 lastCapture=ZERO processCleanup=CONFIRMED sourceCleanup={confirmed}\n')
                else:self.assertEqual(log.getvalue(),'')

if __name__=='__main__':unittest.main()
