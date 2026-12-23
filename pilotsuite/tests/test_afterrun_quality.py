"""Private deterministic evidence fixtures. Not genuine Core observations."""
import importlib
from copy import deepcopy
from datetime import datetime
import unittest

from test_afterrun_review import package,read_afterrun_review
from test_afterrun_evidence import fixture, row, ANCHOR, PATH, at
quality=importlib.import_module(package.__name__+'.afterrun_quality')

def case(index,returned=None):
    raw,kw=fixture()
    shift=index*2000
    def advance(value):
        if isinstance(value,str):
            if value.startswith('1970-01-01T'):return at(datetime.fromisoformat(value).timestamp()+shift)
            return value
        if isinstance(value,list):return [advance(x) for x in value]
        if isinstance(value,dict):return {k:advance(v) for k,v in value.items()}
        return value
    raw=advance(raw);raw['run_id']=f'{index+1:032x}'
    kw['anchor_rows']=advance(kw['anchor_rows'])
    kw['timer_rows']=advance(kw['timer_rows'])
    kw['coverage']=(999+shift,1900+shift);kw['completion_at']+=shift
    if returned is not None:kw['anchor_rows'].append(row(ANCHOR,'on',1001+shift+returned,'return'))
    return {'raw':raw,**kw}

def attestation(proof,case,episode):
    return quality.QualityAttestation(proof['binding'],episode['id'],proof['baseline'],case['coverage'],
        True,True,True,True,True,True)

def cohort(proof,candidate,cases):
    return quality.QualityCohortAttestation(proof['binding'],proof['baseline'],candidate,len(cases),True,True,True)

class QualityTest(unittest.IsolatedAsyncioTestCase):
    async def test_complete_comparison_and_proof_gate(self):
        cases=[case(i,r) for i,r in enumerate([200,400,580,650,None,None,None,None])]
        proof={'binding':cases[0]['binding'],'baseline':10,'grid':(5,30,1),'config':cases[0]['config'],'native_rule_id':'demo','path':PATH}
        request={'anchor':proof['binding'][0],'rule':proof['binding'][1],'helper':proof['binding'][3],'path':PATH,'candidate':9}
        async def resolve(*_):return deepcopy(proof)
        async def read(_):return cases
        gated=await read_afterrun_review(request,resolve=resolve,read_cases=read,include_quality=True,attest_quality=attestation)
        self.assertEqual(gated['quality']['status'],'evidence_source_unavailable')
        self.assertIsNone(gated['quality']['baseline'])
        async def review(attest=attestation,cohort_source=cohort):
            return (await read_afterrun_review(request,resolve=resolve,read_cases=read,
                include_quality=True,attest_quality=attest,attest_cohort=cohort_source,quality_teststand=True))['quality']
        result=await review()
        self.assertEqual(result['status'],'qualified_preview')
        self.assertEqual((result['qualified'],result['returns'],result['no_action'],result['excluded']),(8,4,4,0))
        self.assertEqual((result['baseline']['covered_returns'],result['candidate']['covered_returns']),(3,2))
        self.assertEqual((result['baseline']['score'],result['candidate']['score']),(7,5))
        self.assertFalse(result['execution_available'])
        # Same eight valid-looking episodes cannot be scored unless all real
        # departures, including returns that closed the old gate, are accounted.
        self.assertIsNone((await review(cohort_source=None))['baseline'])
        from dataclasses import replace
        for key,value in [('all_departures_accounted',False),('outcome_independent',False),
                          ('all_timer_runs_resolved',False),('departures',9)]:
            def incomplete(p,c,rows):return replace(cohort(p,c,rows),**{key:value})
            withheld=await review(cohort_source=incomplete)
            self.assertEqual(withheld['status'],'insufficient_evidence')
            self.assertIsNone(withheld['baseline'])
            self.assertEqual(withheld['qualified'],8)
        # No missing attestation is counted, and an insufficient cohort cannot
        # report a numeric score even if the replay itself has enough rows.
        for key in ('continuous','recorder_reconciled','natural_completion','helper_constant','action_scope_complete','no_external_action'):
            from dataclasses import replace
            def reject(p,c,e):
                a=attestation(p,c,e)
                return replace(a,**{key:False}) if e['id'].endswith('8') else a
            report=await review(reject)
            self.assertEqual(report['status'],'insufficient_evidence',key)
            self.assertIsNone(report['candidate'])
        # More than the minimum cannot hide one declared but unqualified departure.
        cases.append(case(8,None))
        def reject_last(p,c,e):
            from dataclasses import replace
            a=attestation(p,c,e)
            return replace(a,no_external_action=False) if e['id'].endswith('9') else a
        extra=await review(reject_last)
        self.assertEqual(extra['qualified'],8)
        self.assertEqual(extra['excluded'],1)
        self.assertEqual(extra['status'],'insufficient_evidence')
        self.assertIsNone(extra['baseline'])
        cases.pop()
        cases[7]['coverage']=(cases[7]['coverage'][0],cases[7]['completion_at']+1)
        report=await review()
        self.assertEqual(report['qualified'],7)
        self.assertIsNone(report['baseline'])

    async def test_invalid_cohort_and_scope(self):
        cases=[case(i,None) for i in range(8)]
        proof={'binding':cases[0]['binding'],'baseline':10,'grid':(5,30,1),'config':cases[0]['config'],'native_rule_id':'demo','path':PATH}
        request={'anchor':proof['binding'][0],'rule':proof['binding'][1],'helper':proof['binding'][3],'path':PATH,'candidate':9}
        async def resolve(*_):return deepcopy(proof)
        async def read(_):return cases
        report=(await read_afterrun_review(request,resolve=resolve,read_cases=read,include_quality=True,
            attest_quality=attestation,attest_cohort=cohort,quality_teststand=True))['quality']
        self.assertEqual(report['status'],'insufficient_evidence')
        self.assertEqual(report['returns'],0)
        self.assertIsNone(report['baseline'])
        self.assertFalse(quality.QUALITY_EVIDENCE_READY)
