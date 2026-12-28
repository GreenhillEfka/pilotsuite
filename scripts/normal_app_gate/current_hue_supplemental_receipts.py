#!/usr/bin/env python3
"""Future isolated Hue proof shapes only; no runner, authority or gate result."""
import json,re
import current_family_receipts as shared

# This companion preview deliberately imports the independently cleared V2
# comparator primitives. The V3 guard on old current rows is a separate
# foreign-family rejection and is not called by this supplemental checker.
CONTRACT_SHA='47b03b27a3f4358a619a31bcc94f7f7edd7a8f3bc7f45c82f8320463c2639167'
SCHEMA='pilotsuite-future-hue-supplemental-receipt-contract/1'
STATUS='SOURCE_SUPPLEMENT_ONLY_RUNTIME_AND_NORMAL_GATE_HOLD'
MODES=('--scene-hue-activate','--scene-hue-aftercheck','--scene-hue-aftercheck-stale',
       '--scene-hue-aftercheck-malformed','--scene-hue-aftercheck-revoked','--hue-original-device')
WIDTHS=(320,1280)
MINI_PREFIX='STOCK_CURRENT_SINGLETON_MINI '
MINI_SPEC={'kind':'singleton-mini','prefix':MINI_PREFIX,'anchor':'binary_sensor.direct_fixture_presence'}
HUE_PREFIXES={'--scene-hue-activate':'STOCK_HUE_SCENE_ACTIVATION_PROOF ',
              '--scene-hue-aftercheck':'STOCK_HUE_SCENE_AFTERCHECK_PROOF ',
              '--scene-hue-aftercheck-stale':'STOCK_HUE_SCENE_AFTERCHECK_PROOF ',
              '--scene-hue-aftercheck-malformed':'STOCK_HUE_SCENE_AFTERCHECK_PROOF ',
              '--scene-hue-aftercheck-revoked':'STOCK_HUE_SCENE_AFTERCHECK_PROOF ',
              '--hue-original-device':'STOCK_HUE_ORIGINAL_DEVICE_PROOF '}
HUE_DEVICE_TERMINAL_PREFIX='PASS isolated stock HA entity Original '
KNOWN_TERMINALS=shared.DIRECT_TERMINAL_PREFIXES+(HUE_DEVICE_TERMINAL_PREFIX,)
KNOWN_PROOFS=shared.DIRECT_PROOF_PREFIXES|set(HUE_PREFIXES.values())
GENERATION='da4567feee9b6c927e09d489219543760ad961b0518b3ab981e675d49aca2613'
ENTRY_KEYS={'id','status','width','mode','argv','primary','secondary','mini','proofOrder','hueSpecificBodyStages'}
HUE_BODY_STAGES={
 '--scene-hue-activate':['scene-hue-config','scene-hue-start','scene-hue-return-rules'],
 '--scene-hue-aftercheck':['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-return-rules'],
 '--scene-hue-aftercheck-stale':['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-aftercheck-stale-return'],
 '--scene-hue-aftercheck-malformed':['scene-hue-config','scene-hue-start','scene-hue-aftercheck','scene-hue-return-rules'],
 '--scene-hue-aftercheck-revoked':['scene-hue-config','scene-hue-start','scene-hue-aftercheck'],
 '--hue-original-device':['stock-main-hue-device-original','stock-main-hue-device-page','stock-main-hue-device-return']}
FAILS=(ValueError,TypeError,KeyError,AttributeError,UnicodeError,RecursionError,OverflowError)

def identity(width,mode):
    return 'supplemental-hue-'+str(width)+'-'+mode[2:]

def argv(width,mode):
    return ['env','PILOTSUITE_QA_FAILURE_RECEIPT=1','PILOTSUITE_QA_WEB_GENERATION='+GENERATION,
            'PROBE_WIDTH='+str(width),'node','scripts/test_app_direct_stock_cockpit_browser.cjs',
            '--main-app',mode,'--current-mini-stock']

