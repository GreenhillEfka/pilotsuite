"""Offline process-contract and dormant workflow validation. No real gh call."""
import json
import os
import tempfile
from unittest.mock import patch
from pathlib import Path
import subprocess
import sys
import unittest
import yaml

ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT/'scripts'))
import native_release_github as delivery
from native_release_github import GitHubNativeRelease, PREFIX
from native_release_intent import ASSETS, FIELDS, Intent, JOBS, exact_sha, strict_json, publish_verified_draft
from release_preflight import ALPHA, resolve_control_protocol

COMMIT='a'*40
TAG='0.1.11'

class FakeGH:
    def __init__(self):
        self.calls=[]; self.mutations=[]; self.tag=None; self.draft=None; self.files={};self.main=COMMIT
        self.next_id=20; self.error=None;self.tamper=False;self.fail_when=None

    def __call__(self,args,**kwargs):
        assert args[:4]==['gh','api','--hostname','github.com'] and kwargs.get('check') is False
        self.calls.append(args);method=args[args.index('--method')+1]; path=args[args.index('--method')+2]
        fields={}
        for i,arg in enumerate(args[:-1]):
            if arg in ('-f','-F'):
                key,value=args[i+1].split('=',1);fields[key]=value
        def reply(data,status=200):
            body=json.dumps(data).encode(); output=f'HTTP/2.0 {status} Test\r\nContent-Type: application/json\r\n\r\n'.encode()+body
            return subprocess.CompletedProcess(args,0 if status in (200,201) else 1,output,b'')
        if self.fail_when and self.fail_when(method,path):
            if self.error=='timeout':raise subprocess.TimeoutExpired(['RAW_PRIVATE_TOKEN',path],60,stderr=b'RAW_PRIVATE_STDERR')
            if self.error=='no-status':return subprocess.CompletedProcess(args,1,b'RAW_PRIVATE_RESPONSE',b'RAW_PRIVATE_STDERR')
            if self.error=='bad-json':return subprocess.CompletedProcess(args,0,b'HTTP/2.0 200 Test\r\n\r\nRAW_PRIVATE_RESPONSE',b'RAW_PRIVATE_STDERR')
            return reply({'message':'RAW_PRIVATE_RESPONSE'},self.error)
        if self.error is not None and not self.fail_when:return reply({'message':'private test error'},self.error)
        if path==PREFIX+'/git/ref/heads/main':return reply({'ref':'refs/heads/main','object':{'type':'commit','sha':self.main}})
        if path==PREFIX+'/git/ref/tags/'+TAG:return reply({'ref':'refs/tags/'+TAG,'object':{'type':'commit','sha':self.tag}}) if self.tag else reply({},404)
        if path==PREFIX+'/git/refs':
            assert method=='POST' and fields=={'ref':'refs/tags/'+TAG,'sha':COMMIT} and not self.tag
            self.tag=COMMIT;self.mutations.append('tag');return reply({},201)
        if path==PREFIX+'/releases?per_page=100&page=1':return reply([self.draft] if self.draft else [])
        if path==PREFIX+'/releases':
            assert method=='POST' and self.tag==COMMIT and self.draft is None
            assert fields['draft']=='true' and fields['target_commitish']==COMMIT and fields['tag_name']==TAG
            self.draft={'id':7,'tag_name':TAG,'target_commitish':COMMIT,'draft':True}; self.mutations.append('draft');return reply(self.draft,201)
        if path==PREFIX+'/releases/7/assets?per_page=100&page=1':
            return reply([{'name':name,'id':ident,'state':'uploaded'} for name,(ident,_) in self.files.items()])
        if path==PREFIX+'/releases/7' and method=='GET':return reply(self.draft)
        if path==PREFIX+'/releases/7' and method=='PATCH':
            assert fields=={'draft':'false'} and self.draft['draft'];self.draft['draft']=False;self.mutations.append('publish');return reply(self.draft)
        if path.startswith('https://uploads.github.com/'+PREFIX+'/releases/7/assets?name='):
            name=path.split('?name=')[1];assert method=='POST' and name in ASSETS and name not in self.files
            data=Path(args[args.index('--input')+1]).read_bytes(); self.next_id+=1
            self.files[name]=(self.next_id,b'wrong' if self.tamper else data);self.mutations.append(name)
            return reply({'name':name,'id':self.next_id,'state':'uploaded','size':len(data)},201)
        if path.startswith(PREFIX+'/releases/assets/'):
            asset=int(path.rsplit('/',1)[1]); [(ident,data)]=[(i,d) for i,d in self.files.values() if i==asset]
            assert args[-1]=='Accept: application/octet-stream';return subprocess.CompletedProcess(args,0,data,b'')
        raise AssertionError((method,path))

