#!/usr/bin/env python3
"""Inert source-contract canaries; these are not browser or household receipts."""
import ast,copy,json,unittest,hashlib,itertools
from pathlib import Path
import current_family_receipts as verifier

D=Path(__file__).parent
CONTRACT=(D/'current-family-proof-contract.json').read_bytes()
SPECIMENS=(D/'current-family-inert-specimens.json').read_bytes()
assert hashlib.sha256(SPECIMENS).hexdigest()=='2150249a0713f0a450bebe7a2169f1de1e21b5978fa44863bef8f1d9e99d6def'
P,BY=verifier.load_preview_contract(CONTRACT)
S=json.loads(SPECIMENS,object_pairs_hook=verifier.strict_object)
assert S['status']=='SYNTHETIC_SOURCE_PRODUCER_CANARY_ONLY_NOT_RUNTIME' and set(S['refs'])==set(BY)
assert len(S['lines'])==len(set(S['lines']))==106
assert {i for ids in S['refs'].values() for i in ids}==set(range(len(S['lines'])))

def raw_for(case):
    return ('\n'.join(S['lines'][i] for i in S['refs'][case])+'\n').encode()

def process(raw,**changes):
    return {'rawLogSha256':verifier.sha(raw),'exitCode':0,'signal':None,'timedOut':False,'cleanupConfirmed':True,'skipCount':0,**changes}

def check(case,raw,**changes):
    return verifier.check_shape(CONTRACT,case,raw,process(raw,**changes))

MATCH='SOURCE_RECEIPT_SHAPE_MATCH_NOT_RUNTIME'

def reject(test,case,raw,**changes):
    value=check(case,raw,**changes)
    test.assertNotEqual(value['status'],MATCH,case)
    test.assertFalse(value['runtimeVerified']);test.assertFalse(value['normalGateAuthorized']);test.assertFalse(value['releaseAuthorized'])

