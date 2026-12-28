#!/usr/bin/env python3
"""Source-only current direct fixture receipt shapes; never a runtime gate.
Exact selected comparator functions are copied from immutable V14 D source
0507822a311d8794f4d350e9fc031ff919938a7b / receipts.py SHA256
7d0fdb92f34e9c1126e787c2bc755b6a1ba263f80d4ea4f1f3898a16c058c00a.
The new code only closes the current paired-auth/label/source manifest boundary.
No subprocess, HA, browser, file mutation, raw output, or component-seal producer.
"""
import hashlib,json,re
from pathlib import Path

CONTRACT_SHA='6f056d3a8bd14109b1d2c0cb037ae76258bf6d030e9fc34ec4528dce1447de88'
MAX_RAW=2*1024*1024
MAX_MANIFEST=200*1024
HEX64=re.compile('[a-f0-9]{64}')

def require(value):
    if not value: raise ValueError('receipt integrity')

def exact_typed(value,expected):
    # JSON bools and floats must never impersonate integer counters.
    if type(value) is not type(expected):return False
    if type(expected) is dict:
        return set(value)==set(expected) and all(exact_typed(value[k],v) for k,v in expected.items())
    if type(expected) is list:
        return len(value)==len(expected) and all(exact_typed(a,b) for a,b in zip(value,expected))
    return value==expected

def strict_object(pairs):
    result={}
    for key,value in pairs:
        require(key not in result)
        result[key]=value
    return result

def bounded_integer(value,low,high,nullable=False):
    require((nullable and value is None) or (type(value) is int and low<=value<=high))
    return value

