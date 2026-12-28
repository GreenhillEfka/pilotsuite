#!/usr/bin/env python3
"""Source-only named-step handoff to existing ordinary_context/custody.
No child/workflow execution or gate credit. PyYAML is used for source preflight
only (the existing pinned source-audit dependency), not a new job dependency.
"""
import argparse
import collections
import hashlib
import json
import sys
import contract
import ordinary_context as ordinary

CHECK='bash scripts/check_ci_candidate.sh "$CANDIDATE_SHA"'
COLLECT='source scripts/ci_collect.sh'
FINISH='ci_finish'
SEMANTIC_STEPS={('mobile-webkit',10),('mobile-webkit',13),('mobile-webkit',14),('mobile-webkit',18)}


def require(ok):
    if not ok: raise ValueError('HOLD_EXACT_NAMED_WORKFLOW_CONTEXT')


def sha(raw):return hashlib.sha256(raw).hexdigest()


def parse_source(raw):
    # BaseLoader retains literal scalars including `on` and rejects duplicate
    # mapping keys. The raw original workflow is independently SHA-pinned.
    import yaml
    class UniqueLoader(yaml.BaseLoader):
        def construct_mapping(self,node,deep=False):
            pairs=self.construct_pairs(node,deep=deep);result=dict(pairs)
            require(len(pairs)==len(result) and all(type(k) is str for k in result));return result
    return yaml.load(raw,Loader=UniqueLoader)


def _order(job,n,run,rows,helper):
    lines=[line.strip() for line in run.splitlines()];commands=[r['command'] for r in rows]
    if (job,n)==('mobile-webkit',8):
        require(lines==[CHECK,'bash scripts/check_version_attribution_browser.sh'])
        pin=rows[0]['sourcePins']['scripts/check_version_attribution_browser.sh']
        require(sha(helper)==pin and all(r['sourcePins']['scripts/check_version_attribution_browser.sh']==pin for r in rows))
        expected=[f'PILOTSUITE_TEST_VERSION_ATTESTATION="{mode}" PILOTSUITE_LEGACY_HABITUS_VIEWPORT="{width}" ci_check node scripts/test_legacy_habitus_app_ingress.cjs' for mode in ('modern','modern-no-build','different','legacy','unknown','version-only','protocol-only') for width in (320,1280)]
        require(commands==expected)
        return tuple(lines),'EXISTING_CI_CHECK_FINISH_ALL_14_VERSION_CASES'
    if (job,n)==('browser',14):
        loop=['for width in 390 1440; do','PILOTSUITE_ZONE_DETAIL_WIDTH="$width" ci_check node scripts/test_zone_detail_browser.cjs','PILOTSUITE_ZONE_DETAIL_WIDTH="$width" PILOTSUITE_ZONE_TEST_INGRESS=1 ci_check node scripts/test_zone_detail_browser.cjs','done']
        require(lines==[COLLECT,*loop,FINISH]);require(commands==[l.replace('$width',str(w)) for w in (390,1440) for l in loop[1:3]])
        return tuple(lines),'EXISTING_CI_CHECK_FINISH_ALL_4_WIDTH_INGRESS_CASES'
    if (job,n)==('mobile-webkit',9):
        setup=['python -m venv .ha-webkit-env',".ha-webkit-env/bin/python -m pip install --disable-pip-version-check 'homeassistant==2026.12.3' 'home-assistant-frontend==20261125.7'"]
        require(len(commands)==1 and rows[0]['id']==ordinary.SETUP and lines==[*setup,*commands]);return tuple(setup),'EXTERNAL_CORE_SETUP_AND_TWO_ORIGINAL_NO_SKIP_METHODS'
    if (job,n)==('protocol',27):
        controls=[CHECK,'first=$!','second=$!','combined=0','wait "$first" || combined=1','wait "$second" || combined=1','test "$combined" -eq 0']
        require(tuple(r['id'] for r in rows)==ordinary.PAIR_IDS and len(commands)==2 and lines==[CHECK,commands[0],controls[1],commands[1],*controls[2:]])
        return tuple(controls),'BOTH_ORIGINAL_CHILD_WAIT_COMBINED_STATUS'
    # Literal original command order and original collection boundaries. A
    # candidate guard/ci_finish is never counted as a child terminal result.
    controls=[];pos=0
    for line in lines:
        if pos<len(commands) and line==commands[pos]:pos+=1
        elif line in (CHECK,COLLECT,FINISH):
            controls.append(line);require((line in (CHECK,COLLECT) and pos==0) or (line==FINISH and pos==len(commands)))
        else: require(False)
    require(pos==len(commands) and len(controls)==len(set(controls)))
    ci=any('ci_check ' in cmd for cmd in commands)
    if ci:require(controls in ([COLLECT,FINISH],[COLLECT,CHECK,FINISH]))
    else:require(controls in ([],[CHECK]) and len(commands)==1)
    return tuple(controls),'EXISTING_CI_CHECK_FINISH_ALL_CHILDREN' if ci else 'ORIGINAL_SINGLE_CHILD_STATUS'


