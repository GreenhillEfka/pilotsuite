"""Offline-only fixture input tests; no Supervisor, HA, network or real options."""
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import unittest

from pilotsuite import stable_private_enrollment as options
from pilotsuite import stable_private_maintenance as private
from supervisor_private_delivery_contract import (
    CORE_VERSIONS,FIXTURE_SLUG,FIXTURE_HOST,SUPERVISOR_VERSION,MAX_BYTES,
    FixtureObservation,prepare_fixture_options,check_fixture_delivery,
)

SOURCE='a'*40
VERSION='0.1.0-alpha.138'
RUN='b'*32
INSTANCE='c'*32
SERVER='d'*64
# Never include a real credential or print even fixture PEM content.
SENTINEL='UNRELATED_FIXTURE_FIELD_MUST_NOT_LEAK'


class ContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with tempfile.TemporaryDirectory(prefix='ps-offline-public-cert-') as tmp:
            p=Path(tmp)
            subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
                '-subj','/CN=Disposable offline fixture CA','-keyout',str(p/'client.key'),'-out',str(p/'client.pem')],
                check=True,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=12)
            cert=(p/'client.pem').read_text('ascii')
        fingerprint=sha256(ssl.PEM_cert_to_DER_cert(cert)).hexdigest()
        install='e'*32;client='f'*64
        cls.rev=private.revision(install,INSTANCE,SERVER,fingerprint,client)
        cls.offer=json.dumps({'schema':private.SCHEMA,'installation':install,'app_instance':INSTANCE,
            'server_sha256':SERVER,'client_ca':cert,'client_ca_sha256':fingerprint,
            'client_sha256':client,'revision':cls.rev},separators=(',',':'))

    def fixture(self,core):
        return FixtureObservation(SUPERVISOR_VERSION,core,SOURCE,VERSION,FIXTURE_SLUG,FIXTURE_HOST,
                                  RUN,'1'*32,INSTANCE,SERVER,'started',False,True)

    def inputs(self,core):
        return dict(core_version=core,source_commit=SOURCE,app_version=VERSION,run_id=RUN,offer=self.offer,confirmed=self.rev)

    def assert_unresolved(self,result):
        self.assertEqual(result,{'status':'offline_contract_unresolved','supervisor_proof':False,'human_authority_proof':False})

    def test_exact_public_only_contract_never_real_proof(self):
        for core in CORE_VERSIONS:
            before=self.fixture(core);after=replace(before,boot_generation='2'*32)
            fields=self.inputs(core);payload=prepare_fixture_options(before,**fields)
            self.assertTrue(type(payload) is dict and set(payload)=={'options'})
            self.assertTrue(set(payload['options'])=={options.OPTION,options.CONFIRM})
            self.assertTrue(payload['options'][options.OPTION]==self.offer)
            result=check_fixture_delivery(before,after,**fields,delivered_options=json.dumps(payload['options']).encode())
            self.assertEqual(result,{'status':'offline_contract_matches','supervisor_proof':False,'human_authority_proof':False})

    def test_wrong_pins_fixture_identity_no_restart_and_mismatched_instance_deny(self):
        before=self.fixture('2026.12.3');fields=self.inputs('2026.12.3')
        candidate=prepare_fixture_options(before,**fields)
        raw=json.dumps(candidate['options']).encode()
        good=replace(before,boot_generation='2'*32)
        for changed in (before,replace(good,supervisor_version='2026.12.5'),replace(good,core_version='2026.12.4'),
                        replace(good,source_commit='0'*40),replace(good,app_version='0.1.0-alpha.139'),
                        replace(good,slug='0d79c5e8_pilotsuite'),replace(good,hostname='0d79c5e8-pilotsuite'),
                        replace(good,run_id='0'*32),replace(good,app_instance='0'*32),
                        replace(good,server_sha256='0'*64),replace(good,state='stopped'),
                        replace(good,detached=True),replace(good,fixture_only=False),None):
            self.assert_unresolved(check_fixture_delivery(before,changed,**fields,delivered_options=raw))
        self.assertIsNone(prepare_fixture_options(replace(before,fixture_only=False),**fields))

    def test_no_secret_like_unrelated_or_malformed_fields_ever_emitted(self):
        core='2026.12.2';before=self.fixture(core);after=replace(before,boot_generation='2'*32)
        fields=self.inputs(core);expected=prepare_fixture_options(before,**fields)['options']
        altered=json.loads(self.offer);altered['private_key']=SENTINEL
        for offer in (json.dumps(altered),self.offer.replace('"schema":','"schema":"other","schema":',1),
                      self.offer[:-1],'x'*32769):
            self.assertIsNone(prepare_fixture_options(before,**{**fields,'offer':offer}))
        self.assertIsNone(prepare_fixture_options(before,**{**fields,'confirmed':'0'*64}))
        malformed=[json.dumps({**expected,'provider_key':SENTINEL}).encode(),
                   json.dumps({**expected,options.CONFIRM:'0'*64}).encode(),
                   json.dumps({**expected,options.OPTION:json.dumps(altered)}).encode(),
                   json.dumps(expected).replace('"'+options.CONFIRM+'":','"'+options.CONFIRM+'":"other","'+options.CONFIRM+'":',1).encode(),
                   b'{}',b'\xff',b'x'*(MAX_BYTES+1),None]
        for raw in malformed:
            result=check_fixture_delivery(before,after,**fields,delivered_options=raw)
            self.assert_unresolved(result)
            self.assertNotIn(SENTINEL,str(result))

    def test_cli_fails_closed_instead_of_claiming_actual_delivery(self):
        run=subprocess.run([sys.executable,str(Path(__file__).with_name('supervisor_private_delivery_contract.py'))],
                           capture_output=True,text=True,timeout=10)
        self.assertNotEqual(run.returncode,0)
        self.assertEqual(run.stdout,'')
        self.assertEqual(run.stderr.strip(),'Actual Supervisor delivery unavailable: offline contract only.')


if __name__=='__main__':unittest.main()
