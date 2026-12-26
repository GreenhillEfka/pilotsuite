"""Private App-config primary candidate: no real Supervisor or provider."""
import asyncio
from enum import Enum
from pathlib import Path
import sys
from types import ModuleType,SimpleNamespace as N
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
PACKAGE='fixture_hermes_app_options'
COMPONENT=ROOT/'custom_components/pilotsuite_single_action'
KEY='fixture-local-hermes-access-password'
ORIGIN='https://homeassistant.local:8443'
def module(name,**values):
    m=ModuleType(name);m.__dict__.update(values);return m
class State(Enum):LOADED=1
class AppState(Enum):STARTED='started';STOPPED='stopped'
class AppInfo:
    def __init__(self,**values):self.__dict__.update(values)

class HermesAppOptions(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        stack=patch.dict(sys.modules,{
            PACKAGE:module(PACKAGE,__path__=[str(COMPONENT)]),
            'homeassistant.config_entries':module('homeassistant.config_entries',ConfigEntryState=State),
            'homeassistant.const':module('homeassistant.const',__version__='2026.12.3'),
        });stack.start();self.addCleanup(stack.stop)
        self.entry=__import__(PACKAGE+'.native_hermes_entry',fromlist=[''])
        self.options=__import__(PACKAGE+'.native_hermes_options',fromlist=[''])
        self.rows=[]
        self.source=N(native_workspace_active=True,_active=lambda:True)
        self.hass=N(data={self.entry.DOMAIN:self.source},config_entries=N(async_entries=lambda _:self.rows))
        self.base={'styx_hermes_catalog_url':ORIGIN,'styx_hermes_catalog_key':KEY,
                   'styx_hermes_catalog_ca':'','styx_hermes_manual_enabled':True,
                   'styx_hermes_manual_profile':'hermes-agent'}
        self.instance=AppInfo(slug=self.options.SLUG,repository=self.options.REPOSITORY,
            url=self.options.REPOSITORY_URL,version=self.options.EXPECTED_APP_VERSION,state=AppState.STARTED,
            available=True,options=self.base.copy())
        self.supervisor=N(version='2026.12.4',healthy=True,supported=True)
        self.calls=[];self.live=True
        async def current():return self.live
        self.current=current
        async def info():self.calls.append('supervisor/info');return self.supervisor
        async def addon(slug):self.calls.append('addons/'+slug+'/info');return self.instance
        self.client=N(supervisor=N(info=info),addons=N(addon_info=addon))
        self.patch=patch.object(self.options,'stock_supervisor_client',return_value=(self.client,AppInfo,AppState.STARTED))
        self.patch.start();self.addCleanup(self.patch.stop)
    async def read(self):
        with patch.object(self.entry.gate,'NATIVE_HERMES_READY',True):
            return await self.options.read_app_profile(self.hass,self.source,self.current)
    async def test_exact_only_fixed_native_reads_and_no_secret_repr(self):
        p=await self.read()
        self.assertEqual(p.status,'configured');self.assertEqual(p.model,'hermes-agent')
        self.assertEqual(p.password,KEY);self.assertNotIn(KEY,repr(p));self.assertNotIn(p.revision,repr(p))
        self.assertEqual(self.calls,['supervisor/info','addons/'+self.options.SLUG+'/info'])
        self.assertEqual(self.rows,[])
        for change,status in (({'styx_hermes_manual_enabled':False},'manual_disabled'),
                              ({'styx_hermes_manual_profile':''},'model_unselected'),
                              ({'styx_hermes_catalog_key':''},'not_configured')):
            self.instance.options=self.base|change;result=await self.read();self.assertEqual(result.status,status)
            self.assertNotEqual(result.revision,p.revision)
    async def test_no_missing_wrong_credential_or_origin_or_alias(self):
        for change in ({'styx_hermes_catalog_key':'short'},
                       {'styx_hermes_catalog_key':'!secret fixture'},
                       {'styx_hermes_catalog_key':'eyJheader.eyJbody.signature'},
                       {'styx_hermes_catalog_key':KEY,'styx_assist_hermes_key':KEY},
                       {'styx_hermes_catalog_url':'https://else.invalid'},
                       {'styx_hermes_catalog_url':'http://homeassistant.local:8443'},
                       {'styx_hermes_manual_profile':'https://else.invalid'},
                       {'styx_hermes_manual_profile':KEY},
                       {'styx_hermes_manual_profile':'different-fixture-secret','styx_assist_key':'different-fixture-secret'},
                       {'styx_hermes_manual_profile':'alias-different-fixture-secret','styx_litellm_key':'different-fixture-secret'},
                       {'styx_hermes_manual_profile':'eyJheader.eyJbody.signature'},
                       {'styx_hermes_manual_profile':None},
                       {'styx_hermes_manual_enabled':1},
                       {'styx_hermes_catalog_ca':'-----BEGIN PRIVATE KEY-----'},
                       {'styx_hermes_catalog_ca':False}):
            self.instance.options=self.base|change;self.assertIsNone(await self.read())
        self.instance.options={};self.assertIsNone(await self.read())
    async def test_other_password_fingerprints_are_transient_and_bind_revision(self):
        keys=('styx_assist_key','styx_assist_hermes_key','styx_litellm_key')
        original=await self.read()
        for field in keys:
            synthetic='fixture-other-password'
            self.instance.options=self.base|{field:synthetic}
            profile=await self.read()
            self.assertNotEqual(profile,original)
            self.assertNotEqual(profile.revision,original.revision)
            self.assertEqual(len(profile.other_password_fingerprints),3)
            digest=profile.other_password_fingerprints[keys.index(field)][1]
            self.assertNotIn(synthetic,repr(profile))
            self.assertNotIn(synthetic,repr(profile.__dict__))
            self.assertNotIn(digest,repr(profile))
            self.assertEqual(await self.read(),profile)
            self.instance.options=self.base|{field:synthetic+'-rotated'}
            rotated=await self.read()
            self.assertNotEqual(rotated.revision,profile.revision)
            self.instance.options=self.base|{field:'x','styx_hermes_manual_profile':'model-x'}
            self.assertIsNone(await self.read())
            self.instance.options=self.base|{field:'A'*513}
            self.assertIsNone(await self.read())
            self.instance.options=self.base|{field:True}
            self.assertIsNone(await self.read())
        self.instance.options=self.base|{keys[0]:'fixture-first-key',keys[1]:'fixture-second-key'}
        first=await self.read()
        self.instance.options=self.base|{keys[1]:'fixture-first-key',keys[0]:'fixture-second-key'}
        self.assertNotEqual((await self.read()).revision,first.revision)

    async def test_gate_conflict_role_source_and_foreign_app_deny(self):
        self.assertIsNone(await self.options.read_app_profile(self.hass,self.source,self.current))
        self.assertEqual(self.calls,[])
        self.rows.append(N(unique_id=self.entry.UNIQUE_ID,data={}));self.assertIsNone(await self.read());self.assertEqual(self.calls,[])
        self.rows.clear();self.live=False;self.assertIsNone(await self.read());self.assertEqual(self.calls,[])
        self.live=True
        for field,value in (('slug','wrong'),('repository','wrong'),('url','https://else.invalid'),('version','0.0.0'),('state',AppState.STOPPED),('available',False)):
            before=getattr(self.instance,field);setattr(self.instance,field,value)
            self.assertIsNone(await self.read());setattr(self.instance,field,before)
        self.supervisor.version='2026.12.3';self.calls.clear();self.assertIsNone(await self.read());self.assertEqual(self.calls,['supervisor/info'])
    async def test_revocation_after_each_await_no_profile(self):
        async def bad_info():self.calls.append('info');self.live=False;return self.supervisor
        self.client.supervisor.info=bad_info
        self.assertIsNone(await self.read());self.assertEqual(self.calls,['info'])
        self.live=True;self.calls.clear()
        async def good_info():self.calls.append('info');return self.supervisor
        async def bad_addon(_):self.calls.append('addon');self.live=False;return self.instance
        self.client.supervisor.info=good_info;self.client.addons.addon_info=bad_addon
        self.assertIsNone(await self.read());self.assertEqual(self.calls,['info','addon'])
    async def test_source_error_sanitized_no_fallback(self):
        async def bad_info():raise RuntimeError(KEY)
        self.client.supervisor.info=bad_info
        self.assertIsNone(await self.read())