def secondary(lines,spec):
    prefix=spec['prefix']; rows=[json.loads(line[len(prefix):],object_pairs_hook=strict_object) for line in lines if line.startswith(prefix)]
    kind=spec['kind']; require(all(type(row) is dict for row in rows))
    if kind=='auth':
        require(len(rows)==2 and [r.get('width') for r in rows]==spec['widths'])
        for row in rows:
            require(set(row)=={'width','ownerless','oneExistingOwner','positiveOverview','module503','returnSameDocument','additionalRead','popup','mutation'})
            require(row['oneExistingOwner'] is True and row['positiveOverview']==2 and row['module503']==1 and row['returnSameDocument'] is True and all(row[x] is False for x in ('additionalRead','popup','mutation')))
            expected=[{'kind':k,'document':1,'fixtureParent':int(k=='bare-frame'),'deliberateRetry':1,'pages':1,'sockets':0,'inventoryModuleRequests':0,'deniedUI':True,'forbiddenRequests':0} for k in ('bare-frame','top-level-invalid-callback')]
            require(row['ownerless']==expected)
    elif kind=='brain':
        require(len(rows)==1);r=rows[0];variant=spec['variant']
        require(variant in ('partial','complete') and prefix=='M3_BRAIN_PROOF ')
        require(r.get('variant')==variant and r.get('declaredRoots')==(14 if variant=='partial' else 13) and r.get('graph') is False)
        assets=r.get('assets'); require(type(assets) is dict and set(assets)=={'staticModules','assetRequests','pending','slotModuleRequests','initialBMetadataRequests'} and all(type(n) is int and n>=0 for n in assets.values()))
        require(assets['pending']==0 and assets['staticModules']>0 and assets['assetRequests']>=assets['staticModules'])
        if variant=='partial':
            require(set(spec)=={'kind','prefix','variant'})
            require(exact_typed(r,{'variant':'partial','declaredRoots':14,'admittedRoots':13,'geometry':0,'original':0,'graph':False,'assets':{'staticModules':5,'assetRequests':5,'pending':0,'slotModuleRequests':0,'initialBMetadataRequests':0}}))
        else:
            # runM3 emits the exact full geometry, actual width-specific wheel
            # and bounded visible marker-reveal receipt, not a subset.
            require(set(spec)=={'kind','prefix','variant','width'} and type(spec['width']) is int and spec['width'] in (320,1280))
            require(set(r)=={'variant','declaredRoots','admittedRoots','overviewRanges','selectedRanges','initialOverview','poseControls','wheel','original','graph','markerReveal','focusEpoch','assets'})
            expected={'variant':'complete','declaredRoots':13,'admittedRoots':13,'overviewRanges':13,'selectedRanges':[1,1],
                      'initialOverview':True,'poseControls':True,'wheel':spec['width']==1280,'original':1,'graph':False,
                      'focusEpoch':'semantic-final-draw-current'}
            require(all(exact_typed(r[k],v) for k,v in expected.items()))
            require(assets['staticModules']==9 and assets['slotModuleRequests'] in (1,2) and 0<=assets['initialBMetadataRequests']<=3 and assets['assetRequests']<=9007199254740991)
            reveal=r['markerReveal'];require(type(reveal) is dict and set(reveal)=={'slot','initialVisible','steps','visible'})
            bounded_integer(reveal['slot'],0,12);bounded_integer(reveal['steps'],0,6)
            require(reveal['visible'] is True and type(reveal['initialVisible']) is bool and reveal['initialVisible']==(reveal['steps']==0))
    elif kind=='styx':
        require(rows==[{'width':spec['width'],'oneExistingOwner':True,'menuEntries':2,'localAnswers':2,'freePromptDenied':True,'retiredValueCleared':True,'additionalRead':False,'popup':False,'mutation':False,'provider':False,'chatOpened':False}])
    elif kind=='styx-humidity':
        require(set(spec)=={'kind','prefix','width'} and prefix=='DIRECT_STYX_MENU ' and type(spec['width']) is int and spec['width'] in (320,1280))
        expected={'width':spec['width'],'oneExistingOwner':True,'menuEntries':2,'localAnswers':3,'freePromptDenied':True,
                  'humidityPresetRequired':True,'humidityExact':True,'humidityDecoysExcluded':True,'humidityCleared':True,
                  'retiredValueCleared':True,'additionalRead':False,'popup':False,'mutation':False,'provider':False,'chatOpened':False}
        require(len(rows)==1 and exact_typed(rows[0],expected))
    elif kind=='crosslink':
        expected={'width':spec['width'],'trustedClicks':4,'historyPushes':4,'backSteps':4,
                  'scenes':{'trustedClicks':2,'historyPushes':2,'backSteps':2},
                  'automations':{'trustedClicks':2,'historyPushes':2,'backSteps':2},
                  'sameZone':True,'sameOwner':True,'capture':False,'configuredBranchWaitProven':False}
        require(len(rows)==1 and rows[0]==expected)
        r=rows[0]
        require(all(type(r[k]) is int for k in ('width','trustedClicks','historyPushes','backSteps')) and
                all(type(r[k]) is dict and all(type(n) is int for n in r[k].values()) for k in ('scenes','automations')) and
                all(type(r[k]) is bool for k in ('sameZone','sameOwner','capture','configuredBranchWaitProven')))
    elif kind=='b-condition':
        width=spec['width'];require(type(width) is int and width in (320,1280) and prefix=='B_CONDITION_ORIGINAL_PROOF ')
        expected={'width':width,'configuredTriggerConditionAction':True,'traceCount':0,'currentActivityInferred':False,
                  'metadataReads':2,'originalRegistryReads':1,'nativeOriginal':True,'returnedFocus':True,'sameZone':True,
                  'sameOwner':True,'back':True,'noReplay':True}
        require(len(rows)==1 and rows[0]==expected and all(type(rows[0][k]) is type(v) for k,v in expected.items()))
    elif kind=='role-revocation':
        width=spec['width'];require(type(width) is int and width in (320,1280) and prefix=='STOCK_DIRECT_ROLE_REVOCATION_PROOF ')
        expected={'width':width,'oneExistingActor':True,'nonOwner':True,'roleDemotions':1,'realCoreRefusal':True,
                  'oldOwnedOffs':4,'oldOwnedOffAcks':4,'neutral':True,'dialogCount':0,'staleClickDenied':True,
                  'deviceCommands':0,'registryWrites':0,'secondLogin':False}
        require(len(rows)==1 and rows[0]==expected and all(type(rows[0][key]) is type(value) for key,value in expected.items()))
    elif kind=='afterrun-short-recorder':
        width=spec['width'];require(type(width) is int and width in (320,1280) and prefix=='STOCK_DIRECT_AFTERRUN_PROOF ')
        expected={'width':width,'oneExistingOwner':True,'configurationRead':1,'traceListRead':1,
                  'anchorRecorderRead':1,'observedShortIntervals':1,'baselineMinutes':10,'comparisonMinutes':20,
                  'baselineCovered':1,'comparisonCovered':1,'thresholdDiscrimination':False,'fullCoverage':False,
                  'loadedRuleProven':False,'effectClaimed':False,'selectionCleared':True}
        require(len(rows)==1 and rows[0]==expected and all(type(rows[0][key]) is type(value) for key,value in expected.items()))
    elif kind=='house':
        require(set(spec)=={'kind','prefix','mode','width'} and type(spec['width']) is int and spec['width'] in (320,1280))
        width=spec['width'];mode=spec['mode']
        if mode=='shared-switches':
            require(prefix=='M6_HOUSE_SHARED_PROOF ')
            expected={'width':width,'mode':mode,'visibleRoots':2,'controls':{'on':1,'off':2,'unknown':1,'shared':1,'unmapped':4},
                      'omitted':1,'registeredGroupingProven':False,'wholeHouseComplete':False,'oneExistingOwner':True,
                      'reviewNavigationOffered':2,'reviewNavigationClicked':False}
        elif mode=='complete':
            require(prefix=='M6_HOUSE_OVERVIEW_PROOF ')
            expected={'width':width,'mode':mode,'declaredRoots':13,'visibleRoots':13,'rootRosterComplete':True,
                      'presence':{'on':5,'off':7,'unknown':1},'controls':{'on':0,'off':1,'unknown':0,'unmapped':1},
                      'sharedOrRegisteredGroupingProven':False,'omitted':0,'wholeHouseComplete':False,'oneExistingOwner':True,
                      'reviewNavigationOffered':0,'reviewNavigationClicked':False}
        elif mode=='partial':
            require(prefix=='M6_HOUSE_OVERVIEW_PROOF ')
            expected={'width':width,'mode':mode,'declaredRoots':14,'visibleRoots':13,'rootRosterComplete':False,
                      'presence':{'on':5,'off':7,'unknown':1},'controls':{'on':0,'off':1,'unknown':0,'unmapped':1},
                      'sharedOrRegisteredGroupingProven':False,'omitted':None,'wholeHouseComplete':False,'oneExistingOwner':True,
                      'reviewNavigationOffered':0,'reviewNavigationClicked':False}
        else:raise ValueError('unsupported House receipt mode')
        require(len(rows)==1 and exact_typed(rows[0],expected))
    elif kind=='house-mixed-order':
        require(set(spec)=={'kind','prefix','mode','width'} and prefix=='STOCK_DIRECT_ZONE_ORDER_PROOF ' and type(spec['width']) is int and spec['width'] in (320,1280))
        mode=spec['mode'];require(mode in ('complete','partial'));complete=mode=='complete'
        expected={'width':spec['width'],'mode':mode,'oneExistingOwner':True,'sevenMembers':7,'completeRoster':complete,
                  'actualPassiveRegistryPair':True,'groupedPassive2':complete,'exactOrder':True,'distinctCardParents':True,
                  'cameraMounted':False,'additionalRead':False,'additionalService':False,'stableSameDOM':True}
        require(len(rows)==1 and exact_typed(rows[0],expected))
    elif kind=='observation-background':
        require(set(spec)=={'kind','prefix'} and prefix=='STOCK_ZONE_OBSERVATION_BACKGROUND ')
        require(len(rows)==1 and set(rows[0])=={'reads'});bounded_integer(rows[0]['reads'],0,9007199254740991)
    elif kind=='observation':
        require(set(spec)=={'kind','prefix','mode'} and prefix=='STOCK_ZONE_OBSERVATION ')
        mode=spec['mode'];require(mode in ('--zone-observation','--zone-observation-no-profile','--zone-observation-stale'))
        expected={'mode':mode,'history':int(mode!='--zone-observation-no-profile'),
                  'local_inspects':2 if mode=='--zone-observation' else 1,'local_unchanged':True,
                  'stale_denied':mode=='--zone-observation-stale'}
        require(len(rows)==1 and exact_typed(rows[0],expected))
    elif kind in ('singleton-mini','m5-stock-mini','observation-mini'):
        # Actual existing source receipt, never independently a pass or a
        # mode/width witness. Its raw anchor, registry and canvas are private.
        require(prefix=='STOCK_CURRENT_SINGLETON_MINI ' and spec['anchor']=='binary_sensor.direct_fixture_presence')
        require(len(rows)==1);r=rows[0]
        keys={'anchor','root','mask','selectedDraw','miniCanvas','phases'}
        observation_return=False
        if kind=='observation-mini':
            require(set(spec)=={'kind','prefix','anchor','mode'})
            mode=spec['mode'];require(mode in ('--zone-observation','--zone-observation-no-profile','--zone-observation-stale'))
            keys|={'observationMode','observationReturnMiniCanvasId'}
            require(r.get('observationMode')==mode)
            observation_return=mode!='--zone-observation-no-profile'
        require(set(r)==keys and r['anchor']==spec['anchor'])
        require(type(r['root']) is str and re.fullmatch(r'[a-f0-9]{32}',r['root']))
        require(type(r['mask']) is int and r['mask']==8191 and type(r['selectedDraw']) is list and all(type(n) is int for n in r['selectedDraw']) and r['selectedDraw']==[4,5123,204930,0])
        require(type(r['miniCanvas']) is int and 1<=r['miniCanvas']<=9007199254740991)
        if kind=='observation-mini':
            other=r['observationReturnMiniCanvasId']
            require(type(other) is int and 1<=other<=9007199254740991 and other!=r['miniCanvas'] if observation_return else other is None)
        modules=('stock-brain.js','app-panel/brain-scene-v5.js','stock-brain-motion.js','stock-scene-preview.js','app-panel/brain-v7.js','app-panel/brain-anatomy-preferences-v1.js','app-panel/brain-anatomy-slots-v1.js','app-panel/brain-anatomy-renderer-v1.js','app-panel/brain-anatomy-paint-v1.js')
        geometry=('app-panel/brain-volume-r48-v1-overview.vertices.bin','app-panel/brain-volume-r48-v1-overview.indices.bin','app-panel/brain-volume-r48-v1-overview.ranges.json')
        metadata='app-panel/brain-anatomy-segments-v1.json'
        roster={'mini|assets/'+name for name in (*modules,*geometry,metadata)}
        double={'mini|assets/app-panel/brain-anatomy-slots-v1.js','mini|assets/'+metadata}
        expected_count=13
        if kind=='m5-stock-mini':
            # Exact current M5 fixture audits a separate Full overview and
            # selected Full zone as well as Mini. Only geometry and metadata
            # may occur in those Full phases, with at most two overview meta.
            roster|={phase+'|assets/'+name for phase in ('full-overview','full-zone') for name in (*geometry,metadata)}
            double.add('full-overview|assets/'+metadata)
            expected_count=21
        if observation_return:
            # Positive/stale return has an actual fresh Mini. Only exact
            # geometry/metadata may be re-requested, never Mini modules.
            roster|={'observation-return-mini|assets/'+name for name in (*geometry,metadata)}
            double.add('observation-return-mini|assets/'+metadata)
            expected_count=17
        require(type(r['phases']) is list and len(r['phases'])==len(roster)==expected_count)
        seen=set()
        for pair in r['phases']:
            require(type(pair) is list and len(pair)==2)
            key,count=pair;require(type(key) is str and key in roster and key not in seen and type(count) is int and (count in (1,2) if key in double else count==1));seen.add(key)
        require(seen==roster)
    else: raise ValueError('unsupported secondary proof in this tranche')

