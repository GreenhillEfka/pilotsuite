"""Inert finite public projection canaries; never run actual owner registry."""
from copy import deepcopy
import unittest
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import unit_baseline_qualification as q
v=q.v

class ProjectionTests(unittest.TestCase):
    def setUp(self):
        self.manifest=v.decode(q.baseline.MANIFEST.read_bytes());self.paths=v.validate_manifest(self.manifest)
        self.js=next(p for p,r in self.paths.items() if r['kind']=='node-test' and r['legacySha256'] is not None)
        self.py=next(p for p,r in self.paths.items() if r['kind']=='python-unittest')
    def case(self,p,identity):
        pin=self.paths[p]['currentSha256'];return {'entry':p,'entrySha256':pin,'declared':p,'declaredSha256':pin,'identity':identity}
    def outcome(self,c,status):
        return {'key':v.case_key(c),'entrySha256':c['entrySha256'],'declaredSha256':c['declaredSha256'],'sourceOrigin':'current','started':1,'finished':1,'outcome':status,'subtestFailures':0}
    def test_dynamic_names_and_private_like_strings_never_echoed(self):
        name='synthetic confidential /tmp/actual-secret-context HA actor private 192.0.2.1 http://private.example'
        c=self.case(self.js,{'names':[name],'line':1,'column':2,'ordinal':1})
        r=q.case_projection(c,self.paths,'candidate',0,self.outcome(c,'fail'))
        self.assertEqual(r['key'],v.case_key(c));self.assertEqual(r['terminal'],'fail');self.assertEqual(r['identityNameSha256'],v.digest([name]));self.assertEqual(r['line'],1)
        body=v.canonical(q.owner_chunks('candidate',self.js,c['entrySha256'],'node-test',[r],'a'*64))
        for text in (name,'actual-secret-context','192.0.2.1','private.example','rawLogSha256'):
            self.assertNotIn(text.encode(),body)
        self.assertEqual(set(r),{'key','declared','declaredSha256','identitySha256','identityNameSha256','inventoryIndex','ordinal','line','column','terminal'})
    def test_python_discovery_no_terminal_credit_or_raw_identity(self):
        c=self.case(self.py,{'caseId':'SyntheticPrivateName.test_inert','ordinal':2})
        r=q.case_projection(c,self.paths,'candidate',3)
        self.assertEqual(r['terminal'],q.DISCOVERY);self.assertEqual(r['ordinal'],2);self.assertNotIn('line',r);self.assertNotIn(b'SyntheticPrivateName',v.canonical(r))
        with self.assertRaises(ValueError):q.case_projection(c,self.paths,'candidate',3,self.outcome(c,'pass'))
        row=q.owner_chunks('candidate',self.py,c['entrySha256'],'python-unittest',[r],None)[0]
        self.assertIsNone(row['normalizedResultSha256']);self.assertEqual(row['terminalCounts'],{q.DISCOVERY:1})
    def test_foreign_unregistered_hash_source_kind_and_terminal_denied(self):
        c=self.case(self.js,{'names':['public synthetic'],'line':1,'column':1,'ordinal':1});o=self.outcome(c,'pass')
        for k,x in [('entry','scripts/foreign.test.cjs'),('declared','/private/real.test.cjs'),('entrySha256','0'*64),('declaredSha256','1'*64),('declared',self.py)]:
            bad={**c,k:x}
            with self.assertRaises(ValueError):q.case_projection(bad,self.paths,'candidate',0,o)
        for k,x in [('terminal','invented'),('outcome','done'),('sourceOrigin','archive'),('key','0'*64),('started',0)]:
            bad={**o,k:x}
            with self.assertRaises(ValueError):q.case_projection(c,self.paths,'candidate',0,bad)
        for k,x in [('line',-1),('column',9000),('ordinal',False),('names',[])]:
            bad={**c,'identity':{**c['identity'],k:x}}
            with self.assertRaises(ValueError):q.case_projection(bad,self.paths,'candidate',0,self.outcome(bad,'pass'))
        with self.assertRaises(ValueError):q.case_projection(c,self.paths,'archive',0,o)
    def test_bounded_ordered_chunks_and_status_ledger(self):
        cases=[]
        for i in range(129):
            c=self.case(self.js,{'names':['dynamic inert name',str(i)],'line':1,'column':1,'ordinal':1});cases.append(q.case_projection(c,self.paths,'candidate',i,self.outcome(c,'skip' if i==3 else 'pass')))
        rows=q.owner_chunks('candidate',self.js,self.paths[self.js]['currentSha256'],'node-test',cases,'c'*64)
        self.assertEqual([x['chunkIndex'] for x in rows],[0,1,2]);self.assertEqual([len(x['cases']) for x in rows],[64,64,1]);self.assertEqual([x['chunkCount'] for x in rows],[3]*3)
        self.assertEqual([x for r in rows for x in r['cases']],cases);self.assertEqual(rows[0]['terminalCounts'],{'pass':128,'skip':1})
        raw,header=q.checked_lines(rows,{'schema':q.SCHEMA,'normalGateAuthorized':False});self.assertEqual(len(raw),3);self.assertNotIn(b'dynamic inert name',b''.join(raw))
        with self.assertRaises(ValueError):q.checked_lines([{'unsafe':'x'*q.MAX_LINE}],{})
        with self.assertRaises(ValueError):q.checked_lines([{'unsafe':'x'*60000}]*160,{})
    def test_exact_key_digest_order_and_node_red_kept(self):
        c=self.case(self.js,{'names':['one'],'line':10,'column':2,'ordinal':1});other={**c,'identity':{**c['identity'],'ordinal':2}}
        rows=[q.case_projection(c,self.paths,'candidate',7,self.outcome(c,'fail')),q.case_projection(other,self.paths,'candidate',8,self.outcome(other,'pass'))]
        result=q.owner_chunks('candidate',self.js,c['entrySha256'],'node-test',rows,'d'*64)[0]
        self.assertNotEqual(rows[0]['key'],rows[1]['key']);self.assertEqual(result['ownerCaseRosterSHA256'],v.digest([x['key'] for x in rows]));self.assertEqual(result['terminalCounts'],{'fail':1,'pass':1})
        self.assertEqual([x['inventoryIndex'] for x in result['cases']],[7,8]);self.assertEqual(result['normalizedResultSha256'],'d'*64)

    def fabricated_full_projection(self):
        # Construct only a finite *fabricated* projection over the actual
        # registered source roster (no product execution, no actual credit).
        rows=[];roles=[]
        for side in q.baseline.SIDES:
            field='legacySha256' if side=='legacy' else 'currentSha256';d=q.baseline.descriptor(self.manifest,side);keys=[];index=0
            for kind,owners in (('python-unittest',d['python']['entries']),('node-test',d['node']['entries'])):
                for entry in owners:
                    p=self.paths[entry][field];ident={'caseId':'synthetic.test_inert','ordinal':1} if kind=='python-unittest' else {'names':['synthetic'],'line':1,'column':1,'ordinal':1}
                    known=side=='candidate' and entry==v.STYX_CHANGED
                    if known:ident['names']=[v.STYX_OLD_FOUR_WAY]
                    c={'entry':entry,'entrySha256':p,'declared':entry,'declaredSha256':p,'identity':ident}
                    item=q.case_projection(c,self.paths,side,index,None if kind=='python-unittest' else self.outcome(c,'fail' if known else 'pass'));index+=1;keys.append(item['key']);items=[item]
                    if side=='legacy' and entry==d['python']['entries'][0]:
                        c={**c,'identity':{**ident,'ordinal':2}};item=q.case_projection(c,self.paths,side,index);index+=1;keys.append(item['key']);items.append(item)
                    rows.extend(q.owner_chunks(side,entry,p,kind,items,None if kind=='python-unittest' else 'e'*64))
            roles.append({'side':side,'sourceCommit':self.manifest[side]['commit'],'sourceTree':self.manifest[side]['tree'],'caseCount':len(keys),'inventoryCaseRosterSHA256':v.digest(keys),'pythonOwnerCount':len(d['python']['entries']),'nodeOwnerCount':len(d['node']['entries']),'actualNodeNonpasses':1 if side=='candidate' else 0,'pythonExecutionClaimed':False})
        header={'schema':q.SCHEMA,'status':'ACTUAL_ROSTER_REVIEW_REQUIRED_NOT_PLAN_OR_GATE','candidateCommit':'a'*40,'candidateTree':'b'*40,'manifestSHA256':v.MANIFEST_SHA,'appGeneration':self.manifest['candidate']['appGeneration'],'roleSummaries':roles,'chunkRows':len(rows),'rosterProjectionSHA256':v.digest(rows),'knownHistoricalDiagnosticRed':1,'unexpectedChangedBaselineNonpasses':0,'normalGateAuthorized':False,'releaseAuthorized':False,'methodPlanQualified':False,'actualFullUnitParity':False,'rawEvidencePrinted':False}
        return rows,header
    def test_exact_emission_schema_rejects_short_nested_injection(self):
        rows,header=self.fabricated_full_projection()
        self.assertTrue(q.validate_public_projection(rows,header,self.manifest))
        for mutate in (lambda r:r[0].update(raw='private text'),lambda r:r[0]['cases'][0].update(name='private text'),lambda r:r[0]['cases'][0].update(declared='/tmp/private'),lambda r:r[0]['cases'][0].update(terminal='private'),lambda r:r[0]['cases'][0].update(inventoryIndex=1),lambda r:r[0].update(ownerCaseCount=True),lambda r:r[0]['terminalCounts'].update(private=1)):
            bad=deepcopy(rows);mutate(bad);h={**header,'rosterProjectionSHA256':v.digest(bad)}
            with self.assertRaises((ValueError,TypeError,KeyError)):q.validate_public_projection(bad,h,self.manifest)
        # Even a coherently resealed public projection cannot remove or relabel
        # the one actual old-four-way candidate diagnostic, or invent changed RED.
        i=next(i for i,row in enumerate(rows) if row['side']=='candidate' and row['entry']==v.STYX_CHANGED)
        for action in ('zero','relabel','other'):
            bad=deepcopy(rows);h=deepcopy(header)
            if action=='zero':
                bad[i]['cases'][0]['terminal']='pass';bad[i]['terminalCounts']={'pass':1};h['roleSummaries'][1]['actualNodeNonpasses']=0
            elif action=='relabel':bad[i]['cases'][0]['identityNameSha256']=v.digest(['different synthetic case'])
            else:
                j=next(j for j,row in enumerate(bad) if row['side']=='legacy' and row['entry'] in v.CHANGED_ENTRIES);bad[j]['cases'][0]['terminal']='fail';bad[j]['terminalCounts']={'fail':1};h['roleSummaries'][0]['actualNodeNonpasses']=1
            h['rosterProjectionSHA256']=v.digest(bad)
            with self.assertRaises(ValueError):q.validate_public_projection(bad,h,self.manifest)
        for h in ({**header,'rawEvidencePrinted':True},{**header,'absolutePath':'/tmp/private'},{**header,'normalGateAuthorized':True},{**header,'unexpectedChangedBaselineNonpasses':1}):
            with self.assertRaises(ValueError):q.validate_public_projection(rows,h,self.manifest)

    def test_per_owner_order_and_occurrence_ordinal_cannot_be_resealed(self):
        rows,header=self.fabricated_full_projection();self.assertEqual(len(rows[0]['cases']),2)
        self.assertTrue(q.validate_public_projection(rows,header,self.manifest))
        bad=deepcopy(rows);bad[0]['cases'].reverse();bad[0]['ownerCaseRosterSHA256']=v.digest([c['key'] for c in bad[0]['cases']]);h={**header,'rosterProjectionSHA256':v.digest(bad)}
        with self.assertRaises(ValueError):q.validate_public_projection(bad,h,self.manifest)
        bad=deepcopy(rows);bad[0]['cases'][1]['ordinal']=3;h={**header,'rosterProjectionSHA256':v.digest(bad)}
        with self.assertRaises(ValueError):q.validate_public_projection(bad,h,self.manifest)

    def test_qualifier_failure_stage_is_closed_and_never_grants_cleanup(self):
        # Actual main() sequencing, inert mocked boundaries only. Never invoke
        # real source preflight, baseline capture, projection or file cleanup.
        import builtins
        from contextlib import ExitStack,redirect_stdout,redirect_stderr
        from io import StringIO
        from unittest.mock import patch
        private='synthetic confidential /tmp/never-echo-child-output actor=private'
        args=['qualification','--qualify-roster','/tmp/inert-private','--cleanup-run-id','123','--cleanup-run-attempt','1']
        summary=object();rows=[b'{"inert":1}',b'{"inert":2}',b'{"inert":3}'];header=b'{"inert":4}'
        expected_phases=('RUN_IDENTITY','SOURCE_GUARD','BASELINE_CAPTURE','ROSTER_PROJECTION',
                         'ROW_PRINT','HEADER_PRINT','STDOUT_FLUSH','CLEANUP_HANDOFF')
        self.assertEqual(q.HOLD_PHASES,expected_phases)
        cases=(('identity','RUN_IDENTITY',0,0,0),('contract','SOURCE_GUARD',0,0,0),('guard','SOURCE_GUARD',0,0,0),
               ('capture','BASELINE_CAPTURE',0,0,0),('projection','ROSTER_PROJECTION',0,0,0),
               ('row0','ROW_PRINT',0,0,0),('row2','ROW_PRINT',2,0,0),('header','HEADER_PRINT',3,0,0),
               ('flush','STDOUT_FLUSH',3,1,0),('handoff','CLEANUP_HANDOFF',3,1,1))
        actual_print=builtins.print
        for fail,phase,completed,header_completed,flushed in cases:
            with self.subTest(fail=fail):
                class Output(StringIO):
                    def flush(self):
                        if fail=='flush':raise OSError(private)
                        return super().flush()
                stdout=Output();stderr=StringIO();calls=[];printed=[]
                def boundary(name,value=None):
                    def call(*args,**kwargs):
                        calls.append(name)
                        if fail==name:raise ValueError(private)
                        return value
                    return call
                def printing(*args,**kwargs):
                    if kwargs.get('file') is None and len(args)==1:
                        text=args[0]
                        if text.startswith(q.MARK):
                            if fail=='row'+str(len(printed)):raise OSError(private)
                            printed.append(text)
                        elif text.startswith(q.END) and fail=='header':raise OSError(private)
                    return actual_print(*args,**kwargs)
                with ExitStack() as stack:
                    for mod,name,fn in ((q,'cleanup_run_identity',boundary('identity')),
                        (q.baseline.contract,'load',boundary('contract',object())),(q,'guard',boundary('guard')),
                        (q.baseline,'capture_baselines',boundary('capture',summary)),
                        (q,'project',boundary('projection',(rows,header))),
                        (q,'write_cleanup_handoff',boundary('handoff'))):
                        stack.enter_context(patch.object(mod,name,side_effect=fn))
                    stack.enter_context(patch.object(sys,'argv',args))
                    stack.enter_context(redirect_stdout(stdout));stack.enter_context(redirect_stderr(stderr))
                    stack.enter_context(patch.object(builtins,'print',side_effect=printing))
                    self.assertEqual(q.main(),1)
                self.assertEqual(stderr.getvalue().splitlines(),['HOLD_UNIT_ROSTER_QUALIFICATION',
                    f'UNIT_ROSTER_QUALIFICATION_HOLD_STAGE {phase} rowPrintCalls={completed} headerPrintCalls={header_completed} stdoutFlushReturned={flushed}'])
                self.assertEqual(stdout.getvalue().splitlines(),[q.MARK+r.decode('ascii') for r in rows[:completed]]+
                    ([q.END+header.decode('ascii')] if header_completed else []))
                self.assertNotIn(private,stdout.getvalue()+stderr.getvalue());self.assertNotIn('/tmp/inert-private',stderr.getvalue())
                self.assertEqual('handoff' in calls,fail=='handoff')
                if fail in ('identity','contract','guard'):self.assertNotIn('capture',calls)
                if fail=='capture':self.assertNotIn('projection',calls)

    def test_qualifier_success_print_flush_and_existing_handoff_order_unchanged(self):
        import builtins
        from contextlib import ExitStack,redirect_stdout,redirect_stderr
        from io import StringIO
        from unittest.mock import patch
        args=['qualification','--qualify-roster','/tmp/inert-private','--cleanup-run-id','123','--cleanup-run-attempt','1']
        rows=[b'{"inert":1}',b'{"inert":2}'];header=b'{"inert":3}';summary=object();events=[]
        class Output(StringIO):
            def flush(self):
                events.append('flush');return super().flush()
        stdout=Output();stderr=StringIO();actual_print=builtins.print
        def printing(*args,**kwargs):
            if kwargs.get('file') is None:events.append('header' if args[0].startswith(q.END) else 'row')
            return actual_print(*args,**kwargs)
        def handoff(*args):
            self.assertEqual(args,('/tmp/inert-private',summary,'123','1'));events.append('handoff')
        with ExitStack() as stack:
            for mod,name,kwargs in ((q,'cleanup_run_identity',{}),(q.baseline.contract,'load',{}),(q,'guard',{}),
                (q.baseline,'capture_baselines',{'return_value':summary}),
                (q,'project',{'return_value':(rows,header)}),(q,'write_cleanup_handoff',{'side_effect':handoff})):
                stack.enter_context(patch.object(mod,name,**kwargs))
            stack.enter_context(patch.object(sys,'argv',args))
            stack.enter_context(redirect_stdout(stdout));stack.enter_context(redirect_stderr(stderr))
            stack.enter_context(patch.object(builtins,'print',side_effect=printing))
            self.assertEqual(q.main(),1)
        self.assertEqual(events,['row','row','header','flush','handoff'])
        self.assertEqual(stdout.getvalue().splitlines(),[q.MARK+r.decode('ascii') for r in rows]+[q.END+header.decode('ascii')])
        self.assertEqual(stderr.getvalue(),'')

    def test_exact_outer_cleanup_handoff_missing_unsafe_or_changed_keeps_owned_scratch(self):
        # Entirely fabricated tiny private raw ledger for the *actual* inline
        # owned-cleanup code. No baseline owner, Core, GitHub or actual CI run.
        import os,subprocess,sys,tempfile
        from pathlib import Path
        import workflow_context
        workflow=workflow_context.parse_source((q.baseline.ROOT/'.github/workflows/ci.yml').read_bytes());run=next(x['run'] for x in workflow['jobs']['test']['steps'] if x.get('id')=='unit_roster_qualification')
        inline=run.split("<<'PY'\n",1)[1].split('\nPY\n',1)[0]
        supervisor=run.split("<<'PY' || rc=$?\n",1)[1].split('\nPY\n',1)[0]
        self.assertIn('if [[ "$roster_child_returned" != 1 ]]',run);self.assertLess(run.index('roster_child_returned=0'),run.index('--qualify-roster'));self.assertGreater(run.index('roster_child_returned=1'),run.index('[[ "$rc" == 0 ]]'))
        candidate='a'*40;run_id='12345';attempt='2';b=q.baseline;pilot=b.pilot;v=b.v
        with tempfile.TemporaryDirectory(prefix='ps-inert-cleanup-outer-') as name:
            parent=Path(name).resolve();launch=parent/'pilotsuite-unit-roster-launch.inert';launch.mkdir(mode=0o700);out=launch/'evidence';out.mkdir(mode=0o700);(launch/'home').mkdir(mode=0o700);(launch/'tmp').mkdir(mode=0o700);foreign=parent/'foreign';foreign.write_bytes(b'untouched');identity=f'{launch.stat().st_dev}:{launch.stat().st_ino}'
            tool=pilot.file_identity(sys.executable)
            # The actual supervisor only launches a harmless generated
            # qualifier. In the valid case that process moves the fabricated
            # handoff into its exact private name BEFORE returning one.
            cwd=parent/'tiny';qualifier=cwd/'scripts/normal_app_gate/unit_baseline_qualification.py';qualifier.parent.mkdir(parents=True)
            handoff=out/'unit-roster-cleanup-handoff.json';parent_proof=launch/'unit-roster-parent-exit.json';staged=out/'inert-staged-handoff'
            def supervise(move=False):
                if parent_proof.exists():parent_proof.unlink()
                if move:
                    handoff.rename(staged)
                    qualifier.write_text('import pathlib,sys\nout=pathlib.Path(sys.argv[2])\n(out/"inert-staged-handoff").rename(out/"unit-roster-cleanup-handoff.json")\nraise SystemExit(1)\n')
                else:qualifier.write_text('raise SystemExit(1)\n')
                return subprocess.run([sys.executable,'-I','-B','-',str(launch),identity,candidate,run_id,attempt],input=supervisor.encode(),cwd=cwd,capture_output=True,timeout=10).returncode
            def observed():
                self.assertEqual(supervise(True),0)
                parent_receipt=v.decode(parent_proof.read_bytes());st=handoff.stat()
                self.assertEqual(parent_receipt['schema'],'pilotsuite-unit-roster-parent-exit/2');self.assertEqual(parent_receipt['heldHandoffSha256'],v.sha(handoff.read_bytes()));self.assertEqual(parent_receipt['heldHandoffIdentity'],[st.st_dev,st.st_ino,st.st_mode,st.st_uid,st.st_gid,st.st_nlink,st.st_size,st.st_mtime_ns,st.st_ctime_ns]);self.assertEqual(parent_receipt['heldBaselineCaptureSha256'],v.sha((out/'baseline-capture.json').read_bytes()))
                self.assertIs(parent_receipt['processGroupEmpty'],True)
                with self.assertRaises(ProcessLookupError):os.killpg(parent_receipt['qualifierProcessGroup'],0)
            def cap_for(prefix,write_cap=True):
                holder=out/prefix;holder.mkdir(mode=0o700,parents=True);holder.parent.chmod(0o700);raw=b'inert process terminal only\n';pilot.save(holder/'process.log',raw);cap={'executable':tool,'environmentSha256':'b'*64,'rawProcessLogSha256':v.sha(raw),'rawProcessLogBytes':len(raw),'exitCode':0,'signal':None,'timedOut':False,'outputTruncated':False,'residualGroupDetected':False,'cleanupConfirmed':True,'durationMs':1,'normalGateAuthorized':False}
                return cap,b.canonical_save(holder/'capture.json',cap) if write_cap else None
            tools={kind+'Probe':cap_for(kind+'-toolchain',False)[0] for kind in ('python','node')};tools_sha=b.canonical_save(out/'toolchain.json',tools)
            for kind in ('python','node'):cap_for(kind+'-producer')
            roles={};summary={'candidateCommit':candidate,'status':'BASELINE_INVENTORIES_PRIVATE_PLAN_REQUIRED','processCleanupConfirmed':True,'sourceCleanupConfirmed':True,'sourceScratchRemoved':True,'normalGateAuthorized':False,'releaseAuthorized':False,'methodPlanQualified':False,'actualFullUnitParity':False,'toolchainSha256':tools_sha,'roleCaptureSha256':{},'tenBaselineEventLogs':{'changedBaselineLogs':{}}}
            logs=out/'bundle/baseline-logs';logs.mkdir(mode=0o700,parents=True);logs.parent.chmod(0o700)
            for side,count in (('legacy',195),('candidate',201)):
                py,py_sha=cap_for(side+'/python');items=[]
                for i in range(count):
                    _,digest=cap_for(side+f'/node-{i:03d}');items.append({'ordinal':i,'captureSha256':digest})
                before={'inert':True};role={'side':side,'before':before,'after':before,'sourceCleanupConfirmed':True,'pythonMethodExecution':False,'pythonOwnerCount':337,'nodeOwnerCount':count,'nodeOwners':items,'pythonDiscoveryCaptureSha256':py_sha};roles[side]=role;summary['roleCaptureSha256'][side]=b.canonical_save(out/side/'role-capture.json',role);summary['tenBaselineEventLogs']['changedBaselineLogs'][side]={}
                for ident in ('layout','styx','stock','borrowed','temperature'):
                    raw=(side+' '+ident+' inert event\n').encode();pilot.save(logs/(side+'-'+ident+'.log'),raw);summary['tenBaselineEventLogs']['changedBaselineLogs'][side][ident]=v.sha(raw)
            b.canonical_save(out/'baseline-capture.json',summary)
            def invoke():
                return subprocess.run([sys.executable,'-I','-B','-',str(launch),str(parent),identity,candidate,run_id,attempt],input=inline.encode(),capture_output=True,timeout=10).returncode
            self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists());self.assertEqual(foreign.read_bytes(),b'untouched')
            # Exact reported defect: return one with NO handoff, then a
            # coherent valid 396-capture handoff appears only afterwards.
            # There must be no exclusive proof to justify deleting it.
            self.assertNotEqual(supervise(),0);self.assertFalse(parent_proof.exists())
            q.write_cleanup_handoff(out,summary,run_id,attempt);good=handoff.read_bytes()
            self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists());self.assertNotEqual(supervise(),0);self.assertFalse(parent_proof.exists())
            # Wrong run, canonical typed flags or mismatched summary/role
            # cannot be held even when written by the returning parent.
            for key,val in (('runAttempt','3'),('processCleanupConfirmed',1),('baselineCaptureSha256','0'*64),('roleCaptureSha256',{'legacy':'0'*64,'candidate':'0'*64})):
                data=v.decode(good);data[key]=val;handoff.write_bytes(v.canonical(data)+b'\n');self.assertNotEqual(supervise(True),0);self.assertFalse(parent_proof.exists());self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists())
            handoff.write_bytes(good);observed()
            # After an exact valid observed completion, even a byte-identical
            # replacement inode or a same-inode edit+restore invalidates it.
            replacement=out/'inert-replacement';pilot.save(replacement,good);replacement.replace(handoff)
            self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists());observed()
            data=v.decode(good);data['runAttempt']='3';handoff.write_bytes(v.canonical(data)+b'\n');self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists())
            handoff.write_bytes(good);self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists());observed()
            (out/'source-scratch').mkdir(mode=0o700);self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists());self.assertNotEqual(supervise(True),0);self.assertFalse(parent_proof.exists());(out/'source-scratch').rmdir()
            # Coherent rehash of a real cleanup-false capture, role and
            # summary/handoff still cannot authorize recursive deletion.
            child=out/'legacy/node-000/capture.json';cap_raw=child.read_bytes();cap=v.decode(cap_raw);cap['cleanupConfirmed']=False;new_cap=v.canonical(cap)+b'\n';child.write_bytes(new_cap)
            role_path=out/'legacy/role-capture.json';role_raw=role_path.read_bytes();role=roles['legacy'];role['nodeOwners'][0]['captureSha256']=v.sha(new_cap);new_role=v.canonical(role)+b'\n';role_path.write_bytes(new_role);summary_path=out/'baseline-capture.json';summary_raw=summary_path.read_bytes();summary['roleCaptureSha256']['legacy']=v.sha(new_role);summary_path.write_bytes(v.canonical(summary)+b'\n');handoff.unlink();q.write_cleanup_handoff(out,summary,run_id,attempt)
            # The held handoff still cannot substitute for the independent
            # actual nested capture verification at deletion time.
            observed();self.assertNotEqual(invoke(),0);self.assertTrue(launch.exists());self.assertTrue(child.exists())
            child.write_bytes(cap_raw);role_path.write_bytes(role_raw);summary_path.write_bytes(summary_raw);handoff.write_bytes(good);observed()
            self.assertEqual(invoke(),0);self.assertFalse(launch.exists());self.assertEqual(foreign.read_bytes(),b'untouched')

    def test_exact_outer_supervisor_requires_actual_returned_one_and_empty_parent_group(self):
        # Execute the exact fixed supervisor code only against a generated
        # harmless synthetic qualifier file in its own temporary checkout.
        import os,signal,subprocess,sys,tempfile
        from pathlib import Path
        import workflow_context
        workflow=workflow_context.parse_source((q.baseline.ROOT/'.github/workflows/ci.yml').read_bytes());run=next(x['run'] for x in workflow['jobs']['test']['steps'] if x.get('id')=='unit_roster_qualification');parts=run.split("<<'PY' || rc=$?\n");self.assertEqual(len(parts),2);supervisor=parts[1].split('\nPY\n',1)[0]
        with tempfile.TemporaryDirectory(prefix='ps-inert-roster-supervisor-') as name:
            parent=Path(name).resolve();cwd=parent/'tiny';path=cwd/'scripts/normal_app_gate/unit_baseline_qualification.py';path.parent.mkdir(parents=True)
            for i,(code,expected) in enumerate((('raise SystemExit(1)\n',1),('raise SystemExit(0)\n',1),('import subprocess,sys,pathlib\np=subprocess.Popen([sys.executable,"-c","import time; time.sleep(2)"],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)\n(pathlib.Path(sys.argv[2])/"inert-pid").write_text(str(p.pid))\nraise SystemExit(1)\n',1))):
                path.write_text(code);launch=parent/f'pilotsuite-unit-roster-launch.inert-{i}';launch.mkdir(mode=0o700);(launch/'evidence').mkdir(mode=0o700);identity=f'{launch.stat().st_dev}:{launch.stat().st_ino}'
                actual=subprocess.run([sys.executable,'-I','-B','-',str(launch),identity,'a'*40,'123','1'],input=supervisor.encode(),cwd=cwd,capture_output=True,timeout=10);self.assertEqual(actual.returncode,expected)
                proof=launch/'unit-roster-parent-exit.json'
                if expected==0:
                    obj=q.v.decode(proof.read_bytes());self.assertEqual(obj['exitCode'],1);self.assertIs(obj['processGroupEmpty'],True)
                    with self.assertRaises(ProcessLookupError):os.killpg(obj['qualifierProcessGroup'],0)
                else:self.assertFalse(proof.exists())
                if i==2:
                    pid=int((launch/'evidence/inert-pid').read_text())
                    # Only this generated harmless child, never a foreign or
                    # actual qualification process group.
                    try:os.kill(pid,signal.SIGKILL)
                    except ProcessLookupError:pass

if __name__=='__main__':unittest.main()
