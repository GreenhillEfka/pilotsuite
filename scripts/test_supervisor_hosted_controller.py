"""Offline exact source/guard tests. Never call Docker, launch Core, or simulate hosted proof."""
import ast,asyncio,hashlib,io,json,re,shutil,stat,subprocess,tempfile,unittest
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import supervisor_hosted_controller as host
class Offline(unittest.TestCase):
    def test_unresolved_pin_stops_before_docker(self):
        current=json.loads(host.LOCK.read_bytes())
        for key in ('supervisor','core'):current[key]['manifest_digest']=current[key]['config_digest']=None
        raw=json.dumps(current);self.assertRaises(ValueError,host.image_lock,raw)
        with tempfile.TemporaryDirectory() as t:
            lock=Path(t)/'unresolved.json';lock.write_text(raw)
            with patch.object(host,'LOCK',lock),patch.object(host,'docker',side_effect=AssertionError('unexpected Docker')):self.assertRaisesRegex(ValueError,'digest unresolved',host.preflight)
    def test_lock_validation(self):
        value=json.loads(host.LOCK.read_bytes())
        # Test schema only; fabricated values never enter executable lock.
        for key in ('supervisor','core'):value[key].update(manifest_digest='sha256:'+'1'*64,config_digest='sha256:'+'2'*64)
        value['review']={'source_commit':'a'*40,'source_tree':'b'*40,'file_sha256':{k:'c'*64 for k in host.ADDED-{'scripts/supervisor_hosted_image_lock.json'}}}
        self.assertEqual(host.image_lock(json.dumps(value)),value)
        for key in ('repository','version','manifest_digest','config_digest'):
            broken=json.loads(json.dumps(value));broken['core'][key]='wrong';self.assertRaises(ValueError,host.image_lock,json.dumps(broken))
    def test_actual_git_review_lock_only_successor(self):
        # Genuine local Git objects in disposable test dir; never move any branch
        # or invent reviewed production authority. Exact public ancestor and test files.
        with tempfile.TemporaryDirectory() as d:
            repo=Path(d)/'repo';repo.mkdir()
            def git(*args):return subprocess.check_output(['git','-C',str(repo),*args],stderr=subprocess.DEVNULL,text=True).strip()
            git('init','-q');git('fetch','-q','--depth=1',str(host.ROOT),host.SOURCE);git('checkout','-q','--detach','FETCH_HEAD')
            for name in host.ADDED:
                p=repo/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(host.ROOT/name,p)
            git('add','--',*sorted(host.ADDED));git('-c','user.name=Fixture','-c','user.email=fixture@invalid','commit','-qm','Reviewed fixture only')
            source=git('rev-parse','HEAD');tree=git('rev-parse','HEAD^{tree}')
            review={'source_commit':source,'source_tree':tree,'file_sha256':{name:hashlib.sha256((repo/name).read_bytes()).hexdigest() for name in host.ADDED-{'scripts/supervisor_hosted_image_lock.json'}}}
            lock=repo/'scripts/supervisor_hosted_image_lock.json';lock.write_text('reviewed lock for ancestry test only')
            git('add','scripts/supervisor_hosted_image_lock.json');git('-c','user.name=Fixture','-c','user.email=fixture@invalid','commit','-qm','Lock only')
            with patch.object(host,'ROOT',repo):
                host.verify_review(review)
                self.assertRaises(ValueError,host.verify_review,review|{'source_tree':'0'*40})
                tamper=review|{'file_sha256':review['file_sha256']|{'scripts/supervisor_hosted_controller.py':'0'*64}}
                self.assertRaises(ValueError,host.verify_review,tamper)
                (repo/'scripts/supervisor_hosted_app_probe.py').write_text('tamper')
                self.assertRaises(ValueError,host.verify_review,review)
                git('add','scripts/supervisor_hosted_app_probe.py');git('-c','user.name=Fixture','-c','user.email=fixture@invalid','commit','-qm','Unreviewed source change')
                self.assertRaises(ValueError,host.verify_review,review)
    def test_exact_public_artifact_adapter(self):
        with tempfile.TemporaryDirectory() as t:
            path=Path(t);staged=host.stage_fixture(path,'a'*32);original=path/'ps_pair_fixture'
            unchanged=(original/'config.yaml').read_bytes();self.assertEqual((staged/'config.yaml').read_bytes(),unchanged)
            self.assertNotIn(b'hosted_app_probe', (original/'fixture_start.py').read_bytes())
            self.assertIn(b'record_startup(descriptor,delivered,admitted,generation)',(staged/'fixture_start.py').read_bytes())
            original_receipt=json.loads((original/'fixture-receipt.json').read_bytes());self.assertEqual(original_receipt['source_commit'],host.SOURCE)
            self.assertFalse(original_receipt['supervisor_proof'])
            receipt=json.loads((staged/'hosted-source-receipt.json').read_bytes())
            self.assertEqual(receipt['members'],{str(p.relative_to(staged)):hashlib.sha256(p.read_bytes()).hexdigest() for p in staged.rglob('*') if p.is_file() and p.name!='hosted-source-receipt.json'})
            manifest=json.loads(unchanged)
            for k in ('hassio_api','homeassistant_api','auth_api','ingress','host_network'):self.assertIs(manifest[k],False)
            self.assertIs(manifest['apparmor'],True)
            install=b'RUN apk add --no-cache openssl=3.5.10-r0 && openssl version\n'
            before=(original/'Dockerfile').read_bytes();after=(staged/'Dockerfile').read_bytes()
            production=host.exported_source('pilotsuite/Dockerfile')
            self.assertNotIn(install,before);self.assertEqual(after.count(install),1)
            self.assertEqual(after,host.stage_fixture_openssl(before,production).replace(b'COPY fixture_start.py fixture.json ./\n',b'COPY fixture_start.py fixture.json hosted_app_probe.py ./\nCOPY config.yaml Dockerfile fixture-receipt.json hosted-source-receipt.json ./source-meta/\n'))
            self.assertLess(after.index(install),after.index(b'command -v openssl && pip --isolated'))
            self.assertEqual((staged/'requirements-amd64.lock').read_bytes(),host.exported_source('pilotsuite/requirements-amd64.lock'))
            self.assertEqual(receipt['members']['Dockerfile'],hashlib.sha256(after).hexdigest())
            self.assertEqual(original_receipt['members']['Dockerfile'],hashlib.sha256(before).hexdigest())
            roster=host.staged_roster(staged);self.assertEqual(len(roster),18);self.assertIn('source-meta/hosted-source-receipt.json',roster);self.assertIn('source-meta/Dockerfile',roster)
            for f in ('fixture_start.py','hosted_app_probe.py'):ast.parse((staged/f).read_bytes())
    def test_exact_public_openssl_dependency_rejects_mismatches(self):
        with tempfile.TemporaryDirectory() as t:
            path=Path(t);host.stage_fixture(path,'a'*32)
            raw=(path/'ps_pair_fixture'/'Dockerfile').read_bytes();production=host.exported_source('pilotsuite/Dockerfile')
            install=b'RUN apk add --no-cache openssl=3.5.10-r0 && openssl version\n'
            for bad in (production.replace(install,b''),production+install,production.replace(b'openssl=3.5.10-r0',b'openssl'),production.replace(b'3.14-alpine3.24-2026.06.1',b'unknown'),production+b'\n'):
                self.assertRaises(ValueError,host.stage_fixture_openssl,raw,bad)
            guard=next(line for line in raw.splitlines() if b'command -v openssl' in line)
            for bad in (raw.replace(guard,b''),raw+guard+b'\n',raw+install,raw.replace(b'3.14-alpine3.24-2026.06.1',b'unknown'),raw.replace(b'--require-hashes',b'')):
                self.assertRaises(ValueError,host.stage_fixture_openssl,bad,production)
            self.assertRaises(ValueError,host.stage_fixture_openssl,raw.decode(),production)
    def test_birth_and_retained_identity(self):
        previous={'generation':'1','instance':'i','ca':'c','leaf_sha256':'l'};current=previous|{'generation':'2'}
        old=('old','image','1','time1','true');new=('new','image','2','time2','true');known={'1'};host.assert_restarted((old,previous),(new,current),known);self.assertEqual(known,{'1','2'})
        for bad_birth,bad in ((old,current),(new,previous),(new,current|{'leaf_sha256':'bad'}),(('new','foreign-image','2','time2','true'),current)):
            self.assertRaises(ValueError,host.assert_restarted,(old,previous),(bad_birth,bad),{'1'})
        self.assertRaises(ValueError,host.assert_restarted,(old,previous),(new,current),{'1','2'})
    def test_separate_delivery_witnesses(self):
        exact={'startup_options_sha256':'d','effective_revision':'r','private_candidate_prepared':False}
        host.assert_delivery(exact,'d','r',False)
        for change in ({'startup_options_sha256':'bad'},{'effective_revision':'bad'},{'private_candidate_prepared':True}):self.assertRaises(ValueError,host.assert_delivery,exact|change,'d','r',False)
    def test_mount_allowlist(self):
        rows=[['bind','/dev','/dev',False],['bind','/tmp/supervisor/data/apps/data/local_ps_pair_fixture','/data',True],['bind','/run/supervisor/supervisor/apps/local_ps_pair_fixture','/run/supervisor/api',False],['bind','/tmp/supervisor/data/cid_files/app_local_ps_pair_fixture.cid','/run/cid',False]]
        self.assertTrue(host.required_mounts(rows));self.assertTrue(host.required_mounts(rows+[['tmpfs','','/dev/shm',True]]))
        for bad in (rows[:-1],rows+[rows[0]],rows+[['bind','/tmp/supervisor/data/homeassistant','/config',False]],rows[:-1]+[['bind','/tmp/supervisor/data/cid_files/app_local_ps_pair_fixture.cid','/run/cid',True]],rows[:-1]+[['bind','/tmp/supervisor/data/cid_files/other.cid','/run/cid',False]]):self.assertRaises(ValueError,host.required_mounts,bad)
    def test_stock_isolation_receipt_is_fixed_and_does_not_weaken_guard(self):
        actual=('a'*64,'sha256:'+'b'*64,'1','time','true')
        secret='MUST-NOT-BE-PRINTED'
        good=['private','private','private','[]','[]','[]','[]','["seccomp=unconfined"]']
        keys=('network_mode_allowed','network_membership_exact','profile_allowed','pid_private','ipc_private','uts_private','cap_add_empty','devices_empty','device_requests_empty','cgroup_rules_empty','security_options_exact')
        def check(mode,profile,names,net):
            out=io.StringIO()
            with patch.object(host,'birth',return_value=actual) as birth,patch.object(host,'docker',side_effect=['|'.join(names),json.dumps(net)]) as docker,redirect_stdout(out):
                seen=host.read_app_isolation(actual,mode,profile,policy='exact-stock-disposable')
            self.assertEqual(seen,(names,net[:-1]));self.assertEqual(docker.call_count,2);self.assertEqual(birth.call_count,2)
            self.assertTrue(all(call.args[-1]==actual[0] for call in docker.call_args_list))
            self.assertNotIn(secret,out.getvalue());self.assertNotIn(actual[0],out.getvalue())
            receipt=json.loads(out.getvalue());self.assertEqual(set(receipt),set(keys)|{'stage','outcome'});self.assertEqual(receipt['outcome'],'observed')
            expected=all(receipt[k] is True for k in keys)
            if expected:self.assertTrue(host.require_isolated_app(mode,profile,*seen,policy='exact-stock-disposable'))
            else:self.assertRaises(ValueError,host.require_isolated_app,mode,profile,*seen,policy='exact-stock-disposable')
            return receipt
        self.assertTrue(all(check('default','docker-default',good,['hassio',None])[k] for k in keys))
        self.assertFalse(check(secret,'docker-default',good,['hassio',None])['network_mode_allowed'])
        self.assertFalse(check('default',secret,good,['hassio',None])['profile_allowed'])
        self.assertFalse(check('default','docker-default',good,['hassio',secret,None])['network_membership_exact'])
        for idx,key in enumerate(keys[3:]):
            vals=good.copy();vals[idx]=secret if idx<3 else json.dumps([secret])
            self.assertFalse(check('default','docker-default',vals,['hassio',None])[key])
        vals=good.copy();vals[-1]='["seccomp=unconfined","apparmor=unconfined"]'
        self.assertFalse(check('default','docker-default',vals,['hassio',None])['security_options_exact'])
        vals[-1]=json.dumps(['seccomp=unconfined','apparmor='+host.SLUG])
        self.assertTrue(all(check('hassio',host.SLUG,vals,['hassio',None])[k] for k in keys))
        for values,outcome in (([ValueError(secret)],'read_failed'),(['|'.join(good),'bad'+secret],'shape_failed'),(['bad'+secret,json.dumps(['hassio',None])],'shape_failed'),(['|'.join(good),json.dumps(['hassio',secret])],'shape_failed'),(['|'.join(good[:-1]+['{"x":0,"x":1}']),json.dumps(['hassio',None])],'shape_failed')):
            out=io.StringIO()
            with patch.object(host,'birth',return_value=actual),patch.object(host,'docker',side_effect=values),redirect_stdout(out):
                self.assertRaises(ValueError,host.read_app_isolation,actual,'default','docker-default',policy='exact-stock-disposable')
            self.assertEqual(json.loads(out.getvalue()),{'stage':'fixture_app_isolation_predicates','outcome':outcome})
            self.assertNotIn(secret,out.getvalue())
        other=('c'*64,*actual[1:])
        for births,calls in (([other],0),([actual,other],2)):
            out=io.StringIO()
            with patch.object(host,'birth',side_effect=births),patch.object(host,'docker',side_effect=['|'.join(good),json.dumps(['hassio',None])]) as docker,redirect_stdout(out):
                self.assertRaises(ValueError,host.read_app_isolation,actual,'default','docker-default',policy='exact-stock-disposable')
            self.assertEqual(docker.call_count,calls);self.assertEqual(out.getvalue(),'')
        out=io.StringIO()
        with patch.object(host,'birth') as birth,patch.object(host,'docker',side_effect=['|'.join(good),json.dumps(['hassio',None])]),redirect_stdout(out):
            self.assertEqual(host.read_app_isolation(actual,'default','docker-default',policy='strict'),(good,['hassio']))
        birth.assert_not_called();self.assertEqual(out.getvalue(),'')
    def test_strict_network_namespace_device_security_guards(self):
        base=['','shareable','','null','[]','null','[]','null']
        self.assertTrue(host.require_isolated_app('default','docker-default',base,['hassio']))
        self.assertTrue(host.require_isolated_app('hassio',host.SLUG,['private','private','private','[]','[]','[]','[]',json.dumps(['apparmor='+host.SLUG,'no-new-privileges'])],['hassio']))
        for i in range(3):
            for bad in ('host','container:other','unknown'):
                value=base.copy();value[i]=bad;self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',value,['hassio'])
        for i in range(3,7):
            value=base.copy();value[i]='[{}]';self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',value,['hassio'])
        for bad in ('["seccomp=unconfined"]','["seccomp:unconfined"]','["apparmor=unconfined"]','["apparmor:unconfined"]','["unknown"]','["apparmor=other"]','{}','[null]'):
            value=base.copy();value[7]=bad;self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',value,['hassio'])
        for bad in ([],['hassio','bridge'],['hassio','hassio'],['host'],['foreign'],'hassio'):
            self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',base,bad)
        for bad in ('host','container:other','unknown','bridge',''):
            self.assertRaises(ValueError,host.require_isolated_app,bad,'docker-default',base,['hassio'])
        for bad in ('','unconfined','foreign'):
            self.assertRaises(ValueError,host.require_isolated_app,'default',bad,base,['hassio'])
    def test_exact_stock_disposable_validator_and_only_preflight_selection(self):
        base=['','shareable','','null','[]','null','[]','["seccomp=unconfined"]']
        self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',base,['hassio'])
        self.assertTrue(host.require_isolated_app('default','docker-default',base,['hassio'],policy='exact-stock-disposable'))
        own=base[:-1]+[json.dumps(['seccomp=unconfined','apparmor='+host.SLUG])]
        self.assertTrue(host.require_isolated_app('default',host.SLUG,own,['hassio'],policy='exact-stock-disposable'))
        for bad in (None,[],['seccomp:unconfined'],['seccomp=unconfined','apparmor=unconfined'],['seccomp=unconfined','unknown'],['seccomp=unconfined','seccomp=unconfined'],['seccomp=unconfined','apparmor='+host.SLUG]):
            value=base[:-1]+[json.dumps(bad)];self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',value,['hassio'],policy='exact-stock-disposable')
        self.assertRaises(ValueError,host.require_isolated_app,'default',host.SLUG,base,['hassio'],policy='exact-stock-disposable')
        for i in range(7):
            value=base.copy();value[i]='host' if i<3 else '[{}]';self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',value,['hassio'],policy='exact-stock-disposable')
        self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',base,['hassio','bridge'],policy='exact-stock-disposable')
        self.assertRaises(ValueError,host.require_isolated_app,'default','unconfined',base,['hassio'],policy='exact-stock-disposable')
        self.assertRaises(ValueError,host.require_isolated_app,'default','docker-default',base,['hassio'],policy='unknown')
        # There is no general runtime policy selector. Only the exact
        # preflight-created observer can reach the stock guard.
        tree=ast.parse((host.ROOT/'scripts/supervisor_hosted_controller.py').read_bytes())
        call=[x for x in ast.walk(tree) if isinstance(x,ast.Call) and isinstance(x.func,ast.Name) and x.func.id=='require_isolated_app']
        self.assertEqual(len(call),1);self.assertEqual(ast.unparse(call[0].keywords[0]),'policy=policy')
        private=[x for x in ast.walk(tree) if isinstance(x,ast.Call) and isinstance(x.func,ast.Name) and x.func.id=='_app_snapshot']
        self.assertEqual(sorted(ast.literal_eval(x.keywords[0].value) for x in private),['exact-stock-disposable','strict'])
        hosted=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='hosted')
        calls=[x for x in ast.walk(hosted) if isinstance(x,ast.Call) and isinstance(x.func,ast.Name) and x.func.id=='wait_app']
        self.assertEqual(len(calls),3);self.assertTrue(all(any(k.arg=='snapshot' and ast.unparse(k.value)=='stock_snapshot' for k in x.keywords) for x in calls))
        self.assertEqual(len([x for x in ast.walk(hosted) if isinstance(x,ast.Call) and isinstance(x.func,ast.Name) and x.func.id=='stock_snapshot']),1)

    def test_pinned_stock_selection_after_all_isolation_guards(self):
        value=json.loads(host.LOCK.read_bytes())
        # Exact official manifest/config digests only; dummy review values
        # exercise mocked preflight in this offline unit, never a real launch.
        for name,manifest,config in host.APPROVED_STOCK_IMAGES:value[name].update(manifest_digest=manifest,config_digest=config)
        value['review']={'source_commit':'a'*40,'source_tree':'b'*40,'file_sha256':{k:'c'*64 for k in host.ADDED-{'scripts/supervisor_hosted_image_lock.json'}}}
        pins=host.image_lock(json.dumps(value));self.assertTrue(host.require_approved_stock_images(pins))
        for name,_,_ in host.APPROVED_STOCK_IMAGES:
            for field in ('manifest_digest','config_digest'):
                bad=json.loads(json.dumps(value));bad[name][field]='sha256:'+'1'*64
                with tempfile.TemporaryDirectory() as d:
                    lock=Path(d)/'lock.json';lock.write_text(json.dumps(bad))
                    with patch.object(host,'LOCK',lock),patch.object(host,'docker',side_effect=AssertionError('unexpected Docker')):
                        self.assertRaisesRegex(ValueError,'approved exact stock image lock',host.preflight)
        env={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','GITHUB_REPOSITORY':'GreenhillEfka/pilotsuite','GITHUB_EVENT_NAME':'push','GITHUB_REF':'refs/heads/diagnostic/supervisor-141-hosted'}
        # The local unit uses mocks only, exercising each preflight decision
        # and the returned observer without executing a Docker command.
        for denied in ('local','remote-context','remote-endpoint','existing-containers','existing-runtime','review','disk','accepted'):
            with self.subTest(denied=denied):
                e=env|({'RUNNER_ENVIRONMENT':'self-hosted'} if denied=='local' else {})
                mocked_docker=['other' if denied=='remote-context' else 'default','tcp://other' if denied=='remote-endpoint' else 'unix:///var/run/docker.sock','existing' if denied=='existing-containers' else '']
                with patch.object(host,'image_lock',return_value=pins),patch.dict(host.os.environ,e,clear=True),patch.object(host.platform,'machine',return_value='x86_64'),patch.object(host.os,'geteuid',return_value=0),patch.object(host.shutil,'which',return_value='/usr/bin/docker'),patch.object(host.os,'stat',return_value=SimpleNamespace(st_mode=stat.S_IFSOCK)),patch.object(host.Path,'exists',return_value=denied=='existing-runtime'),patch.object(host,'run',side_effect=[host.TREE,'']),patch.object(host,'verify_review',side_effect=ValueError('bad review') if denied=='review' else None),patch.object(host,'docker',side_effect=mocked_docker),patch.object(host.shutil,'disk_usage',return_value=SimpleNamespace(free=0 if denied=='disk' else 16_000_000_000)),patch.object(host.os,'cpu_count',return_value=4),patch.object(host.os,'sysconf',side_effect=[4096,2_000_000]),patch.object(host,'_app_snapshot') as observe:
                    if denied!='accepted':
                        self.assertRaises(ValueError,host.preflight);observe.assert_not_called()
                    else:
                        locked,stock_observer=host.preflight();self.assertEqual(locked,pins);observe.assert_not_called()
                        stock_observer({'fixture':'digest'});observe.assert_called_once_with({'fixture':'digest'},policy='exact-stock-disposable')
                        observe.reset_mock();host.app_snapshot({'fixture':'digest'});observe.assert_called_once_with({'fixture':'digest'},policy='strict')
    def test_image_store_fixed_marker(self):
        for raw,mode in (( 'overlay2|[["Backing Filesystem","extfs"]]','classic'),('overlayfs|[["driver-type","io.containerd.snapshotter.v1"]]','containerd')):
            with patch.object(host,'docker',return_value=raw) as docker:
                self.assertEqual(host.image_store(),mode);docker.assert_called_once_with('info','--format','{{.Driver}}|{{json .DriverStatus}}')
        for raw in ('overlayfs|[]','overlay2|[["driver-type","io.containerd.snapshotter.v1"]]','unknown|[]','overlayfs|[["driver-type","io.containerd.snapshotter.v1"],["driver-type","io.containerd.snapshotter.v1"]]','overlayfs|null','overlayfs|[{}]','malformed'):
            with patch.object(host,'docker',return_value=raw):self.assertRaises(ValueError,host.image_store)

    def test_image_pin_fixed_receipts_no_output_or_exception_disclosure(self):
        value=json.loads(host.LOCK.read_bytes());secret='MUST-NOT-BE-PRINTED synthetic private error or output'
        for role,manifest,config in host.APPROVED_STOCK_IMAGES:
            p=value[role]|{'manifest_digest':manifest,'config_digest':config};ref=p['repository']+'@'+manifest
            descriptor={'digest':manifest,'mediaType':'application/vnd.oci.image.manifest.v1+json','size':234}
            for mode in ('classic','containerd'):
                expected_id=config if mode=='classic' else manifest
                phases=['pull','inspect_engine_id','inspect_platform']+(['inspect_manifest_descriptor'] if mode=='containerd' else [])+['inspect_repo_digest','tag']
                good=[secret,expected_id,'linux|amd64']+([json.dumps(descriptor)] if mode=='containerd' else [])+[json.dumps([ref]),secret]
                for index in range(len(phases)+1):
                    with self.subTest(role=role,mode=mode,step=index):
                        side_effect=good.copy()
                        if index<len(phases):side_effect[index]=ValueError(secret)
                        output=io.StringIO()
                        with redirect_stdout(output),patch.object(host,'image_store',return_value=mode),patch.object(host,'docker',side_effect=side_effect) as docker:
                            if index<len(phases):self.assertRaises(ValueError,host.pin,role,p)
                            else:self.assertEqual(host.pin(role,p),(ref,expected_id,mode))
                            self.assertEqual(docker.call_count,min(index+1,len(phases)))
                        expected=[{'stage':'immutable_image_step','image':role,'phase':'store','outcome':mode}]+[{'stage':'immutable_image_step','image':role,'phase':phase,'outcome':'passed' if i<index else 'operation_failed'} for i,phase in enumerate(phases[:index+1])]
                        self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()],expected);self.assertNotIn(secret,output.getvalue())
                bads=[(1,secret,'mismatch'),(1,manifest if mode=='classic' else config,'mismatch'),(1,'sha256:'+'1'*64,'mismatch'),(2,'linux|arm64','mismatch'),(len(phases)-2,json.dumps([secret]),'mismatch'),(len(phases)-2,json.dumps(ref),'mismatch'),(len(phases)-2,secret,'operation_failed')]
                if mode=='containerd':bads.extend((3,json.dumps(bad),'mismatch') for bad in (None,descriptor|{'digest':config},descriptor|{'mediaType':'application/vnd.oci.image.index.v1+json'},descriptor|{'size':True},descriptor|{'platform':{'os':'linux','architecture':'arm64'}},{}))
                for index,bad,outcome in bads:
                    output=io.StringIO();side_effect=good.copy();side_effect[index]=bad
                    with redirect_stdout(output),patch.object(host,'image_store',return_value=mode),patch.object(host,'docker',side_effect=side_effect) as docker:
                        self.assertRaises(ValueError,host.pin,role,p);self.assertEqual(docker.call_count,index+1)
                    self.assertEqual(json.loads(output.getvalue().splitlines()[-1]),{'stage':'immutable_image_step','image':role,'phase':phases[index],'outcome':outcome});self.assertNotIn(secret,output.getvalue())
        output=io.StringIO()
        with redirect_stdout(output),patch.object(host,'docker',side_effect=AssertionError('unexpected Docker')):self.assertRaises(ValueError,host.pin,secret,{})
        self.assertEqual(output.getvalue(),'')
        with redirect_stdout(output),patch.object(host,'image_store',side_effect=ValueError(secret)),patch.object(host,'docker') as docker:
            self.assertRaises(ValueError,host.pin,'core',p);docker.assert_not_called()
        self.assertNotIn(secret,output.getvalue())

    def test_runtime_pinned_birth_backend_identity(self):
        value=json.loads(host.LOCK.read_bytes())
        for name,manifest,config in host.APPROVED_STOCK_IMAGES:
            p=value[name]|{'manifest_digest':manifest,'config_digest':config};ref=p['repository']+'@'+manifest
            descriptor={'digest':manifest,'mediaType':'application/vnd.oci.image.manifest.v1+json','size':234,'platform':{'os':'linux','architecture':'amd64'}}
            for mode in ('classic','containerd'):
                identity=config if mode=='classic' else manifest;attested=(ref,identity,mode);actual=('a'*64,identity,'5','time','true')
                with patch.object(host,'image_store',return_value=mode),patch.object(host,'birth',return_value=actual) as birth,patch.object(host,'docker',return_value=json.dumps(descriptor)) as docker:
                    self.assertEqual(host.require_pinned_birth(name,p,attested),actual)
                    self.assertEqual(birth.call_count,1 if mode=='classic' else 2)
                    if mode=='classic':docker.assert_not_called()
                    else:docker.assert_called_once_with('inspect','--format','{{json .ImageManifestDescriptor}}',actual[0])
                for bad_store,bad_image,bad_attested in (('unknown',identity,attested),(mode,'sha256:'+'1'*64,attested),(mode,manifest if mode=='classic' else config,attested),(mode,identity,(ref,'sha256:'+'1'*64,mode))):
                    with patch.object(host,'image_store',return_value=bad_store),patch.object(host,'birth',return_value=(actual[0],bad_image,*actual[2:])),patch.object(host,'docker') as docker:
                        self.assertRaises(ValueError,host.require_pinned_birth,name,p,bad_attested);docker.assert_not_called()
                if mode=='containerd':
                    for bad in (None,descriptor|{'digest':config},descriptor|{'platform':{'os':'linux','architecture':'arm64'}},descriptor|{'mediaType':'application/vnd.oci.image.index.v1+json'}):
                        with patch.object(host,'image_store',return_value=mode),patch.object(host,'birth',return_value=actual),patch.object(host,'docker',return_value=json.dumps(bad)):self.assertRaises(ValueError,host.require_pinned_birth,name,p,attested)
                    with patch.object(host,'image_store',return_value=mode),patch.object(host,'birth',side_effect=[actual,(actual[0],actual[1],'6',*actual[3:])]),patch.object(host,'docker',return_value=json.dumps(descriptor)):self.assertRaises(ValueError,host.require_pinned_birth,name,p,attested)
    def test_bootstrap_initial_failure_fixed_enum_only(self):
        # Execute exactly the child module's pure diagnostic definitions without
        # importing aiohttp or launching a Core, and verify both host and child.
        tree=ast.parse((host.ROOT/'scripts/supervisor_hosted_core_client.py').read_bytes())
        definitions=[node for node in tree.body if (isinstance(node,ast.Assign) and any(isinstance(t,ast.Name) and t.id in ('BOOTSTRAP_STEPS','BOOTSTRAP_STEP','BOOTSTRAP_HTTP','OWNER_HTTP_STEPS','OWNER_HTTP_OUTCOMES') for t in node.targets)) or (isinstance(node,ast.FunctionDef) and node.name in ('bootstep','initial_failure'))]
        namespace={};exec(compile(ast.Module(body=definitions,type_ignores=[]),'exact_child_diagnostic','exec'),namespace)
        self.assertEqual(namespace['BOOTSTRAP_STEPS'],host.BOOTSTRAP_STEPS)
        for step in sorted(host.BOOTSTRAP_STEPS):
            namespace['bootstep'](step);failure=namespace['initial_failure']();self.assertEqual(failure,{'phase':'initial_failure','step':step})
            output=io.StringIO()
            with redirect_stdout(output):self.assertRaises(ValueError,host.require_initial,failure)
            self.assertEqual(json.loads(output.getvalue()),{'stage':'native_actor_bootstrap','step':step,'passed':False})
        secret='MUST-NOT-BE-PRINTED synthetic private error or output'
        self.assertRaises(ValueError,namespace['bootstep'],secret)
        namespace['BOOTSTRAP_STEP']=None;self.assertIsNone(namespace['initial_failure']())
        namespace['BOOTSTRAP_STEP']=secret;self.assertIsNone(namespace['initial_failure']())
        for bad in (None,[],{'phase':'initial_failure','step':secret},{'phase':'initial_failure','step':[]},{'phase':'initial_failure','step':'owner_ws','secret':secret},{'phase':'initial','native_zone_build':1},{'phase':'initial','native_zone_build':True,'secret':secret}):
            output=io.StringIO()
            with redirect_stdout(output):self.assertRaises(ValueError,host.require_initial,bad)
            self.assertEqual(output.getvalue(),'')
        host.require_initial({'phase':'initial','native_zone_build':True})

    def test_fixture_bootstrap_stage_order(self):
        tree=ast.parse((host.ROOT/'scripts/supervisor_hosted_controller.py').read_bytes())
        hosted=next(node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name=='hosted')
        stages=sorted((n.lineno,n.col_offset,ast.literal_eval(n.args[0])) for n in ast.walk(hosted) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=='stage')
        names=[n[2] for n in stages];start=names.index('actual_pinned_supervisor_core');end=names.index('native_authenticated_zone_build')
        self.assertEqual(names[start+1:end],['fixture_core_mount_attested','fixture_initial_stock_supervisor_running','fixture_initial_stock_onboarding_ready','fixture_initial_stock_config_ready','fixture_app_source_staged','fixture_local_app_store_ready','fixture_app_source_copied','fixture_core_source_config_staged','fixture_core_restarted_pinned_birth','fixture_core_onboarding_ready','fixture_core_actor_client_started'])
    def test_actual_core_source_stage_and_fixed_config_receipts(self):
        # Pure local disposable filesystem, no Docker/Core. Prove the exact
        # public source copy, cert AST extraction, and backup path once end-to-end.
        with tempfile.TemporaryDirectory() as t:
            data=Path(t);cfg=data/'homeassistant';cfg.mkdir();original=b'default_config:\n'
            (cfg/'configuration.yaml').write_bytes(original)
            output=io.StringIO()
            with redirect_stdout(output),patch.object(host,'DATA',data),patch.object(host,'docker',side_effect=AssertionError('unexpected Docker')):host.stage_core('a'*32,confirm_current_config=lambda:host.stock_config_state(cfg)[1])
            stages=[json.loads(line) for line in output.getvalue().splitlines()]
            self.assertEqual(stages,[{'stage':name,'passed':True} for name in ('core_staging_prewrite_guard','core_staging_mods_directory_created','core_staging_native_directory_created','core_staging_native_roster_copied','core_staging_probe_files_written','core_staging_cert_extraction_ready','core_staging_cert_written','core_staging_client_written','core_staging_config_backup_absent','core_staging_config_current_regular','core_staging_config_backup_preserved','core_staging_config_written')])
            prefix='custom_components/pilotsuite_single_action/'
            source_names=host.run(['git','-C',str(host.ROOT),'ls-tree','-r','--name-only',host.SOURCE,prefix]).splitlines()
            actual={str(path.relative_to(cfg)) for path in (cfg/prefix).rglob('*') if path.is_file()}
            self.assertEqual(actual,set(source_names));self.assertEqual(len(actual),211)
            for name in source_names:self.assertEqual((cfg/name).read_bytes(),host.exported_source(name))
            self.assertEqual((cfg/'configuration.yaml.original-fixture').read_bytes(),original)
            self.assertIn(b'ps_hosted_pair_probe:',(cfg/'configuration.yaml').read_bytes())
            self.assertEqual((cfg/'ps_hosted_core_client.py').read_bytes(),(host.ROOT/'scripts/supervisor_hosted_core_client.py').read_bytes())
            probe=cfg/'custom_components/ps_hosted_pair_probe';self.assertEqual((probe/'__init__.py').read_bytes(),(host.ROOT/'scripts/supervisor_hosted_core_probe.py').read_bytes());ast.parse((probe/'cert_fixture.py').read_bytes())
            with redirect_stdout(io.StringIO()),patch.object(host,'DATA',data):self.assertRaises(FileExistsError,host.stage_core,'a'*32,confirm_current_config=lambda:None)

    def test_core_config_backup_refuses_unowned_paths(self):
        for bad in ('missing','directory','symlink','backup_exists','backup_symlink'):
            with self.subTest(bad=bad),tempfile.TemporaryDirectory() as t:
                cfg=Path(t);existing=cfg/'configuration.yaml';backup=cfg/'configuration.yaml.original-fixture'
                if bad=='directory':existing.mkdir()
                elif bad=='symlink':existing.symlink_to(cfg/'outside')
                elif bad.startswith('backup'):
                    existing.write_bytes(b'original')
                    if bad=='backup_exists':backup.write_bytes(b'prior')
                    else:backup.symlink_to(cfg/'outside')
                output=io.StringIO()
                with redirect_stdout(output):self.assertRaises(ValueError,host.stage_core_config,cfg,None)
                self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()],[] if bad.startswith('backup') else [{'stage':'core_staging_config_backup_absent','passed':True}])
                if bad.startswith('backup'):self.assertEqual(existing.read_bytes(),b'original')
                if bad=='backup_exists':self.assertEqual(backup.read_bytes(),b'prior')
                if bad=='backup_symlink':self.assertTrue(backup.is_symlink())
                if bad=='symlink':self.assertTrue(existing.is_symlink())
                if not bad.startswith('backup'):self.assertFalse(backup.exists())
    def test_stock_config_readiness_waits_missing_only(self):
        with tempfile.TemporaryDirectory() as t:
            cfg=Path(t);existing=cfg/'configuration.yaml';clock=[0.0];checks=[];output=io.StringIO()
            def same_birth():checks.append(True)
            def sleep(seconds):clock[0]+=seconds;existing.write_bytes(b'stock initial')
            with redirect_stdout(output),patch.object(host.time,'monotonic',side_effect=lambda:clock[0]),patch.object(host.time,'sleep',side_effect=sleep):
                witness=host.wait_stock_config(cfg,same_birth,seconds=10)
            self.assertEqual(len(checks),3);self.assertEqual(host.stock_config_state(cfg),('ready',witness));self.assertEqual(existing.read_bytes(),b'stock initial')
            self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()],[{'stage':'stock_config_readiness','outcome':'missing'},{'stage':'stock_config_readiness','outcome':'ready'}])
            existing.write_bytes(b'changed initial stock')
            with redirect_stdout(io.StringIO()):self.assertRaises(ValueError,host.stage_core_config,cfg,witness)
            self.assertFalse((cfg/'configuration.yaml.original-fixture').exists());self.assertEqual(existing.read_bytes(),b'changed initial stock')
        for bad in ('symlink','wrong_type','missing','backup','error','birth'):
            with self.subTest(bad=bad),tempfile.TemporaryDirectory() as t:
                cfg=Path(t);existing=cfg/'configuration.yaml';clock=[0.0];output=io.StringIO();secret='MUST-NOT-BE-PRINTED synthetic private error or output'
                if bad=='symlink':existing.symlink_to(cfg/'outside')
                if bad=='wrong_type':existing.mkdir()
                if bad=='backup':(cfg/'configuration.yaml.original-fixture').symlink_to(cfg/'outside')
                def sleep(seconds):clock[0]+=seconds
                def same_birth():
                    if bad=='birth':raise ValueError(secret)
                original=host.stock_config_state
                def checked(path):
                    if bad=='error':raise PermissionError(secret)
                    return original(path)
                with redirect_stdout(output),patch.object(host.time,'monotonic',side_effect=lambda:clock[0]),patch.object(host.time,'sleep',side_effect=sleep) as sleeping,patch.object(host,'stock_config_state',side_effect=checked):
                    self.assertRaises((ValueError,PermissionError),host.wait_stock_config,cfg,same_birth,seconds=7)
                    self.assertEqual(sleeping.call_count,3 if bad=='missing' else 0)
                self.assertNotIn(secret,output.getvalue())
                self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()],[{'stage':'stock_config_readiness','outcome':bad}] if bad in ('missing','symlink','wrong_type') else [])
                if bad in ('missing','backup','error','birth'):self.assertFalse(existing.exists())

    def test_core_staging_denied_before_any_source_write(self):
        with tempfile.TemporaryDirectory() as t:
            data=Path(t);cfg=data/'homeassistant';cfg.mkdir();original=cfg/'configuration.yaml';original.write_bytes(b'stock initial')
            def denied():raise ValueError('changed actual Core')
            with patch.object(host,'DATA',data),redirect_stdout(io.StringIO()):self.assertRaises(ValueError,host.stage_core,'a'*32,confirm_current_config=denied)
            self.assertEqual(list(cfg.iterdir()),[original]);self.assertEqual(original.read_bytes(),b'stock initial')
    def test_stock_onboarding_wait_checks_same_birth_and_deadline(self):
        identity='a'*64
        for case in ('success','timeout','birth_before','birth_after','birth_during','redirect'):
            with self.subTest(case=case):
                clock=[0.0];calls=[]
                def same_birth():
                    calls.append(True)
                    if (case=='birth_before' and len(calls)==1) or (case in ('birth_after','birth_during') and len(calls)==2):raise ValueError('changed process')
                def sleep(seconds):clock[0]+=seconds
                responses={'success':[ValueError('not ready'),'200'],'timeout':['503']*3,'birth_before':[],'birth_after':['200'],'birth_during':['503'],'redirect':['307']}[case]
                with patch.object(host.time,'monotonic',side_effect=lambda:clock[0]),patch.object(host.time,'sleep',side_effect=sleep),patch.object(host,'docker',side_effect=responses) as docker:
                    if case=='success':host.wait_stock_onboarding(identity,same_birth,seconds=7)
                    else:self.assertRaises(ValueError,host.wait_stock_onboarding,identity,same_birth,seconds=7)
                    self.assertEqual(docker.call_count,len(responses))
                    for entry in docker.call_args_list:
                        self.assertEqual(entry.args[:4],('exec',identity,'python3','-c'));self.assertIn('HTTPConnection("127.0.0.1",80',entry.args[4]);self.assertNotIn('urlopen',entry.args[4])
                self.assertEqual(len(calls),{'success':3,'timeout':3,'birth_before':1,'birth_after':2,'birth_during':2,'redirect':1}[case])
    def test_supervisor_state_waits_only_ordinary_startup(self):
        def info(state):return {'result':'ok','data':{'supervisor':host.SUP_VERSION,'homeassistant':host.CORE_VERSION,'state':state,'hostname':'MUST-NOT-BE-PRINTED'}}
        for case in ('success','timeout','freeze','shutdown','unknown','shape','version','birth','operation'):
            with self.subTest(case=case):
                clock=[0.0];output=io.StringIO();seen=[];secret='MUST-NOT-BE-PRINTED'
                responses={'success':[info('initialize'),info('setup'),info('startup'),info('running')],'timeout':[info('startup')]*4,'freeze':[info('freeze')],'shutdown':[info('shutdown')],'unknown':[info(secret)],'shape':[{'result':secret}],'version':[info('running')|{'data':{'state':'running','homeassistant':secret,'supervisor':host.SUP_VERSION}}],'birth':[info('running')],'operation':[ValueError(secret)]}[case]
                def same_birth():
                    seen.append(True)
                    if case=='birth' and len(seen)==2:raise ValueError(secret)
                with redirect_stdout(output),patch.object(host.time,'monotonic',side_effect=lambda:clock[0]),patch.object(host.time,'sleep',side_effect=lambda seconds:clock.__setitem__(0,clock[0]+seconds)) as sleep,patch.object(host,'docker',side_effect=AssertionError('unexpected Docker')):
                    from unittest.mock import Mock
                    read=Mock(side_effect=responses)
                    if case=='success':host.wait_supervisor_running(read,same_birth,seconds=10)
                    else:self.assertRaises(ValueError,host.wait_supervisor_running,read,same_birth,seconds=10)
                    self.assertEqual(read.call_count,len(responses));self.assertEqual(sleep.call_count,3 if case=='success' else 4 if case=='timeout' else 0)
                self.assertNotIn(secret,output.getvalue())
                expected={'success':['initialize','setup','startup','running'],'timeout':['startup'],'freeze':['freeze'],'shutdown':['shutdown'],'unknown':['unavailable'],'shape':['unavailable'],'version':['unavailable'],'birth':[],'operation':['unavailable']}[case]
                self.assertEqual([json.loads(l)['outcome'] for l in output.getvalue().splitlines()],expected)

    def test_fixture_cli_once_fixed_safe_results(self):
        secret='MUST-NOT-BE-PRINTED'
        for op in ('check','restart'):
            for result,expected in ((SimpleNamespace(returncode=0,stdout=json.dumps({'result':'ok','data':{'secret':secret}}).encode()),'ok'),(SimpleNamespace(returncode=1,stdout=json.dumps({'result':'ok','secret':secret}).encode()),'cli_exit_nonzero'),(SimpleNamespace(returncode=0,stdout=secret.encode()),'malformed_response'),(SimpleNamespace(returncode=0,stdout=json.dumps({'result':secret}).encode()),'api_non_ok'),(SimpleNamespace(returncode=0,stdout=json.dumps({'result':True,'secret':secret}).encode()),'malformed_response'),(subprocess.TimeoutExpired(secret,150),'operation_failed')):
                output=io.StringIO();kwargs={'side_effect':result} if isinstance(result,Exception) else {'return_value':result}
                with redirect_stdout(output),patch.object(host.subprocess,'run',**kwargs) as cmd:
                    if expected=='ok':host.fixture_cli_once(op)
                    else:self.assertRaises(ValueError,host.fixture_cli_once,op)
                    cmd.assert_called_once_with(['docker','exec','hassio_cli','ha','core',op,'--no-progress','--raw-json'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=150,check=False)
                self.assertEqual(json.loads(output.getvalue()),{'stage':'fixture_core_cli','operation':op,'outcome':expected});self.assertNotIn(secret,output.getvalue())
        with patch.object(host.subprocess,'run',side_effect=AssertionError('unexpected Docker')):self.assertRaises(ValueError,host.fixture_cli_once,secret)

    def test_single_restart_denied_after_any_preflight_failure(self):
        for bad in ('check','startup','birth','shape','none'):
            with self.subTest(bad=bad):
                state='startup' if bad=='startup' else 'running';calls=[]
                value={'result':'ok','data':{'supervisor':host.SUP_VERSION,'homeassistant':host.CORE_VERSION,'state':state}}
                if bad=='shape':value={}
                def same_birth():
                    calls.append(True)
                    if bad=='birth' and len(calls)==2:raise ValueError('changed actual Core')
                def command(op):
                    if bad=='check':raise ValueError('check failed')
                with redirect_stdout(io.StringIO()),patch.object(host,'fixture_cli_once',side_effect=command) as cli:
                    if bad=='none':host.perform_initial_restart(lambda:value,same_birth)
                    else:self.assertRaises(ValueError,host.perform_initial_restart,lambda:value,same_birth)
                    self.assertEqual([c.args[0] for c in cli.call_args_list],['check','restart'] if bad=='none' else ['check'])
    def test_fresh_owner_get_then_one_post_and_safe_failure(self):
        # Execute exact child helpers with local fake async transport; no Core,
        # actual onboarding, network, credential injection or response logging.
        tree=ast.parse((host.ROOT/'scripts/supervisor_hosted_core_client.py').read_bytes())
        assign={'BOOTSTRAP_STEPS','BOOTSTRAP_STEP','BOOTSTRAP_HTTP','OWNER_HTTP_STEPS','OWNER_HTTP_OUTCOMES','OWNER_ONBOARD_STEPS','ORIGIN'}
        funcs={'bootstep','initial_failure','owner_http_failure','owner_unique','owner_http','create_initial_owner'}
        definitions=[node for node in tree.body if (isinstance(node,ast.Assign) and any(isinstance(t,ast.Name) and t.id in assign for t in node.targets)) or (isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)) and node.name in funcs)]
        # The source puts ORIGIN/CLIENT on one physical line; include exact
        # CLIENT assignment explicitly, not a fabricated endpoint.
        definitions.extend(node for node in tree.body if isinstance(node,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='CLIENT' for t in node.targets))
        definitions.sort(key=lambda node:node.lineno)
        n={'json':json,'re':re};exec(compile(ast.Module(body=definitions,type_ignores=[]),'exact_child_owner','exec'),n)
        self.assertEqual(n['OWNER_HTTP_STEPS'],host.OWNER_HTTP_STEPS);self.assertEqual(n['OWNER_HTTP_OUTCOMES'],host.OWNER_HTTP_OUTCOMES)
        fresh=[{'step':step,'done':False} for step in ('user','core_config','analytics','integration')];secret='MUST-NOT-BE-PRINTED';code='a'*32
        class Response:
            def __init__(self,status,raw):self.status=status;self.raw=raw;self.content=self;self.reads=0
            async def __aenter__(self):return self
            async def __aexit__(self,*args):return False
            async def read(self,n):
                # Deliberately split valid JSON across chunks; ensure bounded
                # collection is complete and no parse of a partial token.
                self.reads+=1;size=min(n,7 if len(self.raw)<1000 else 32768);out,self.raw=self.raw[:size],self.raw[size:];return out
        class Session:
            def __init__(self,responses):self.responses=iter(responses);self.calls=[]
            def _call(self,method,path,**options):
                self.calls.append((method,path,options));result=next(self.responses)
                if isinstance(result,Exception):raise result
                return result
            def get(self,path,**options):return self._call('get',path,**options)
            def post(self,path,**options):return self._call('post',path,**options)
        def resp(status,value):return Response(status,json.dumps(value).encode())
        for roster in (fresh,[r|{'done':True} if r['step']=='analytics' else r for r in fresh]):
            s=Session([resp(200,roster),resp(200,{'auth_code':code})]);self.assertEqual(asyncio.run(n['create_initial_owner'](s,secret)),code)
            self.assertEqual(s.calls,[('get',n['ORIGIN']+'/api/onboarding',{'allow_redirects':False}),('post',n['ORIGIN']+'/api/onboarding/users',{'json':{'name':'Fixture Owner','username':'ps_owner','password':secret,'client_id':n['CLIENT'],'language':'en'},'allow_redirects':False})])
        bads=[(resp(200,[fresh[0]|{'done':True},*fresh[1:]]),'already_done',200),(resp(200,fresh[:-1]),'malformed_response',200),(resp(200,[fresh[0],fresh[0],*fresh[2:]]),'malformed_response',200),(resp(200,[fresh[0]|{'done':0},*fresh[1:]]),'malformed_response',200),(resp(200,[fresh[0]|{'step':secret},*fresh[1:]]),'malformed_response',200),(resp(200,[fresh[0]|{'extra':secret},*fresh[1:]]),'malformed_response',200),(resp(403,secret),'http_rejected',403),(Response(200,b'not json'),'malformed_response',200),(Response(200,b'x'*1_048_577),'oversize',200),(ValueError(secret),'operation_failed',None)]
        for failure,outcome,status in bads:
            s=Session([failure]);self.assertRaises(ValueError,asyncio.run,n['create_initial_owner'](s,secret));self.assertEqual(len(s.calls),1);self.assertEqual(s.calls[0][0],'get')
            receipt=n['initial_failure']();self.assertEqual(receipt,{'phase':'initial_failure','step':'owner_onboarding_status','outcome':outcome,'http_status':status})
            output=io.StringIO()
            with redirect_stdout(output):self.assertRaises(ValueError,host.require_initial,receipt)
            self.assertEqual(json.loads(output.getvalue()),{'stage':'native_actor_bootstrap','step':'owner_onboarding_status','passed':False,'outcome':outcome,'http_status':status});self.assertNotIn(secret,output.getvalue())
        for failure,outcome,status in ((resp(403,secret),'http_rejected',403),(resp(200,{'auth_code':secret}),'invalid_auth_code',200),(resp(201,{'auth_code':code,'extra':secret}),'invalid_auth_code',201),(Response(200,b'{"auth_code":"a","auth_code":"b"}'),'malformed_response',200),(ValueError(secret),'operation_failed',None)):
            s=Session([resp(200,fresh),failure]);self.assertRaises(ValueError,asyncio.run,n['create_initial_owner'](s,secret));self.assertEqual([c[0] for c in s.calls],['get','post'])
            receipt=n['initial_failure']();self.assertEqual(receipt,{'phase':'initial_failure','step':'owner_onboarding','outcome':outcome,'http_status':status})
            output=io.StringIO()
            with redirect_stdout(output):self.assertRaises(ValueError,host.require_initial,receipt)
            self.assertNotIn(secret,output.getvalue());self.assertEqual(json.loads(output.getvalue())['http_status'],status)
        valid={'phase':'initial_failure','step':'owner_onboarding','outcome':'http_rejected','http_status':403}
        for bad in (valid|{'step':'owner_exchange'},valid|{'outcome':secret},valid|{'http_status':True},valid|{'http_status':200},valid|{'http_status':None},valid|{'extra':secret},valid|{'outcome':'already_done','http_status':200},valid|{'step':'owner_onboarding_status','outcome':'invalid_auth_code','http_status':200}):
            output=io.StringIO()
            with redirect_stdout(output):self.assertRaises(ValueError,host.require_initial,bad)
            self.assertEqual(output.getvalue(),'')
    def test_stock_direct_port_requires_exact_live_birth_and_http80(self):
        data={'version':host.CORE_VERSION,'port':80,'ssl':False};secret='MUST-NOT-BE-PRINTED'
        for bad in (None,{'result':'error'}, {'result':'ok','data':data|{'port':8123}}, {'result':'ok','data':data|{'port':'80'}}, {'result':'ok','data':data|{'port':True}}, {'result':'ok','data':data|{'ssl':True}}, {'result':'ok','data':data|{'ssl':0}}, {'result':'ok','data':data|{'version':secret}}):
            output=io.StringIO();seen=[]
            with redirect_stdout(output):self.assertRaises(ValueError,host.require_direct_core_port,lambda:bad,lambda:seen.append(True))
            self.assertEqual(seen,[True,True]);self.assertEqual(json.loads(output.getvalue()),{'stage':'stock_core_direct_port','outcome':'mismatch'});self.assertNotIn(secret,output.getvalue())
        for bad_birth in (1,2,None):
            output=io.StringIO();seen=[];reads=[]
            def same():
                seen.append(True)
                if len(seen)==bad_birth:raise ValueError('changed actual Core')
            def read():reads.append(True);return {'result':'ok','data':data}
            with redirect_stdout(output):
                if bad_birth:self.assertRaises(ValueError,host.require_direct_core_port,read,same)
                else:host.require_direct_core_port(read,same)
            self.assertEqual(len(reads),0 if bad_birth==1 else 1);self.assertEqual(len(seen),bad_birth or 2)
            self.assertEqual(output.getvalue(),'') if bad_birth else self.assertEqual(json.loads(output.getvalue()),{'stage':'stock_core_direct_port','outcome':'ready'})

    def test_direct_core_client_rejects_all_redirects_before_follow(self):
        tree=ast.parse((host.ROOT/'scripts/supervisor_hosted_core_client.py').read_bytes())
        definitions=[node for node in tree.body if (isinstance(node,ast.Assign) and any(isinstance(t,ast.Name) and t.id in ('ORIGIN','CLIENT') for t in node.targets)) or (isinstance(node,ast.AsyncFunctionDef) and node.name=='reject_redirect')]
        namespace={};exec(compile(ast.Module(body=definitions,type_ignores=[]),'exact_child_direct_origin','exec'),namespace)
        self.assertEqual(namespace['ORIGIN'],'http://127.0.0.1:80');self.assertEqual(namespace['CLIENT'],'http://127.0.0.1:80/')
        for destination in ('http://127.0.0.1:8123/api/onboarding','http://external.invalid/MUST-NOT-BE-PRINTED','http://127.0.0.1:80/api/onboarding'):
            with self.assertRaisesRegex(ValueError,'stock client redirect rejected') as err:asyncio.run(namespace['reject_redirect'](None,None,destination))
            self.assertNotIn(destination,str(err.exception))
        main=next(n for n in tree.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='main')
        source=ast.unparse(main);self.assertIn('trace.on_request_redirect.append(reject_redirect)',source);self.assertIn('trace_configs=[trace]',source)
        client=(host.ROOT/'scripts/supervisor_hosted_core_client.py').read_text();self.assertNotIn('8123',client)
        controller=(host.ROOT/'scripts/supervisor_hosted_controller.py').read_text();self.assertNotIn('8123',controller)
    def test_exact_stock_supervisor_command_once_and_install_diagnostics(self):
        tree=ast.parse((host.ROOT/'scripts/supervisor_hosted_core_client.py').read_bytes())
        names={'SLUG','OPTION','CONFIRM','INSTALL_STEPS','INSTALL_STEP','INSTALL_REASONS','INSTALL_REASON','INSTALL_SUPPORTED'}
        funcs={'install_failure','install_rejected','install_error','check_store','check_supervisor','check_installed_metadata'}
        nodes=[n for n in tree.body if (isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in names for t in n.targets)) or (isinstance(n,ast.ClassDef) and n.name=='WS') or (isinstance(n,ast.FunctionDef) and n.name in funcs)]
        ns={'re':re};exec(compile(ast.Module(body=nodes,type_ignores=[]),'exact_child_install','exec'),ns)
        ws=ns['WS'](None);calls=[];secret='MUST-NOT-BE-PRINTED'
        store={'slug':ns['SLUG'],'name':'PilotSuite Pairing TEST Fixture','repository':'local','version_latest':'0.1.0-alpha.141','arch':['amd64'],'build':True,'installed':False,'available':True,'version':None}
        supervisor={'version':'2026.12.4','healthy':True,'supported':False,'update_available':False}
        installed_store=store|{'installed':True,'version':'0.1.0-alpha.141','ingress':False}
        installed_info=installed_store|{'state':'stopped','detached':False,'protected':True}
        installed_store_reply=installed_store;installed_info_reply=installed_info
        async def call(kind,**fields):
            calls.append((kind,fields))
            if len(calls)==fail_at:raise ValueError(secret)
            return (store_reply if len(calls)==2 else installed_store_reply) if fields['endpoint'].startswith('/store/addons/') else supervisor_reply if fields['endpoint']=='/supervisor/info' else installed_info_reply if fields['endpoint'].endswith('/info') else {}
        ws.call=call
        main=next(n for n in tree.body if isinstance(n,ast.AsyncFunctionDef) and n.name=='main')
        branch=next(n for n in ast.walk(main) if isinstance(n,ast.If) and "op == 'install'" in ast.unparse(n.test))
        exec('async def install(actor):\n    global INSTALL_STEP\n    result={}\n    baseline=True\n    async def witness():return True\n'+''.join('    '+line+'\n' for line in ast.unparse(ast.Module(body=branch.body,type_ignores=[])).splitlines())+'    return result\n',ns)
        endpoints=[('/addons/reload','post'),('/store/addons/'+ns['SLUG'],'get'),('/supervisor/info','get'),('/addons/'+ns['SLUG']+'/install','post'),('/store/addons/'+ns['SLUG'],'get'),('/addons/'+ns['SLUG']+'/info','get'),('/addons/'+ns['SLUG']+'/start','post')]
        def reset():
            calls.clear();ns.update(INSTALL_STEP=None,INSTALL_REASON='transport_or_malformed',INSTALL_SUPPORTED=None)
        store_reply=store|{'private':secret};supervisor_reply=supervisor|{'private':secret}
        def verify_failure(step,reason,supported=None):
            receipt=ns['install_failure']();expected={'phase':'install_failure','step':step,'reason':reason}
            if supported is not None:expected['supervisor_supported']=supported
            self.assertEqual(receipt,expected)
            client=SimpleNamespace(stdin=io.StringIO());out=io.StringIO()
            with patch.object(host,'recv',return_value=receipt),redirect_stdout(out):self.assertRaises(ValueError,host.phase,client,'install')
            self.assertEqual(client.stdin.getvalue(),'{"op":"install"}\n');self.assertEqual(json.loads(out.getvalue()),{'stage':'fixture_app_actor_install','passed':False,**{k:v for k,v in expected.items() if k!='phase'}});self.assertNotIn(secret,out.getvalue())
        for fail_at in range(1,9):
            reset()
            if fail_at<8:self.assertRaises(ValueError,asyncio.run,ns['install'](ws))
            else:self.assertEqual(asyncio.run(ns['install'](ws)),{'supervisor_supported':False})
            self.assertEqual(calls,[('supervisor/api',{'endpoint':ep,'method':method,'timeout':120}) for ep,method in endpoints[:fail_at]])
            verify_failure(('reload','store','supervisor','install','install','install','start','witness')[fail_at-1],'transport_or_malformed',False if fail_at>=4 else None)
        fail_at=99
        for bad,reason in ((None,'store_mismatch'),(store|{'slug':secret},'store_mismatch'),(store|{'repository':secret},'store_mismatch'),(store|{'version_latest':secret},'store_mismatch'),(store|{'arch':['other']},'store_mismatch'),(store|{'build':1},'store_mismatch'),(store|{'build':False},'store_mismatch'),(store|{'installed':True},'already_installed'),(store|{'available':False},'store_unavailable')):
            reset();store_reply=bad
            self.assertRaises(ValueError,asyncio.run,ns['install'](ws));self.assertEqual(len(calls),2);verify_failure('store',reason)
        store_reply=store
        for bad,reason,supported in ((None,'supervisor_mismatch',None),(supervisor|{'version':secret},'supervisor_mismatch',None),(supervisor|{'healthy':1},'supervisor_mismatch',None),(supervisor|{'healthy':False},'supervisor_unhealthy',False),(supervisor|{'update_available':True},'job_supervisor_update_required',False)):
            reset();supervisor_reply=bad
            self.assertRaises(ValueError,asyncio.run,ns['install'](ws));self.assertEqual(len(calls),3);verify_failure('supervisor',reason,supported)
        for supported in (True,False):
            reset();supervisor_reply=supervisor|{'supported':supported}
            self.assertEqual(asyncio.run(ns['install'](ws)),{'supervisor_supported':supported});self.assertEqual(len(calls),7)
        supervisor_reply=supervisor
        for bad_store,bad_info in ((store,installed_info),(installed_store|{'ingress':True},installed_info),(installed_store|{'version':secret},installed_info),(installed_store,installed_info|{'state':'started'}),(installed_store,installed_info|{'detached':True}),(installed_store,installed_info|{'operation':{'pending':True}}),(installed_store,installed_info|{'protected':False}),(installed_store,None)):
            reset();installed_store_reply=bad_store;installed_info_reply=bad_info
            self.assertRaises(ValueError,asyncio.run,ns['install'](ws));self.assertEqual(len(calls),6);self.assertFalse(any(f['endpoint'].endswith('/start') for _,f in calls));verify_failure('install','installed_metadata_mismatch',False)
        installed_store_reply=installed_store;installed_info_reply=installed_info
        for message,reason in ((f"App {ns['SLUG']} does not exist in the store",'store_absent'),("'AppManager.install' blocked from execution, system is not healthy - docker",'job_unhealthy'),("'AppManager.install' blocked from execution, supervisor needs to be updated first",'job_supervisor_update_required'),("'AppManager.install' blocked from execution, no host internet connection",'job_internet'),("'AppManager.install' blocked from execution, not enough free space (1.2GB) left on the device",'job_free_space'),("'AppManager.install' blocked from execution, plugin(s) dns are not up to date and auto-update is disabled",'job_plugins'),(f"An unknown error occurred with app {ns['SLUG']}",'app_unknown'),(f"Could not read metadata for app {ns['SLUG']} due to a filesystem error: {secret}",'filesystem'),(f"Refusing to read repository file of app {ns['SLUG']} from local: {secret}",'repository_confinement'),('Unknown error, see Supervisor logs','stock_generic'),('Docker registry authentication failed for ghcr.io. Check your registry credentials','registry_auth'),('Container registry rate limit exceeded','registry_rate_limit'),('No space left on disk','job_free_space'),(f"Could not read metadata for app foreign due to a filesystem error: {secret}",'unknown'),(f"Docker registry authentication failed for {secret}. Check your registry credentials",'unknown'),(secret,'unknown'),("'different' blocked from execution, no host internet connection",'unknown')):
            error={'code':'unknown_error','message':message}
            self.assertEqual(ns['install_error'](error),reason)
            class Socket:
                async def send_json(self,value):self.value=value
                async def receive_json(self,timeout):return {'id':self.value['id'],'type':'result','success':False,'error':error}
            reset();actual=ns['WS'](None);actual.connection=Socket();ns['INSTALL_STEP']='install'
            self.assertRaises(ValueError,asyncio.run,actual.supervisor(endpoints[3][0],'post'));self.assertEqual(actual.seq,1);verify_failure('install',reason)
        reset()
        for ep,method,data in (('/unapproved','post',None),(endpoints[0][0],'get',None),(endpoints[0][0],'post',{'secret':secret})):
            self.assertRaises(ValueError,asyncio.run,ws.supervisor(ep,method,data))
        self.assertEqual(calls,[])
        good={'phase':'install_failure','step':'reload','reason':'transport_or_malformed'}
        for bad in (good|{'step':secret},good|{'reason':secret},good|{'step':[]},good|{'raw':secret},good|{'phase':secret},good|{'supervisor_supported':1}):
            client=SimpleNamespace(stdin=io.StringIO());out=io.StringIO()
            with patch.object(host,'recv',return_value=bad),redirect_stdout(out):self.assertRaises(ValueError,host.phase,client,'install')
            self.assertEqual(out.getvalue(),'');self.assertEqual(client.stdin.getvalue(),'{"op":"install"}\n')
        client=SimpleNamespace(stdin=io.StringIO());out=io.StringIO()
        with patch.object(host,'recv',return_value=good),redirect_stdout(out):self.assertRaises(ValueError,host.phase,client,'save')
        self.assertEqual(out.getvalue(),'')
        ns['INSTALL_STEP']=secret;self.assertIsNone(ns['install_failure']())
        success={'phase':'install','native_zone_build':True,'supervisor_supported':False};client=SimpleNamespace(stdin=io.StringIO());out=io.StringIO()
        with patch.object(host,'recv',return_value=success),redirect_stdout(out):self.assertEqual(host.phase(client,'install'),success)
        self.assertEqual(json.loads(out.getvalue()),{'stage':'fixture_app_install_prechecks','passed':True,'supervisor_supported':False})
    def test_install_failure_presence_exact_local_readonly_and_birth(self):
        tag='local/amd64-addon-ps_pair_fixture:0.1.0-alpha.141'
        expected=[('container','ls','--all','--filter','name=^/'+host.APP+'$','--format','{{.Names}}'),('image','ls','--filter','reference='+tag,'--format','{{.Repository}}:{{.Tag}}')]
        secret='MUST-NOT-BE-PRINTED'
        with tempfile.TemporaryDirectory() as work:
            data=Path(work)/'data';(data/'apps/data').mkdir(parents=True)
            with patch.object(host,'DATA',data):
                for present in (False,True):
                    target=data/'apps/data'/host.SLUG
                    if present:target.mkdir()
                    out=io.StringIO();seen=[]
                    with patch.object(host,'docker',side_effect=[host.APP if present else '',tag if present else '']) as docker,redirect_stdout(out):
                        host.install_failure_presence(lambda:seen.append(True))
                    self.assertEqual([x.args for x in docker.call_args_list],expected);self.assertEqual(seen,[True,True]);self.assertEqual(json.loads(out.getvalue()),{'stage':'fixture_app_after_install_failure','container_present':present,'image_present':present,'data_directory_present':present})
                    out=io.StringIO()
                    with patch.object(host,'docker',side_effect=[host.APP if present else '',tag if present else '']),redirect_stdout(out):
                        if present:self.assertRaises(ValueError,host.install_failure_presence,lambda:None,baseline=True)
                        else:host.install_failure_presence(lambda:None,baseline=True)
                    self.assertEqual(json.loads(out.getvalue()),{'stage':'fixture_app_pre_install_presence','container_present':present,'image_present':present,'data_directory_present':present})
                target.rmdir();target.symlink_to(data/'missing',target_is_directory=True)
                for responses in ([secret,tag],[host.APP,secret],[host.APP,tag]):
                    out=io.StringIO()
                    with patch.object(host,'docker',side_effect=responses),redirect_stdout(out):self.assertRaises(ValueError,host.install_failure_presence,lambda:None)
                    self.assertEqual(out.getvalue(),'')
                target.unlink()
                for bad_birth in (1,2):
                    seen=[];out=io.StringIO()
                    def same():
                        seen.append(True)
                        if len(seen)==bad_birth:raise ValueError(secret)
                    with patch.object(host,'docker',side_effect=['','']) as docker,redirect_stdout(out):self.assertRaises(ValueError,host.install_failure_presence,same)
                    self.assertEqual(len(docker.call_args_list),0 if bad_birth==1 else 2);self.assertEqual(out.getvalue(),'')
    def test_exact_builder_historical_events_only_fixed_receipt(self):
        name='app_builder_'+host.SLUG;uid='a'*64;secret='MUST-NOT-BE-PRINTED'
        def row(action,code='',who=uid,observed=name):return '|'.join(('container',action,who,observed,code))
        fmt='{{.Type}}|{{.Action}}|{{.Actor.ID}}|{{index .Actor.Attributes "name"}}|{{index .Actor.Attributes "exitCode"}}'
        expected=('events','--since','1.000000001','--until','2.000000002','--filter','type=container','--filter','container='+name,'--filter','event=create','--filter','event=start','--filter','event=die','--filter','event=destroy','--format',fmt)
        for data,observed,exit_value in (('',set(),'unobserved'),(row('start'),{'start'},'unobserved'),('\n'.join((row('create'),row('start'),row('die','1'),row('destroy'))),{'create','start','die','destroy'},'nonzero'),(row('die','0'),{'die'},'zero')):
            out=io.StringIO();seen=[]
            with patch.object(host,'docker',return_value=data) as docker,redirect_stdout(out):host.builder_events(lambda:seen.append(True),1_000_000_001,2_000_000_002)
            docker.assert_called_once_with(*expected,timeout=15);self.assertEqual(seen,[True,True]);self.assertEqual(json.loads(out.getvalue()),{'stage':'fixture_builder_historical_events',**{action+'_observed':action in observed for action in ('create','start','die','destroy')},'exit_observed':exit_value,'coverage':'bounded_cache_observation_only'});self.assertNotIn(uid,out.getvalue())
        for data in (row('create',observed=secret),row('create',who=secret),row('foreign'),row('die',secret),row('die','256'),row('start','1'),row('start')+'\n'+row('die','1',who='b'*64),row('start')+'\n'+row('start'),row('die','1')+'\n'+row('start'),'\n'.join([row('start')]*17),secret):
            out=io.StringIO()
            with patch.object(host,'docker',return_value=data),redirect_stdout(out):self.assertRaises(ValueError,host.builder_events,lambda:None,1_000_000_001,2_000_000_002)
            self.assertEqual(out.getvalue(),'')
        for lo,hi in ((0,1),(True,2),(2,1),(1,600_000_000_002)):
            with patch.object(host,'docker') as docker:self.assertRaises(ValueError,host.builder_events,lambda:None,lo,hi)
            docker.assert_not_called()
        for bad in (1,2):
            out=io.StringIO();seen=[]
            def birth():
                seen.append(True)
                if len(seen)==bad:raise ValueError(secret)
            with patch.object(host,'docker',return_value='') as docker,redirect_stdout(out):self.assertRaises(ValueError,host.builder_events,birth,1_000_000_001,2_000_000_002)
            self.assertEqual(docker.call_count,0 if bad==1 else 1);self.assertEqual(out.getvalue(),'')
    def test_supervisor_attempt_log_exact_categories_and_no_raw(self):
        uid='a'*64;secret='MUST-NOT-BE-PRINTED';tag='local/amd64-addon-ps_pair_fixture:0.1.0-alpha.141'
        stamp='2026-12-24T00:00:00.123456789Z';lo=host.docker_log_ns(stamp)-1;hi=lo+2
        def row(logger,level,message,colour=False):
            body=f'2026-12-24 00:00:00.123+00:00 {level} (MainThread) [{logger}] {message}'
            if colour:body='\x1b[31m'+body+'\x1b[0m'
            return stamp+' '+body
        matching=[row('supervisor.apps.app','INFO','Creating Home Assistant app data folder /data/apps/data/'+host.SLUG),row('supervisor.docker.app','INFO','Starting build for '+tag,True),row('supervisor.apps.app','ERROR','Could not build image for app '+host.SLUG+": Can't get image metadata for "+tag+" after build: "+secret),row('supervisor.apps.app','ERROR','Could not pull image to update app '+host.SLUG+': '+secret),stamp+' raw continuation '+secret]
        data=('\n'.join(matching)+'\n').encode()
        out=io.StringIO();seen=[]
        args=['docker','logs','--timestamps','--since',f'{lo//10**9}.{lo%10**9:09d}','--until',f'{hi//10**9}.{hi%10**9:09d}','--tail','128',uid]
        with patch.object(host,'SUP_CREATED_ID',uid),patch.object(host,'bounded_attempt_log',return_value=data) as capture,redirect_stdout(out):host.supervisor_attempt_receipt(lambda:seen.append(True) or uid,lo,hi)
        capture.assert_called_once_with(args);self.assertEqual(seen,[True,True]);self.assertEqual(json.loads(out.getvalue()),{'stage':'fixture_supervisor_attempt_categories','data_folder_logged':True,'build_entered':True,'build_error':True,'image_pull_error':True,'metadata_error':True,'build_subcategory':'build_metadata','coverage':'bounded_exact_logger_observation_only'});self.assertNotIn(secret,out.getvalue());self.assertNotIn(uid,out.getvalue());self.assertNotIn(stamp,out.getvalue())
        unrelated=[row('supervisor.apps.app','ERROR','Could not build image for app unrelated: '+secret),row('other.logger','ERROR','Could not build image for app '+host.SLUG+': '+secret),row('supervisor.docker.app','INFO','Starting build for '+tag+'-other'),row('supervisor.docker.manager','ERROR','Could not build image for app '+host.SLUG+': '+secret),stamp+' Traceback '+secret]
        self.assertEqual(host.classify_supervisor_attempt('\n'.join(unrelated).encode(),lo,hi),{'data_folder_logged':False,'build_entered':False,'build_error':False,'image_pull_error':False,'metadata_error':False,'build_subcategory':'unobserved'})
        self.assertTrue(host.classify_supervisor_attempt(row('supervisor.docker.app','ERROR','Docker build failed for '+tag+' (exit code 1). Build output:').encode(),lo,hi)['build_error'])
        for bad in (secret.encode(),b'x'*131073,b'\xff',('\n'.join(matching*26)).encode(),(stamp+' \x1b[999m'+matching[0].split(' ',1)[1]).encode(),(stamp+' 2026-12-24 00:00:00.123+00:00 INVALID (MainThread) [supervisor.apps.app] '+secret).encode(),data.replace(stamp.encode(),b'2026-12-24T00:00:01.123456789Z'),row('supervisor.apps.app','ERROR','Could not build image for app '+host.SLUG+': '+secret+'\x1b[999m').encode(),data.replace(b'00:00:00.123+00:00',b'00:00:02.123+00:00')):
            out=io.StringIO()
            with patch.object(host,'SUP_CREATED_ID',uid),patch.object(host,'bounded_attempt_log',return_value=bad),redirect_stdout(out):self.assertRaises(ValueError,host.supervisor_attempt_receipt,lambda:uid,lo,hi)
            self.assertEqual(out.getvalue(),'')
        for bad_id,bad_window in ((secret,(lo,hi)),(uid,(hi,lo)),(uid,(1,600_000_000_002))):
            with patch.object(host,'SUP_CREATED_ID',bad_id),patch.object(host,'bounded_attempt_log') as capture:self.assertRaises(ValueError,host.supervisor_attempt_receipt,lambda:None,*bad_window)
            capture.assert_not_called()
        for bad in (1,2):
            seen=[];out=io.StringIO()
            def same():
                seen.append(True)
                if len(seen)==bad:raise ValueError(secret)
                return uid
            with patch.object(host,'SUP_CREATED_ID',uid),patch.object(host,'bounded_attempt_log',return_value=data) as capture,redirect_stdout(out):self.assertRaises(ValueError,host.supervisor_attempt_receipt,same,lo,hi)
            self.assertEqual(capture.call_count,0 if bad==1 else 1);self.assertEqual(out.getvalue(),'')
        # Both captured identities must be exactly the created Supervisor.
        for identities in (['b'*64],[uid,'b'*64]):
            out=io.StringIO();values=iter(identities)
            with patch.object(host,'SUP_CREATED_ID',uid),patch.object(host,'bounded_attempt_log',return_value=data) as capture,redirect_stdout(out):self.assertRaises(ValueError,host.supervisor_attempt_receipt,lambda:next(values),lo,hi)
            self.assertEqual(capture.call_count,0 if len(identities)==1 else 1);self.assertEqual(out.getvalue(),'')
        # Offset-normalized stock time in the same actual instant accepted;
        # nearby queue delay within the fixed bound accepted, not arbitrary.
        self.assertTrue(host.classify_supervisor_attempt(data.replace(b'00:00:00.123+00:00',b'01:00:00.123+01:00'),lo,hi)['build_entered'])
        self.assertTrue(host.classify_supervisor_attempt(data.replace(b'00:00:00.123+00:00',b'00:00:00.999+00:00'),lo,hi)['build_entered'])
    def test_supervisor_nested_build_classification_is_exact_and_private(self):
        tag='local/amd64-addon-ps_pair_fixture:0.1.0-alpha.141';secret='MUST-NOT-BE-PRINTED'
        stamp='2026-12-24T00:00:00.123456789Z';lo=host.docker_log_ns(stamp)-1;hi=lo+2
        outer="Can't build "+tag+": "
        parent='Could not build image for app '+host.SLUG+': '
        command="Can't execute command: "
        img='docker:28.1.2-cli';builder='app_builder_'+host.SLUG
        def row(msg,logger='supervisor.docker.app',level='ERROR'):
            return stamp+f' 2026-12-24 00:00:00.123+00:00 {level} (MainThread) [{logger}] '+msg
        def check(lines,expected):
            value=host.classify_supervisor_attempt(('\n'.join(lines)+'\n').encode(),lo,hi)
            self.assertEqual(value['build_subcategory'],expected)
            self.assertNotIn(secret,json.dumps(value))
        cases=[
            ('builder_image_inspect', 'Timeout inspecting image '+img),
            ('builder_image_inspect', "Can't inspect image "+img+': '+secret),
            ('builder_image_pull', "Can't pull image "+img+': '+secret),
            ('builder_container_create',command+'Timeout creating container from '+img),
            ('builder_container_create',command+'Image '+img+' does not exist'),
            ('builder_container_create',command+"Can't create container from "+img+': '+secret),
            ('builder_container_start',command+'Timeout starting '+builder),
            ('builder_container_start',command+"Can't start "+builder+': '+secret),
            ('builder_command_transport_or_unknown',command+secret),
            ('builder_command_transport_or_unknown',command+"Can't start app_builder_foreign: "+secret),
            ('wrapped_unknown',"Can't pull image docker:28.1-cli: "+secret),
            ('wrapped_unknown',"Can't pull image "+img+'-other: '+secret),
            ('wrapped_unknown',secret+" Can't pull image "+img+': '+secret),
            ('wrapped_unknown',"Can't pull image "+img+': '),
            ('wrapped_unknown',command),
        ]
        for category,cause in cases:
            with self.subTest(category=category):
                check([row(outer+cause)],category)
                check([row(parent+outer+cause,'supervisor.apps.app')],category)
                check([row(outer+cause),row(parent+outer+cause,'supervisor.apps.app')],category)
        for cause in ('Timeout cleaning up existing builder container',"Can't clean up existing builder container: "+secret):
            check([row(cause)],'unobserved')
            check([row(parent+cause,'supervisor.apps.app')],'builder_cleanup')
        for category,msg in (('build_exit_nonzero','Docker build failed for '+tag+' (exit code 1). Build output:'),('build_metadata',"Can't get image metadata for "+tag+' after build: '+secret),('build_metadata','Timeout getting image metadata for '+tag+' after build')):
            check([row(msg)],category)
            check([row(parent+msg,'supervisor.apps.app')],category)
        check([row(outer+"Can't pull image "+img+': '+secret),row(outer+command+"Can't start "+builder+': '+secret)],'wrapped_unknown')
        check([row(outer+"Can't pull image "+img+': '+secret),row(parent+secret,'supervisor.apps.app')],'builder_image_pull')
        for msg in ("Can't build "+tag+'-other: '+cases[2][1],outer[:-1], 'Docker build failed for '+tag+' (exit code 0). Build output:'):
            check([row(msg)],'unobserved')
        check([row(outer+cases[2][1],'supervisor.docker.manager'),row(outer+cases[2][1],level='INFO'),stamp+' '+outer+cases[2][1]],'unobserved')
        check([row(parent+outer+cases[2][1],'other.logger'),row(parent.replace(host.SLUG,'foreign')+outer+cases[2][1],'supervisor.apps.app')],'unobserved')
    def test_bounded_attempt_log_pipe_never_exports_or_overreads(self):
        secret=b'MUST-NOT-BE-PRINTED'
        class Pipe:
            def fileno(self):return 42
            def close(self):self.closed=True
        class Proc:
            def __init__(self,status):
                self.stdout=Pipe();self.status=status;self.finished=False;self.killed=False
            def wait(self,timeout):self.finished=True;return self.status
            def poll(self):return self.status if self.finished else None
            def kill(self):self.killed=True
        for chunks,ready,status,limit,expected in (([secret,b''],True,0,128,secret),([secret],True,0,4,None),([secret,b''],True,1,128,None),([],False,0,128,None)):
            proc=Proc(status);out=io.StringIO();args=['fixed','local-only']
            with patch.object(host.subprocess,'Popen',return_value=proc) as popen,patch.object(host.select,'select',return_value=([proc.stdout] if ready else [],[],[])),patch.object(host.os,'read',side_effect=chunks) as read,redirect_stdout(out):
                if expected is not None:self.assertEqual(host.bounded_attempt_log(args,limit=limit),expected)
                else:self.assertRaises(ValueError,host.bounded_attempt_log,args,limit=limit)
            popen.assert_called_once_with(args,stdout=subprocess.PIPE,stderr=subprocess.STDOUT);self.assertEqual(out.getvalue(),'');self.assertTrue(proc.stdout.closed)
            self.assertTrue(all(c.args[1]<=min(4096,limit+1) for c in read.call_args_list))
            if not ready or limit==4:self.assertTrue(proc.killed)
    def test_syntax_and_guards(self):
        for name in ('supervisor_hosted_core_probe.py','supervisor_hosted_core_client.py','supervisor_hosted_app_probe.py','supervisor_hosted_controller.py'):ast.parse((host.ROOT/'scripts'/name).read_bytes())
        self.assertNotIn('DISCOVERY_READY=True',(host.ROOT/'scripts/supervisor_hosted_core_probe.py').read_text())
if __name__=='__main__':unittest.main()