DIRECT_PROOF_PREFIXES=frozenset(('B_CONDITION_ORIGINAL_PROOF ','CROSSLINK_PROOF ','DIRECT_AUTH_CONTRACT ',
    'DIRECT_STYX_MENU ','M3_BRAIN_PROOF ','M3_MINI_PROOF ','M6_HOUSE_OVERVIEW_PROOF ','M6_HOUSE_SHARED_PROOF ',
    'STOCK_CURRENT_SINGLETON_MINI ','STOCK_LABEL_PROOF ','STOCK_ZONE_OBSERVATION ','STOCK_ZONE_OBSERVATION_BACKGROUND ','STOCK_DIRECT_ZONE_ORDER_PROOF ','STOCK_DIRECT_AFTERRUN_PROOF ','STOCK_DIRECT_ROLE_REVOCATION_PROOF '))

def primary(e,lines):
    require(all(lines.count(marker)==1 for marker in e['terminalMarkerSubstrings']))
    if e.get('strictSingleStockTerminal') is True:
        require(len(e['terminalMarkerSubstrings'])==1 and [line for line in lines if line.startswith('PASS stock Main App ')]==e['terminalMarkerSubstrings'])
        require(not any(line.startswith('DIRECT_FIXTURE_FAILURE ') for line in lines))
    if e.get('strictSingleDirectTerminal') is True:
        require(len(e['terminalMarkerSubstrings'])==1 and [line for line in lines if line.startswith(('PASS stock Main App ','PASS M5 ','PASS isolated direct stock Main App '))]==e['terminalMarkerSubstrings'])
        require(not any(line.startswith('DIRECT_FIXTURE_FAILURE ') for line in lines))


