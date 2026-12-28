"""Pure fabricated invocation descriptors/terminal checks, no product run."""
from copy import deepcopy
from pathlib import Path
import unittest
import verify_receipts as v
import test_verify_receipts as t
import unit_context_bridge as b


def fake_exact_bundle():
    mraw=Path(__file__).with_name('entrypoints.json').read_bytes();m=v.decode(mraw)
    m,old,now,plan,receipts,seal=t.fabricated_changed_fixture(m,v.MANIFEST_SHA)
    seal['contexts']={};seal['commandLogs']={};sraw=v.canonical(seal)
    logs={side+'-'+ident:t.baseline_log_for_inventory(side,old if side=='legacy' else now,ident) for side,items in seal['changedBaselineLogs'].items() for ident in items}
    return [mraw,v.canonical(old),v.canonical(now),v.canonical(plan),sraw,v.sha(sraw),logs]

def coherent_node_result(invocation,fail_key=None):
    """Coherent fabricated normalized terminals, not actual runtime evidence."""
    idx={v.case_key(x):x for x in invocation['expectedCases']};cases=[idx[k] for k in invocation['assigned']];out=[t.outcome(q,invocation['sourceOrigin'],'fail' if v.case_key(q)==fail_key else 'pass') for q in cases]
    failed=sum(x['outcome']=='fail' for x in out);counts={'tests':len(out),'failed':failed,'passed':len(out)-failed,'cancelled':0,'skipped':0,'todo':0,'topLevel':sum(len(x['identity']['names'])==1 for x in cases),'suites':0}
    rows=[{'event':'test:summary','scope':scope,'success':failed==0,'counts':counts} for scope in ('entry','wrapper')]+[{'event':'actual-case-terminal','id':j+1,'key':x['key'],'outcome':x['outcome']} for j,x in enumerate(out)]
    raw=b'\n'.join(v.canonical(x) for x in rows)+b'\n'
    result={'cases':cases,'outcomes':out,'counts':counts,'complete':True,'unattributedEvents':0,'normalGateAuthorized':False,'qualification':'PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME','excluded':invocation['excluded'],'heldExcluded':invocation['heldExcluded'],'rawLogSha256':v.sha(raw)}
    return result,raw

def capture_for(context,i,custody,result,process,mode='baseline-whole-owner'):
    return {'contextId':context['contextId'],'contextKind':context['contextKind'],'layout':context['layout'],'source':i['source'],'toolchain':context['toolchain'],'custody':deepcopy(custody),'invocationId':i['id'],'producerMode':mode,'exitCode':0,'signal':None,'timedOut':False,'cleanupConfirmed':True,'rawProcessLogSha256':v.sha(process),'normalizedResultSha256':b.normalized_result_digest(i['kind'],result)}

