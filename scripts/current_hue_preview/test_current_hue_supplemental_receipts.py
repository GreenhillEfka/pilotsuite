#!/usr/bin/env python3
"""Inert source-derived receipt forms only; no actual Home Assistant execution."""
import ast,copy,itertools,json,unittest
from pathlib import Path
import current_family_receipts as shared
import current_hue_supplemental_receipts as hue

D=Path(__file__).parent
CONTRACT=(D/'current-hue-supplemental-proof-contract.json').read_bytes()
SPECIMENS=(D/'current-hue-supplemental-inert-specimens.json').read_bytes()
assert shared.sha(SPECIMENS)=='74f5f05cf7d67d29ea9f479724a8c3ac1a172f56d706336ac14a70263d0b919f'
P,BY=hue.load_contract(CONTRACT)
S=json.loads(SPECIMENS,object_pairs_hook=shared.strict_object)
assert S['status']=='SYNTHETIC_SOURCE_PRODUCER_CANARY_ONLY_NOT_RUNTIME' and S['sourceMapSHA256']==P['sourceMapSHA256']
RAW={e['id']:('\n'.join(e['lines'])+'\n').encode() for e in S['entries']}
assert len(RAW)==len(S['entries'])==len(BY)==12 and set(RAW)==set(BY)
NORMAL_CONTRACT=(D/'current-family-proof-contract.json').read_bytes()
NORMAL_P,NORMAL_BY=shared.load_preview_contract(NORMAL_CONTRACT)
NORMAL_SPEC=json.loads((D/'current-family-inert-specimens.json').read_bytes(),object_pairs_hook=shared.strict_object)
MATCH='HUE_SUPPLEMENTAL_SOURCE_SHAPE_MATCH_NOT_RUNTIME'

def process(raw,**changes):
    return {'rawLogSha256':shared.sha(raw),'exitCode':0,'signal':None,'timedOut':False,'cleanupConfirmed':True,'skipCount':0,**changes}

def check(key,raw,**changes):
    return hue.check_shape(CONTRACT,key,raw,process(raw,**changes))

def normal_raw(key):
    return ('\n'.join(NORMAL_SPEC['lines'][i] for i in NORMAL_SPEC['refs'][key])+'\n').encode()

def safe(test,value):
    test.assertFalse(value['runtimeVerified']);test.assertFalse(value['normalGateAuthorized']);test.assertFalse(value['releaseAuthorized'])
    test.assertNotIn('componentSealSha256',value)

def reject(test,key,raw,**changes):
    value=check(key,raw,**changes);test.assertNotEqual(value['status'],MATCH,key);safe(test,value)

def render(lines):
    return ('\n'.join(lines)+'\n').encode()