# Closed current proof types only. Old auth/Styx diagnostic alternatives in
# the byte-preserved secondary comparator above are deliberately unavailable.
CURRENT_KINDS=frozenset(('auth-current-handoff','brain','styx-humidity','crosslink','b-condition',
                         'role-revocation','afterrun-short-recorder','house','house-mixed-order',
                         'observation-background','observation','singleton-mini','m5-stock-mini',
                         'observation-mini','stock-zone-label'))
DIRECT_TERMINAL_PREFIXES=('PASS stock Main App ','PASS M5 ','PASS isolated direct stock Main App ',
                          'PASS direct stock App ','Current Ingress no second login:')
# The independently source-reviewed future Hue family is NOT among the
# 61 current executions. Recognize its three proof producers and distinct
# Device Original primary solely to reject them as foreign, including in
# the paired handoff. No new positive spec or component seal.
FUTURE_HUE_FOREIGN_PREFIXES=('PASS isolated stock HA entity Original ',
    'STOCK_HUE_SCENE_ACTIVATION_PROOF ','STOCK_HUE_SCENE_AFTERCHECK_PROOF ',
    'STOCK_HUE_ORIGINAL_DEVICE_PROOF ')
HANDOFF_ID='current-handoff-320-1280'
NEGATIVE_PREFIX=re.compile(r'^(?:http|https) \S+ (?:owner-shaped host|generic iframe):')
# Actual pinned stock cockpit producer chronology, not the order of the
# typed secondary-spec inventory. The paired auth wrapper has its own sequence.
SOURCE_SECONDARY_ORDER=('STOCK_CURRENT_SINGLETON_MINI ','STOCK_LABEL_PROOF ',
    'STOCK_ZONE_OBSERVATION_BACKGROUND ','STOCK_ZONE_OBSERVATION ',
    'DIRECT_STYX_MENU ','DIRECT_AUTH_CONTRACT ','M6_HOUSE_OVERVIEW_PROOF ',
    'STOCK_DIRECT_ZONE_ORDER_PROOF ','M6_HOUSE_SHARED_PROOF ','M3_MINI_PROOF ','M3_BRAIN_PROOF ',
    'CROSSLINK_PROOF ','B_CONDITION_ORIGINAL_PROOF ','STOCK_DIRECT_AFTERRUN_PROOF ',
    'STOCK_DIRECT_ROLE_REVOCATION_PROOF ')