class TestUnitContextBridge(unittest.TestCase):
    def test_exact_frozen_preseal_and_closed_context_invocations(self):
        bundle=fake_exact_bundle();x=b.bind_exact_plan(*bundle)
        self.assertFalse(x['normalGateAuthorized']);self.assertIn('FINAL_EXACT_APP_ONLY_CANDIDATE_AND_MANIFEST_REBIND',x['runtimeHolds'])
        self.assertEqual((x['knownHistoricalDiagnosticRed'],x['baselineUnexpectedRed']),(1,0))
        self.assertEqual(len(x['actualRawBaselineSummaryCounts']),10)
        self.assertEqual(x['actualRawBaselineSummaryCounts']['legacy-temperature']['tests'],4);self.assertEqual(x['actualRawBaselineSummaryCounts']['candidate-temperature']['tests'],7)
        self.assertEqual(x['actualRawBaselineSummaryCounts']['candidate-styx']['failed'],1)
        self.assertEqual(x['actualRawBaselineSummaryCounts']['legacy-styx']['failed'],0)
        ctx={c['contextKind']:c for c in x['contexts']}
        mixed=ctx['mixed-comparator'];a=ctx['archived-paired-comparator'];current=ctx['current-app']
        self.assertEqual((mixed['physicalCustodyKind'],a['physicalCustodyKind'],current['physicalCustodyKind']),('mixed-comparator','archived-native','current-app'))
        styx=next(i for i in mixed['invocations'] if i.get('entry')==v.STYX_CHANGED)
        self.assertEqual((len(styx['expectedCases']),len(styx['assigned']),len(styx['excluded']),len(styx['historicalExcluded']),styx['sourceOrigin']),(34,22,12,12,'current'))
        self.assertEqual(styx['receiptExcluded'],[]);self.assertEqual(styx['heldExcluded'],[]);self.assertTrue(styx['wholeTopLevelSelectionRequired'])
        history=next(i for i in a['invocations'] if i.get('entry')==v.STYX_CHANGED)
        self.assertEqual((len(history['expectedCases']),len(history['assigned']),history['excluded'],history['sourceOrigin']),(31,31,[],'archive'))
        self.assertEqual(history['source'],v.TRANSITION_ARCHIVE);self.assertEqual(styx['source'],v.TRANSITION_CURRENT)
        borrow=next(i for i in a['invocations'] if i.get('entry')==v.BORROW_CHANGED)
        self.assertEqual(len(borrow['assigned']),1);self.assertEqual(len(borrow['assigned'])+len(borrow['excluded']),len(borrow['expectedCases']))
        commands=[i for i in mixed['invocations'] if i['kind']=='node-command'];self.assertEqual(len(commands),4)
        for c in commands:
            self.assertEqual(c['argv'],v.command_argv(c['commandId']));self.assertEqual(c['dependencySha256'],v.command_dependencies(c['commandId'],v.TRANSITION_CURRENT));self.assertTrue(c['noMethodCredit'])
        for c in x['contexts']:
            self.assertLessEqual(len([i for i in c['invocations'] if i['kind']=='python-unittest']),1)
            self.assertFalse(c['normalGateAuthorized'])
            if c['contextKind'] in ('current-git-history','archived-paired-git'):
                self.assertIsNone(c['physicalCustodyKind']);self.assertIn('EXACT_GIT_HISTORY_CONTEXT_NOT_MATERIALIZED_BY_EXISTING_CUSTODY',c['runtimeHolds'])
        baselines=b.describe_exact_baselines(bundle[0]);self.assertEqual([(len(q['python']['entries']),len(q['node']['entries'])) for q in baselines],[(337,195),(337,201)])
        self.assertTrue(all(q['node']['mode']=='whole-owner-actual-registration-and-terminal' and not q['python']['methodExecution'] and q['opaqueCommandsAreNotMethodDiscovery'] and not q['normalGateAuthorized'] for q in baselines))
        self.assertEqual(set(baselines[1]['node']['currentSupportEntries']),set(v.APPENDED_SUPPORT));self.assertEqual(baselines[0]['node']['currentSupportEntries'],{})
        temperature=next(i for i in current['invocations'] if i.get('entry')==v.TEMPERATURE_CHANGED)
        self.assertEqual((len(temperature['assigned']),temperature['excluded'],temperature['sourceOrigin']),(7,[],'current'))
        self.assertEqual(temperature['currentSupportSourcePins'],v.TEMPERATURE_DEPENDENCIES['candidate']);self.assertIn('ACTUAL_EXACT_TEMPERATURE_FIXTURE_DEPENDENCY_PINS',temperature['runtimeHolds'])
        for role,baseline in zip(('legacy','candidate'),baselines,strict=True):
            self.assertEqual(baseline['node']['changedOwnerDependencyPins'],{v.TEMPERATURE_CHANGED:v.temperature_support_details(role)})
        support_ctx=ctx['current-support-tooling'];self.assertEqual(support_ctx['physicalCustodyKind'],'current-app')
        for i in [x for x in support_ctx['invocations'] if x.get('entry') in v.APPENDED_SUPPORT]:
            self.assertEqual(i['currentSupportSourcePins'],v.current_support_details(i['entry'])['currentSupportSourcePins']);self.assertIn('ACTUAL_EXACT_CURRENT_SUPPORT_SOURCE_PINS_AND_TOOLCHAIN_BINDING',i['runtimeHolds'])
            if 'fixture_source' in i['entry']:self.assertIn('QUALIFIED_EXACT_PYTHON_EXECFILE_FOR_REGISTERED_SUPPORT_HELPER',i['runtimeHolds'])

    def test_pinned_preseal_own_actual_logs_and_no_preclaimed_terminal(self):
        f=fake_exact_bundle()
        for index in (0,1,2,3,4):
            bad=deepcopy(f);bad[index]=bad[index]+b' '
            with self.assertRaises(v.InvalidReceipt):b.bind_exact_plan(*bad)
        for change in (lambda x:x[6].pop('candidate-styx'),lambda x:x[6].update({'candidate-styx':b'tampered'}),lambda x:x[6].update({'foreign':b'foreign'})):
            bad=deepcopy(f);change(bad)
            with self.assertRaises(v.InvalidReceipt):b.bind_exact_plan(*bad)
        bad=deepcopy(f);seal=v.decode(bad[4]);seal['contexts']['foreign']={};bad[4]=v.canonical(seal);bad[5]=v.sha(bad[4])
        with self.assertRaises(v.InvalidReceipt):b.bind_exact_plan(*bad)

    def test_resealed_baseline_red_key_cannot_move_between_actual_terminals(self):
        f=fake_exact_bundle();old=v.decode(f[1]);now=v.decode(f[2]);plan=v.decode(f[3]);seal=v.decode(f[4]);logs=f[6]
        raw=t.swapped_baseline_red_key(logs['candidate-styx']);logs['candidate-styx']=raw;h=v.sha(raw)
        next(e for e in now['changedSourceEvidence'] if e['id']=='styx')['rawLogSha256']=h;seal['changedBaselineLogs']['candidate']['styx']=h
        f[2]=v.canonical(now);seal['candidateSha256']=v.sha(f[2]);plan['candidateSha256']=seal['candidateSha256'];f[3]=v.canonical(plan);seal['planSha256']=v.sha(f[3]);f[4]=v.canonical(seal);f[5]=v.sha(f[4])
        self.assertEqual(v.verify_plan(v.decode(f[0]),old,now,plan,seal)['knownHistoricalRed'],1)
        with self.assertRaises(v.InvalidReceipt):b.bind_exact_plan(*f)
        with self.assertRaises(v.InvalidReceipt):v.verify_changed_baseline_event_logs(old,now,seal,logs)

    def test_existing_plan_grouped_python_and_node_exclusion_contract(self):
        m,old,now,p,r,s=t.fixture();state=v.verify_plan(m,old,now,p,s)
        c=b.describe_context(m,old,now,state,'current-app-01');py=next(i for i in c['invocations'] if i['kind']=='python-unittest');node=next(i for i in c['invocations'] if i['kind']=='node-test')
        self.assertEqual(py['entries'],sorted([t.A,t.PA]));self.assertEqual((len(py['expectedCases']),len(py['assigned'])),(3,3));self.assertTrue(py['keepOneInterpreterAndSuiteOrder']);self.assertFalse(py['discoverAll'])
        self.assertEqual((len(node['expectedCases']),len(node['assigned']),len(node['excluded'])),(2,1,1));self.assertTrue(node['wholeTopLevelSelectionRequired']);self.assertFalse(c['normalGateAuthorized'])
        # The existing Node planSelection still rejects splitting equal top
        # names; this descriptor is not execution approval or a bypass.
        with self.assertRaises(v.InvalidReceipt):b.describe_context(m,old,now,state,'foreign-context-01')

    def test_exact_same_scope_terminal_reuse_or_red_without_replay(self):
        plan=b.bind_exact_plan(*fake_exact_bundle());c=next(x for x in plan['contexts'] if x['contextKind']=='current-app');i=next(x for x in c['invocations'] if x.get('entry')=='pilotsuite/tests/native-habitus-layout.test.cjs')
        process=b'FABRICATED inert process log';custody={'receiptSha256':t.H,'workspace':'/tmp/inert-unit-root','beforeInventorySha256':c['inventorySha256'],'afterInventorySha256':c['inventorySha256']}
        result,events=coherent_node_result(i);capture=capture_for(c,i,custody,result,process)
        x=b.same_scope_terminal_reuse(c,i,custody,capture,result,events,process);self.assertEqual(x['status'],'SAME_SCOPE_TERMINAL_REUSE_CANDIDATE');self.assertFalse(x['normalGateAuthorized'])
        for mut in (lambda q:q[0].update(contextId='foreign-context-01'),lambda q:q[0].update(source=v.TRANSITION_ARCHIVE),lambda q:q[0]['custody'].update(workspace='/tmp/other-root'),lambda q:q[0]['custody'].update(afterInventorySha256=t.L),lambda q:q[0].update(invocationId='foreign'),lambda q:q[0].update(rawProcessLogSha256=t.K),lambda q:q[1].update(rawLogSha256=t.K),lambda q:q[1].update(unattributedEvents=False),lambda q:q[1]['outcomes'].pop(),lambda q:q[1]['outcomes'][0].update(sourceOrigin='archive')):
            q=deepcopy([capture,result]);mut(q)
            with self.assertRaises(v.InvalidReceipt):b.same_scope_terminal_reuse(c,i,custody,q[0],q[1],events,process)
        mixed=next(x for x in plan['contexts'] if x['contextKind']=='mixed-comparator');styx=next(x for x in mixed['invocations'] if x.get('entry')==v.STYX_CHANGED)
        with self.assertRaises(v.InvalidReceipt):b.same_scope_terminal_reuse(mixed,styx,custody,capture,result,events,process)
        q=deepcopy(result);q['outcomes'][0]['outcome']='fail'
        with self.assertRaises(v.InvalidReceipt):b.same_scope_terminal_reuse(c,i,custody,capture,q,events,process)
        q,raw_red=coherent_node_result(i,i['assigned'][0]);red_capture=capture_for(c,i,custody,q,process);x=b.same_scope_terminal_reuse(c,i,custody,red_capture,q,raw_red,process)
        self.assertEqual((x['status'],x['methodNonpasses']),('SAME_SCOPE_TERMINAL_RED_KEEP_NO_REPLAY',1))
        cap=deepcopy(capture);cap['timedOut']=True;x=b.same_scope_terminal_reuse(c,i,custody,cap,result,events,process);self.assertEqual(x['status'],'SAME_SCOPE_TERMINAL_RED_KEEP_NO_REPLAY')

    def test_same_raw_node_failure_cannot_be_relabelled_even_with_forged_result_digest(self):
        plan=b.bind_exact_plan(*fake_exact_bundle());c=next(x for x in plan['contexts'] if x['contextKind']=='current-app');i=next(x for x in c['invocations'] if x.get('entry')=='pilotsuite/tests/native-habitus-layout.test.cjs')
        process=b'FABRICATED inert process log';custody={'receiptSha256':t.H,'workspace':'/tmp/inert-unit-root','beforeInventorySha256':c['inventorySha256'],'afterInventorySha256':c['inventorySha256']}
        actual,raw=coherent_node_result(i,i['assigned'][0]);capture=capture_for(c,i,custody,actual,process)
        self.assertEqual(b.same_scope_terminal_reuse(c,i,custody,capture,actual,raw,process)['status'],'SAME_SCOPE_TERMINAL_RED_KEEP_NO_REPLAY')
        forged=deepcopy(actual);forged['outcomes'][0]['outcome']='pass';forged['counts']['failed']=0;forged['counts']['passed']+=1
        with self.assertRaises(v.InvalidReceipt):b.same_scope_terminal_reuse(c,i,custody,capture,forged,raw,process)
        fake_capture=deepcopy(capture);fake_capture['normalizedResultSha256']=b.normalized_result_digest(i['kind'],forged)
        with self.assertRaises(v.InvalidReceipt):b.same_scope_terminal_reuse(c,i,custody,fake_capture,forged,raw,process)
        # Even with identical aggregate counts and recomputed digest, a RED
        # at one key cannot move to another key instead of its actual ledger.
        swapped=deepcopy(actual);swapped['outcomes'][0]['outcome']='pass';swapped['outcomes'][1]['outcome']='fail'
        fake_capture['normalizedResultSha256']=b.normalized_result_digest(i['kind'],swapped)
        with self.assertRaises(v.InvalidReceipt):b.same_scope_terminal_reuse(c,i,custody,fake_capture,swapped,raw,process)

    def test_python_final_stop_subtest_nonpasses_bound_to_exact_key(self):
        m,old,now,p,r,s=t.fixture();c=b.describe_context(m,old,now,v.verify_plan(m,old,now,p,s),'current-app-01');i=next(x for x in c['invocations'] if x['kind']=='python-unittest')
        idx={v.case_key(x):x for x in i['expectedCases']};out=[t.outcome(idx[k]) for k in i['assigned']];out[0].update(outcome='fail',subtestFailures=1);out[1].update(outcome='skip')
        rows=[]
        for j,o in enumerate(out):
            k=o['key'];rows.append({'event':'start','key':k})
            if j==0:rows.append({'event':'subtest-fail','key':k})
            elif j==1:rows.append({'event':'subtest-skip','key':k})
            else:rows.append({'event':'terminal','key':k,'outcome':o['outcome']})
            rows.append({'event':'stop','key':k,'outcome':o['outcome'],'subtestFailures':o['subtestFailures']})
        raw=b'\n'.join(v.canonical(x) for x in rows)+b'\n';process=b'FABRICATED inert Python process log';custody={'receiptSha256':t.H,'workspace':'/tmp/inert-unit-root','beforeInventorySha256':c['inventorySha256'],'afterInventorySha256':c['inventorySha256']}
        actual={'cases':i['expectedCases'],'outcomes':out,'complete':True,'unattributedEvents':0,'normalGateAuthorized':False,'qualification':'PROTOTYPE_ONLY_UNQUALIFIED_RUNTIME','rawLogSha256':v.sha(raw)}
        capture=capture_for(c,i,custody,actual,process,'selected');self.assertEqual(b.same_scope_terminal_reuse(c,i,custody,capture,actual,raw,process)['methodNonpasses'],2)
        forged=deepcopy(actual);forged['outcomes'][0].update(outcome='pass',subtestFailures=0);capture['normalizedResultSha256']=b.normalized_result_digest(i['kind'],forged)
        with self.assertRaises(v.InvalidReceipt):b.same_scope_terminal_reuse(c,i,custody,capture,forged,raw,process)

if __name__=='__main__':unittest.main()
