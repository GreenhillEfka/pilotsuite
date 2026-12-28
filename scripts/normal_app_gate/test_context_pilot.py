#!/usr/bin/env python3
"""Real inert subprocess canaries only. Never invoke product-source owner pilot."""
import copy,hashlib,json,os,shutil,signal,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
import context_pilot as p

class ProcessCanaries(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='ps-inert-pilot-',dir='/tmp');self.base=Path(self.temp.name).resolve();self.work=self.base/'workspace';self.work.mkdir(mode=0o700)
    def tearDown(self):self.temp.cleanup()
    def out(self,name):d=self.base/name;d.mkdir(mode=0o700);return d
    def python(self,source,name,**kw):return p.process_capture(sys.executable,['-I','-B','-c',source],self.work,self.out(name),**kw)
    def test_local_python_unqualified_stops_before_source_or_child(self):
        if sys.version_info[:3]!=(3,14,11):
            with patch.object(p,'source_preflight') as src,patch.object(p,'process_capture') as run:
                with self.assertRaisesRegex(p.Hold,'HOLD_PYTHON_3_14_11_LINUX_AMD64'):p.run_pilot()
                src.assert_not_called();run.assert_not_called()
        with patch.object(p,'platform') as plat,patch.object(p,'source_preflight') as src,patch.object(p,'process_capture') as run:
            plat.machine.return_value='foreign-arch'
            with self.assertRaisesRegex(p.Hold,'HOLD_PYTHON_3_14_11_LINUX_AMD64'):p.run_pilot()
            src.assert_not_called();run.assert_not_called()
    def test_exact_process_raw_and_closed_environment(self):
        with patch.dict(os.environ,{'HA_TOKEN':'inert-not-secret','NODE_OPTIONS':'--inspect','PYTHONPATH':'foreign','GITHUB_TOKEN':'inert-not-secret'}):
            c=self.python("import os; assert all(k not in os.environ for k in ('HA_TOKEN','NODE_OPTIONS','PYTHONPATH','GITHUB_TOKEN')); print('inert terminal')",'pass')
        self.assertTrue(p.process_ok(c));self.assertEqual(c['rawProcessLogSha256'],p.sha(b'inert terminal\n'));self.assertEqual(c['rawProcessLogBytes'],15);self.assertEqual(c['executable'],p.file_identity(sys.executable));self.assertFalse(c['normalGateAuthorized']);self.assertTrue(c['cleanupConfirmed'])
    def test_actual_nonzero_signal_timeout_and_bounded_output(self):
        c=self.python("print('red'); raise SystemExit(7)",'red');self.assertEqual(c['exitCode'],7);self.assertEqual(c['rawProcessLogSha256'],p.sha(b'red\n'));self.assertFalse(p.process_ok(c))
        c=self.python('import os,signal;os.kill(os.getpid(),signal.SIGTERM)','signal');self.assertEqual(c['signal'],'SIGTERM');self.assertIsNone(c['exitCode']);self.assertFalse(p.process_ok(c))
        c=self.python('import time;print("before",flush=True);time.sleep(10)','timeout',deadline=0.25);self.assertTrue(c['timedOut']);self.assertTrue(c['cleanupConfirmed']);self.assertFalse(p.process_ok(c))
        c=self.python('import sys;sys.stdout.buffer.write(b"A"*10000);sys.stdout.flush()','overflow',limit=64);self.assertTrue(c['outputTruncated']);self.assertEqual(c['rawProcessLogBytes'],64);self.assertEqual(c['rawProcessLogSha256'],p.sha(b'A'*64));self.assertFalse(p.process_ok(c));self.assertTrue(c['cleanupConfirmed'])
    def test_immutable_source_before_after_and_exact_owned_cleanup(self):
        parent=Path(tempfile.mkdtemp(prefix='pilotsuite-normal-source-',dir=self.base));root=parent/'workspace';root.mkdir(mode=0o700);file=root/'sample.txt';file.write_bytes(b'original');file.chmod(0o444);root.chmod(0o555);rows={'sample.txt':('100644',p.custody.object_sha(b'original'),8)}
        p.custody.verify_files(root,rows);before=p.custody.inventory_sha(rows)
        c=p.process_capture(sys.executable,['-I','-B','-c',"from pathlib import Path;assert Path('sample.txt').read_bytes()==b'original';print('read only')"],root,self.out('source'));p.custody.verify_files(root,rows);self.assertEqual(before,p.custody.inventory_sha(rows));self.assertTrue(p.process_ok(c))
        p.custody.remove_owned(parent);self.assertFalse(parent.exists())
    def test_actual_inert_python_producer_event_raw_independent_of_exit(self):
        entry='pilotsuite/tests/test_inert_pilot.py';file=self.work/entry;file.parent.mkdir(parents=True);file.write_text('import unittest\nclass Inert(unittest.TestCase):\n def test_green(self): pass\n def test_red(self): self.fail("inert")\n');pin=p.sha(file.read_bytes());out=self.out('py-owner')
        script=self.base/'py-inert.py';script.write_text('import sys\nfrom pathlib import Path\nsys.path.insert(0,'+repr(str(p.HERE))+')\nimport context_pilot as p\nroot,entry,pin,out=sys.argv[1:]\nscope=p.producer.SourceScope(root,{entry:pin},"current");r=p.producer.prepare(scope,[entry]);cases=[x.case for x in r];raise SystemExit(p.output_result(Path(out),p.producer.execute(scope,r,cases,[p.v.case_key(c) for c in cases],"current")))\n')
        c=p.process_capture(sys.executable,['-I','-B',str(script),str(self.work),entry,pin,str(out)],self.work,out);self.assertEqual(c['exitCode'],1);self.assertFalse(p.process_ok(c));n=p.validate_result(out,entry,'python-unittest','current',pin);self.assertEqual((n['cases'],n['passed'],n['nonpasses']),(2,1,1));self.assertNotEqual(c['rawProcessLogSha256'],n['eventLogSha256']);self.assertEqual(n['caseRosterSha256'],p.v.digest(n['caseKeys']));self.assertEqual(len(set(n['caseKeys'])),n['cases'])
        # Actual raw terminal binding catches a changed normalized file even
        # before the existing event verifier independently checks its ledger.
        result=out/'result.json';raw=result.read_bytes();data=json.loads(raw);data['outcomes'][1]['outcome']='pass';result.write_bytes(p.v.canonical(data)+b'\n')
        with self.assertRaises(p.Hold):p.validate_result(out,entry,'python-unittest','current',pin)
    def test_actual_inert_node_producer_event_and_raw_link(self):
        node=shutil.which('node');self.assertIsNotNone(node);entry='scripts/test_inert_pilot.cjs';file=self.work/entry;file.parent.mkdir();file.write_text("const {test}=require('node:test');test('one',()=>{});test('two',()=>{throw Error('inert')});\n");pin=p.sha(file.read_bytes());out=self.out('node-owner')
        script=self.base/'node-inert.cjs';script.write_text("const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),p=require("+json.dumps(str(p.ROOT/'scripts/normal_unit_gate_preview/produce_node.cjs'))+");\n(async()=>{const [root,entry,pin,out]=process.argv.slice(2);const scope=new p.SourceScope(root,{[entry]:pin},'archive');const r=await p.executeEntry(scope,entry,{origin:'archive'});const {eventLog,...data}=r;const b=Buffer.from(p.canonical(data)+'\\n'),sha=x=>crypto.createHash('sha256').update(x).digest('hex');fs.writeFileSync(path.join(out,'result.json'),b,{flag:'wx'});fs.writeFileSync(path.join(out,'events.log'),eventLog,{flag:'wx'});console.log('PILOT_CHILD_TERMINAL_PROTOTYPE_ONLY result='+sha(b)+' events='+sha(eventLog));process.exitCode=r.outcomes.every(o=>o.outcome==='pass')?0:1;})().catch(()=>{process.exitCode=2});")
        c=p.process_capture(node,[str(script),str(self.work),entry,pin,str(out)],self.work,out);self.assertEqual(c['exitCode'],1);self.assertFalse(p.process_ok(c));n=p.validate_result(out,entry,'node-test','archive',pin);self.assertEqual((n['cases'],n['passed'],n['nonpasses']),(2,1,1));self.assertNotEqual(c['rawProcessLogSha256'],n['eventLogSha256']);self.assertEqual(n['caseRosterSha256'],p.v.digest(n['caseKeys']));self.assertEqual(len(set(n['caseKeys'])),n['cases'])
        with self.assertRaises(p.v.InvalidReceipt):p.validate_result(out,entry,'node-test','current',pin)
    def test_actual_inert_mixed_node_terminals_require_both_names_from_current_owner(self):
        # Real local inert node:test registration and terminal events, never
        # the product geometry owner or a qualified runtime. Reuse the same
        # producer/result marker, demand both distinct dynamic loop names.
        node=shutil.which('node');self.assertIsNotNone(node);entry=p.GEOMETRY
        file=self.work/entry;file.parent.mkdir(parents=True)
        runner=self.base/'mixed-inert.cjs';runner.write_text("const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path'),p=require("+json.dumps(str(p.ROOT/'scripts/normal_unit_gate_preview/produce_node.cjs'))+");\n(async()=>{const [root,entry,pin,out]=process.argv.slice(2);const scope=new p.SourceScope(root,{[entry]:pin},'current');const r=await p.executeEntry(scope,entry,{origin:'current'});const {eventLog,...data}=r;const b=Buffer.from(p.canonical(data)+'\\n'),sha=x=>crypto.createHash('sha256').update(x).digest('hex');fs.writeFileSync(path.join(out,'result.json'),b,{flag:'wx'});fs.writeFileSync(path.join(out,'events.log'),eventLog,{flag:'wx'});console.log('PILOT_CHILD_TERMINAL_PROTOTYPE_ONLY result='+sha(b)+' events='+sha(eventLog));process.exitCode=r.outcomes.every(o=>o.outcome==='pass')?0:1;})().catch(()=>{process.exitCode=2});")
        for variant,names,red in (('both',p.MIXED_NAMES,False),('missing',p.MIXED_NAMES[:1],False),('wrong',(p.MIXED_NAMES[0],'foreign inert geometry'),False),('duplicate',(p.MIXED_NAMES[0],p.MIXED_NAMES[0]),False),('nonpass',p.MIXED_NAMES,True)):
            with self.subTest(variant=variant):
                file.write_text("const {test}=require('node:test'); for(const [i,name] of "+json.dumps(list(names))+".entries()) test(name,()=>{"+("if(i===1)throw Error('inert failure');" if red else '')+"});\n")
                pin=p.sha(file.read_bytes());out=self.out('mixed-'+variant);capture=p.process_capture(node,[str(runner),str(self.work),entry,pin,str(out)],self.work,out)
                self.assertEqual(capture['exitCode'],1 if red else 0)
                if variant in ('missing','wrong','duplicate'):
                    with self.assertRaisesRegex(p.Hold,'HOLD_EXACT_MIXED_GEOMETRY_TERMINALS'):p.validate_result(out,entry,'node-test','current',pin)
                else:
                    norm=p.validate_result(out,entry,'node-test','current',pin);self.assertEqual((norm['cases'],norm['passed'],norm['nonpasses']),(2,1 if red else 2,1 if red else 0));self.assertEqual(norm['caseRosterSha256'],p.v.digest(norm['caseKeys']))
                    event=p.v.safe_read(out,'events.log',p.v.LIMIT_LOG);term=[x for x in p.v.ledger_rows(event) if x['event']=='actual-case-terminal'];self.assertEqual(len(term),2);self.assertEqual([x['key'] for x in term],norm['caseKeys']);self.assertEqual([x['outcome'] for x in term],['pass','fail' if red else 'pass']);self.assertEqual(p.sha(event),norm['eventLogSha256'])
    def test_fixed_six_owners_only_and_no_trusted_seal(self):
        self.assertEqual(list(p.CASES),['legacy-version','legacy-panel','current-version','current-panel','archive-wiki','mixed-geometry']);self.assertEqual({x[0] for x in p.CASES.values()},{'protected-legacy-full-paired','current-app','archived-native','mixed-comparator'});self.assertEqual({x[1] for x in p.CASES.values()},set(p.PINS));self.assertEqual(p.CASES['archive-wiki'][3],'archive');self.assertEqual(p.CASES['mixed-geometry'],('mixed-comparator',p.GEOMETRY,'node-test','current','currentSha256'))
        with self.assertRaises(p.Hold):p.python_child('arbitrary','/not-a-root',self.base)

