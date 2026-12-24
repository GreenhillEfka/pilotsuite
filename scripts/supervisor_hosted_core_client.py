"""TEST controller inside disposable actual Core container. One stock synthetic actor WS.
Stdin receives fixed phases only; stdout reports narrow public receipts, never tokens/options.
"""
import asyncio,base64,hashlib,json,re,secrets,sys
from aiohttp import ClientSession,ClientTimeout,TraceConfig
ORIGIN='http://127.0.0.1:80';CLIENT=ORIGIN+'/';DOMAIN='pilotsuite_single_action';SLUG='local_ps_pair_fixture';ANCHOR='binary_sensor.pair_probe_presence'
OPTION='private_maintenance_public_binding';CONFIRM='private_maintenance_confirmed_revision';BUILD='4e534ad1ae1dde84a1727c022f5be5351ec5fa16554daebe85a448c535d3b907'
BOOTSTRAP_STEPS=frozenset(('client_session', 'owner_onboarding_status', 'owner_onboarding', 'owner_exchange', 'owner_ws', 'admin_user', 'admin_credentials', 'admin_login', 'admin_ws', 'reader_user', 'reader_credentials', 'reader_login', 'reader_ws', 'owner_close', 'initial_overview', 'initial_zone', 'initial_diagnostics', 'initial_scope_check', 'initial_build_check'))
BOOTSTRAP_STEP='client_session'
BOOTSTRAP_HTTP=None
INSTALL_STEPS=frozenset({'reload','store','supervisor','install','start','witness'})
INSTALL_REASONS=frozenset({'transport_or_malformed','store_absent','store_mismatch','already_installed','store_unavailable','supervisor_mismatch','supervisor_unhealthy','job_supervisor_update_required','job_unhealthy','job_internet','job_free_space','job_plugins','architecture','build','app_unknown','filesystem','repository_confinement','stock_generic','registry_auth','registry_rate_limit','job_invalid','job_timeout','job_failed','job_observation_unavailable','installed_metadata_mismatch','apparmor','unknown'})
INSTALL_STEP=None
INSTALL_REASON='transport_or_malformed'
INSTALL_SUPPORTED=None
INSTALL_JOB_STATE=None
INSTALL_JOB_CHILD=None
INSTALL_JOB_CHILD_ID=None
INSTALL_JOB_CHILD_RETAINED=None
JOB_ERROR_TYPES={'AppFileReadError':'filesystem','AppRepositoryFileUnsafeError':'repository_confinement','HostAppArmorError':'apparmor','HostAppArmorLoadProfileError':'apparmor','AppBuildFailedUnknownError':'build','DockerBuildError':'build','AppBuildDockerfileMissingError':'build','AppUnknownError':'app_unknown','DockerRegistryAuthError':'registry_auth','DockerRegistryRateLimitExceeded':'registry_rate_limit','DockerNoSpaceOnDevice':'job_free_space','AppsJobError':'job_failed','JobException':'job_failed','HassioError':'stock_generic'}
JOB_ERROR_KEYS={'app_file_read_error':'filesystem','app_repository_file_unsafe_error':'repository_confinement','app_build_failed_unknown_error':'build','app_build_dockerfile_missing_error':'build','app_unknown_error':'app_unknown','docker_registry_auth_error':'registry_auth','container_registry_rate_limit_exceeded':'registry_rate_limit','ghcr_rate_limit_exceeded':'registry_rate_limit','docker_no_space_on_device':'job_free_space'}
def job_error(errors):
    if type(errors) is not list or len(errors)>32:install_rejected('job_invalid')
    categories=[]
    for err in errors:
        if type(err) is not dict or set(err)!={'type','message','stage','error_key','extra_fields'} or type(err['type']) is not str or type(err['message']) is not str or (err['stage'] is not None and type(err['stage']) is not str) or (err['error_key'] is not None and type(err['error_key']) is not str) or (err['extra_fields'] is not None and type(err['extra_fields']) is not dict):install_rejected('job_invalid')
        categories.append(JOB_ERROR_KEYS.get(err['error_key'],JOB_ERROR_TYPES.get(err['type'],'job_failed')))
    return next((reason for reason in categories if reason not in ('job_failed','stock_generic')),categories[0] if categories else None)
def job_uuid(value):
    return type(value) is str and re.fullmatch('[a-f0-9]{32}',value) is not None