def load_contract(raw):
    r=shared.require
    r(type(raw) is bytes and 0<len(raw)<=1024*1024 and shared.sha(raw)==CONTRACT_SHA)
    p=json.loads(raw,object_pairs_hook=shared.strict_object)
    r(type(p) is dict and p['schema']==SCHEMA and p['status']==STATUS and p['runtimeVerified'] is False
      and p['normalGateAuthorized'] is False and p['releaseAuthorized'] is False)
    r(p['legacyIdentityCount']==215 and p['legacyIdentityCanonicalSHA256']=='ceab1a1b99c6313085920db435718aa595ef79322c743400ac88b093b825b9eb'
      and p['existingNormalCurrentExecutions']==61 and p['existingNormalCurrentCaseIds']==62 and p['supplementalExecutionCount']==12)
    r(p['app']['tree']=='45e17324435bc697cc81e6d904a75adf76970b8e' and p['app']['generation']==GENERATION and p['app']['assetCount']==137)
    r(p['prospectiveSourceTree']==p['materializedFixtureTree']=='eadf720faf351b6594a42de4e2d2b5627d12aa05'
      and p['materializedFixtureCommit']=='c025bb4ca3d4a4b9ca90ebf077c1360739a0dcd1'
      and p['materializedPinMapSHA256']=='39652da5617dd00791ec4b7b74629e8fb82b1e478d827d2366544f9e8afd189a')
    r(shared.exact_typed(p['knownTerminalPrefixes'],list(KNOWN_TERMINALS)))
    r(type(p['knownProofPrefixes']) is list and len(p['knownProofPrefixes'])==len(KNOWN_PROOFS)==18 and set(p['knownProofPrefixes'])==KNOWN_PROOFS)
    want={identity(width,mode) for width in WIDTHS for mode in MODES}
    entries=p['entries'];r(type(entries) is list and len(entries)==12)
    by={}
    for e in entries:
        r(type(e) is dict and set(e)==ENTRY_KEYS and e['status']=='SUPPLEMENTAL_RUNTIME_HOLD')
        width=e['width'];mode=e['mode'];r(type(width) is int and width in WIDTHS and type(mode) is str and mode in MODES)
        key=identity(width,mode);r(type(e['id']) is str and e['id']==key and key not in by and key in want)
        r(shared.exact_typed(e['argv'],argv(width,mode)))
        device=mode=='--hue-original-device'
        mini={'prefix':MINI_PREFIX,'phases':['mini','device-return-mini'] if device else ['mini'],'cells':26 if device else 13}
        r(shared.exact_typed(e['mini'],mini))
        s=e['secondary'];r(type(s) is dict and set(s)=={'prefix','value'} and s['prefix']==HUE_PREFIXES[mode])
        r(type(s['value']) is dict and type(s['value'].get('width')) is int and s['value']['width']==width)
        r(type(e['primary']) is str and e['primary'].startswith(HUE_DEVICE_TERMINAL_PREFIX if device else 'PASS stock Main App '+str(width)+', '))
        r(shared.exact_typed(e['proofOrder'],[MINI_PREFIX,HUE_PREFIXES[mode],e['primary']]))
        r(shared.exact_typed(e['hueSpecificBodyStages'],HUE_BODY_STAGES[mode]))
        by[key]=e
    r(set(by)==want)
    return p,by

