#!/usr/bin/env python3
"""Finite source and tiny inert process canaries; never launch a browser/owner."""
import copy,json,os,pathlib,re,subprocess,sys,tempfile,unittest
from unittest.mock import patch
import retained_context_capture as r
import context_pilot as common
import contract
from pathlib import Path

class CaptureSource(unittest.TestCase):
    def setUp(self):
        self.p=contract.load()
        self.dir=tempfile.TemporaryDirectory(prefix='ps-inert-retained-capture-');self.addCleanup(self.dir.cleanup)
        self.root=Path(self.dir.name).resolve();self.work=self.root/'work';self.work.mkdir()
    def out(self,name):
        p=self.root/name;p.mkdir(mode=0o700);return p
    def test_exact_85_owner_argv_and_original_177(self):
        all_rows={}
        for ctx,n in [('current-app',6),('archived-native',24),('mixed-comparator',55)]:
            rows=r.descriptor_rows(self.p,ctx);self.assertEqual(len(rows),n)
            for label,row in rows.items():
                a,e=r.owner_arguments(row,row['argv']);self.assertEqual(a[0],row['script'])
                self.assertNotIn(label,all_rows);all_rows[label]=row
                with self.assertRaises(ValueError):r.owner_arguments(row,[*row['argv'],'--foreign'])
                with self.assertRaises(ValueError):r.owner_arguments({**row,'argv':['env','PILOTSUITE_PYTHON=foreign','node',row['script']]})
        self.assertEqual(len(all_rows),85)
        raw=subprocess.check_output(['bash',str(r.ROOT/'scripts/check_candidate_webkit_acceptance.sh'),'--list'])
        self.assertEqual(len(raw.splitlines()),177);self.assertEqual(r.sha(raw),self.p['runnerRosterSHA256'])
        source=(r.ROOT/'scripts/check_candidate_webkit_acceptance.sh').read_text()
        lines=[x for x in source.splitlines() if re.match(r'^\s*run ',x)]
        # 119 exact static declarations (including original dynamic loops)
        # expand to the 177 checked runtime labels above.
        self.assertEqual(len(lines),119);self.assertEqual(r.sha(('\n'.join(lines)+'\n').encode()),'d8d290bdbf2ba26c4d22084fb3b368592b84fb4b04ac9ef72b968ade55bda889')
        self.assertIn('--finish --scheduler-dir "$dir"',source);self.assertIn('--case "$label" -- "$@"',source)
    def test_actual_literal_exit_124_is_not_timeout_and_term_grace(self):
        def cap(code,name,deadline=.5,grace=.2):
            return common._process_capture(sys.executable,['-I','-B','-c',code],self.work,self.out(name),deadline=deadline,limit=128,grace=grace,additions=None)
        literal=cap("print('inert');raise SystemExit(124)",'literal')
        self.assertEqual(literal['exitCode'],124);self.assertFalse(literal['timedOut']);self.assertEqual(r.shell_status(literal),124)
        graceful=cap("import time,signal,sys;signal.signal(signal.SIGTERM,lambda *a:(print('TERM',flush=True),sys.exit(0)));time.sleep(5)",'timeout',.25,.25)
        self.assertTrue(graceful['timedOut']);self.assertEqual(graceful['exitCode'],0);self.assertFalse(common.process_ok(graceful));self.assertEqual(r.shell_status(graceful),124)
        self.assertIn(b'TERM',(self.root/'timeout/process.log').read_bytes());self.assertTrue(graceful['cleanupConfirmed'])
        stubborn=cap("import time,signal;signal.signal(signal.SIGTERM,signal.SIG_IGN);time.sleep(5)",'kill',.25,.1)
        self.assertTrue(stubborn['timedOut']);self.assertEqual(stubborn['signal'],'SIGKILL');self.assertTrue(stubborn['cleanupConfirmed'])
        signalled=cap("import os,signal;os.kill(os.getpid(),signal.SIGTERM)",'signal')
        self.assertFalse(signalled['timedOut']);self.assertEqual(signalled['signal'],'SIGTERM');self.assertEqual(r.shell_status(signalled),143)
        for bad in ({'exitCode':False},{'timedOut':1},{'rawProcessLogBytes':True},{'normalGateAuthorized':True}):
            with self.assertRaises(ValueError):r.shell_status({**literal,**bad})
    def test_retained_fixed_profile_has_only_exact_environment_and_90_5(self):
        exe=common.file_identity(sys.executable)['path']
        # Pure binding spy; no actual browser script or fixture execution.
        with patch.object(common.shutil,'which',return_value=exe),patch.object(common,'_process_capture',return_value='inert') as capture:
            self.assertEqual(common.retained_process_capture(exe,['inert'],self.work,self.root,python=exe,playwright=exe,webkit=exe,inline={'PILOTSUITE_TEST_SEMANTIC_HISTORY':'1'}),'inert')
            kw=capture.call_args.kwargs;self.assertEqual((kw['deadline'],kw['grace']),(90,5))
            self.assertEqual(set(kw['additions']),{'PATH','PYTHON','PILOTSUITE_PLAYWRIGHT','PILOTSUITE_WEBKIT_PATH','PILOTSUITE_BROWSER_ENGINE','PILOTSUITE_TEST_SEMANTIC_HISTORY'})
            with self.assertRaises(ValueError):common.retained_process_capture(exe,['inert'],self.work,self.root,python=exe,playwright=exe,webkit=exe,inline={'PYTHONPATH':'foreign'})
            self.assertEqual(capture.call_count,1)
    def test_actual_capture_raw_binding_no_fabricated_skip_or_foreign_exit(self):
        source=r.ROOT
        rows=r.descriptor_rows(self.p,'current-app');label=next(iter(rows));row=rows[label]
        cases=self.root/'cases';cases.mkdir(mode=0o700);out=cases/label;out.mkdir(mode=0o700)
        # One tiny actual inert process, not the retained browser. Its record
        # is deliberately a synthetic schema specimen and cannot qualify.
        cap=common.process_capture(sys.executable,['-I','-B','-c',"print('INERT_ONLY')"],self.work,out)
        pins=r.owner_pins(source,row);header='a'*64
        h={'context':'current-app','candidate':{'inventorySHA256':'b'*64},'toolchain':{'node':cap['executable']}}
        record={'schema':r.SCHEMA,'status':'ACTUAL_RETAINED_OWNER_PROCESS_ONLY_NO_NORMAL_GATE','headerSHA256':header,'label':label,'coverageKey':row['id'],'identity':row['identity'],'argv':row['argv'],'context':'current-app','beforeOwnerPins':pins,'afterOwnerPins':pins,'sourceInventorySHA256':'b'*64,'capture':cap,'schedulerExit':0,'ownerTerminalStatus':'ACTUAL_ZERO_EXIT_PROCESS_GROUP_CLEANUP','skipCount':None,'ownerCompletionContractStatus':'HOLD_IMPERATIVE_OWNER_SOURCE_COMPLETION_AND_FULL_CHILD_CLEANUP_QUALIFICATION','normalGateAuthorized':False,'releaseAuthorized':False}
        path=out/'record.json';common.save(path,r.canonical(record))
        checked=r.validate_case(self.root,source,h,rows,label,0,header);self.assertTrue(checked['actualProcessOK']);self.assertIsNone(checked['skipCount']);self.assertFalse(checked['normalGateAuthorized'])
        for delta in ({'skipCount':0},{'schedulerExit':False},{'label':'foreign'},{'headerSHA256':'f'*64},{'context':'archived-native'},{'argv':['node','foreign']},{'capture':{**cap,'rawProcessLogSha256':'f'*64}}):
            path.write_bytes(r.canonical({**record,**delta}))
            with self.assertRaises(ValueError):r.validate_case(self.root,source,h,rows,label,0,header)
        path.write_bytes(r.canonical(record))
        with self.assertRaises(ValueError):r.validate_case(self.root,source,h,rows,label,1,header)
        (out/'process.log').write_bytes(b'tampered')
        with self.assertRaises(ValueError):r.validate_case(self.root,source,h,rows,label,0,header)
    def test_parent_finish_closed_two_shard_union_before_private_raw_cleanup(self):
        # Pure inert record/roster stand-ins only, no real retained owner is
        # run; the raw process primitive is exercised on one tiny process.
        rows=r.descriptor_rows(self.p,'current-app');labels=list(rows);collection=self.out('collection');(collection/'cases').mkdir(mode=0o700)
        scheduler=self.out('pilotsuite-webkit-shards.inert');probe=self.out('inert-child')
        cap=common.process_capture(sys.executable,['-I','-B','-c',"print('INERT_ONLY_NOT_BROWSER')"],self.work,probe)
        raw=(probe/'process.log').read_bytes();header='a'*64;inventory='b'*64;receipt='c'*64
        meta={'inventorySHA256':inventory};h={'context':'current-app','candidate':meta,'receiptSHA256':receipt,'toolchain':{'node':cap['executable']}}
        for label,row in rows.items():
            pins=r.owner_pins(r.ROOT,row);out=collection/'cases'/label;out.mkdir(mode=0o700);common.save(out/'process.log',raw)
            record={'schema':r.SCHEMA,'status':'ACTUAL_RETAINED_OWNER_PROCESS_ONLY_NO_NORMAL_GATE','headerSHA256':header,'label':label,'coverageKey':row['id'],'identity':row['identity'],'argv':row['argv'],'context':'current-app','beforeOwnerPins':pins,'afterOwnerPins':pins,'sourceInventorySHA256':inventory,'capture':cap,'schedulerExit':0,'ownerTerminalStatus':'ACTUAL_ZERO_EXIT_PROCESS_GROUP_CLEANUP','skipCount':None,'ownerCompletionContractStatus':'HOLD_IMPERATIVE_OWNER_SOURCE_COMPLETION_AND_FULL_CHILD_CLEANUP_QUALIFICATION','normalGateAuthorized':False,'releaseAuthorized':False}
            common.save(out/'record.json',r.canonical(record))
        def shard(index,keys):(scheduler/f'cases-{index}').write_text(''.join(f'{x}\t0\n' for x in keys))
        shard(1,labels[::2]);shard(2,labels[1::2])
        with patch.object(r,'read_header',return_value=(collection,r.ROOT,h,rows)),patch.object(r,'actual_context',return_value=(meta,receipt,r.ROOT)):
            shard(2,labels[::2])
            with self.assertRaises(ValueError):r.finish(self.p,'current-app','/inert',collection,header,scheduler)
            shard(2,labels[1::2])
            digest,ok,n=r.finish(self.p,'current-app','/inert',collection,header,scheduler)
            content=(collection/'retained-context-result.json').read_bytes();result=json.loads(content)
            self.assertEqual((digest,ok,n),(r.sha(content),True,6));self.assertFalse(result['normalGateAuthorized']);self.assertTrue(all(x['skipCount'] is None for x in result['rows']))
            self.assertTrue(all((collection/'cases'/x/'process.log').is_file() for x in labels))
    def test_local_unqualified_stops_before_source_or_owner(self):
        with patch.object(common,'qualified_python',side_effect=common.Hold('HOLD_INERT_TOOLCHAIN')) as tool,patch.object(r,'actual_context') as context,patch.object(r,'tool_inspection') as inspect:
            with self.assertRaisesRegex(common.Hold,'HOLD_INERT_TOOLCHAIN'):r.prepare(self.p,'current-app','/inert/source-custody.json',self.root,'/inert/playwright','/inert/webkit')
            tool.assert_called_once();context.assert_not_called();inspect.assert_not_called()
    def test_zero_byte_marker_and_in_browser_symlink_target_only(self):
        browser=self.root/'webkit-2336';browser.mkdir();(browser/'INSTALLATION_COMPLETE').write_bytes(b'')
        self.assertEqual(r.browser_file(browser,'INSTALLATION_COMPLETE')['target']['bytes'],0)
        (browser/'alias').symlink_to(browser/'INSTALLATION_COMPLETE');self.assertEqual(r.browser_file(browser,'alias')['target']['path'],str(browser/'INSTALLATION_COMPLETE'))
        (browser/'foreign').symlink_to(self.work)
        with self.assertRaises(ValueError):r.browser_file(browser,'foreign')

if __name__=='__main__':unittest.main()