PROCESS_KEYS={'rawLogSha256','exitCode','signal','timedOut','cleanupConfirmed','skipCount'}
ENTRY_KEYS={'id','argv','currentCaseIds','timeoutSeconds','primaryKind','terminalMarkerSubstrings','secondaryProof','status'}

def sha(raw):return hashlib.sha256(raw).hexdigest()

def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode()

def load_preview_contract(raw):
    # Checked on each pure call: no mutable caller-owned spec/manifest object.
    require(type(raw) is bytes and 0<len(raw)<=MAX_MANIFEST and sha(raw)==CONTRACT_SHA)
    p=json.loads(raw,object_pairs_hook=strict_object)
    require(p['schema']=='pilotsuite-current-family-receipt-source-contract/1')
    require(p['status']=='SOURCE_ONLY_RECEIPT_SHAPES_NOT_GATE' and p['normalGateAuthorized'] is False and p['releaseAuthorized'] is False)
    require(p['legacyIdentityCount']==215 and p['legacyIdentityCanonicalSHA256']=='ceab1a1b99c6313085920db435718aa595ef79322c743400ac88b093b825b9eb')
    entries=p['entries']
    require(type(entries) is list and len(entries)==p['currentExecutions']==61 and p['currentCaseIds']==62)
    by={}
    cases=set()
    for e in entries:
        require(type(e) is dict and type(e['id']) is str and e['id'] not in by)
        pair=e['id']==HANDOFF_ID
        require(set(e)==(ENTRY_KEYS|{'negativeMarkerSubstrings'} if pair else ENTRY_KEYS))
        require(e['primaryKind']==('ordered-stock-handoff' if pair else 'single-direct'))
        require(type(e['status']) is str and ('HOLD' in e['status']))
        require(type(e['argv']) is list and all(type(v) is str for v in e['argv']))
        require(type(e['timeoutSeconds']) is int and e['timeoutSeconds']==(240 if pair else 120))
        require(type(e['currentCaseIds']) is list and len(e['currentCaseIds'])==(2 if pair else 1))
        require(all(type(v) is str and v not in cases for v in e['currentCaseIds']))
        cases.update(e['currentCaseIds'])
        require(type(e['terminalMarkerSubstrings']) is list and len(e['terminalMarkerSubstrings'])==(3 if pair else 1))
        require(all(type(v) is str and v for v in e['terminalMarkerSubstrings']))
        if pair:
            require(maybe_exact_handoff(e))
        else:
            require(e['terminalMarkerSubstrings'][0].startswith(DIRECT_TERMINAL_PREFIXES[:3]))
        specs=e['secondaryProof'];require(type(specs) is list and all(type(s) is dict and s.get('kind') in CURRENT_KINDS and s.get('prefix') in DIRECT_PROOF_PREFIXES for s in specs))
        require(len({s['prefix'] for s in specs})==len(specs))
        require(pair==(any(s['kind']=='auth-current-handoff' for s in specs)))
        by[e['id']]=e
    require(len(cases)==62 and HANDOFF_ID in by)
    require(len(p['supplementalHolds'])==4 and all('HOLD' in x['status'] for x in p['supplementalHolds']))
    return p,by

