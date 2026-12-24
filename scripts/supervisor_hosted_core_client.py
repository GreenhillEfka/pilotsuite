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
INSTALL_STEPS=frozenset({'reload','install','start','witness'})
INSTALL_STEP=None
def install_failure():
    if type(INSTALL_STEP) is str and INSTALL_STEP in INSTALL_STEPS:return {'phase':'install_failure','step':INSTALL_STEP}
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
    def __init__(self,s):self.s=s;self.seq=0;self.connection=None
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
        if value.get('id')!=self.seq or value.get('type')!='result' or (value.get('success') is not (not denied)):raise ValueError('unexpected stock WS result')
        return value.get('result')
    async def supervisor(self,endpoint,method='get',data=None):
        allowed={('/addons/reload','post'),('/addons/'+SLUG+'/install','post'),('/addons/'+SLUG+'/start','post'),('/addons/'+SLUG+'/options','post'),('/addons/'+SLUG+'/restart','post'),('/addons/'+SLUG+'/info','get')}
        if (endpoint,method) not in allowed:raise ValueError('unexpected fixture endpoint')
        fields={'endpoint':endpoint,'method':method,'timeout':120}
        if data is not None:
            if endpoint!='/addons/'+SLUG+'/options' or set(data)!={'options'} or set(data['options'])!={OPTION,CONFIRM}:raise ValueError('only exact public options')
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
                    INSTALL_STEP='install';await actor.supervisor('/addons/'+SLUG+'/install','post')
                    INSTALL_STEP='start';await actor.supervisor('/addons/'+SLUG+'/start','post')
                    INSTALL_STEP='witness';stage='installed'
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