def mini_proof(line,spec):
    r=shared.require
    x=json.loads(line[len(MINI_PREFIX):],object_pairs_hook=shared.strict_object)
    r(type(x) is dict and set(x)=={'anchor','root','mask','selectedDraw','miniCanvas','phases'})
    # The producer prints the original Mini and, exclusively for Device
    # Original, the actual new document's full local Mini phase. Each phase
    # is the exact existing immutable mini roster, not the geometry-only
    # observation return. Its fresh frame/focus readiness is asserted in
    # the independent Device proof and source audit; no return Canvas number
    # is emitted. Never invent or compare such a cross-document number.
    phases=x['phases'];wanted=spec['phases']
    r(type(phases) is list and len(phases)==spec['cells']==13*len(wanted))
    by={p:[] for p in wanted};sequence=[]
    for cell in phases:
        r(type(cell) is list and len(cell)==2 and type(cell[0]) is str)
        phase,sep,p=cell[0].partition('|')
        r(sep=='|' and phase in by)
        if not sequence or sequence[-1]!=phase:sequence.append(phase)
        by[phase].append(['mini|'+p,cell[1]])
    r(sequence==wanted)
    for phase in wanted:
        projected={**x,'phases':by[phase]}
        # Reuse the exact already-reviewed V2 Mini verifier for each
        # physical phase. It checks all 13 unique paths, per-kind integer
        # bounds, root/mask/draw/canvas, and rejects duplicate/extra fields.
        # This is an inert comparison only, not a second query or test run.
        shared.secondary([MINI_PREFIX+json.dumps(projected,ensure_ascii=True)],MINI_SPEC)

def exact_proofs(e,lines):
    r=shared.require
    # The exact fixture producer also emits this body-error marker before
    # throwing. It contradicts a success-shaped receipt even if the caller
    # supplies exit zero and a recomputed raw digest.
    r(not any(line.startswith(('DIRECT_FIXTURE_FAILURE ','Direct stock fixture failed at ')) or shared.NEGATIVE_PREFIX.match(line) for line in lines))
    known=KNOWN_TERMINALS+tuple(KNOWN_PROOFS)
    recognized=[line for line in lines if line.startswith(known)]
    r(len(recognized)==3)
    mini_line,hue_line,terminal=recognized
    r(mini_line.startswith(MINI_PREFIX) and hue_line.startswith(e['secondary']['prefix']) and terminal==e['primary'])
    mini_proof(mini_line,e['mini'])
    v=json.loads(hue_line[len(e['secondary']['prefix']):],object_pairs_hook=shared.strict_object)
    r(shared.exact_typed(v,e['secondary']['value']))

def result(reason,e=None,digest=None):
    # This cannot emit a trusted runtime receipt or component seal. The
    # supplied process dictionary and raw hash are shape witnesses only;
    # later trusted collector and qualified source/actual-runtime custody
    # remain separately HOLD. Never attach raw lines, root/entity IDs,
    # actor values, canvas IDs or unknown caller-supplied strings.
    return {'status':reason,'supplementalExecutionId':e['id'] if e else None,
            'rawLogSha256':digest,'sourceContractSha256':CONTRACT_SHA,
            'runtimeVerified':False,'normalGateAuthorized':False,'releaseAuthorized':False}

def check_shape(contract_raw,case_id,raw,process):
    try:_,by=load_contract(contract_raw)
    except FAILS:return result('SOURCE_CONTRACT_HOLD')
    e=by.get(case_id) if type(case_id) is str else None
    if e is None:return result('UNKNOWN_SUPPLEMENTAL_EXECUTION_HOLD')
    if type(raw) is not bytes or not 0<len(raw)<=shared.MAX_RAW:return result('RAW_LIMIT_HOLD',e)
    digest=shared.sha(raw)
    if (type(process) is not dict or set(process)!=shared.PROCESS_KEYS or type(process.get('rawLogSha256')) is not str
            or not shared.HEX64.fullmatch(process['rawLogSha256']) or process['rawLogSha256']!=digest):return result('RAW_CUSTODY_HOLD',e,digest)
    if (type(process['exitCode']) is not int or process['exitCode']!=0 or process['signal'] is not None
            or process['timedOut'] is not False or process['cleanupConfirmed'] is not True
            or type(process['skipCount']) is not int or process['skipCount']!=0):return result('PROCESS_HOLD',e,digest)
    try:lines=shared.physical_receipt_lines(raw)
    except FAILS:return result('RAW_ENCODING_HOLD',e,digest)
    try:exact_proofs(e,lines)
    except FAILS:return result('HUE_SUPPLEMENTAL_SHAPE_HOLD',e,digest)
    return result('HUE_SUPPLEMENTAL_SOURCE_SHAPE_MATCH_NOT_RUNTIME',e,digest)
