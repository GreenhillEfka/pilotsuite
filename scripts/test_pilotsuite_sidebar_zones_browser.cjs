'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {webkit}=require(process.env.PILOTSUITE_PLAYWRIGHT||'playwright');
const source=fs.readFileSync(path.resolve(__dirname,'../pilotsuite/pilotsuite/web/workspace.js'),'utf8');
const clip=(first,last)=>{const a=source.indexOf(first),b=source.indexOf(last,a);assert(a>=0&&b>a);return source.slice(a,b);};
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.PILOTSUITE_WEBKIT_PATH});
  try{
    const page=await browser.newPage({viewport:{width:320,height:900}});
    page.setDefaultTimeout(5000);
    await page.route('http://pilot-fixture.test/**',r=>r.fulfill({contentType:'text/html',body:
      '<header class="topbar"><a href="belege"></a></header><main><p id="actual"></p></main>'}));
    await page.goto('http://pilot-fixture.test/');
    await page.addStyleTag({path:path.resolve(__dirname,'../pilotsuite/pilotsuite/web/workspace.css')});
    await page.evaluate(`
      const E=(tag,text='',cls='')=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;};
      const B=(text,fn)=>{const b=E('button',text);b.type='button';b.addEventListener('click',fn);return b;};
      const A=(text,view)=>{const a=E('a',text);a.href='#ps-'+view;return a;};
      const sidebar=E('aside'),nav=E('nav'),canonical=true,ingressNative=true,prefs={theme:'auto'};
      nav.setAttribute('aria-label','Arbeitsbereiche');
      const productEvidence=document.querySelector('[href=belege]');
      let nativePanel,nativeFacade,view='native-zones',anchor=null,pendingDirty=false;
      window.requests=[];window.jumps=[];
      const dirty=()=>pendingDirty;
      const say=t=>document.querySelector('#actual').textContent=t;
      const zoneHistory=(v,loc)=>({psNativeZone:loc});
      const navigate=(v,options)=>{view=v;anchor=options.nativeZone.anchor;window.jumps.push(anchor);return true;};
      const savePrefs=()=>{},appearance=()=>{};
      ${clip(' let zoneNav,',' let connectionStatusNode')}
      ${clip(" const topbar=document.querySelector('.topbar');"," sidebar.append(foot);")}
      sidebar.append(foot);document.body.prepend(sidebar);
      const rows=Array.from({length:13},(_,i)=>({anchor:'binary_sensor.zone_'+i,name:'Testzone '+(i+1)}));
      rows.push({anchor:'sensor.not_a_zone',name:'Fremdes Gerät'});
      const facade={connection:{connected:true},async callWS(req){window.requests.push(req);return {zones:rows};}};
      nativeFacade=facade;
      nativePanel={isConnected:true,workspaceLocation:()=>({anchor}),selectWorkspaceLocation:id=>{anchor=id;window.jumps.push(id);}};
      window.cross=()=>{view='native-settings';markNativeZoneSidebar();};
      window.clear=()=>{facade.connection.connected=false;clearNativeZoneSidebar();};
    `);
    await page.getByRole('button',{name:'Menü öffnen'}).click();
    await page.getByText('Habitus-Zonen',{exact:true}).focus();
    await page.keyboard.press('Enter');
    const list=page.getByRole('list',{name:'Direkt zur Habitus-Zone'});
    await list.getByRole('button',{name:'Testzone 13',exact:true}).waitFor();
    assert.equal(await list.getByRole('button').count(),13);
    assert.deepEqual(await page.evaluate(()=>window.requests),[{type:'pilotsuite_single_action/workspace'}]);
    await list.getByRole('button',{name:'Testzone 13',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>window.jumps),['binary_sensor.zone_12']);
    await page.getByRole('button',{name:'Menü öffnen'}).click();
    assert.equal(await list.getByRole('button',{name:'Testzone 13',exact:true}).getAttribute('aria-current'),'location');
    await page.evaluate(()=>window.cross());
    await list.getByRole('button',{name:'Testzone 2',exact:true}).click();
    assert.equal(await page.evaluate(()=>history.state.psNativeZone.anchor),'binary_sensor.zone_1');
    await page.getByRole('button',{name:'Menü öffnen'}).click();
    const order=await page.getByRole('navigation',{name:'Arbeitsbereiche'}).locator(':scope > *').evaluateAll(nodes=>
      nodes.slice(0,3).map(node=>(node.querySelector('summary')??node).textContent));
    assert.deepEqual(order,['Habitus-Zonen','Zonen-Editor','3D-Brain']);
    await page.getByText('Einstellungen',{exact:true}).click();
    assert.equal(await page.getByRole('link',{name:'PilotSuite & Verbindung'}).isVisible(),true);
    await page.getByText('Zonen-Editor',{exact:true}).click();
    assert.equal(await page.getByRole('link',{name:'Geräte verwalten'}).getAttribute('href'),'#ps-native-settings');
    assert.equal(await page.getByRole('link',{name:'Labels verwalten'}).getAttribute('href'),'/config/labels');
    await page.evaluate(()=>window.clear());
    assert.equal(await list.getByRole('button').count(),0);
    console.log('PilotSuite sidebar disclosure: keyboard, 13 scoped zones, exact jumps/current/history; root editor and separate Settings; disconnect');
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