def workflow_plan(semantic):
    """Derived from existing pinned workflow and descriptor manifest only."""
    require(semantic==contract.load());m=contract.load_ordinary(semantic);descriptors=ordinary.describe_all(semantic)
    groups=collections.defaultdict(list)
    # Prerequisites are a separate manifest partition, but precede the
    # original child commands in steps 23/25, not appended after them.
    for r in [*m['sourcePrerequisites'],*m['occurrences'],m['webkitSetup']]:
        j,step,_=r['id'].split(':',2);n=r['ordinaryStep'];require(step==f'ordinary-{n:02d}' and j in contract.JOB_IDS and r.get('job') in (None,j) and n==descriptors[r['id']]['step']);groups[(j,n)].append(r)
    require(len(groups)==42 and sum(map(len,groups.values()))==210)
    raw=contract.git(semantic['fixturePreviewBaseCommit'],'.github/workflows/ci.yml');require(sha(raw)==semantic['ordinaryWorkflowSHA256'])
    w=parse_source(raw);require(w['permissions']=={'contents':'read'} and list(w['jobs'])==contract.JOB_IDS)
    require(w['env']=={'CANDIDATE_SHA':'${{ github.event.pull_request.head.sha || github.sha }}'})
    helper=(ordinary.ROOT/'scripts/check_version_attribution_browser.sh').read_bytes();plan={};original={};seen=[];uploads=[]
    for j,body in w['jobs'].items():
        for n,step in enumerate(body['steps'],1):
            key=f'{j}:step-{n:02d}';upload='upload-artifact' in step.get('uses','')
            if upload:uploads.append((j,n,step['with']['name']))
            common={'job':j,'step':n,'name':step.get('name'),'originalStepSHA256':sha(json.dumps(step,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode('ascii')),'originalGuard':step.get('if'),'originalStepEnv':step.get('env',{}),'normalGateAuthorized':False,'nativeArtifactDelivery':False}
            if (j,n) not in groups:
                kind='PRESERVE_EXISTING_STEP_PENDING_QUALIFIED_CONTEXT'
                if (j,n) in SEMANTIC_STEPS:kind='HOLD_EXISTING_SEMANTIC_CURRENT_AND_RETAINED_COLLECTOR'
                if j=='test' and n in (4,5,6,7,8,9,10):kind='HOLD_EXISTING_UNIT_SOURCE_CONTEXT_SPLIT'
                if n==1 and j in ('browser','protocol'):kind='HOLD_FULL_NONSHALLOW_CHECKOUT_REBIND'
                if (j,n)==('mobile-webkit',27):kind='FORBIDDEN_NATIVE_INSTALLABLE_ARTIFACT_DELIVERY'
                if upload and (j,n)!=('mobile-webkit',27):kind='EXISTING_SOURCE_OR_SYNTHETIC_UI_ARTIFACT_ONLY'
                original[key]={**common,'disposition':kind};continue
            rows=groups[(j,n)];run=step['run'];run_sha=sha(run.encode('utf-8'));members=[]
            for row in rows:
                require(row.get('wholeStepSHA256') in (run_sha,None))
                if row.get('wholeStepSHA256') is None:require(row in m['sourcePrerequisites'])
                if row.get('stepName') is not None:require(row['stepName']==step['name'])
                require(row.get('stepEnv',{})==common['originalStepEnv'])
                d=descriptors[row['id']];ident=row['id'];holds=[]
                if d['requiresArchivedGitCheckout']:holds.append('HOLD_ARCHIVED_GIT_AND_LOCAL_NATIVE_PACKAGE_CONTEXT')
                if 'PILOTSUITE_SCREENSHOTS' in d['envSet']:holds.append('HOLD_QUALIFIED_OUTSIDE_ROOT_SYNTHETIC_SCREENSHOT_OUTPUT')
                if d['collector']=='paired_wait':holds.append('HOLD_BOTH_CHILDREN_AS_ONE_EXISTING_PAIR')
                members.append({'id':ident,'context':d['context'],'sourceOrigin':d['sourceOrigin'],'collector':d['collector'],'sourceBindingHolds':tuple(holds),'requiredMethods':d['requiredMethods'],'noSkip':d['noSkip'],'actualReceiptRequirements':d['actualReceiptRequirements'],'normalGateAuthorized':False});seen.append(ident)
            controls,aggregation=_order(j,n,run,rows,helper)
            kind='SOURCE_ONLY_EXISTING_CONTEXT_ADAPTER_QUALIFIED_RUNTIME_HOLD';plan[key]={**common,'originalRunSHA256':run_sha,'members':tuple(members),'controls':controls,'aggregation':aggregation,'disposition':kind};original[key]={**common,'disposition':kind}
    require(set(seen)==set(descriptors) and len(seen)==len(set(seen))==210 and len(plan)==42 and len(original)==94)
    require(uploads==[('browser',17,'usability-review'),('mobile-webkit',27,'pilotsuite-native-installable'),('source',5,'source-checkout')])
    return {'originalWorkflowSHA256':semantic['ordinaryWorkflowSHA256'],'jobIds':tuple(contract.JOB_IDS),'ordinarySteps':plan,'originalSteps':original,'nativeArtifactDelivery':False,'actualCollectorRequired':True,'normalGateAuthorized':False}


def describe_step(semantic,step_key):
    require(type(step_key) is str);plan=workflow_plan(semantic);require(step_key in plan['ordinarySteps']);return plan['ordinarySteps'][step_key]


def bind_step_member(semantic,step_key,occurrence_id,custody_receipt):
    """Ready source handoff only; complete step aggregation is external."""
    step=describe_step(semantic,step_key);members={m['id']:m for m in step['members']}
    require(occurrence_id in members and not members[occurrence_id]['sourceBindingHolds'])
    return {'stepKey':step_key,'originalStepSHA256':step['originalStepSHA256'],'occurrenceId':occurrence_id,'sourceBinding':ordinary.bind(semantic,occurrence_id,custody_receipt),'normalGateAuthorized':False}


def bind_paired_step(semantic,step_key,receipts):
    step=describe_step(semantic,step_key);require(step_key=='protocol:step-27' and tuple(m['id'] for m in step['members'])==ordinary.PAIR_IDS)
    return {'stepKey':step_key,'originalStepSHA256':step['originalStepSHA256'],'occurrenceIds':ordinary.PAIR_IDS,'sourceBinding':ordinary.bind_pair(semantic,ordinary.PAIR,receipts),'normalGateAuthorized':False}


def recheck_step_member(semantic,bound):
    step=describe_step(semantic,bound['stepKey']);require(bound['originalStepSHA256']==step['originalStepSHA256'] and bound['normalGateAuthorized'] is False);source=bound['sourceBinding']
    if 'occurrenceIds' in bound:require(bound['stepKey']=='protocol:step-27' and bound['occurrenceIds']==ordinary.PAIR_IDS and source['group']['id']==ordinary.PAIR)
    else:
        members={m['id']:m for m in step['members']};ident=bound['occurrenceId'];require(ident in members and not members[ident]['sourceBindingHolds'] and source['occurrence']['id']==ident)
    return ordinary.recheck(semantic,source)


def main():
    p=argparse.ArgumentParser(description=__doc__);m=p.add_mutually_exclusive_group(required=True);m.add_argument('--verify-source',action='store_true');m.add_argument('--require-runtime',action='store_true');args=p.parse_args()
    try:
        workflow_plan(contract.load())
        if args.verify_source:
            print('WORKFLOW CONTEXT SOURCE ONLY: 6 jobs, 42 named ordinary steps / 210 exact descriptors, no Native artifact delivery, no runtime credit.');return 0
        print('HOLD: qualified existing workflow/process/context/terminal collector not activated.',file=sys.stderr);return 1
    except (ValueError,TypeError,KeyError,OSError,ImportError):
        print('HOLD: exact named ordinary workflow source/contexts not verified.',file=sys.stderr);return 1

if __name__=='__main__':raise SystemExit(main())