def job_shape(value,uuid,name):
    if type(value) is not dict or set(value)!={'name','reference','uuid','progress','stage','done','errors','created','extra','child_jobs'} or value['uuid']!=uuid or value['name']!=name or value['reference']!=SLUG or type(value['done']) is not bool or type(value['progress']) not in (int,float) or not 0<=value['progress']<=100 or type(value['created']) is not str or not value['created'] or (value['stage'] is not None and type(value['stage']) is not str) or (value['extra'] is not None and type(value['extra']) is not dict) or type(value['child_jobs']) is not list or len(value['child_jobs'])>32:install_rejected('job_invalid')
    return job_error(value['errors'])
def install_job_receipt(value,uuid):
    global INSTALL_JOB_CHILD,INSTALL_JOB_CHILD_ID,INSTALL_JOB_STATE,INSTALL_JOB_CHILD_RETAINED
    root_error=job_shape(value,uuid,'app_manager_install')
    children=[child for child in value['child_jobs'] if type(child) is dict and child.get('name')=='app_install']
    if any(type(child) is not dict for child in value['child_jobs']) or len(children)>1:install_rejected('job_invalid')
    child_error=None
    if children:
        child=children[0]
        if not job_uuid(child.get('uuid')) or child['uuid']==uuid:install_rejected('job_invalid')
        child_error=job_shape(child,child['uuid'],'app_install')
        if INSTALL_JOB_CHILD_ID is not None and INSTALL_JOB_CHILD_ID!=child['uuid']:install_rejected('job_invalid')
        INSTALL_JOB_CHILD_ID=child['uuid'];INSTALL_JOB_CHILD=True;INSTALL_JOB_CHILD_RETAINED=True
        if value['done'] and not (child['done'] and (child['progress']==100 or child_error)):install_rejected('job_invalid')
    else:
        # Stock cleanup can remove a completed child. Loss is not a
        # completion proof; retain the identity but mark observation absent.
        INSTALL_JOB_CHILD=INSTALL_JOB_CHILD_ID is not None;INSTALL_JOB_CHILD_RETAINED=False
    if child_error or root_error:
        INSTALL_JOB_STATE='failed';install_rejected(child_error or root_error)
    if value['done'] and value['progress']!=100:
        INSTALL_JOB_STATE='failed';install_rejected('job_failed')
    if value['done'] and INSTALL_JOB_CHILD_RETAINED is not True:install_rejected('job_observation_unavailable')
    return value['done']
async def install_once(actor):
    global INSTALL_JOB_STATE
    result=await actor.supervisor('/addons/'+SLUG+'/install','post',{'background':True})
    if type(result) is dict and not result:
        INSTALL_JOB_STATE='synchronous';return
    if type(result) is not dict or set(result)!={'job_id'} or not job_uuid(result['job_id']):install_rejected('job_invalid')
    actor.install_job_id=result['job_id'];INSTALL_JOB_STATE='pending'
    try:
        # Fixed bounded same-socket read-only job status; never repeat POST.
        async with asyncio.timeout(120):
            for _ in range(60):
                if install_job_receipt(await actor.supervisor('/jobs/'+actor.install_job_id),actor.install_job_id):
                    INSTALL_JOB_STATE='complete';return
                await asyncio.sleep(2)
    except TimeoutError:install_rejected('job_timeout')
    finally:actor.install_job_id=None
    install_rejected('job_timeout')
def install_failure():
    if type(INSTALL_STEP) is str and INSTALL_STEP in INSTALL_STEPS:
        receipt={'phase':'install_failure','step':INSTALL_STEP,'reason':INSTALL_REASON if INSTALL_REASON in INSTALL_REASONS else 'unknown'}
        if type(INSTALL_SUPPORTED) is bool:receipt['supervisor_supported']=INSTALL_SUPPORTED
        if INSTALL_JOB_STATE in ('synchronous','pending','complete','failed'):receipt['job_state']=INSTALL_JOB_STATE
        if type(INSTALL_JOB_CHILD) is bool:receipt['job_child_seen']=INSTALL_JOB_CHILD
        if type(INSTALL_JOB_CHILD_RETAINED) is bool:receipt['job_child_retained']=INSTALL_JOB_CHILD_RETAINED
        return receipt
def install_rejected(reason):
    global INSTALL_REASON
    INSTALL_REASON=reason if reason in INSTALL_REASONS else 'unknown'
    raise ValueError('stock App fixture rejected')