class CurrentReceiptShapeTests(unittest.TestCase):
    def test_exact_source_roster(self):
        self.assertEqual(len(BY),61)
        self.assertEqual(sum(len(x['currentCaseIds']) for x in BY.values()),62)
        self.assertEqual(P['legacyIdentityCount'],215)
        self.assertEqual(len(P['supplementalHolds']),4)
        self.assertFalse(P['normalGateAuthorized'])
        for case in BY:
            with self.subTest(case=case):
                raw=raw_for(case);got=check(case,raw)
                self.assertEqual(got['status'],MATCH);self.assertEqual(got['currentCaseIds'],BY[case]['currentCaseIds'])
                self.assertEqual(got['rawLogSha256'],verifier.sha(raw))
                self.assertFalse(got['normalGateAuthorized']);self.assertFalse(got['releaseAuthorized']);self.assertFalse(got['runtimeVerified'])
                self.assertNotIn('componentSealSha256',got)

    def test_every_case_primary_secondary_missing_duplicate_or_foreign(self):
        for case,spec in BY.items():
            raw=raw_for(case)
            with self.subTest(case=case):
                for marker in spec['terminalMarkerSubstrings']:
                    line=(marker+'\n').encode()
                    self.assertIn(line,raw)
                    reject(self,case,raw.replace(line,b'',1))
                    reject(self,case,raw+line)
                for proof in spec['secondaryProof']:
                    select=[line for line in raw.splitlines(keepends=True) if line.startswith(proof['prefix'].encode())]
                    self.assertTrue(select)
                    reject(self,case,raw.replace(select[0],b'',1))
                    reject(self,case,raw+select[0])
                # All five actual terminal families: appended exact wrapper
                # and non-main producer are just as foreign as stock/M5/role.
                for flag in (S['foreignLegacyTerminal'],S['foreignWrapperTerminal'],
                             S['lines'][next(i for i,s in enumerate(S['lines']) if s.startswith('PASS stock Main App '))],
                             S['lines'][next(i for i,s in enumerate(S['lines']) if s.startswith('PASS M5 '))],
                             S['lines'][next(i for i,s in enumerate(S['lines']) if s.startswith('PASS isolated direct stock Main App '))]):
                    reject(self,case,raw+(flag+'\n').encode())
                reject(self,case,raw+b'DIRECT_FIXTURE_FAILURE {}\n')
                for prefix in verifier.DIRECT_PROOF_PREFIXES:
                    reject(self,case,raw+(prefix+'{}\n').encode())

    def test_exact_existing_comparator_excerpts(self):
        source=(D/'current_family_receipts.py').read_text()
        lines=source.splitlines(keepends=True)
        observed={}
        wanted=P['sourceComparatorBlocks']
        for node in ast.parse(source).body:
            name=node.name if isinstance(node,ast.FunctionDef) else (node.targets[0].id if isinstance(node,ast.Assign) and len(node.targets)==1 and isinstance(node.targets[0],ast.Name) else None)
            if name in wanted:
                raw=''.join(lines[node.lineno-1:node.end_lineno]).encode()
                observed[name]=verifier.sha(raw)
        self.assertEqual(observed,{k:v['sha256'] for k,v in wanted.items()})
        self.assertEqual(len(observed),7)

    def test_cross_mode_replay(self):
        # All 61 distinct exact contract identities, including same primary
        # on standalone Brain vs House; required proof prefix set differs.
        for own in BY:
            for foreign in BY:
                if own==foreign:continue
                with self.subTest(own=own,foreign=foreign):
                    reject(self,own,raw_for(foreign))

    def test_exact_source_chronology_single_and_foreign_handoff_denials(self):
        negatives=BY[verifier.HANDOFF_ID]['negativeMarkerSubstrings']
        order_faults=0
        for case,spec in BY.items():
            raw=raw_for(case)
            if spec['primaryKind']!='single-direct':continue
            # Actual only-recognized-line source samples; all permutations
            # except the original are false even with a recomputed raw digest.
            ls=raw.decode().split('\n')[:-1]
            for i,perm in enumerate(itertools.permutations(ls)):
                if list(perm)==ls:continue
                with self.subTest(case=case,permutation=i):
                    reject(self,case,('\n'.join(perm)+'\n').encode());order_faults+=1
            for line in negatives:
                reject(self,case,raw+(line+'\n').encode())
        self.assertEqual(order_faults,308)

    def test_physical_line_integrity_and_exact_crlf(self):
        # Recomputed process SHA binds each mutated example; line boundaries
        # must nevertheless be real physical LF or homogeneous CRLF.
        for case in BY:
            raw=raw_for(case)
            self.assertEqual(check(case,raw.replace(b'\n',b'\r\n'))['status'],MATCH)
            reject(self,case,raw[:-1])
            for sep in ('\r','\v','\f','\x1c','\x1d','\x1e','\x85','\u2028','\u2029'):
                reject(self,case,raw.replace(b'\n',sep.encode(),1))
            self.assertEqual(check(case,b'ordinary note\r\n'+raw.replace(b'\n',b'\r\n'))['status'],MATCH)
            reject(self,case,b'foreign mixed ending\r\n'+raw)
            reject(self,case,b'ordinary note\r'+raw)
        # Reproduce reviewer compact positive shapes with forged process
        # custody: wrong PASS/proof order, foreign auth, Unicode separator,
        # and both same-prefix-set House order variants.
        case='current-320-current-mini-stock'
        raw=raw_for(case);proof,terminal=raw.decode().split('\n')[:2]
        reject(self,case,(terminal+'\n'+proof+'\n').encode())
        reject(self,case,raw+(BY[verifier.HANDOFF_ID]['negativeMarkerSubstrings'][0]+'\n').encode())
        reject(self,case,raw.replace(b'\n','\u2028'.encode(),1))
        case='current-1280-brain-complete-house-overview'
        ls=raw_for(case).decode().split('\n')[:-1];self.assertEqual(len(ls),4)
        reject(self,case,('\n'.join([ls[2],ls[0],ls[1],ls[3]])+'\n').encode())

    def test_future_hue_actual_producers_are_foreign_on_every_existing_execution(self):
        # Exact inert producer output, extracted from source-cleared
        # c043dfa26c5d406ccb648a0f212ee654de96eb01 and byte-identical
        # producer blocks on 7fae58ffc9988934107a768dae4639959236b2f9.
        # These are future supplemental evidence forms, not current cases,
        # actual runtime receipts or permission to run Hue.
        foreign=(
            "PASS isolated stock HA entity Original → actual Device page → browser Back same selected zone, one owner, zero config writes or device commands",
            "STOCK_HUE_SCENE_ACTIVATION_PROOF {\"width\":320,\"oneExistingOwner\":true,\"configurationRead\":1,\"explicitSceneCommand\":1,\"untrustedDenied\":true,\"acknowledgementOnlyInProduct\":true,\"inertTargetReadback\":\"on\",\"peerUnchanged\":true,\"sameZoneBack\":true,\"physicalEffectClaimed\":false}",
            "STOCK_HUE_SCENE_AFTERCHECK_PROOF {\"width\":320,\"mode\":\"--scene-hue-aftercheck\",\"oneExistingOwner\":true,\"configurationRead\":1,\"explicitSceneCommand\":1,\"exactTargetStateReads\":1,\"untrustedDenied\":true,\"atReadBinaryMatch\":1,\"finalActor\":\"admin\",\"lateOrMalformedOrRevokedResultDenied\":false,\"retiredControlDenied\":true,\"peerUnchanged\":true,\"sameZoneBack\":true,\"physicalEffectClaimed\":false,\"brightnessColorClaimed\":false}",
            "STOCK_HUE_ORIGINAL_DEVICE_PROOF {\"width\":320,\"entityOriginal\":true,\"nativeDeviceMenu\":true,\"exactPhysicalDevice\":true,\"foreignPeerAbsent\":true,\"sameOwner\":true,\"oldAppRetired\":true,\"oldAppOffs\":4,\"nativeContextOffs\":2,\"freshApp\":true,\"sameSelectedZone\":true,\"returnedMini\":true,\"returnedFocus\":true,\"manualReselection\":false,\"configurationWrites\":0,\"deviceCommands\":0,\"physicalEffectClaimed\":false}",
        )
        expected=('PASS isolated stock HA entity Original ',
                  'STOCK_HUE_SCENE_ACTIVATION_PROOF ','STOCK_HUE_SCENE_AFTERCHECK_PROOF ',
                  'STOCK_HUE_ORIGINAL_DEVICE_PROOF ')
        self.assertEqual(verifier.FUTURE_HUE_FOREIGN_PREFIXES,expected)
        self.assertTrue(all(line.startswith(prefix) for line,prefix in zip(foreign,expected)))
        self.assertEqual(len(foreign),4)
        checks=0
        for case in BY:
            raw=raw_for(case)
            self.assertEqual(check(case,raw)['status'],MATCH)
            for line in foreign:
                physical=(line+'\n').encode()
                # check() recomputes the matching raw process digest on
                # every wrong sample, rather than relying on a SHA mismatch.
                reject(self,case,raw+physical)
                reject(self,case,physical+raw)
                for fragment in (physical[:-1]+b'\r\n',):
                    reject(self,case,raw.replace(b'\n',b'\r\n')+fragment)
                checks+=3
        self.assertEqual(checks,732)
        self.assertEqual(len(BY),61);self.assertEqual(P['legacyIdentityCount'],215)
        self.assertFalse(P['normalGateAuthorized']);self.assertFalse(P['releaseAuthorized'])

    def test_auth_pair_denied_width_order_and_typed_rows(self):
        case=verifier.HANDOFF_ID;raw=raw_for(case);spec=BY[case];ls=raw.decode().splitlines()
        for line in spec['negativeMarkerSubstrings']:
            reject(self,case,raw.replace((line+'\n').encode(),b'',1))
        swapped=ls.copy();swapped[0],swapped[1]=swapped[1],swapped[0]
        reject(self,case,('\n'.join(swapped)+'\n').encode())
        for ln in ls:
            if not ln.startswith('DIRECT_AUTH_CONTRACT '):continue
            prefix='DIRECT_AUTH_CONTRACT ';row=json.loads(ln[len(prefix):])
            for bad in ({**row,'width':float(row['width'])},{**row,'module503':True},{**row,'positiveOverview':2.0},
                        {**row,'oneExistingOwner':1},{**row,'ownerless':[dict(row['ownerless'][0],document=True),row['ownerless'][1]]}):
                altered=raw.replace(ln.encode(),(prefix+json.dumps(bad)).encode(),1);reject(self,case,altered)
            duplicate=(prefix+'{"width":'+str(row['width'])+','+json.dumps(row)[1:]).encode()
            reject(self,case,raw.replace(ln.encode(),duplicate,1))

    def test_label_optional_context_off_is_strict_and_never_implicit_save(self):
        for mode in ('original','save'):
            case=f'current-1280-zone-label-{mode}-current-mini-stock';raw=raw_for(case)
            pref=b'STOCK_LABEL_PROOF ';line=next(x for x in raw.splitlines() if x.startswith(pref));row=json.loads(line[len(pref):])
            self.assertEqual(row['contextOff'],0)
            alternate=raw.replace(line,pref+json.dumps(dict(row,contextOff=1)).encode(),1)
            self.assertEqual(check(case,alternate)['status'],MATCH)
            for bad in ({**row,'contextOff':2},{**row,'contextOff':True},{**row,'contextOff':-1},
                        {**row,'save':bool(row['save'])},{**row,'saveAck':1-row['saveAck']},
                        {**row,'selectedReturn':int(row['selectedReturn'])},{**row,'oldWatchOffs':1},
                        {**row,'mode':'--zone-label-save' if mode=='original' else '--zone-label-original'}):
                reject(self,case,raw.replace(line,pref+json.dumps(bad).encode(),1))

    def test_process_digest_and_raw_bounds_are_not_custody(self):
        case='current-320-brain-complete';raw=raw_for(case)
        for changes in ({'rawLogSha256':'f'*64},{'exitCode':1},{'exitCode':False},{'signal':'SIGTERM'},
                        {'timedOut':True},{'cleanupConfirmed':False},{'skipCount':1},{'skipCount':False},{'arbitrary':True}):
            reject(self,case,raw,**changes)
        reject(self,case,b'\xff'+raw);reject(self,case,b'\0'+raw)
        reject(self,case,b'x'*(verifier.MAX_RAW+1))
        self.assertEqual(verifier.check_shape(CONTRACT+b' ',case,raw,process(raw))['status'],'SOURCE_CONTRACT_HOLD')
        bad=verifier.check_shape(CONTRACT,'foreign-sensitive-string',raw,process(raw))
        self.assertEqual(bad['status'],'UNKNOWN_EXECUTION_HOLD');self.assertIsNone(bad['executionId'])
        self.assertNotIn('foreign-sensitive-string',json.dumps(bad))

    def test_existing_normal_semantic_contract_still_held(self):
        # Exact source shapes are rebound only in this private preview. The
        # old 13/11/13/61 mismatch source proof stays as prior reviewed V3
        # history, never retroactive runtime credit. Coherent mutations of
        # each canonical comparator binding must still fail closed.
        semantic=(D/'semantic-contract.json').read_bytes();q=json.loads(semantic)
        out=verifier.review_semantic_binding(CONTRACT,semantic)
        self.assertEqual(out['status'],'SOURCE_BINDING_SHAPE_MATCH_NOT_RUNTIME')
        for k in ('argvMismatchIds','primaryMismatchIds','secondaryMismatchIds','primaryDiscriminatorMismatchIds','negativeMarkerMismatchIds','fixturePinMismatchPaths'):self.assertEqual(out[k],[])
        self.assertEqual(P['priorCanonicalRebindCounts'],{'argv':13,'primary':11,'secondary':13,'discriminator':61,'pairedNegativeLines':8})
        self.assertEqual(P['pendingSourceRebind'],'EXACT_V21_CUMULATIVE_SOURCE_SHAPES_PUBLIC_FIXTURE_EQUIVALENCE_BOUND_FINAL_HEAD_ANCESTRY_ACTUAL_CONTEXT_HOLD')
        self.assertEqual(q['currentFixtureBaseSource']['publicEquivalentCommit'],'f37fa064569d70f5aecbf8b350542f663140503d')
        self.assertEqual(len(q['requiredSupplementalHueCoveragePending']),12)
        self.assertEqual(out['remainingHoldCount'],30);self.assertEqual(out['supplementalHoldCount'],4)
        self.assertFalse(out['normalGateAuthorized']);self.assertFalse(out['releaseAuthorized'])
        for changed in (
            lambda q:q['legacyIdentities'].pop(),
            lambda q:q['currentExecutions'][0]['currentCaseIds'].append('foreign:mode'),
            lambda q:q['currentExecutions'][0].update(timeoutSeconds=1),
            lambda q:q.update(appGeneration='a'*64),
            lambda q:q['currentFixtureBaseSource'].update(privateReviewedCommit='a'*40),
            lambda q:q['currentFixtureBaseSource'].update(tree='b'*40),
            lambda q:q['currentFixtureBaseSource'].update(publicEquivalentCommit='b'*40),
            lambda q:q['currentFixtureBaseSource'].update(publicEquivalentCommit=None)
        ):
            mutated=json.loads(semantic);changed(mutated)
            with self.assertRaises(ValueError):verifier.review_semantic_binding(CONTRACT,json.dumps(mutated).encode())
        for field,value,mismatch in (('argv',[],'argvMismatchIds'),('terminalMarkerSubstrings',[],'primaryMismatchIds'),('secondaryProof',[],'secondaryMismatchIds'),('primaryKind','foreign','primaryDiscriminatorMismatchIds')):
            mutated=json.loads(semantic);row=next(r for r in mutated['currentExecutions'] if r['id']=='current-320-brain-complete');row[field]=value
            v=verifier.review_semantic_binding(CONTRACT,json.dumps(mutated).encode());self.assertEqual(v['status'],'SOURCE_REBIND_REQUIRED_NOT_RUNTIME');self.assertEqual(v[mismatch],[row['id']]);self.assertFalse(v['normalGateAuthorized'])
        for bad in ([],list(reversed(BY[verifier.HANDOFF_ID]['negativeMarkerSubstrings']))):
            mutated=json.loads(semantic);row=next(r for r in mutated['currentExecutions'] if r['id']==verifier.HANDOFF_ID);row['negativeMarkerSubstrings']=bad
            v=verifier.review_semantic_binding(CONTRACT,json.dumps(mutated).encode());self.assertEqual(v['negativeMarkerMismatchIds'],[verifier.HANDOFF_ID]);self.assertEqual(v['status'],'SOURCE_REBIND_REQUIRED_NOT_RUNTIME')
        mutated=json.loads(semantic);row=next(r for r in mutated['currentExecutions'] if r['id']=='current-320-brain-complete');row['negativeMarkerSubstrings']=[]
        self.assertEqual(verifier.review_semantic_binding(CONTRACT,json.dumps(mutated).encode())['negativeMarkerMismatchIds'],[row['id']])
        mutated=json.loads(semantic);mutated['sharedDirectFixturePins']['scripts/app_direct_core_fixture.py']='a'*64
        v=verifier.review_semantic_binding(CONTRACT,json.dumps(mutated).encode());self.assertEqual(v['fixturePinMismatchPaths'],['scripts/app_direct_core_fixture.py']);self.assertEqual(v['status'],'SOURCE_REBIND_REQUIRED_NOT_RUNTIME')

if __name__=='__main__':unittest.main()