def maybe_exact_handoff(e):
    return (e['currentCaseIds']==['320:--direct-auth-contract','1280:--direct-auth-contract']
            and type(e['negativeMarkerSubstrings']) is list and len(e['negativeMarkerSubstrings'])==8
            and len(set(e['negativeMarkerSubstrings']))==8
            and all(type(s) is str and NEGATIVE_PREFIX.match(s) for s in e['negativeMarkerSubstrings'])
            and e['secondaryProof']==[{'kind':'auth-current-handoff','prefix':'DIRECT_AUTH_CONTRACT ','widths':[320,1280]}])

def expected_auth(width):
    ownerless=[{'kind':k,'document':1,'fixtureParent':int(k=='bare-frame'),'deliberateRetry':1,
                'pages':1,'sockets':0,'inventoryModuleRequests':0,'deniedUI':True,'forbiddenRequests':0}
               for k in ('bare-frame','top-level-invalid-callback')]
    return {'width':width,'ownerless':ownerless,'oneExistingOwner':True,'positiveOverview':2,'module503':1,
            'returnSameDocument':True,'additionalRead':False,'popup':False,'mutation':False}

def check_secondary(lines,spec):
    kind=spec['kind'];require(kind in CURRENT_KINDS)
    if kind=='auth-current-handoff':
        require(set(spec)=={'kind','prefix','widths'} and spec['prefix']=='DIRECT_AUTH_CONTRACT ' and exact_typed(spec['widths'],[320,1280]))
        rows=[json.loads(line[len(spec['prefix']):],object_pairs_hook=strict_object) for line in lines if line.startswith(spec['prefix'])]
        require(exact_typed(rows,[expected_auth(320),expected_auth(1280)]))
    elif kind=='stock-zone-label':
        require(set(spec)=={'kind','prefix','mode'} and spec['prefix']=='STOCK_LABEL_PROOF ' and spec['mode'] in ('--zone-label-original','--zone-label-save'))
        rows=[json.loads(line[len(spec['prefix']):],object_pairs_hook=strict_object) for line in lines if line.startswith(spec['prefix'])]
        save=spec['mode']=='--zone-label-save';n=int(save)
        require(len(rows)==1 and type(rows[0]) is dict)
        expected={'mode':spec['mode'],'entry':1,'contextList':1,'contextWatch':1,'contextOff':rows[0].get('contextOff'),
                  'save':n,'saveAck':n,'parentEvent':n,'appEvent':n,'displayRefresh':n,'oldWatchOffs':4*n,'selectedReturn':save,'proofs':2+n}
        require(type(expected['contextOff']) is int and expected['contextOff'] in (0,1) and exact_typed(rows[0],expected))
    else:
        secondary(lines,spec)