def install_error(error):
    # Core .3 forwards only ERR_UNKNOWN_ERROR and Supervisor's text.
    # Match bounded pinned .4 patterns; never retain or emit the text.
    if type(error) is not dict or set(error)!={'code','message'} or error['code']!='unknown_error' or type(error['message']) is not str or len(error['message'])>4096:return 'transport_or_malformed'
    msg=error['message']
    name='PilotSuite Pairing TEST Fixture'
    exact={f'App {SLUG} does not exist in the store':'store_absent',f'App {SLUG} does not exist':'store_absent',f'App {name} is already installed':'already_installed',f'App {name} not supported on this platform, supported architectures: amd64':'architecture',f"Cannot build app '{SLUG}' because dockerfile is missing. A repair using 'ha supervisor repair' will fix this if the cause is data corruption. Otherwise please report this to the app developer.":'build',f'An unknown error occurred while trying to build the image for app {SLUG}':'build'}
    exact.update({f'An unknown error occurred with app {SLUG}':'app_unknown','Unknown error, see Supervisor logs':'stock_generic','No space left on disk':'job_free_space','Container registry rate limit exceeded':'registry_rate_limit','GitHub Container Registry rate limited the request. This is typically transient; the update will be retried.':'registry_rate_limit','Your IP address has made too many requests to Docker Hub which activated a rate limit. For more details see https://www.home-assistant.io/more-info/dockerhub-rate-limit':'registry_rate_limit'})
    if msg in exact:return exact[msg]
    # The pinned stock templates include variable error text. Match only
    # their exact fixture-specific envelope, never output the variable.
    if re.fullmatch(r'Could not read metadata for app '+re.escape(SLUG)+r' due to a filesystem error: .+',msg,re.DOTALL):return 'filesystem'
    if re.fullmatch(r'Refusing to read repository file of app '+re.escape(SLUG)+r' from local: .+',msg,re.DOTALL):return 'repository_confinement'
    if re.fullmatch(r'Docker registry authentication failed for (?:ghcr\.io|docker\.io|https://index\.docker\.io/v1/|index\.docker\.io)\. Check your registry credentials',msg):return 'registry_auth'
    prefix="'AppManager.install' blocked from execution, "
    if msg.startswith(prefix):
        detail=msg[len(prefix):]
        if detail=='supervisor needs to be updated first':return 'job_supervisor_update_required'
        if detail=='no host internet connection':return 'job_internet'
        if re.fullmatch(r'system is not healthy - [a-z0-9_, -]{1,512}',detail):return 'job_unhealthy'
        if re.fullmatch(r'not enough free space \([0-9.]+GB\) left on the device',detail):return 'job_free_space'
        if re.fullmatch(r'plugin\(s\) [a-z0-9_, -]+ are not up to date and auto-update is disabled',detail) or re.fullmatch(r'was unable to update plugin\(s\) [a-z0-9_, -]+ and all plugins must be up to date first',detail):return 'job_plugins'
    return 'unknown'
def check_store(value):
    expected={'slug':SLUG,'name':'PilotSuite Pairing TEST Fixture','repository':'local','version_latest':'0.1.0-alpha.141','arch':['amd64'],'build':True,'installed':False,'available':True,'version':None}
    if type(value) is not dict or any(k not in value for k in expected):install_rejected('store_mismatch')
    if any(type(value[k]) is not type(v) for k,v in expected.items()):install_rejected('store_mismatch')
    if any(value[k]!=v for k,v in expected.items() if k not in ('installed','available')):install_rejected('store_mismatch')
    if value['installed']:install_rejected('already_installed')
    if not value['available']:install_rejected('store_unavailable')
def check_installed_metadata(store,info):
    # Stock .4 publishes local membership only after App.install image
    # installation and load; manager pending cleanup follows synchronously
    # for this exact ingress-disabled fixture. V1 exposes no operation field.
    # Require both own store/local readbacks; never infer installation from
    # a vanished or cancelled job, or from mere data/image presence.
    expected={'slug':SLUG,'name':'PilotSuite Pairing TEST Fixture','repository':'local','version_latest':'0.1.0-alpha.141','arch':['amd64'],'build':True,'available':True,'version':'0.1.0-alpha.141'}
    for value,fields in ((store,expected|{'installed':True,'ingress':False}),(info,expected|{'ingress':False,'state':'stopped','detached':False,'protected':True})):
        if type(value) is not dict or any(type(value.get(k)) is not type(v) or value[k]!=v for k,v in fields.items()):install_rejected('installed_metadata_mismatch')
        if 'operation' in value and value['operation'] is not None:install_rejected('installed_metadata_mismatch')
