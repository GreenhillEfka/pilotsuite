'use strict';
// Fixture-only native host HTTP boundary, separate from App HTTP/WS.
// These are tight authentication and static-read candidates. Unknown
// frontend exchanges fail instead of being silently dispatched. Credentials
// are checked against the exact artificial fixture and never retained.
const need=(v,msg)=>{if(!v)throw Error(msg);};
const keys=(obj,allowed)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join('|')===[...allowed].sort().join('|');
class NativeHTTP{
 constructor(origin,slug,fixtureLogin){this.origin=origin;this.slug=slug;this.login=fixtureLogin;this.flows=new Set();this.codes=new Set();this.trace=[];}
 sameOrigin(value){try{const u=new URL(value);return u.origin===this.origin&&!u.username&&!u.password&&!u.hash;}catch{return false;}}
 client(value){return this.sameOrigin(value)&&new URL(value).pathname==='/'&&!new URL(value).search;}
 redirect(value){if(!this.sameOrigin(value))return false;const u=new URL(value);
   return ['/', '/profile/general'].includes(u.pathname)&&(!u.search||u.search==='?auth_callback=1');}
 check(req){
  const u=new URL(req.url()),method=req.method();
  need(u.origin===this.origin&&!u.username&&!u.password&&!u.hash,'not the exact local native fixture');
  const path=u.pathname;
  if(method==='GET'||method==='HEAD'){
   if(['/', '/profile/general','/'+this.slug,'/manifest.json','/service_worker.js','/favicon.ico'].includes(path)){
    if(u.search){
     const names=[...u.searchParams.keys()];
     need(['/','/profile/general'].includes(path)&&new Set(names).size===names.length&&
          names.every(k=>['auth_callback','code','state'].includes(k))&&
          (!u.searchParams.has('code')||this.codes.has(u.searchParams.get('code'))),
          'unexpected native navigation arguments');
    }
   }else if(path==='/auth/providers'){
    need(!u.search||([...u.searchParams.keys()].join('')==='client_id'&&this.sameOrigin(u.searchParams.get('client_id'))),
         'unverified fixture provider lookup');
   }else if(path==='/auth/authorize'){
    const allowed=new Set(['client_id','redirect_uri','response_type','state','code_challenge','code_challenge_method']);
    const one=[...u.searchParams.keys()];
    need(one.every(k=>allowed.has(k))&&new Set(one).size===one.length&&
         this.client(u.searchParams.get('client_id'))&&this.redirect(u.searchParams.get('redirect_uri')),
         'unverified native auth navigation');
   }else if(/^\/(?:frontend_latest|frontend_es5|static)\/[A-Za-z0-9_./-]+$/.test(path)&&!path.includes('..')){
    // Pinned native static assets only, never arbitrary /api/*, /local/*
    // or user/media/config paths. Cache query, if present, must be one v.
    need(!u.search||([...u.searchParams.keys()].join('')==='v'&&u.searchParams.get('v').length<=128),
         'unexpected native asset query');
   }else throw Error('unapproved/unproven native host GET: '+path);
   this.trace.push({origin:'native_frontend_http',method,path,query_keys:[...u.searchParams.keys()]});
   return 'static_or_auth_read';
  }
  need(method==='POST'&&!u.search,'native frontend HTTP write not admitted');
  if(path==='/auth/login_flow'){
   const body=req.postDataJSON();
   need(keys(body,['handler','client_id','redirect_uri'])&&Array.isArray(body.handler)&&
        body.handler.length===2&&body.handler[0]==='homeassistant'&&body.handler[1]===null&&
        this.client(body.client_id)&&this.redirect(body.redirect_uri),'unproved fixture login-init arguments');
   return 'fixture_login_init';
  }
  const flow=/^\/auth\/login_flow\/([a-f0-9]{32})$/.exec(path);
  if(flow){
   const body=req.postDataJSON();
   need(this.flows.has(flow[1])&&keys(body,['username','password','client_id'])&&
        body.username===this.login.username&&body.password===this.login.password&&this.client(body.client_id),
        'wrong native fixture login-flow identity or actor');
   return 'fixture_login_step';
  }
  if(path==='/auth/token'){
   const params=new URLSearchParams(req.postData()??''),names=[...params.keys()];
   need(names.sort().join('|')==='client_id|code|grant_type'&&params.get('grant_type')==='authorization_code'&&
        this.client(params.get('client_id'))&&this.codes.has(params.get('code')),'unproved native fixture auth code');
   this.codes.delete(params.get('code'));return 'fixture_token_exchange';
  }
  throw Error('unapproved native frontend POST: '+path);
 }
 observe(req,kind,response,body){
  const path=new URL(req.url()).pathname;
  this.trace.push({origin:'native_fixture_auth',kind,path,status:response.status()});
  if(kind==='fixture_login_init'||kind==='fixture_login_step'){
   if(body?.type==='form'&&/^[a-f0-9]{32}$/.test(body.flow_id))this.flows.add(body.flow_id);
   if(kind==='fixture_login_step'&&body?.type==='create_entry'){
    this.flows.delete(path.split('/').at(-1));
    if(typeof body.result==='string'&&body.result.length<=1024)this.codes.add(body.result);
    else if(typeof body.result?.code==='string'&&body.result.code.length<=1024)this.codes.add(body.result.code);
   }
  }
  // No auth payload or secret retained; real body travels unchanged.
 }
}
module.exports={NativeHTTP};