class SupplementalHueShapes(unittest.TestCase):
    def test_exact_source_and_shared_comparator_primitives(self):
        source=Path(shared.__file__).read_text()
        lines=source.splitlines(keepends=True)
        wanted=P['sourceComparatorPrimitives'];observed={}
        for node in ast.parse(source).body:
            name=node.name if isinstance(node,ast.FunctionDef) else (node.targets[0].id if isinstance(node,ast.Assign) and len(node.targets)==1 and isinstance(node.targets[0],ast.Name) else None)
            if name in wanted:observed[name]=shared.sha(''.join(lines[node.lineno-1:node.end_lineno]).encode())
        self.assertEqual(observed,wanted);self.assertEqual(len(observed),13)
        self.assertEqual(len(BY),12);self.assertEqual(len(NORMAL_BY),61)
        self.assertEqual(P['existingNormalCurrentCaseIds'],62);self.assertEqual(NORMAL_P['currentCaseIds'],62)
        self.assertEqual(P['legacyIdentityCount'],NORMAL_P['legacyIdentityCount']);self.assertEqual(P['legacyIdentityCanonicalSHA256'],NORMAL_P['legacyIdentityCanonicalSHA256'])
        self.assertFalse(set(BY)&set(NORMAL_BY));self.assertFalse(P['normalGateAuthorized']);self.assertFalse(P['runtimeVerified'])
        self.assertEqual(P['sourceFixturePins']['scripts/test_app_direct_stock_cockpit_browser.cjs']['sha256'],'1f98c86a769aeca690eebbc559945e0988721f7527d633cfce88b01dc43f88fb')
        self.assertEqual(P['sourceFixturePins']['scripts/direct_fixture_failure_receipt.cjs']['sha256'],'511f402ca018992d0242be69a62696f7b3a811c71096a697950b75695ccfabea')

    def test_exact_actual_source_forms_and_independent_mini_phases(self):
        for key,e in BY.items():
            raw=RAW[key];ls=raw.decode().split('\n')[:-1]
            with self.subTest(key=key):
                for candidate in (raw,raw.replace(b'\n',b'\r\n')):
                    value=check(key,candidate);self.assertEqual(value['status'],MATCH);safe(self,value)
                    self.assertEqual(value['supplementalExecutionId'],key);self.assertEqual(value['rawLogSha256'],shared.sha(candidate))
                mini=json.loads(ls[0][len(hue.MINI_PREFIX):]);q=copy.deepcopy(mini)
                limits={x['path']:x['max'] for x in P['miniPhaseRoster']}
                for cell in q['phases']:cell[1]=limits[cell[0].split('|')[1]]
                self.assertEqual(check(key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))['status'],MATCH)
                # Source Map insertion order within each full phase is not
                # a physical proof. Initial versus new document phase order is.
                q['phases']=[cell for phase in e['mini']['phases'] for cell in reversed(q['phases']) if cell[0].split('|')[0]==phase]
                self.assertEqual(check(key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))['status'],MATCH)
                if e['mode']=='--hue-original-device':
                    self.assertEqual(len(mini['phases']),26)
                    q=dict(mini,phases=mini['phases'][13:]+mini['phases'][:13]);reject(self,key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))
                    for cells in (mini['phases'][:13],mini['phases'][13:],mini['phases'][:13]+[c for c in mini['phases'][13:] if c[0].endswith(('.bin','.json'))]):
                        reject(self,key,render([hue.MINI_PREFIX+json.dumps(dict(mini,phases=cells)),*ls[1:]]))
                    reject(self,key,render([hue.MINI_PREFIX+json.dumps(dict(mini,deviceReturnMiniCanvasId=2)),*ls[1:]]))
                else:self.assertEqual(len(mini['phases']),13)

    def test_every_cross_width_mode_and_all_old_current_receipts_rejected(self):
        for key in BY:
            for other in BY:
                if other!=key:reject(self,key,RAW[other])
            for old in NORMAL_BY:reject(self,key,normal_raw(old))
        for old in NORMAL_BY:
            for key,raw in RAW.items():
                value=shared.check_shape(NORMAL_CONTRACT,old,raw,process(raw))
                self.assertNotEqual(value['status'],'SOURCE_RECEIPT_SHAPE_MATCH_NOT_RUNTIME')
        for old in NORMAL_BY:
            value=check(old,normal_raw(old));self.assertEqual(value['status'],'UNKNOWN_SUPPLEMENTAL_EXECUTION_HOLD');safe(self,value)

    def test_known_proof_families_exact_chronology_and_physical_lines(self):
        for key in BY:
            raw=RAW[key];ls=raw.decode().split('\n')[:-1]
            for i,line in enumerate(ls):
                reject(self,key,render(ls[:i]+ls[i+1:]))
                reject(self,key,raw+(line+'\n').encode())
            for perm in itertools.permutations(ls):
                if list(perm)!=ls:reject(self,key,render(perm))
            for prefix in (*hue.KNOWN_TERMINALS,*hue.KNOWN_PROOFS):
                line=(prefix+'foreign\n').encode()
                reject(self,key,raw+line);reject(self,key,line+raw)
            for line in NORMAL_BY[shared.HANDOFF_ID]['negativeMarkerSubstrings']:reject(self,key,raw+(line+'\n').encode())
            reject(self,key,raw+b'DIRECT_FIXTURE_FAILURE {}\n')
            for sep in ('\r','\v','\f','\x1c','\x1d','\x1e','\x85','\u2028','\u2029'):
                reject(self,key,raw.replace(b'\n',sep.encode(),1))
            reject(self,key,raw[:-1]);reject(self,key,b'ordinary\r\n'+raw)

    def test_exact_typed_hue_owner_mode_and_mini_count_mutations(self):
        for key,e in BY.items():
            raw=RAW[key];ls=raw.decode().split('\n')[:-1];pref=e['secondary']['prefix']
            y=json.loads(ls[1][len(pref):]);x=json.loads(ls[0][len(hue.MINI_PREFIX):])
            for field,value in y.items():
                q=dict(y);del q[field];reject(self,key,render([ls[0],pref+json.dumps(q),ls[2]]))
                q=dict(y);q[field]=int(value) if type(value) is bool else float(value) if type(value) is int else False if value is None else value+'-foreign'
                reject(self,key,render([ls[0],pref+json.dumps(q),ls[2]]))
                duplicate=pref+'{'+json.dumps(field)+':'+json.dumps(value)+','+json.dumps(y)[1:]
                reject(self,key,render([ls[0],duplicate,ls[2]]))
                # Distinct exact negative source obligations (stale,
                # malformed, revoked) are never interchangeable.
            reject(self,key,render([ls[0],pref+json.dumps(dict(y,extra=False)),ls[2]]))
            for field in x:
                q=dict(x);del q[field];reject(self,key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))
            for field,val in [('anchor','binary_sensor.foreign'),('root','A'*32),('root','a'*31),('mask',8191.0),('mask',True),('selectedDraw',[4,5123,204930,False]),('miniCanvas',True),('miniCanvas',0),('miniCanvas',9007199254740992),('miniCanvas',1.0)]:
                reject(self,key,render([hue.MINI_PREFIX+json.dumps(dict(x,**{field:val})),*ls[1:]]))
            for index in range(len(x['phases'])):
                for val in [True,1.0,0,3]:
                    q=copy.deepcopy(x);q['phases'][index][1]=val;reject(self,key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))
                q=copy.deepcopy(x);q['phases'][index][0]+='-foreign';reject(self,key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))
                q=copy.deepcopy(x);q['phases'].pop(index);reject(self,key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))
            q=copy.deepcopy(x);q['phases'].append(q['phases'][0]);reject(self,key,render([hue.MINI_PREFIX+json.dumps(q),*ls[1:]]))
            reject(self,key,render([hue.MINI_PREFIX+json.dumps(dict(x,observationMode='--zone-observation')),*ls[1:]]))
            duplicate=hue.MINI_PREFIX+'{"mask":8191,'+json.dumps(x)[1:]
            reject(self,key,render([duplicate,*ls[1:]]))

    def test_exact_known_body_failure_producer_contradicts_all_success_shapes(self):
        # c9ae81dd pinned driver L5334: console.error('Direct stock fixture
        # failed at '+stage+': '+error.name);throw error. Use actual literal
        # stage labels and class, not arbitrary/private error text.
        negatives=0
        for key,e in BY.items():
            raw=RAW[key];self.assertEqual(check(key,raw)['status'],MATCH)
            for stage in (e['hueSpecificBodyStages'][0],
                          'stock-main-hue-device-original' if e['mode']!='--hue-original-device' else 'scene-hue-config'):
                line=('Direct stock fixture failed at '+stage+': TimeoutError\n').encode()
                # check() binds the new raw SHA with an otherwise clean
                # synthetic process descriptor; no reliance on exit mismatch.
                for candidate in (raw+line,line+raw):
                    value=check(key,candidate)
                    self.assertEqual(value['status'],'HUE_SUPPLEMENTAL_SHAPE_HOLD')
                    self.assertEqual(value['rawLogSha256'],shared.sha(candidate));safe(self,value)
                    self.assertNotIn('Direct stock fixture failed at',json.dumps(value))
                    self.assertNotIn('TimeoutError',json.dumps(value))
                    negatives+=1
        self.assertEqual(negatives,48)

    def test_final_process_and_source_contract_bound_but_not_runtime_seal(self):
        for key in BY:
            raw=RAW[key]
            for changes in ({'rawLogSha256':'f'*64},{'exitCode':1},{'exitCode':False},{'signal':'SIGTERM'},
                            {'timedOut':True},{'cleanupConfirmed':False},{'skipCount':1},{'skipCount':False},{'arbitrary':True}):
                reject(self,key,raw,**changes)
            reject(self,key,b'\xff'+raw);reject(self,key,b'\x00'+raw)
            self.assertEqual(hue.check_shape(CONTRACT+b' ',key,raw,process(raw))['status'],'SOURCE_CONTRACT_HOLD')
            value=check(key,raw);safe(self,value)
            for token in ('binary_sensor.direct_fixture_presence','a'*32,'inertTargetReadback','returnedMini','finalActor'):
                self.assertNotIn(token,json.dumps(value))
        key=next(iter(BY));reject(self,key,b'x'*(shared.MAX_RAW+1))
        value=check('private-unknown-sensitive-string',RAW[key])
        self.assertEqual(value['status'],'UNKNOWN_SUPPLEMENTAL_EXECUTION_HOLD');self.assertIsNone(value['supplementalExecutionId'])
        self.assertNotIn('private-unknown-sensitive-string',json.dumps(value));safe(self,value)

if __name__=='__main__':unittest.main()