def check_supervisor(value):
    global INSTALL_SUPPORTED
    if type(value) is not dict or value.get('version')!='2026.12.4' or any(type(value.get(k)) is not bool for k in ('healthy','supported','update_available')):install_rejected('supervisor_mismatch')
    INSTALL_SUPPORTED=value['supported']
    if not value['healthy']:install_rejected('supervisor_unhealthy')
    if value['update_available']:install_rejected('job_supervisor_update_required')
OWNER_HTTP_STEPS=frozenset({'owner_onboarding_status','owner_onboarding'})
OWNER_HTTP_OUTCOMES=frozenset({'operation_failed','http_rejected','oversize','malformed_response','invalid_status','already_done','invalid_auth_code'})
OWNER_ONBOARD_STEPS=frozenset({'user','core_config','analytics','integration'})
def bootstep(step):
    global BOOTSTRAP_STEP,BOOTSTRAP_HTTP
    if step not in BOOTSTRAP_STEPS:raise ValueError('unknown bootstrap step')
    BOOTSTRAP_STEP=step;BOOTSTRAP_HTTP=None
def initial_failure():
    if BOOTSTRAP_STEP not in BOOTSTRAP_STEPS:return None
    result={'phase':'initial_failure','step':BOOTSTRAP_STEP}
    if BOOTSTRAP_STEP in OWNER_HTTP_STEPS and BOOTSTRAP_HTTP is not None:
        outcome,status=BOOTSTRAP_HTTP
        if outcome in OWNER_HTTP_OUTCOMES and (status is None or (type(status) is int and 100<=status<=599)):result.update(outcome=outcome,http_status=status)
    return result
def owner_http_failure(outcome,status=None):
    global BOOTSTRAP_HTTP
    if BOOTSTRAP_STEP not in OWNER_HTTP_STEPS or outcome not in OWNER_HTTP_OUTCOMES:raise ValueError('unknown owner diagnostic')
    BOOTSTRAP_HTTP=(outcome,status if type(status) is int and 100<=status<=599 else None)
    raise ValueError('stock owner onboarding rejected')
def owner_unique(items):
    result={}
    for key,value in items:
        if key in result:raise ValueError('duplicate stock field')
        result[key]=value
    return result
async def owner_http(s,*,password=None):
    # The only extra call is one stock unauthenticated freshness GET. The
    # existing onboarding POST is still exactly once and only after user=false.
    status=None;is_post=password is not None
    try:
        if is_post:
            request=s.post(ORIGIN+'/api/onboarding/users',json={'name':'Fixture Owner','username':'ps_owner','password':password,'client_id':CLIENT,'language':'en'},allow_redirects=False)
        else:request=s.get(ORIGIN+'/api/onboarding',allow_redirects=False)
        async with request as response:
            status=response.status
            if type(status) is not int or not 100<=status<=599:owner_http_failure('invalid_status')
            if status not in ((200,201) if is_post else (200,)):owner_http_failure('http_rejected',status)
            # StreamReader.read(n) may return less than n before EOF; collect
            # a bounded complete JSON response rather than parse a partial chunk.
            raw=bytearray()
            while chunk:=await response.content.read(min(65536,1_048_577-len(raw))):
                raw.extend(chunk)
                if len(raw)>1_048_576:owner_http_failure('oversize',status)
            try:return json.loads(raw,object_pairs_hook=owner_unique),status
            except (ValueError,UnicodeError):owner_http_failure('malformed_response',status)
    except Exception:
        if BOOTSTRAP_HTTP is not None:raise
        owner_http_failure('operation_failed',status)
async def create_initial_owner(s,password):
    bootstep('owner_onboarding_status');rows,status=await owner_http(s)
    if type(rows) is not list or len(rows)!=len(OWNER_ONBOARD_STEPS):owner_http_failure('malformed_response',status)
    steps={}
    for row in rows:
        if (type(row) is not dict or set(row)!={'step','done'} or type(row['step']) is not str
                or row['step'] not in OWNER_ONBOARD_STEPS or row['step'] in steps or type(row['done']) is not bool):owner_http_failure('malformed_response',status)
        steps[row['step']]=row['done']
    if set(steps)!=OWNER_ONBOARD_STEPS:owner_http_failure('malformed_response',status)
    if steps['user'] is not False:owner_http_failure('already_done',status)
    bootstep('owner_onboarding');result,status=await owner_http(s,password=password)
    if type(result) is not dict or set(result)!={'auth_code'} or type(result['auth_code']) is not str or not re.fullmatch('[0-9a-f]{32}',result['auth_code']):owner_http_failure('invalid_auth_code',status)
    return result['auth_code']