def check_primary(e,lines):
    require(not any(line.startswith(FUTURE_HUE_FOREIGN_PREFIXES) for line in lines))
    require(not any(line.startswith('DIRECT_FIXTURE_FAILURE ') for line in lines))
    if e['primaryKind']=='single-direct':
        primary({**e,'strictSingleDirectTerminal':True},lines)
        require(not any(NEGATIVE_PREFIX.match(line) for line in lines))
        require([line for line in lines if line.startswith(DIRECT_TERMINAL_PREFIXES)]==e['terminalMarkerSubstrings'])
        # Compare *actual recognized line order*, including duplicate/foreign
        # secondary prefixes and the primary as the last recognized terminal.
        require(len(SOURCE_SECONDARY_ORDER)==len(set(SOURCE_SECONDARY_ORDER)) and set(SOURCE_SECONDARY_ORDER)==DIRECT_PROOF_PREFIXES)
        wanted={s['prefix'] for s in e['secondaryProof']}
        relevant=[]
        for line in lines:
            if line.startswith(DIRECT_TERMINAL_PREFIXES):
                relevant.append(line)
            else:
                hit=[prefix for prefix in SOURCE_SECONDARY_ORDER if line.startswith(prefix)]
                require(len(hit)<=1)
                relevant.extend(hit)
        require(relevant==[prefix for prefix in SOURCE_SECONDARY_ORDER if prefix in wanted]+e['terminalMarkerSubstrings'])
        return
    require(e['id']==HANDOFF_ID and maybe_exact_handoff(e))
    relevant=[]
    for line in lines:
        if NEGATIVE_PREFIX.match(line) or line.startswith(DIRECT_TERMINAL_PREFIXES):
            relevant.append(line)
        elif line.startswith('DIRECT_AUTH_CONTRACT '):
            proof=json.loads(line[len('DIRECT_AUTH_CONTRACT '):],object_pairs_hook=strict_object)
            require(type(proof) is dict and type(proof.get('width')) is int)
            relevant.append(('auth',proof['width']))
        elif any(line.startswith(prefix) for prefix in DIRECT_PROOF_PREFIXES):
            raise ValueError('receipt integrity')
    first,second,final=e['terminalMarkerSubstrings']
    require(relevant==e['negativeMarkerSubstrings']+[('auth',320),first,('auth',1280),second,final])

def check_secondaries(e,lines):
    wanted={x['prefix'] for x in e['secondaryProof']}
    seen={prefix for prefix in DIRECT_PROOF_PREFIXES if any(line.startswith(prefix) for line in lines)}
    require(wanted==seen)
    for spec in e['secondaryProof']:
        check_secondary(lines,spec)

def review_semantic_binding(contract_raw,semantic_raw):
    """Pure current semantic cross-check; never bless stale argv or source."""
    p,by=load_preview_contract(contract_raw)
    require(type(semantic_raw) is bytes and len(semantic_raw)<=4*1024*1024)
    q=json.loads(semantic_raw,object_pairs_hook=strict_object)
    require(q['status']=='SOURCE_PREVIEW_NOT_NORMAL_RELEASE_GATE' and q['requiredJobIds']==['test','container','browser','mobile-webkit','source','protocol'])
    require(sha(canonical(q['legacyIdentities']))==p['legacyIdentityCanonicalSHA256'])
    require(len(q['legacyIdentities'])==215 and len(q['remainingHolds'])==30 and len(q['currentModeAdditionsPending'])==3)
    require(q['appTree']==p['appTree'] and q['appGeneration']==p['appGeneration'])
    basis=q['currentFixtureBaseSource'];require(basis['privateReviewedCommit']==p['sourceFixtureBasis'] and basis['tree']==p['sourceFixtureTree'])
    public=p['sourcePublicFixtureEquivalent']
    require(basis['publicEquivalentCommit']==public['commit'] and basis['tree']==public['tree']
            and basis['status']=='EXACT_SOURCE_PREVIEW_RUNTIME_HOLD')
    rows=q['currentExecutions'];current={r['id']:r for r in rows}
    require(len(current)==len(rows)==len(by)==61 and set(current)==set(by))
    require(all(exact_typed(current[k]['currentCaseIds'],v['currentCaseIds']) and exact_typed(current[k]['timeoutSeconds'],v['timeoutSeconds']) for k,v in by.items()))
    args=[k for k,v in by.items() if not exact_typed(current[k]['argv'],v['argv'])]
    primary_mismatch=[k for k,v in by.items() if not exact_typed(current[k]['terminalMarkerSubstrings'],v['terminalMarkerSubstrings'])]
    secondary_mismatch=[k for k,v in by.items() if not exact_typed(current[k]['secondaryProof'],v['secondaryProof'])]
    negative_mismatch=[k for k,v in by.items() if (not exact_typed(current[k].get('negativeMarkerSubstrings'),v['negativeMarkerSubstrings']) if k==HANDOFF_ID else 'negativeMarkerSubstrings' in current[k])]
    # Canonical semantic rows still need the paired/single exact-current
    # discriminator, not a historically broad diagnostic flag.
    strict_mismatch=[k for k,v in by.items() if current[k].get('primaryKind')!=v['primaryKind']]
    pin_map=dict(q['sharedDirectFixturePins'])
    for r in rows:
        for path,digest in r['sourcePins'].items():
            require(path not in pin_map or pin_map[path]==digest)
            pin_map[path]=digest
    fixture_mismatch=[path for path,digest in p['sourceFixturePins'].items() if pin_map.get(path)!=digest]
    return {'status':'SOURCE_REBIND_REQUIRED_NOT_RUNTIME' if args or primary_mismatch or secondary_mismatch or strict_mismatch or negative_mismatch or fixture_mismatch else 'SOURCE_BINDING_SHAPE_MATCH_NOT_RUNTIME',
            'argvMismatchIds':args,'primaryMismatchIds':primary_mismatch,'secondaryMismatchIds':secondary_mismatch,
            'primaryDiscriminatorMismatchIds':strict_mismatch,'negativeMarkerMismatchIds':negative_mismatch,'fixturePinMismatchPaths':fixture_mismatch,
            'currentExecutions':61,'currentCaseIds':62,'legacyIdentityCount':215,
            'remainingHoldCount':30,'supplementalHoldCount':4,'normalGateAuthorized':False,'releaseAuthorized':False}