class RepositoryMetadataCanaries(unittest.TestCase):
    """Real tiny local Git metadata only; no product owner, remote, or fetch."""
    def setUp(self):
        from contextlib import ExitStack
        self.stack=ExitStack();self.addCleanup(self.stack.close)
        folder=self.stack.enter_context(tempfile.TemporaryDirectory(prefix='ps-inert-pilot-metadata-',dir='/tmp'));self.base=Path(folder).resolve();self.repo=self.base/'repo';self.repo.mkdir()
        self.stack.enter_context(patch.dict(os.environ,{k:v for k,v in os.environ.items() if not k.startswith('GIT_')},clear=True))
        for module in (p,p.archive_git,p.custody,p.contract):self.stack.enter_context(patch.object(module,'ROOT',self.repo))
        self.reader=p.archive_git._git;self.reader(self.repo,'init','-q');(self.repo/'one.txt').write_bytes(b'one');self.reader(self.repo,'add','one.txt');self.reader(self.repo,'-c','user.name=Inert','-c','user.email=inert@example.invalid','commit','-qm','inert')
        self.commit=p.archive_git._line(self.repo,'rev-parse','HEAD');self.tree=p.archive_git._line(self.repo,'rev-parse','HEAD^{tree}');self.common=self.repo/'.git';self.objects=self.common/'objects'
    def assert_metadata_denied(self,ambient=False,config_only=False):
        calls=[];config_args=('config','--file',str(self.common/'config'),'--no-includes','--name-only','--get-regexp')
        def metadata_only(root,*args,allow_failure=False):
            calls.append(args)
            exact_config=args[:6]==config_args and len(args)==7 and root==Path('/') and allow_failure
            self.assertTrue(exact_config or root==self.repo and args in (('rev-parse','--show-toplevel'),('rev-parse','--is-shallow-repository'),('rev-parse','--path-format=absolute','--git-common-dir'),('for-each-ref','--count=1','--format=%(objectname)','refs/replace/')),args)
            if config_only:self.assertTrue(exact_config)
            return self.reader(root,*args,allow_failure=allow_failure)
        receipt=self.base/'pilotsuite-normal-source-inert'/'source-custody.json';receipt.parent.mkdir(mode=0o700,exist_ok=True);(receipt.parent/'workspace').mkdir(mode=0o700,exist_ok=True);
        if not receipt.exists():receipt.write_bytes(b'inert');receipt.chmod(0o400)
        with patch.object(p.archive_git,'_git',side_effect=metadata_only),patch.object(p.custody,'bound_repo') as inherited,patch.object(p.custody,'git') as reader,patch.object(p.custody,'prepare') as prepare,patch.object(p.custody,'verify') as verify,patch.object(p.custody,'materialize') as materialize,patch.object(p.contract,'verify_source') as source,patch.object(p,'closed_commit_tree') as commit,patch.object(p,'process_capture') as child:
            for call in (lambda:p.source_preflight({}),lambda:p.legacy_expected(self.commit,{}),lambda:p.prepare_context({},self.commit,{},'current-app'),lambda:p.prepare_context({},self.commit,{},'archived-native'),lambda:p.prepare_context({},self.commit,{},'mixed-comparator'),lambda:p.verify_mixed_source_dependencies(self.commit),lambda:p.verify_context({},self.commit,{},'mixed-comparator',self.base/'none'),lambda:p.verify_context({},self.commit,{},'current-app',self.base/'none'),lambda:p.verify_context({},self.commit,{},'protected-legacy-full-paired',receipt)):
                with self.assertRaisesRegex(p.Hold,'HOLD_COMPLETE_SOURCE_METADATA_PREFLIGHT'):call()
            for forbidden in (inherited,reader,prepare,verify,materialize,source,commit,child):forbidden.assert_not_called()
        import normal_gate as normal
        semantic={'currentFixtureBaseSource':{'publicEquivalentCommit':self.commit,'status':'EXACT_SOURCE_PREVIEW_RUNTIME_HOLD'}}
        with patch.object(normal,'ROOT',self.repo),patch.object(normal,'exact_semantic'),patch.object(p.contract,'load',return_value=semantic),patch.object(p.archive_git,'_git',side_effect=metadata_only),patch.object(p.custody,'bound_repo') as inherited,patch.object(p.custody,'git') as reader,patch.object(p.custody,'commit_tree') as commit,patch.object(p.contract,'verify_source') as source,patch.object(p.custody,'prepare') as prepare,patch.object(p.custody,'materialize') as materialize:
            for context in p.custody.CONTEXTS:
                with self.assertRaises(ValueError):p.custody.current_context(semantic,self.commit,context)
            with self.assertRaises(ValueError):normal.verify_local_source(semantic,self.commit,self.tree)
            # The CLI must stop before even its old HEAD read.
            with patch.object(sys,'argv',['custody.py','--prepare',self.commit,'--context','current-app']):
                self.assertEqual(p.custody.main(),1)
            for forbidden in (inherited,reader,commit,source,prepare,materialize):forbidden.assert_not_called()
        if ambient:self.assertEqual(calls,[])
        else:self.assertTrue(calls)
    def test_actual_promisor_and_alternates_and_shallow_before_any_object_traversal(self):
        # No remote URL even in the inert promisor case. Old local metadata
        # is fabricated only in this test's fresh private one-file repo.
        for name,value in (('remote.inert.promisor','true'),('remote.inert.partialclonefilter','blob:none'),('extensions.partialclone','inert')):
            with self.subTest(name=name):
                self.reader(self.repo,'config','--local',name,value)
                try:self.assert_metadata_denied()
                finally:self.reader(self.repo,'config','--local','--unset',name)
        alternate=self.base/'alternate';alternate.mkdir();self.reader(alternate,'init','-q')
        for path,raw in ((self.objects/'info/alternates',(str(alternate/'.git/objects')+'\n').encode()),(self.objects/'info/http-alternates',b'inert\n'),(self.objects/'pack/inert.promisor',b'inert\n'),(self.common/'shallow',(self.commit+'\n').encode()),(self.common/'info/grafts',(self.commit+'\n').encode())):
            with self.subTest(path=path.name):
                path.write_bytes(raw)
                try:self.assert_metadata_denied()
                finally:path.unlink()
    def test_local_include_and_conditionals_denied_before_any_metadata_traversal(self):
        # Only an owned, synthetic file; never follow user/workspace includes.
        included=self.base/'inert-include.config';included.write_text('[remote "inert"]\n\tpromisor = true\n\tpartialclonefilter = blob:none\n')
        for name,active in (('include.path',True),(f'includeIf.gitdir:{self.common}.path',True),(f'includeIf.gitdir:{self.base}/unrelated/.git.path',False)):
            with self.subTest(key='conditional' if name.startswith('includeIf') else 'direct',active=active):
                self.reader(self.repo,'config','--local',name,str(included))
                try:
                    effective=self.reader(self.repo,'config','--includes','--local','--get','remote.inert.promisor',allow_failure=True)
                    self.assertEqual((effective.returncode,effective.stdout),(0,b'true\n') if active else (1,b''))
                    # Old preflight accepts this effective hidden promisor or
                    # a nonmatching conditional; corrected actual entry must fail.
                    with self.assertRaises(ValueError):p.custody.qualified_repo()
                    self.assert_metadata_denied(config_only=True)
                finally:self.reader(self.repo,'config','--local','--unset',name)
        p.custody.qualified_repo()

    def test_config_symlink_and_hardlink_rejected_without_git(self):
        path=self.common/'config';old=self.base/'owned-config';path.rename(old)
        try:
            for kind in ('symlink','hardlink'):
                with self.subTest(kind=kind):
                    if kind=='symlink':path.symlink_to(old)
                    else:os.link(old,path)
                    try:
                        with patch.object(p.archive_git,'_git') as reader:
                            with self.assertRaises(ValueError):p.custody.qualified_repo()
                            reader.assert_not_called()
                    finally:path.unlink()
        finally:old.rename(path)
        p.custody.qualified_repo()

    def test_early_config_reader_resolves_git_only_in_its_closed_path(self):
        fake=self.base/'inert-bin';fake.mkdir();exe=fake/'git';exe.write_text('#!/bin/sh\nexit 97\n');exe.chmod(0o700)
        with patch.dict(os.environ,{'PATH':str(fake)}):
            # This inert fake would fail if ambient lookup were used. The
            # fixed closed Git reader must still see the exact real config.
            p.custody.qualified_repo()

    def test_mixed_dependencies_exact_current_archive_origins_and_workspace_bytes(self):
        # Separate synthetic current and archive renderer bytes in the small
        # complete local repository. No actual product source is executed.
        app,native=list(p.MIXED_PINS);old_app=b'archived app is not current';current_app=b'current inert app';archive_native=b'archived inert native';wrong_native=b'current inert native is not archive'
        for rel,raw in ((app,old_app),(native,archive_native)):
            f=self.repo/rel;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
        self.reader(self.repo,'add','--',app,native);self.reader(self.repo,'-c','user.name=Inert','-c','user.email=inert@example.invalid','commit','-qm','archived renderer identity');archive=p.archive_git._line(self.repo,'rev-parse','HEAD')
        (self.repo/app).write_bytes(current_app);(self.repo/native).write_bytes(wrong_native);self.reader(self.repo,'add','--',app,native);self.reader(self.repo,'-c','user.name=Inert','-c','user.email=inert@example.invalid','commit','-qm','current renderer identity');candidate=p.archive_git._line(self.repo,'rev-parse','HEAD')
        pins={app:('current',p.sha(current_app)),native:('archive',p.sha(archive_native))};work=self.base/'mixed-inert-workspace';work.mkdir()
        for rel,raw in ((app,current_app),(native,archive_native)):
            f=work/rel;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(raw)
        with patch.object(p,'ARCHIVE',archive),patch.object(p,'MIXED_PINS',pins):
            p.verify_mixed_source_dependencies(candidate);p.verify_mixed_workspace_dependencies(work)
            with self.assertRaisesRegex(p.Hold,'HOLD_EXACT_MIXED_GEOMETRY_DEPENDENCY'):p.verify_mixed_source_dependencies(archive)
            with patch.object(p,'ARCHIVE',candidate),self.assertRaisesRegex(p.Hold,'HOLD_EXACT_MIXED_GEOMETRY_DEPENDENCY'):p.verify_mixed_source_dependencies(candidate)
            (work/native).write_bytes(wrong_native)
            with self.assertRaisesRegex(p.Hold,'HOLD_EXACT_MIXED_GEOMETRY_DEPENDENCY'):p.verify_mixed_workspace_dependencies(work)
            (work/native).write_bytes(archive_native);(work/app).write_bytes(old_app)
            with self.assertRaisesRegex(p.Hold,'HOLD_EXACT_MIXED_GEOMETRY_DEPENDENCY'):p.verify_mixed_workspace_dependencies(work)
    def test_ambient_git_selectors_before_any_git_or_custody_and_no_mutation(self):
        for name in ('GIT_DIR','GIT_WORK_TREE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG_COUNT','GIT_CONFIG_GLOBAL','GIT_REPLACE_REF_BASE'):
            with self.subTest(name=name),patch.dict(os.environ,{name:'inert-unapproved'}):
                before=dict(os.environ);self.assert_metadata_denied(ambient=True);self.assertEqual(dict(os.environ),before)
    def test_real_complete_local_positive_and_existing_raw_custody(self):
        import inspect
        # The only change in shared custody invocation authority is the
        # explicit no-lazy-fetch flag on all three original Git commands.
        for method in (p.custody.git,p.custody.current_context,p.custody.materialize):self.assertIn("'--no-replace-objects','--no-lazy-fetch','-C',str(ROOT)",inspect.getsource(method))
        self.assertIn("'--no-replace-objects','--no-lazy-fetch'",inspect.getsource(p.contract.repo_git))
        p.repository_preflight();self.assertEqual(p.closed_commit_tree(self.commit),self.tree);self.assertEqual(p.custody.commit_tree(self.commit),self.tree)
        p.custody.qualified_repo();rows=p.custody.tree_inventory(self.tree);self.assertEqual(set(rows),{'one.txt'});self.assertEqual(p.custody.git('merge-base','--is-ancestor',self.commit,self.commit),b'')
        workspace=self.base/'workspace';workspace.mkdir(mode=0o700)
        try:p.custody.materialize(workspace,rows);p.custody.verify_files(workspace,rows);self.assertEqual((workspace/'one.txt').read_bytes(),b'one')
        finally:workspace.chmod(0o700);(workspace/'one.txt').chmod(0o600)
        self.assertEqual(p.archive_git._git(self.repo,'--no-optional-locks','-c','core.fsmonitor=false','status','--porcelain','--untracked-files=all').stdout,b'')
        # Old non-pilot raw custody tests intentionally use a local-only
        # alternate and complete blobs. Preserve this legitimate helper
        # input; the pilot metadata boundary itself still refuses it.
        other=self.base/'legacy-local';other.mkdir();self.reader(other,'init','-q');(other/'.git/objects/info/alternates').write_text(str(self.objects)+'\n')
        with patch.object(p.custody,'ROOT',other):self.assertEqual(p.custody.commit_tree(self.commit),self.tree);self.assertEqual(p.custody.tree_inventory(self.tree),rows)
        for module in (p,p.archive_git,p.custody,p.contract):self.assertEqual(module.ROOT,self.repo)