def report(value):print(json.dumps(value,sort_keys=True,separators=(',',':')),flush=True)
async def request(s,path,body=None,form=False):
    async with s.post(ORIGIN+path,**({'data':body} if form else {'json':body}),allow_redirects=False) as response:
        if response.status not in (200,201):raise ValueError('stock HTTP rejected')
        raw=await response.content.read(1_048_577)
        if len(raw)>1_048_576:raise ValueError('oversize stock HTTP response')
        return json.loads(raw)
async def exchange(s,code,verifier=None):
    value={'grant_type':'authorization_code','code':code,'client_id':CLIENT}
    if verifier is not None:value['code_verifier']=verifier
    result=await request(s,'/auth/token',value,True)
    token=result.get('access_token')
    if type(token) is not str:raise ValueError('no stock access token')
    return token
async def login(s,user,password):
    v=secrets.token_urlsafe(48);c=base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).decode().rstrip('=')
    start=await request(s,'/auth/login_flow',{'client_id':CLIENT,'handler':['homeassistant',None],'redirect_uri':CLIENT,'type':'authorize','code_challenge':c,'code_challenge_method':'S256'})
    if start.get('type')!='form' or not isinstance(start.get('flow_id'),str):raise ValueError('stock form unavailable')
    end=await request(s,'/auth/login_flow/'+start['flow_id'],{'client_id':CLIENT,'username':user,'password':password})
    if end.get('type')!='create_entry' or not isinstance(end.get('result'),str):raise ValueError('stock login denied')
    return await exchange(s,end['result'],v)
class WS:
    def __init__(self,s):self.s=s;self.seq=0;self.connection=None;self.install_job_id=None
    async def open(self,token):
        self.connection=await self.s.ws_connect(ORIGIN+'/api/websocket')
        if (await self.connection.receive_json())['type']!='auth_required':raise ValueError('no stock auth request')
        await self.connection.send_json({'type':'auth','access_token':token})
        if (await self.connection.receive_json())['type']!='auth_ok':raise ValueError('stock WS auth denied')
        return self
    async def close(self):
        if self.connection is not None:await self.connection.close()
    async def call(self,kind,*,denied=False,**fields):
        self.seq+=1
        await self.connection.send_json({'id':self.seq,'type':kind,**fields})
        value=await self.connection.receive_json(timeout=120)
        if kind=='supervisor/api' and INSTALL_STEP in ('store','supervisor','install') and type(value) is dict and type(value.get('id')) is int and value['id']==self.seq and value.get('type')=='result' and value.get('success') is False:
            error=value.get('error')
            if job_uuid(self.install_job_id) and fields.get('endpoint')=='/jobs/'+self.install_job_id and error=={'code':'unknown_error','message':'Job does not exist'}:install_rejected('job_observation_unavailable')
            install_rejected(install_error(error))
        if value.get('id')!=self.seq or value.get('type')!='result' or (value.get('success') is not (not denied)):raise ValueError('unexpected stock WS result')
        return value.get('result')
    async def supervisor(self,endpoint,method='get',data=None):
        allowed={('/store/addons/'+SLUG,'get'),('/supervisor/info','get'),('/addons/reload','post'),('/addons/'+SLUG+'/install','post'),('/addons/'+SLUG+'/start','post'),('/addons/'+SLUG+'/options','post'),('/addons/'+SLUG+'/restart','post'),('/addons/'+SLUG+'/info','get')}
        if job_uuid(self.install_job_id):allowed.add(('/jobs/'+self.install_job_id,'get'))
        if (endpoint,method) not in allowed:raise ValueError('unexpected fixture endpoint')
        fields={'endpoint':endpoint,'method':method,'timeout':120}
        if data is not None:
            if endpoint=='/addons/'+SLUG+'/install' and method=='post' and type(data) is dict and set(data)=={'background'} and data['background'] is True:pass
            elif endpoint!='/addons/'+SLUG+'/options' or set(data)!={'options'} or set(data['options'])!={OPTION,CONFIRM}:raise ValueError('only exact public options')
            fields['data']=data
        return await self.call('supervisor/api',**fields)
