/* Bundle stays local. A separate mode allows only reviewed same-origin GETs. */
(async()=>{
 'use strict';
 const status=document.getElementById('swagger-status');
 const host=document.getElementById('swagger-ui');
 const reference=document.getElementById('swagger-reference');
 const tryButton=document.getElementById('swagger-try');
 const base=new URL('./',window.location.href);
 try{
  const response=await fetch(new URL('openapi.json',base),{cache:'no-store',credentials:'same-origin',redirect:'error'});
  if(!response.ok)throw Error('schema');
  const spec=await response.json();
  const allowed=new Set(),recipes={};
  for(const [path,methods] of Object.entries(spec.paths??{})){
   if(!/^\/(?:[a-z0-9_-]+\/?)+$/.test(path)||methods?.get?.['x-pilotsuite-try']!==true)continue;
   allowed.add(new URL(path.slice(1),base).pathname);
   recipes[path]={get:methods.get};
  }
  spec.servers=[{url:base.pathname}];
  function render(testMode){
   reference.setAttribute('aria-pressed',String(!testMode));tryButton.setAttribute('aria-pressed',String(testMode));
   const catalog=testMode?{...spec,paths:recipes}:spec;
   window.SwaggerUIBundle({
    domNode:host,spec:catalog,validatorUrl:null,queryConfigEnabled:false,
    persistAuthorization:false,tryItOutEnabled:false,supportedSubmitMethods:testMode?['get']:[],
    requestInterceptor(request){
     const target=new URL(request.url,base);
     if(!testMode||request.method?.toUpperCase()!=='GET'||target.origin!==base.origin||
        !allowed.has(target.pathname)||target.search||target.hash||target.username||target.password)
      throw Error('Dieser API-Test gehört nicht zu den freigegebenen REST-Leseoperationen.');
     return request;
    },
   });
   const coverage=spec['x-pilotsuite-coverage'];
   status.textContent=testMode?allowed.size+' geprüfte Leseoperationen. Erst „Execute“ sendet die Anfrage.':
    coverage.registered_operations+' registrierte REST-Operationen · '+allowed.size+' geprüfte Lesetests.';
  }
  reference.onclick=()=>render(false);
  tryButton.onclick=()=>render(true);
  render(false);
 }catch{
  status.textContent='Swagger konnte nicht geladen werden. Die API-Beschreibung bleibt über OpenAPI-JSON erreichbar.';
 }
})();