def result(reason,entry=None,digest=None):
    # Never attach raw child text, JSON values, context handles or an
    # authenticated component seal. Only the later qualified process collector
    # can bind an actual execution to the existing normal outer index.
    return {'status':reason,'executionId':entry['id'] if entry else None,
            'currentCaseIds':entry['currentCaseIds'] if entry else [],'rawLogSha256':digest,
            'sourceContractSha256':CONTRACT_SHA,'normalGateAuthorized':False,'releaseAuthorized':False,
            'runtimeVerified':False}

def physical_receipt_lines(raw):
    # Console terminals are complete physical LF (or consistently CRLF) lines.
    # Python splitlines also splits Unicode/control separators, which could
    # fabricate a new terminal from the middle of a physical line.
    require(raw.endswith(b'\n') and b'\x00' not in raw)
    text=raw.decode('utf-8',errors='strict')
    require(not any(ch in text for ch in '\v\f\x1c\x1d\x1e\x85\u2028\u2029'))
    if '\r' in text:
        require('\r' not in text.replace('\r\n','') and text.count('\r\n')==text.count('\n'))
        text=text.replace('\r\n','\n')
    lines=text.split('\n')[:-1]
    require(all(len(line)<=65536 for line in lines))
    return lines

def check_shape(contract_raw,case_id,raw,process):
    """A shape match is deliberately not actual runtime evidence."""
    try:_,by=load_preview_contract(contract_raw)
    except (ValueError,TypeError,KeyError,AttributeError,UnicodeError,RecursionError,OverflowError):
        return result('SOURCE_CONTRACT_HOLD')
    e=by.get(case_id) if type(case_id) is str else None
    if e is None:return result('UNKNOWN_EXECUTION_HOLD')
    if type(raw) is not bytes or not 0<len(raw)<=MAX_RAW:return result('RAW_LIMIT_HOLD',e)
    digest=sha(raw)
    if (type(process) is not dict or set(process)!=PROCESS_KEYS or type(process.get('rawLogSha256')) is not str
            or not HEX64.fullmatch(process['rawLogSha256']) or process['rawLogSha256']!=digest):return result('RAW_CUSTODY_HOLD',e,digest)
    if (type(process['exitCode']) is not int or process['exitCode']!=0 or process['signal'] is not None
            or process['timedOut'] is not False or process['cleanupConfirmed'] is not True
            or type(process['skipCount']) is not int or process['skipCount']!=0):
        return result('PROCESS_HOLD',e,digest)
    try:
        lines=physical_receipt_lines(raw)
    except (ValueError,TypeError,UnicodeError):return result('RAW_ENCODING_HOLD',e,digest)
    try:check_primary(e,lines)
    except (ValueError,TypeError,KeyError,AttributeError,UnicodeError,RecursionError,OverflowError):
        return result('TERMINAL_SHAPE_HOLD',e,digest)
    try:check_secondaries(e,lines)
    except (ValueError,TypeError,KeyError,AttributeError,UnicodeError,RecursionError,OverflowError):
        return result('SECONDARY_SHAPE_HOLD',e,digest)
    return result('SOURCE_RECEIPT_SHAPE_MATCH_NOT_RUNTIME',e,digest)