class VisibilityFakeGH(FakeGH):
    def __init__(self, mode):
        super().__init__();self.tag=COMMIT;self.mode=mode;self.reads=0
    def __call__(self,args,**kw):
        method=args[args.index('--method')+1];path=args[args.index('--method')+2]
        def response(data,code=200):
            self.calls.append(args)
            return subprocess.CompletedProcess(args,0 if code==200 else 1,f'HTTP/2.0 {code} Test\r\n\r\n'.encode()+json.dumps(data).encode(),b'')
        if method=='GET' and path==PREFIX+'/releases?per_page=100&page=1' and self.draft:
            self.reads+=1
            if self.mode=='never' or self.mode=='once' and self.reads==1:return response([])
            if self.mode=='foreign':return response([dict(self.draft,id=9)])
            if self.mode=='duplicate':return response([self.draft,dict(self.draft,id=9)])
            if self.mode=='wrong-tag':return response([dict(self.draft,target_commitish='main')])
            if self.mode=='malformed':return response({})
        if method=='GET' and path==PREFIX+'/releases/7' and self.draft:
            if self.mode=='denied':return response({},403)
            if self.mode=='direct404':return response({},404)
            if self.mode=='drift':self.main='c'*40
            if self.mode=='tag-drift':self.tag='c'*40
            if self.mode=='foreign-asset':self.files['foreign']=(55,b'not ours')
        return super().__call__(args,**kw)