def synthetic_summary_inputs():
    # Fabricated structural records only: no qualification, product owner,
    # credentials, or trusted seal. The real producer canaries are above.
    candidate='a'*40;tree='b'*40;fixture={'commit':'c'*40,'tree':'d'*40,'appGeneration':'e'*64}
    manifest={'candidate':fixture,'legacy':{'commit':p.LEGACY,'tree':p.LEGACY_TREE},'archive':{'commit':p.ARCHIVE,'tree':p.ARCHIVE_TREE}}
    py={'path':'/private/inert/python-secret-path','sha256':'1'*64,'bytes':100};node={'path':'/private/inert/node-secret-path','sha256':'2'*64,'bytes':200}
    def capture(exe):return {'executable':exe,'environmentSha256':'3'*64,'rawProcessLogSha256':'4'*64,'rawProcessLogBytes':100,'exitCode':0,'signal':None,'timedOut':False,'outputTruncated':False,'residualGroupDetected':False,'cleanupConfirmed':True,'durationMs':25,'normalGateAuthorized':False}
    tools={'pythonVersion':'3.14.11','nodeVersion':'24.24.0','dependencies':{'aiohttp':'3.13.5','PyYAML':'6.0.3'},'python':py,'node':node,'pythonProbe':capture(py),'nodeProbe':capture(node)}
    records=[]
    for case,(role,entry,kind,origin,column) in p.CASES.items():
        meta={'context':role,'candidateCommit':candidate,'runtimeAcceptance':False,'artifactDelivery':False,'inventorySHA256':'6'*64,'files':100,'workspace':'/private/synthetic-root-secret'}
        if role=='protected-legacy-full-paired':meta.update(legacyCommit=p.LEGACY,legacyTree=p.LEGACY_TREE)
        else:meta.update(candidateTree=tree,archiveCommit=p.ARCHIVE,archiveTree=p.ARCHIVE_TREE)
        if role=='mixed-comparator':meta.update(nativeFiles=17,archiveNativeTree=p.ARCHIVE_NATIVE_TREE)
        # Paired unchanged owner test keys same across physical roots; archive
        # Wiki is a different comparator and not a candidate pair.
        keys=[p.sha((entry+str(i)).encode()) for i in range(2 if kind=='python-unittest' or entry==p.GEOMETRY else 5 if entry==p.PANEL else 1)]
        normalized={'cases':len(keys),'passed':len(keys),'nonpasses':0,'eventLogSha256':'7'*64,'normalizedResultSha256':p.v.digest(keys),'caseKeys':keys,'caseRosterSha256':p.v.digest(keys),'normalGateAuthorized':False}
        records.append({'case':case,'kind':kind,'physicalContext':role,'sourceOrigin':origin,'before':meta,'after':copy.deepcopy(meta),'capture':capture(py if kind=='python-unittest' else node),'normalized':normalized,'sourceCleanupConfirmed':True,'status':'PILOT_ACTUAL_PROTOTYPE_ONLY','failure':None,'normalGateAuthorized':False,'releaseAuthorized':False})
    return records,candidate,tree,manifest,tools