async def make_user(s,owner,name,group,role):
    username='ps_'+secrets.token_hex(8);password=secrets.token_urlsafe(32)
    bootstep(role+'_user');info=await owner.call('config/auth/create',name=name,group_ids=[group])
    uid=info['user']['id'];bootstep(role+'_credentials');await owner.call('config/auth_provider/homeassistant/create',user_id=uid,username=username,password=password)
    bootstep(role+'_login');token=await login(s,username,password);bootstep(role+'_ws');return await WS(s).open(token)
async def reject_redirect(_session,_context,_params):
    # ws_connect internally uses an HTTP request which may otherwise follow
    # redirects. A session-wide trace also prevents that path from following.
    raise ValueError('stock client redirect rejected')

async def main():
    global BOOTSTRAP_STEP,INSTALL_STEP
    trace=TraceConfig();trace.on_request_redirect.append(reject_redirect)
    async with ClientSession(timeout=ClientTimeout(total=130),trust_env=False,trace_configs=[trace]) as s:
        # Fresh Core only. Already-onboarded instance must fail closed.
        owner_pw=secrets.token_urlsafe(32)
        issued=await create_initial_owner(s,owner_pw);del owner_pw
        bootstep('owner_exchange');token=await exchange(s,issued);del issued;bootstep('owner_ws');owner=await WS(s).open(token);del token;actor=None;reader=None
        try:
            actor=await make_user(s,owner,'Fixture nonowner admin','system-admin','admin');reader=await make_user(s,owner,'Fixture reader','system-read-only','reader');bootstep('owner_close');await owner.close()
            offer=None;rev=None;baseline=None;stage='initial'
            async def witness():
                if BOOTSTRAP_STEP is not None:bootstep('initial_overview')
                overview=await actor.call(DOMAIN+'/workspace')
                if BOOTSTRAP_STEP is not None:bootstep('initial_zone')
                zone=await actor.call(DOMAIN+'/workspace',anchor=ANCHOR)
                if BOOTSTRAP_STEP is not None:bootstep('initial_diagnostics')
                diag=await actor.call(DOMAIN+'/workspace_diagnostics')
                if BOOTSTRAP_STEP is not None:bootstep('initial_scope_check')
                if not any(row.get('anchor')==ANCHOR for row in overview.get('zones',[])) or zone.get('presence')!='on':raise ValueError('native read not exact')
                if BOOTSTRAP_STEP is not None:bootstep('initial_build_check')
                if diag.get('native_backend_build')!=BUILD or diag.get('core_version')!='2026.12.3' or diag.get('integration_version')!='0.1.13':raise ValueError('native read not exact')
                return (zone.get('visual_id'),zone.get('visual_instance_id'),diag['native_backend_build'],diag['core_version'])
            baseline=await witness();report({'phase':'initial','native_zone_build':True});BOOTSTRAP_STEP=None
            while True:
                line=await asyncio.to_thread(sys.stdin.readline,16384)
                if not line:raise ValueError('controller disconnected')
                data=json.loads(line);op=data.get('op');result={'phase':op}
                if op=='install' and stage=='initial' and set(data)=={'op'}:
                    INSTALL_STEP='reload';await actor.supervisor('/addons/reload','post')
                    INSTALL_STEP='store';check_store(await actor.supervisor('/store/addons/'+SLUG))
                    INSTALL_STEP='supervisor';check_supervisor(await actor.supervisor('/supervisor/info'))
                    INSTALL_STEP='install'
                    if await witness()!=baseline:raise ValueError('native continuity changed')
                    await install_once(actor)
                    # Fresh exact installed metadata is authoritative, not
                    # job progress, cancellation or disappearance.
                    check_installed_metadata(await actor.supervisor('/store/addons/'+SLUG),await actor.supervisor('/addons/'+SLUG+'/info'))
                    if await witness()!=baseline:raise ValueError('native continuity changed')
                    INSTALL_STEP='start';await actor.supervisor('/addons/'+SLUG+'/start','post')
                    INSTALL_STEP='witness';stage='installed';result['supervisor_supported']=INSTALL_SUPPORTED;result['job_state']=INSTALL_JOB_STATE
                    if type(INSTALL_JOB_CHILD) is bool:result['job_child_seen']=INSTALL_JOB_CHILD
                    if type(INSTALL_JOB_CHILD_RETAINED) is bool:result['job_child_retained']=INSTALL_JOB_CHILD_RETAINED
                elif op=='prepare' and stage=='installed' and set(data)=={'op','uuid','leaf_sha256'}:
                    out=await actor.call('ps_hosted_pair/fixture',op='prepare',uuid=data['uuid'],leaf_sha256=data['leaf_sha256']);offer=out['offer'];rev=out['revision'];await reader.call('ps_hosted_pair/fixture',op='read',denied=True);await actor.call('ps_hosted_pair/fixture',op='read',denied=True);stage='prepared';result['revision']=rev
                elif op=='save' and stage=='prepared' and set(data)=={'op'}:
                    fields={OPTION:offer,CONFIRM:rev};await actor.supervisor('/addons/'+SLUG+'/options','post',{'options':fields});info=await actor.supervisor('/addons/'+SLUG+'/info')
                    if info.get('options')!=fields:raise ValueError('saved exact public fields mismatch')
                    result['saved_options_sha256']=hashlib.sha256(json.dumps(fields,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode()).hexdigest();stage='saved'
                elif op=='restart_candidate' and stage=='saved' and set(data)=={'op'}:
                    await actor.supervisor('/addons/'+SLUG+'/restart','post');stage='candidate'
                elif op=='enroll' and stage=='candidate' and set(data)=={'op'}:
                    check=await actor.call('ps_hosted_pair/fixture',op='check')
                    if check!={'same_human_socket':True,'enrolled':False,'live_tls':True}:raise ValueError('candidate TLS or actor mismatch')
                    await actor.call('ps_hosted_pair/fixture',op='read',denied=True);res=await actor.call('ps_hosted_pair/fixture',op='enroll',revision=rev)
                    if res!={'status':'enrolled','revision':rev}:raise ValueError('native CAS failed')
                    await actor.call('ps_hosted_pair/fixture',op='read',denied=True);stage='enrolled'
                elif op=='restart_admitted' and stage=='enrolled' and set(data)=={'op'}:
                    await actor.supervisor('/addons/'+SLUG+'/restart','post');stage='admitted'
                elif op=='read' and stage=='admitted' and set(data)=={'op'}:
                    check=await actor.call('ps_hosted_pair/fixture',op='check')
                    if check!={'same_human_socket':True,'enrolled':True,'live_tls':True}:raise ValueError('admitted TLS or actor mismatch')
                    res=await actor.call('ps_hosted_pair/fixture',op='read')
                    if res!={'status':'available','count':1,'unreadable_count':0,'latest_at':'2026-01-01T00:00:00+00:00'}:raise ValueError('wrong synthetic summary')
                    await reader.call('ps_hosted_pair/fixture',op='read',denied=True);stage='read';result['summary_exact']=True
                elif op=='deny_app_revoked' and stage=='read' and set(data)=={'op'}:
                    await actor.call('ps_hosted_pair/fixture',op='read',denied=True);stage='app_revoked'
                elif op=='deny_replay' and stage=='app_revoked' and set(data)=={'op'}:
                    await actor.call('ps_hosted_pair/fixture',op='read',denied=True);stage='replay_denied'
                elif op=='revoke_native' and stage=='replay_denied' and set(data)=={'op'}:
                    r=await actor.call('ps_hosted_pair/fixture',op='revoke',revision=rev)
                    if r.get('status')!='revoked':raise ValueError('native revoke failed')
                    await actor.call('ps_hosted_pair/fixture',op='read',denied=True);stage='revoked'
                elif op=='finish' and stage=='revoked' and set(data)=={'op'}:
                    if await witness()!=baseline:raise ValueError('native continuity changed')
                    report({'phase':'finish','native_zone_build':True,'same_actor_socket':True,'read_denied_after_revoke':True});return
                else:raise ValueError('unexpected phase')
                if await witness()!=baseline:raise ValueError('native continuity changed')
                result['native_zone_build']=True;report(result);INSTALL_STEP=None
        finally:
            for ws in (reader,actor,owner):
                if ws is not None:await ws.close()
if __name__=='__main__':
    try:asyncio.run(main())
    except Exception:
        failure=initial_failure() or install_failure()
        if failure is not None:report(failure)
        raise SystemExit('Fixture stock Core phase rejected') from None