class GitHubAdapterTests(unittest.TestCase):
    def setUp(self):
        self.fake=FakeGH(); self.adapter=GitHubNativeRelease(COMMIT,run=self.fake)
        self.intent=Intent(COMMIT,'b'*40,'0.1.0-alpha.139',TAG,True);self.assets={name:name.encode() for name in ASSETS}

    def publish(self):
        return publish_verified_draft(self.intent,self.assets,adapter=self.adapter,
            verify=lambda intent, assets:self.assertEqual((intent,assets),(self.intent,self.assets)))

    def test_created_draft_visibility_wait_only_after_confirmed_create(self):
        for mode,success,reads,waits in [('once',True,2,[.25]),('never',False,4,[.25,.75,1.5]),('foreign',False,1,[]),('duplicate',False,1,[]),('wrong-tag',False,1,[]),('malformed',False,1,[]),('denied',False,0,[]),('direct404',False,0,[]),('drift',False,0,[]),('tag-drift',False,0,[]),('foreign-asset',False,1,[])]:
            with self.subTest(mode=mode):
                f=VisibilityFakeGH(mode);a=GitHubNativeRelease(COMMIT,run=f)
                with patch.object(delivery,'sleep',create=True) as timing:
                    if success:a.create_draft(TAG,COMMIT)
                    else:
                        with self.assertRaises(ValueError):a.create_draft(TAG,COMMIT)
                self.assertEqual(f.reads,reads);self.assertEqual([x.args[0] for x in timing.call_args_list],waits)
                self.assertEqual(f.mutations,['draft'])
                self.assertEqual(sum(args[args.index('--method')+1]=='POST' for args in f.calls),1)
                self.assertTrue(all(args[args.index('--method')+1]=='GET' or args[args.index('--method')+2]==PREFIX+'/releases' for args in f.calls))
    def test_existing_draft_and_published_never_enter_visibility_wait(self):
        for draft in (True,False):
            with self.subTest(draft=draft):
                f=FakeGH();f.tag=COMMIT;f.draft={'id':7,'tag_name':TAG,'target_commitish':COMMIT,'draft':draft};f.files={n:(20+i,data) for i,(n,data) in enumerate(self.assets.items())}
                a=GitHubNativeRelease(COMMIT,run=f)
                with patch.object(delivery,'sleep',create=True) as timing:
                    self.assertEqual(publish_verified_draft(self.intent,self.assets,adapter=a,verify=lambda *_:None),'published_verified' if draft else 'already_published')
                    timing.assert_not_called()
                self.assertEqual(f.mutations,['publish'] if draft else [])
    def test_create_visibility_gap_reproduces_baseline_before_any_upload(self):
        f=VisibilityFakeGH('once');a=GitHubNativeRelease(COMMIT,run=f)
        with patch.object(delivery,'sleep',create=True):
            result=publish_verified_draft(self.intent,self.assets,adapter=a,verify=lambda *_:None)
        self.assertEqual(result,'published_verified')
        self.assertEqual(f.mutations,['draft',*sorted(ASSETS),'publish'])

    def test_create_only_exact_redownload_and_idempotent(self):
        self.assertEqual(self.publish(),'published_verified')
        self.assertEqual(self.fake.mutations,['tag','draft',*sorted(ASSETS),'publish'])
        self.fake.mutations.clear();self.assertEqual(self.publish(),'already_published');self.assertEqual(self.fake.mutations,[])
        self.assertTrue(all('--clobber' not in args and '--force' not in args and 'DELETE' not in args for args in self.fake.calls))

    def test_bad_tag_stale_main_auth_error_and_tamper_stop_without_publish(self):
        self.fake.tag='c'*40
        with self.assertRaises(ValueError):self.publish()
        self.assertEqual(self.fake.mutations,[])
        self.fake.tag=None;self.fake.main='c'*40
        with self.assertRaises(ValueError):self.publish()
        self.assertEqual(self.fake.mutations,[])
        self.fake.main=COMMIT;self.fake.error=403
        with self.assertRaises(ValueError):self.publish()
        self.assertEqual(self.fake.mutations,[])
        self.fake.error=None;self.fake.tamper=True
        with self.assertRaises(ValueError):self.publish()
        self.assertNotIn('publish',self.fake.mutations)

    def test_draft_wrong_target_and_asset_unknown_are_not_modified(self):
        self.fake.tag=COMMIT;self.fake.draft={'id':7,'tag_name':TAG,'target_commitish':'main','draft':True}
        with self.assertRaises(ValueError):self.publish()
        self.assertEqual(self.fake.mutations,[])
        self.fake.draft['target_commitish']=COMMIT;self.fake.files['other']=(42,b'foreign')
        with self.assertRaises(ValueError):self.publish()
        self.assertEqual(self.fake.mutations,[])

    def cli_failure(self,fake,*,bad_intent=False):
        with tempfile.TemporaryDirectory() as root:
            event=Path(root)/'private-event.json';event.write_text('{}')
            argv=['delivery','--asset',str(Path(root)/'private.zip'),'--receipt',str(Path(root)/'private.json')]
            env={'GITHUB_SHA':COMMIT,'GITHUB_EVENT_PATH':str(event),'GITHUB_EVENT_NAME':'push','PILOTSUITE_RELEASE_NEEDS':'{}','GH_TOKEN':'RAW_PRIVATE_TOKEN'}
            adapter=GitHubNativeRelease(COMMIT,run=fake)
            with patch.dict(os.environ,env),patch.object(sys,'argv',argv),patch.object(delivery,'GitHubNativeRelease',lambda candidate:adapter), \
                    patch.object(delivery,'validate_intent',side_effect=ValueError('RAW_PRIVATE_INTENT') if bad_intent else None,return_value=self.intent), \
                    patch.object(delivery,'verified_asset_pair',return_value=self.assets),self.assertRaises(SystemExit) as failure:
                delivery.main()
            message=str(failure.exception)
            for private in ('RAW_PRIVATE',PREFIX,COMMIT,str(event),TAG,'https://'):
                self.assertNotIn(private,message)
            return message

    def test_fixed_safe_stage_status_diagnostics_without_retries(self):
        cases=[('readback',503,lambda method,path:path.endswith('/git/ref/heads/main'),[]),
               ('tag',403,lambda method,path:method=='POST' and path.endswith('/git/refs'),[]),
               ('draft',422,lambda method,path:method=='POST' and path.endswith('/releases'),['tag']),
               ('upload',503,lambda method,path:method=='POST' and path.startswith('https://uploads.github.com'),['tag','draft']),
               ('upload','timeout',lambda method,path:method=='POST' and path.startswith('https://uploads.github.com'),['tag','draft']),
               ('upload','no-status',lambda method,path:method=='POST' and path.startswith('https://uploads.github.com'),['tag','draft']),
               ('upload','bad-json',lambda method,path:method=='POST' and path.startswith('https://uploads.github.com'),['tag','draft']),
               ('publish',409,lambda method,path:method=='PATCH', ['tag','draft',*sorted(ASSETS)])]
        for stage,status,fail,mutations in cases:
            with self.subTest(stage=stage,status=status):
                fake=FakeGH();fake.error=status;fake.fail_when=fail
                message=self.cli_failure(fake)
                self.assertIn('stage='+stage,message)
                if type(status) is int:self.assertIn('HTTP '+str(status),message)
                elif status=='bad-json':self.assertIn('HTTP 200',message)
                else:self.assertNotIn('HTTP ',message)
                self.assertEqual(fake.mutations,mutations)
                failures=sum(fail(args[args.index('--method')+1],args[args.index('--method')+2]) for args in fake.calls)
                self.assertEqual(failures,1,'no retries or subsequent endpoint call')
        fake=FakeGH();fake.tamper=True
        self.assertIn('stage=verify',self.cli_failure(fake));self.assertNotIn('publish',fake.mutations)
        fake=FakeGH();self.assertIn('stage=intent',self.cli_failure(fake,bad_intent=True));self.assertEqual(fake.mutations,[])
        self.assertEqual(delivery._failure_message(type('Untrusted',(),{'stage':'RAW_PRIVATE_TOKEN','http_status':'RAW_PRIVATE_STATUS'})()),
                         'Native release delivery failed closed (stage=intent); inspect verified release state before retry')
        self.assertNotIn('HTTP',delivery._failure_message(type('Invalid',(),{'stage':'upload','http_status':999})()))

    def test_conditional_workflow_preserves_six_checks_and_least_privilege(self):
        workflow=yaml.load((ROOT/'.github/workflows/ci.yml').read_text(),Loader=yaml.BaseLoader)
        jobs=workflow['jobs']; self.assertEqual(set(jobs)-{'native-release-delivery'},JOBS)
        self.assertEqual(workflow['permissions'],{'contents':'read'})
        delivery=jobs['native-release-delivery'];self.assertEqual(set(delivery['needs']),JOBS)
        self.assertEqual(delivery['permissions'],{'contents':'write'})
        self.assertIn("github.event_name == 'push'",delivery['if']);self.assertIn("refs/heads/main",delivery['if'])
        self.assertIn('!github.event.forced',delivery['if']);self.assertIn('success()',delivery['if'])
        # Ordinary development has no marker (or retains the prior marker).
        # A deliberately stamped candidate must carry the exact current schema
        # and versions; the main-push gate separately proves prior commit ancestry.
        intent_path=ROOT/'docs/RELEASE_INTENT.json'
        if intent_path.exists():
            raw=intent_path.read_text();self.assertLessEqual(len(raw.encode()),2048)
            marker=strict_json(raw);self.assertEqual(set(marker),FIELDS)
            self.assertEqual(marker['schema'],'pilotsuite-release-intent/1')
            self.assertIn(marker['mode'],('manual','daily'))
            self.assertIsNotNone(ALPHA.fullmatch(marker['app_version']))
            self.assertEqual(marker['app_version'],(ROOT/'VERSION').read_text().strip())
            native=ROOT/'custom_components/pilotsuite_single_action'
            self.assertEqual(marker['native_version'],json.loads((native/'manifest.json').read_text())['version'])
            self.assertIs(type(marker['control_protocol']),int)
            self.assertEqual(marker['control_protocol'],resolve_control_protocol((native/'native.py').read_text()))
            self.assertTrue(exact_sha(marker['previous_app_source']))
            self.assertTrue(exact_sha(marker['previous_native_source']))
        steps=delivery['steps'];self.assertEqual(steps[0]['with']['persist-credentials'],'false')
        self.assertIn('git diff --quiet',steps[1]['run'])
        self.assertIn('if ! git cat-file -e',steps[1]['run'])
        self.assertEqual(steps[1]['run'].count("echo 'changed=false'"),2)
        self.assertEqual(steps[1]['run'].count("echo 'changed=true'"),1)
        self.assertEqual(steps[-2]['with']['name'],'pilotsuite-native-installable')
        self.assertEqual(steps[-1]['env']['GH_TOKEN'],'${{ github.token }}')
        self.assertEqual(steps[-1]['if'],"steps.intent.outputs.changed == 'true'")