class FiniteSummaryCanaries(unittest.TestCase):
    def test_exact_six_and_actual_roster_pairs_no_path_or_keys_in_summary(self):
        args=synthetic_summary_inputs();out=p.pilot_summary(*args)
        self.assertEqual(out['status'],'PILOT_ACTUAL_PROTOTYPE_ONLY');self.assertEqual([x['case'] for x in out['cases']],list(p.CASES));self.assertEqual([x['normalized']['cases'] for x in out['cases']],[2,5,2,5,1,2]);self.assertEqual([x['equalActualCaseRoster'] for x in out['pairedActualRosters']],[True,True]);self.assertTrue(out['archiveComparatorSeparate'])
        self.assertEqual(out['cases'][0]['before']['sourceCommit'],p.LEGACY);self.assertEqual(out['cases'][2]['before']['sourceCommit'],args[1]);self.assertEqual(out['cases'][4]['before']['sourceCommit'],p.ARCHIVE)
        mixed=out['cases'][5];self.assertEqual(mixed['before']['sourceCommit'],args[1]);self.assertEqual(mixed['before']['sourceTree'],args[2]);self.assertEqual(mixed['before']['archiveCommit'],p.ARCHIVE);self.assertEqual(mixed['before']['archiveNativeTree'],p.ARCHIVE_NATIVE_TREE);self.assertEqual((mixed['before']['currentFiles'],mixed['before']['nativeFiles']),(83,17));self.assertEqual(mixed['fixedRendererDependencySha256'],{origin:pin for origin,pin in p.MIXED_PINS.values()});self.assertEqual(out['schema'],'pilotsuite-fixed-source-owner-pilot-summary/3')
        rendered=json.dumps(out);self.assertNotIn('/private/',rendered);self.assertNotIn('secret',rendered);self.assertNotIn('caseKeys',rendered);self.assertNotIn(args[0][0]['normalized']['caseKeys'][0],rendered);self.assertFalse(out['normalGateAuthorized']);self.assertFalse(out['releaseAuthorized'])
    def test_mixed_finite_summary_rejects_missing_second_terminal_or_wrong_physical_inventory(self):
        for alter in ('missing-terminal','third-terminal','no-native','only-native','wrong-native-tree','wrong-archive-tree'):
            args=synthetic_summary_inputs();mixed=args[0][-1];n=mixed['normalized']
            if alter in ('missing-terminal','third-terminal'):
                keys=n['caseKeys'];keys.pop() if alter=='missing-terminal' else keys.append('9'*64);n.update(cases=len(keys),passed=len(keys),caseRosterSha256=p.v.digest(keys),normalizedResultSha256=p.v.digest({'fabricatedActualKeys':keys}))
            else:
                for meta in (mixed['before'],mixed['after']):
                    if alter=='no-native':meta['nativeFiles']=0
                    elif alter=='only-native':meta['nativeFiles']=meta['files']
                    elif alter=='wrong-native-tree':meta['archiveNativeTree']='9'*40
                    else:meta['archiveTree']='9'*40
            with self.subTest(alter=alter),self.assertRaises(p.Hold):p.pilot_summary(*args)
        args=synthetic_summary_inputs();mixed=args[0][-1];mixed['normalized'].update(passed=1,nonpasses=1);mixed['status']='PILOT_HOLD_OR_RED';o=p.pilot_summary(*args);self.assertEqual(o['status'],'PILOT_HOLD_OR_RED');self.assertFalse(o['normalGateAuthorized'])
    def test_coherent_actual_same_count_reordered_or_replaced_roster_is_hold(self):
        for index in (2,3):
            for change in ('reorder','replace','missing'):
                args=synthetic_summary_inputs();n=args[0][index]['normalized'];keys=n['caseKeys']
                if change=='reorder':keys.reverse()
                elif change=='replace':keys[0]='9'*64
                else:keys.pop();n['cases']=n['passed']=len(keys)
                n['caseRosterSha256']=p.v.digest(keys);n['normalizedResultSha256']=p.v.digest({'fabricatedActualKeys':keys})
                out=p.pilot_summary(*args);self.assertEqual(out['status'],'PILOT_HOLD_OR_RED');self.assertFalse(out['pairedActualRosters'][0 if index==2 else 1]['equalActualCaseRoster']);self.assertFalse(out['normalGateAuthorized'])
    def test_missing_duplicate_owner_or_duplicate_method_never_summary_success(self):
        args=synthetic_summary_inputs();args[0].pop()
        with self.assertRaises(p.Hold):p.pilot_summary(*args)
        args=synthetic_summary_inputs();args[0][2]=copy.deepcopy(args[0][0])
        with self.assertRaises(p.Hold):p.pilot_summary(*args)
        args=synthetic_summary_inputs();n=args[0][2]['normalized'];n['caseKeys'][1]=n['caseKeys'][0];n['caseRosterSha256']=p.v.digest(n['caseKeys'])
        with self.assertRaises(p.Hold):p.pilot_summary(*args)
    def test_actual_process_nonpass_source_cleanup_missing_result_and_bad_summary_status(self):
        for kind in ('exit','normalized','cleanup','before-after','missing'):
            args=synthetic_summary_inputs();r=args[0][2]
            if kind=='exit':r['capture']['exitCode']=2
            elif kind=='normalized':r['normalized']['passed']=1;r['normalized']['nonpasses']=1
            elif kind=='cleanup':r['sourceCleanupConfirmed']=False
            elif kind=='before-after':r['after']['inventorySHA256']='9'*64
            else:r['normalized']=None;r['failure']='HOLD_ACTUAL_NORMALIZED_TERMINAL_LINKAGE'
            r['status']='PILOT_HOLD_OR_RED';o=p.pilot_summary(*args);self.assertEqual(o['status'],'PILOT_HOLD_OR_RED');self.assertFalse(o['normalGateAuthorized'])
            r['status']='PILOT_ACTUAL_PROTOTYPE_ONLY'
            with self.assertRaises(p.Hold):p.pilot_summary(*args)
    def test_coherently_empty_source_or_success_log_never_qualifies_and_failed_empty_is_hold(self):
        # A coherent empty payload digest is not a real source inventory or
        # successful normalized owner/probe process log. Keep failed empty
        # output distinguishable, never manufacture a passing record.
        for index in range(len(p.CASES)):
            args=synthetic_summary_inputs();r=args[0][index];r['before']['files']=r['after']['files']=0;r['before']['inventorySHA256']=r['after']['inventorySHA256']=p.v.digest([])
            with self.assertRaisesRegex(p.Hold,'HOLD_PILOT_EMPTY_SOURCE_INVENTORY'):p.pilot_summary(*args)
            args=synthetic_summary_inputs();r=args[0][index];r['capture']['rawProcessLogBytes']=0;r['capture']['rawProcessLogSha256']=p.sha(b'')
            with self.assertRaisesRegex(p.Hold,'HOLD_PILOT_EMPTY_SUCCESS_PROCESS_LOG'):p.pilot_summary(*args)
        for probe in ('pythonProbe','nodeProbe'):
            args=synthetic_summary_inputs();cap=args[4][probe];cap['rawProcessLogBytes']=0;cap['rawProcessLogSha256']=p.sha(b'')
            with self.assertRaisesRegex(p.Hold,'HOLD_PILOT_EMPTY_SUCCESS_PROCESS_LOG'):p.pilot_summary(*args)
        args=synthetic_summary_inputs();r=args[0][2];r['capture'].update(rawProcessLogBytes=0,rawProcessLogSha256=p.sha(b''),exitCode=2);r['normalized']=None;r['failure']='HOLD_ACTUAL_NORMALIZED_TERMINAL_LINKAGE';r['status']='PILOT_HOLD_OR_RED'
        self.assertEqual(p.pilot_summary(*args)['status'],'PILOT_HOLD_OR_RED')

    def test_owned_root_cleanup_refuses_identity_change_and_only_removes_fresh_root(self):
        root=Path(tempfile.mkdtemp(prefix='pilotsuite-context-pilot-',dir='/tmp')).resolve()
        try:
            st=root.stat();identity=(st.st_dev,st.st_ino);(root/'private-inert.log').write_bytes(b'inert')
            with self.assertRaises(p.Hold):p.cleanup_pilot_root(root,(st.st_dev,st.st_ino+1))
            self.assertTrue((root/'private-inert.log').exists());self.assertTrue(p.cleanup_pilot_root(root,identity));self.assertFalse(root.exists())
        finally:
            if root.exists():shutil.rmtree(root)

if __name__=='__main__':unittest.main()
