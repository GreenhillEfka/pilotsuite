#!/usr/bin/env python3
"""Read exact private fixture receipts; print ONLY static identity/status/hash. No raw log data."""
import collections,hashlib,json,re,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"current_hue_preview"))
import current_hue_supplemental_receipts as hue
import current_family_receipts as hue_shared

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
    elif kind=='auth-current-handoff':
        require(set(spec)=={'kind','prefix','widths'} and prefix=='DIRECT_AUTH_CONTRACT ' and exact_typed(spec['widths'],[320,1280]))
        ownerless=[{'kind':k,'document':1,'fixtureParent':int(k=='bare-frame'),'deliberateRetry':1,'pages':1,'sockets':0,'inventoryModuleRequests':0,'deniedUI':True,'forbiddenRequests':0} for k in ('bare-frame','top-level-invalid-callback')]
        expected=[{'width':w,'ownerless':ownerless,'oneExistingOwner':True,'positiveOverview':2,'module503':1,'returnSameDocument':True,'additionalRead':False,'popup':False,'mutation':False} for w in (320,1280)]
        require(exact_typed(rows,expected))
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
    elif kind=='stock-zone-label':
        require(set(spec)=={'kind','prefix','mode'} and prefix=='STOCK_LABEL_PROOF ')
        mode=spec['mode'];require(mode in ('--zone-label-original','--zone-label-save'))
        require(len(rows)==1);r=rows[0];saved=mode=='--zone-label-save'
        require(type(r.get('contextOff')) is int and r['contextOff'] in (0,1))
        expected={'mode':mode,'entry':1,'contextList':1,'contextWatch':1,'contextOff':r['contextOff'],
                  'save':int(saved),'saveAck':int(saved),'parentEvent':int(saved),'appEvent':int(saved),
                  'displayRefresh':int(saved),'oldWatchOffs':4 if saved else 0,'selectedReturn':saved,'proofs':3 if saved else 2}
        require(exact_typed(r,expected))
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

# Closed producers in the existing direct cockpit. Raw diagnostic records are
# not proof; a foreign successful secondary cannot be combined into a pass.
DIRECT_PROOF_PREFIXES=frozenset(('B_CONDITION_ORIGINAL_PROOF ','CROSSLINK_PROOF ','DIRECT_AUTH_CONTRACT ',
    'DIRECT_STYX_MENU ','M3_BRAIN_PROOF ','M3_MINI_PROOF ','M6_HOUSE_OVERVIEW_PROOF ','M6_HOUSE_SHARED_PROOF ',
    'STOCK_CURRENT_SINGLETON_MINI ','STOCK_LABEL_PROOF ','STOCK_ZONE_OBSERVATION ','STOCK_ZONE_OBSERVATION_BACKGROUND ','STOCK_DIRECT_ZONE_ORDER_PROOF ','STOCK_DIRECT_AFTERRUN_PROOF ','STOCK_DIRECT_ROLE_REVOCATION_PROOF '))

def checked_secondaries(e,lines):
    specs=e.get('secondaryProof',[])
    if e.get('strictHandoffPairTerminal') is True:
        require(type(specs) is list and len(specs)==1 and specs[0]['kind']=='auth-current-handoff')
        secondary(lines,specs[0]);return
    if e.get('strictSingleDirectTerminal') is True:
        wanted={x['prefix'] for x in specs};require(len(wanted)==len(specs) and wanted<=DIRECT_PROOF_PREFIXES)
        seen={prefix for prefix in DIRECT_PROOF_PREFIXES if any(line.startswith(prefix) for line in lines)}
        require(seen==wanted)
    for spec in specs:secondary(lines,spec)

# Source-only exact current handoff pair. No broad accepted success marker.
HANDOFF_PAIR_ID='current-handoff-320-1280'
HANDOFF_DENIED=['http 320 generic iframe: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup', 'http 320 owner-shaped host: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup', 'http 1280 generic iframe: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup', 'http 1280 owner-shaped host: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup', 'https 320 generic iframe: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup', 'https 320 owner-shaped host: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup', 'https 1280 generic iframe: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup', 'https 1280 owner-shaped host: exact denied current App, three explicit retries, zero inventory, native migration, OAuth, or popup']
HANDOFF_MARKERS=['PASS stock Main App 320, bare frame and top-level invalid callback denied, one existing stock owner, selected module 503 with no relogin and same-document overview return, zero writes/custom calls, simulated Supervisor', 'PASS stock Main App 1280, bare frame and top-level invalid callback denied, one existing stock owner, selected module 503 with no relogin and same-document overview return, zero writes/custom calls, simulated Supervisor', 'Current Ingress no second login: denied mocks 8/8; genuine current stock owner 2/2; no native migration']
def primary(e,lines):
    if e.get('strictHandoffPairTerminal') is True:
        require(e['id']==HANDOFF_PAIR_ID and exact_typed(e['negativeMarkerSubstrings'],HANDOFF_DENIED) and exact_typed(e['terminalMarkerSubstrings'],HANDOFF_MARKERS))
        result=[]
        for line in lines:
            if re.match(r'^(?:http|https) \S+ (?:owner-shaped host|generic iframe):',line):result.append(line)
            elif line.startswith(('PASS stock Main App ','PASS M5 ','PASS isolated direct stock Main App ','PASS direct stock App ','Current Ingress no second login:')):result.append(line)
            elif line.startswith('DIRECT_AUTH_CONTRACT '):
                data=json.loads(line[len('DIRECT_AUTH_CONTRACT '):],object_pairs_hook=strict_object);require(type(data) is dict and type(data.get('width')) is int);result.append(('auth',data['width']))
            elif line.startswith('DIRECT_FIXTURE_FAILURE ') or any(line.startswith(prefix) for prefix in DIRECT_PROOF_PREFIXES):raise ValueError('unexpected direct proof')
        require(result==HANDOFF_DENIED+[('auth',320),HANDOFF_MARKERS[0],('auth',1280),HANDOFF_MARKERS[1],HANDOFF_MARKERS[2]])
        return
    if e.get('strictSingleDirectTerminal') is True:require(not any(line.startswith('PASS direct stock App ') for line in lines))
    require(all(lines.count(marker)==1 for marker in e['terminalMarkerSubstrings']))
    if e.get('strictSingleStockTerminal') is True:
        require(len(e['terminalMarkerSubstrings'])==1 and [line for line in lines if line.startswith('PASS stock Main App ')]==e['terminalMarkerSubstrings'])
        require(not any(line.startswith('DIRECT_FIXTURE_FAILURE ') for line in lines))
    if e.get('strictSingleDirectTerminal') is True:
        require(len(e['terminalMarkerSubstrings'])==1 and [line for line in lines if line.startswith(('PASS stock Main App ','PASS M5 ','PASS isolated direct stock Main App '))]==e['terminalMarkerSubstrings'])
        require(not any(line.startswith('DIRECT_FIXTURE_FAILURE ') for line in lines))

def tranche_plan(plan,tranche):
    require(type(tranche) is str and tranche in ('a','b') and set(plan['tranches'])=={'a','b'})
    a,b=(plan['tranches'][k]['selected'] for k in ('a','b'))
    require(a==['current-1280-zone-label-original-current-mini-stock'] and b==['current-1280-zone-label-save-current-mini-stock'] and a+b==plan['selected'])
    require(plan['tranches']['a']['boundSeconds']==125 and plan['tranches']['b']['boundSeconds']==125)
    # V7 component schemas remain for historical parser regression only.
    # This runtime view accepts only this tranche's direct case receipts.
    return {**plan,'selected':plan['tranches'][tranche]['selected'],'componentPhases':{}}

def terminal(e, raw):
    try:
        lines=raw.decode('utf-8',errors='strict').splitlines()
        primary(e,lines)
        checked_secondaries(e,lines)
        return True
    except (ValueError,TypeError,KeyError,UnicodeError):return False

def component_phase(plan,phase,raw,code,candidate):
    require(code==1) # parent ALWAYS holds, including all component success
    spec=plan['componentPhases'][phase];expected={x['label']:x['id'] for x in spec['cases']}
    lines=raw.decode('utf-8',errors='strict').splitlines()
    require(type(candidate) is str and re.fullmatch(r'[a-f0-9]{40}',candidate))
    provenance=plan['latestCumulativeSourceV7']
    source_marker=f"[retained-first9-source] candidate={candidate} base={provenance['selectorBaseTree']} manifest={provenance['first9ManifestSHA256']} phase={phase} maximum_seconds={spec['boundSeconds']} loader=paired-synthetic-comparison HOLD_NO_RUNTIME_RECEIPT"
    require(lines.count(source_marker)==1 and sum(line.startswith('[retained-first9-source] ') for line in lines)==1)
    tag='[retained-first9-receipt] '
    observed={}
    for line in lines:
        if line.startswith(tag):
            m=re.fullmatch(r'\[retained-first9-receipt\] phase=(tdz|premises) case=([a-z0-9-]+) exit=([0-9]{1,3}) sha256=([a-f0-9]{64})',line)
            require(m is not None)
            got,label,status,digest=m.groups();require(got==phase and label in expected and label not in observed and int(status)<=255)
            observed[label]=(int(status),digest)
    require(observed.keys()==expected.keys())
    duration={}
    for line in lines:
        if line.startswith('[acceptance-duration] '):
            m=re.fullmatch(r'\[acceptance-duration\] case=([a-z0-9-]+) elapsed_seconds=([0-9]{1,4}) exit=([0-9]{1,3})',line)
            require(m is not None)
            label,elapsed,status=m.groups();require(label in expected and label not in duration and int(elapsed)<=100 and int(status)==observed[label][0]);duration[label]=int(elapsed)
    require(duration.keys()==expected.keys())
    aggregate=int(any(status for status,_ in observed.values()))
    marker=f'[retained-first9] phase={phase} component_exit={aggregate} HOLD_PARTIAL_NORMAL_GATE; no full acceptance claim'
    require(lines.count(marker)==1 and sum(line.startswith('[retained-first9] ') for line in lines)==1)
    pattern=rf'\[acceptance-shards\] processes=2 completed={len(expected)} expected={len(expected)} elapsed_seconds=([0-9]{{1,4}}) exit={aggregate}'
    shards=[re.fullmatch(pattern,line) for line in lines if line.startswith('[acceptance-shards] ')]
    require(len(shards)==1 and shards[0] and int(shards[0].group(1))<=spec['boundSeconds']+20)
    return {expected[label]:status for label,status in observed.items()}


def component_summary(plan,report,rows,candidate):
    result={};seen=set();integrity=True
    for row in rows:
        try:
            require(len(row)==3);phase,code,digest=row
            require(phase in plan['componentPhases'] and phase not in seen and re.fullmatch(r'[0-9]{1,3}',code) and int(code)<=255 and re.fullmatch(r'[a-f0-9]{64}',digest))
            seen.add(phase);log=report/'component'/f'{phase}.log';require(log.is_file() and not log.is_symlink());raw=log.read_bytes()
            require(hashlib.sha256(raw).hexdigest()==digest)
            observed=component_phase(plan,phase,raw,int(code),candidate);require(not result.keys()&observed.keys());result.update(observed)
        except (ValueError,TypeError,KeyError,OSError,UnicodeError):integrity=False
    if any(f.stem not in seen for f in (report/'component').glob('*.log')):integrity=False
    return result,integrity


def summary(plan,report,rows,component_rows=(),candidate=None):
    selected=set(plan['selected']); expected={x['id']:x for x in plan['execution']}; observed={};integrity=True
    for receipt in rows:
        try:
            require(len(receipt)==3);case,code,digest=receipt
            require(case in selected and case not in observed and re.fullmatch(r'[0-9]{1,3}',code) and int(code)<=255 and re.fullmatch(r'[0-9a-f]{64}',digest))
            log=report/(case+'.log');require(log.is_file() and not log.is_symlink());raw=log.read_bytes();require(hashlib.sha256(raw).hexdigest()==digest)
            status=int(code);require(status!=0 or terminal(expected[case],raw));observed[case]=status
        except (ValueError,OSError):integrity=False
    # Unlisted *.log cannot be an exact receipt. A timed-out/missing receipt can only be pending.
    if any(f.stem not in selected for f in report.glob('*.log')):integrity=False
    components,component_integrity=component_summary(plan,report,component_rows,candidate)
    if not component_integrity or observed.keys()&components.keys():integrity=False
    observed.update({k:v[0] for k,v in components.items()})
    results=[]
    for x in plan['legacyIdentities']:
        ids=x['executionIds'];failed=[i for i in ids if observed.get(i,0)!=0];pending=[i for i in ids if i not in observed]
        if not integrity:status='HOLD_RECEIPT_INTEGRITY'
        elif failed:status='RED_EXECUTION'
        elif pending:status='HOLD_PENDING_EXECUTION'
        elif x['retiredPremise'] is not None:status='HOLD_SUBSTANTIVE_EQUIVALENCE'
        else:status='COMPONENT_EXACT_PASS_NOT_PRODUCT'
        results.append((x['identity'],status,','.join(failed+pending),','.join(x['remainingHoldIds'])))
    return results,integrity

def strict_object(pairs):
    result={}
    for key,value in pairs:
        require(key not in result)
        result[key]=value
    return result

def finite(value,choices,nullable=False):
    require((nullable and value is None) or (type(value) is str and value in choices))
    return value

def bounded_integer(value,low,high,nullable=False):
    require((nullable and value is None) or (type(value) is int and low<=value<=high))
    return value

def stage_mode_match(stage,case):
    # Finite stage labels match the exact synthetic mode, not a path or
    # arbitrary family prefix. Preserve the existing source stages exactly.
    hue_mode=next((mode for mode in hue.MODES if case in {hue.identity(w,mode) for w in hue.WIDTHS}),None)
    hue_stages={s for stages in hue.HUE_BODY_STAGES.values() for s in stages}
    if stage in hue_stages:return hue_mode is not None and stage in hue.HUE_BODY_STAGES[hue_mode]
    if hue_mode is not None:
        shared={'unknown','setup','outer','one-stock-owner-login','stock-main-','stock-main-zones','stock-main-selection','stock-main-current-mini','stock-main-audit','stock-main-cleanup','stock-sidebar','direct-app-cockpit'}
        if hue_mode!='--hue-original-device':shared|={'stock-main-rules','stock-main-scenes'}
        return stage in shared
    if stage=='m5-trace':return type(case) is str and case in {f'current-{w}-brain-effect-{domain}-current-mini-stock' for w in (320,1280) for domain in ('light','switch')}
    if stage in ('stock-main-zone-label-editor','stock-main-zone-label-original','stock-main-zone-label-settings'):
        return case in ('current-1280-zone-label-original-current-mini-stock','current-1280-zone-label-save-current-mini-stock')
    if stage=='stock-main-zone-label-close':return case=='current-1280-zone-label-original-current-mini-stock'
    if stage in ('stock-main-zone-label-save','stock-main-zone-label-return'):return case=='current-1280-zone-label-save-current-mini-stock'
    if stage=='stock-main-editor-original':return type(case) is str and case in {'current-1280-rule-original','current-1280-scene-original','current-1280-rule-original-editor','current-1280-scene-original-editor'}
    if stage=='journey-condition-original':return type(case) is str and case in {'current-320-zone-b-condition-original','current-1280-zone-b-condition-original'}
    if stage in ('observation','observation-app-audit','observation-core-audit'):return type(case) is str and case in {f'current-{w}-zone-observation{m}-current-mini-stock' for w in (320,1280) for m in ('','-no-profile','-stale')}
    if stage=='stock-main-role-revoke':return type(case) is str and case in {f'current-{w}-direct-role-revocation-current-mini-stock' for w in (320,1280)}
    if stage=='stock-media-zone':return type(case) is str and case in {f'current-{w}-daily-media-brain-{action}-current-mini-stock' for w in (320,1280) for action in ('pause','play')}
    if stage in ('stock-main-media-action','stock-main-media-original','stock-main-media-return'):
        return type(case) is str and case in {f'current-{w}-daily-media-{place}-{action}-current-mini-stock' for w in (320,1280) for place in ('zone','brain') for action in ('pause','play')}
    return True

def structured_failure(row,schema,case=None):
    require(len(row)<=2048)
    r=json.loads(row,object_pairs_hook=strict_object)
    require(type(r) is dict and set(r)=={'version','stage','phase','error','category','location','substep','frameReason','poseReason','httpReason','miniSubstep','miniDenial'} and type(r['version']) is int and r['version']==1)
    stage=finite(r['stage'],schema['STAGES']+['unknown'])
    phase=finite(r['phase'],schema['PHASES'])
    require(stage_mode_match(stage,case))
    if stage in ('observation-app-audit','observation-core-audit') or stage in {s for v in hue.HUE_BODY_STAGES.values() for s in v}:require(phase=='body')
    name=finite(r['error'],schema['CLASSES']+['OtherError'])
    category=finite(r['category'],schema['CATEGORIES'])
    fields=[f'stage={stage}',f'phase={phase}',f'type={name}',f'category={category}']
    loc=r['location']
    if loc is not None:
        require(type(loc) is dict and set(loc)=={'file','line','column'})
        file=finite(loc['file'],['COCKPIT','BRAIN'])
        line=bounded_integer(loc['line'],1,schema['FILE_LINES'][file]);column=bounded_integer(loc['column'],1,8192)
        fields.append(f'loc={file}:{line}:{column}')
    for key,enum in [('substep','SUBSTEPS'),('frameReason','FRAME_REASONS'),('poseReason','POSE_REASONS'),('httpReason','HTTP_REASONS'),('miniSubstep','MINI_SUBSTEPS')]:
        value=finite(r[key],schema[enum],True)
        if key=='substep' and value is not None and value.startswith('m5-trace-'):
            require(stage=='m5-trace' and phase=='body' and value in schema['M5_TRACE_SUBSTEPS'])
            if value.startswith('m5-trace-observer-'):require(value in schema['M5_OBSERVER_SUBSTEPS'])
        if key=='substep' and value is not None and value.startswith('editor-original-'):
            require(stage=='stock-main-editor-original' and phase=='body' and value in schema['EDITOR_ORIGINAL_SUBSTEPS'])
        if key=='substep' and value is not None and value.startswith('condition-original-'):
            require(stage=='journey-condition-original' and phase=='body' and case=='current-320-zone-b-condition-original' and value in schema['CONDITION_ORIGINAL_SUBSTEPS'])
        if key=='substep' and value is not None and value.startswith('label-settings-'):
            require(case==LABEL_ORIGINAL_1280 and stage=='stock-main-zone-label-settings' and phase=='body' and name=='TimeoutError' and category=='TIMEOUT' and value in LABEL_SETTINGS_SUBSTEPS and value in schema.get('LABEL_SETTINGS_SUBSTEPS',[]) and exact_typed(loc,LABEL_SETTINGS_LOCATION) and exact_typed(loc,schema.get('LABEL_SETTINGS_LOCATION')))
        if key=='substep' and value is not None and value.startswith('afterrun-'):
            require(stage=='afterrun-compare' and phase=='body' and case in {f'current-{w}-direct-afterrun-compare-current-mini-stock' for w in (320,1280)} and value in AFTERRUN_SUBSTEPS and value in schema.get('AFTERRUN_SUBSTEPS',[]))
        if value is not None:fields.append(f'{key}={value}')
    mini=r['miniDenial']
    if mini is not None:
        require(type(mini) is dict and set(mini)=={'kind','reason','phase','count','limit'})
        kind=finite(mini['kind'],schema['MINI_KINDS']);reason=finite(mini['reason'],schema['MINI_REASONS']);mphase=finite(mini['phase'],schema['MINI_PHASES'],True)
        count=bounded_integer(mini['count'],0,1000,True);limit=bounded_integer(mini['limit'],1,2,True)
        require((kind=='sensor-history-module')==(mphase=='selection'))
        if kind=='sensor-history-module':require(limit==1 and count in (None,0,1))
        if mphase=='device-return-mini':
            bound=2 if kind in ('slots-module','metadata') else 1 if kind in ('module','overview-vertices','overview-indices','overview-ranges') else None
            require(case in {hue.identity(w,'--hue-original-device') for w in hue.WIDTHS} and stage=='stock-main-hue-device-return' and phase=='body' and bound is not None and limit==bound and type(count) is int and 0<=count<=bound)
            require(reason in ('retired','scope','count','body-pin','body-custody') and (reason!='count' or count==bound) and (reason!='scope' or count!=bound) and (reason not in ('body-pin','body-custody') or count>0))
        fields.append(f'miniDenial={kind}:{reason}:{mphase}:{count}:{limit}')
    return ','.join(fields)

def stage_for_failure(raw,plan,case):
    # All emitted fields are enumerated source labels, exact file IDs, or bounded counts.
    # Never print raw messages, stacks, paths, exception arguments or context values.
    schema=plan['telemetrySchema']
    rows=re.findall(rb'^DIRECT_FIXTURE_FAILURE ([^\r\n]*)$',raw,re.M)
    parts=[]
    if rows:
        try:
            require(1<=len(rows)<=2)
            records=[structured_failure(row.decode('ascii'),schema,case) for row in rows]
            phases=[part.split(',')[1] for part in records]
            require(len(set(phases))==len(phases))
            parts.append('telemetry='+(';'.join(records)))
        except (ValueError,TypeError,KeyError,UnicodeError):
            parts.append('telemetry=invalid')
    else:
        matches=re.findall(rb'^Direct stock fixture failed at ([a-z0-9-]{1,80}): (Error|[A-Za-z]{1,32}Error)$',raw,re.M)
        if len(matches)==1:
            stage,name=(x.decode('ascii') for x in matches[0])
            if stage in schema['STAGES'] and name in schema['CLASSES'] and stage_mode_match(stage,case):
                parts.extend(['telemetry=legacy','stage='+stage,'type='+name])
            else:parts.append('telemetry=invalid')
        else:parts.append('telemetry=missing')
    if case in ('current-320-daily-vacuum-current-mini-stock','current-1280-daily-vacuum-current-mini-stock'):
        phases=re.findall(rb'^Direct vacuum Core fixture failed at ([^\r\n]*)$',raw,re.M)
        if phases:
            try:require(len(phases)==1 and len(phases[0])<=40);parts.append('core_phase='+finite(phases[0].decode('ascii'),schema['CORE_PHASES']))
            except (ValueError,UnicodeError):parts.append('core_phase=invalid')
    return ' '+' '.join(parts)

def classify(e,raw,code):
    if code!=0:
        return code, 'TIMEOUT' if code==124 else 'PROGRAM_EXIT'
    try:
        lines=raw.decode('utf-8',errors='strict').splitlines()
        primary(e,lines)
    except (ValueError,UnicodeError):
        return 1,'TERMINAL_MARKER_MISSING_OR_DUPLICATE'
    try:
        checked_secondaries(e,lines)
    except (ValueError,TypeError,KeyError):
        return 1,'SECONDARY_PROOF_MISMATCH'
    return 0,'EXACT_TERMINAL_PROOF'
HUE_CONTRACT=Path(__file__).resolve().parents[1]/'current_hue_preview/current-hue-supplemental-proof-contract.json'
HUE_A=['supplemental-hue-320-scene-hue-activate','supplemental-hue-1280-hue-original-device']
HUE_B=['supplemental-hue-1280-scene-hue-aftercheck']
HUE_MATCH='HUE_SUPPLEMENTAL_SOURCE_SHAPE_MATCH_NOT_RUNTIME'

def hue_view(plan,tranche):
    require(tranche in ('a','b') and set(plan['tranches'])=={'a','b'})
    spec=plan['supplementalHue'];raw=HUE_CONTRACT.read_bytes();contract,by=hue.load_contract(raw)
    require(spec['contractPath']=='scripts/current_hue_preview/current-hue-supplemental-proof-contract.json' and spec['contractSHA256']==hashlib.sha256(raw).hexdigest())
    require(spec['sourceBasisCommit']==contract['materializedFixtureCommit'] and spec['sourceBasisTree']==contract['materializedFixtureTree'])
    require(spec['scope']=='DISTINCT_12_SUPPLEMENTAL_SOURCE_ROWS_NO_OLD_151_OR_215_ALIAS' and spec['status']=='SOURCE_READY_RUNTIME_HOLD' and spec['normalGateAuthorized'] is False and spec['releaseAuthorized'] is False)
    require(len(by)==12 and spec['executionIds']==list(by) and plan['selected']==spec['selected']==HUE_A+HUE_B and spec['unselected']==[i for i in by if i not in plan['selected']])
    require(plan['tranches']['a']['selected']==HUE_A and plan['tranches']['b']['selected']==HUE_B and plan['tranches']['a']['boundSeconds']==250 and plan['tranches']['b']['boundSeconds']==125)
    require(spec['timeoutSeconds']==120 and spec['killGraceSeconds']==5 and spec['metadataStepLimitSeconds']==180 and spec['selectedBoundSeconds']==375 and spec['additionalBoundSeconds']==555)
    require(len(plan['execution'])==151 and len(plan['legacyIdentities'])==215 and not (set(by)&{x['id'] for x in plan['execution']}) and not (set(by)&{i for x in plan['legacyIdentities'] for i in x['executionIds']}))
    return raw,by,plan['tranches'][tranche]['selected']

def hue_classify(contract_raw,e,raw,original):
    require(type(original) is int and 0<=original<=255)
    if original!=0:return original,'TIMEOUT' if original==124 else 'PROGRAM_EXIT'
    # The exact pinned producer prints this terminal only after browser and
    # both children have completed bounded clean stopMain, all body audits,
    # and phase=stock-main-cleanup. A real original outer exit0 plus its
    # unique exact terminal is the cleanup witness, not a caller's assertion.
    try:
        lines=hue_shared.physical_receipt_lines(raw)
        cleaned=lines.count(e['primary'])==1 and not any(line.startswith(('DIRECT_FIXTURE_FAILURE ','Direct stock fixture failed at ')) for line in lines)
        skipped=sum(bool(re.match(r'^(?:SKIP|SKIPPED)(?:$|\s|:)',line)) for line in lines)
    except (ValueError,TypeError,UnicodeError):return 1,'HUE_SUPPLEMENTAL_PROOF_MISMATCH'
    process={'exitCode':original,'signal':None,'timedOut':False,'cleanupConfirmed':cleaned,'skipCount':skipped,'rawLogSha256':hashlib.sha256(raw).hexdigest()}
    shape=hue.check_shape(contract_raw,e['id'],raw,process)
    if shape['status']==HUE_MATCH:return 0,'EXACT_HUE_SUPPLEMENTAL_PROOF_NOT_NORMAL'
    return 1,'HUE_SUPPLEMENTAL_PROOF_MISMATCH'

def bounded_log(path):
    require(path.is_file() and not path.is_symlink() and 0<=path.stat().st_size<=hue_shared.MAX_RAW)
    return path.read_bytes()

def hue_summary(plan,tranche,report,raw_rows,rows,component_rows=()):
    contract_raw,by,selected=hue_view(plan,tranche);initial={};observed={};integrity=True
    require(type(raw_rows) is list and type(rows) is list)
    try:
        require(not component_rows)
        for row in raw_rows:
            require(len(row)==3);case,original,digest=row
            require(case in selected and case not in initial and re.fullmatch(r'0|[1-9][0-9]{0,2}',original) and int(original)<=255 and re.fullmatch(r'[a-f0-9]{64}',digest))
            raw=bounded_log(report/(case+'.log'));require(hashlib.sha256(raw).hexdigest()==digest)
            initial[case]=(original,digest)
        for row in rows:
            require(len(row)==4);case,original,effective,digest=row
            require(case in initial and case not in observed and initial[case]==(original,digest) and re.fullmatch(r'0|[1-9][0-9]{0,2}',effective) and int(effective)<=255)
            raw=bounded_log(report/(case+'.log'));require(hashlib.sha256(raw).hexdigest()==digest)
            expected,_=hue_classify(contract_raw,by[case],raw,int(original));require(expected==int(effective))
            observed[case]=int(effective)
        require(set(initial)==set(observed) and {f.stem for f in report.glob('*.log')}==set(initial))
    except (ValueError,OSError,TypeError,KeyError):integrity=False
    # No supplemental receipt can ever fulfil an old identity or normal row.
    legacy=[(x['identity'],'HOLD_PENDING_EXECUTION' if integrity else 'HOLD_RECEIPT_INTEGRITY',','.join(x['executionIds']),','.join(x['remainingHoldIds'])) for x in plan['legacyIdentities']]
    supplemental={case:('HOLD_RECEIPT_INTEGRITY' if not integrity else 'HOLD_PENDING_EXECUTION' if case not in observed else 'RED_EXECUTION' if observed[case] else 'EXACT_SUPPLEMENTAL_EXECUTION_PASS_NOT_NORMAL') for case in by}
    return legacy,supplemental,integrity

DEVICE_CONTRACT=Path(__file__).resolve().parents[1]/'current_hue_preview/current-family-proof-contract.json'
DEVICE_A=['current-320-daily-climate-current-mini-stock','current-1280-daily-vacuum-current-mini-stock']
DEVICE_B=['current-320-daily-media-brain-pause-current-mini-stock','current-1280-light-on-current-mini-stock']

def device_view(plan,tranche):
    require(tranche in ('a','b') and set(plan['tranches'])=={'a','b'} and plan['selected']==DEVICE_A+DEVICE_B)
    spec=plan['currentDeviceCoverage'];raw=DEVICE_CONTRACT.read_bytes();contract,by=hue_shared.load_preview_contract(raw)
    require(spec['contractPath']=='scripts/current_hue_preview/current-family-proof-contract.json' and spec['contractSHA256']==hashlib.sha256(raw).hexdigest() and contract['appGeneration']==plan['assetGeneration'])
    require(spec['status']=='SOURCE_READY_RUNTIME_HOLD' and spec['normalGateAuthorized'] is False and spec['releaseAuthorized'] is False and spec['normalCurrentExecutionCount']==61 and spec['normalCurrentCaseCount']==62)
    require(plan['tranches']['a']['selected']==DEVICE_A and plan['tranches']['b']['selected']==DEVICE_B and all(plan['tranches'][k]['boundSeconds']==250 for k in ('a','b')))
    old={x['id']:x for x in plan['execution']};require(len(old)==151 and len(plan['legacyIdentities'])==215)
    rows=spec['rows'];require(type(rows) is list and [x['id'] for x in rows]==plan['selected'] and all(hue_shared.exact_typed(x,by[x['id']]) for x in rows))
    selected={x['id']:x for x in rows}
    for cid,e in selected.items():
        earlier=old[cid];history=spec['historicalOnlyOlderGeneration'][cid];g=history['assetGeneration'];require(g!=plan['assetGeneration'] and history['status']=='HISTORICAL_ONLY_OLDER_GENERATION')
        require(e['timeoutSeconds']==120 and e['primaryKind']=='single-direct' and [x.replace(g,plan['assetGeneration']) for x in earlier['argv']]==e['argv'] and all(hue_shared.exact_typed(e[k],earlier[k]) for k in ('currentCaseIds','terminalMarkerSubstrings','secondaryProof')))
    require(len(plan['supplementalHue']['executionIds'])==12 and not set(selected)&set(plan['supplementalHue']['executionIds']))
    return raw,selected,plan['tranches'][tranche]['selected']

def device_classify(contract_raw,e,raw,original):
    require(type(original) is int and 0<=original<=255)
    if original!=0:return original,'TIMEOUT' if original==124 else 'PROGRAM_EXIT'
    # Exact current fixture terminal is emitted only after its strict body
    # audits and bounded browser/Core/App clean stopMain; original exit is
    # captured before applying the existing reviewed strict source shape.
    try:
        lines=hue_shared.physical_receipt_lines(raw)
        cleaned=lines.count(e['terminalMarkerSubstrings'][0])==1 and not any(line.startswith(('DIRECT_FIXTURE_FAILURE ','Direct stock fixture failed at ')) for line in lines)
        skipped=sum(bool(re.match(r'^(?:SKIP|SKIPPED)(?:$|\s|:)',line)) for line in lines)
    except (ValueError,TypeError,UnicodeError):return 1,'CURRENT_DEVICE_PROOF_MISMATCH'
    process={'exitCode':original,'signal':None,'timedOut':False,'cleanupConfirmed':cleaned,'skipCount':skipped,'rawLogSha256':hashlib.sha256(raw).hexdigest()}
    result=hue_shared.check_shape(contract_raw,e['id'],raw,process)
    return (0,'EXACT_TERMINAL_PROOF') if result['status']=='SOURCE_RECEIPT_SHAPE_MATCH_NOT_RUNTIME' else (1,'CURRENT_DEVICE_PROOF_MISMATCH')

def device_summary(plan,tranche,report,raw_rows,rows,component_rows=()):
    contract_raw,by,selected=device_view(plan,tranche);initial={};observed={};integrity=True
    require(type(raw_rows) is list and type(rows) is list)
    try:
        require(not component_rows)
        for row in raw_rows:
            require(len(row)==3);case,original,digest=row
            require(case in selected and case not in initial and re.fullmatch(r'0|[1-9][0-9]{0,2}',original) and int(original)<=255 and re.fullmatch(r'[a-f0-9]{64}',digest))
            raw=bounded_log(report/(case+'.log'));require(hashlib.sha256(raw).hexdigest()==digest);initial[case]=(original,digest)
        for row in rows:
            require(len(row)==4);case,original,effective,digest=row
            require(case in initial and case not in observed and initial[case]==(original,digest) and re.fullmatch(r'0|[1-9][0-9]{0,2}',effective) and int(effective)<=255)
            raw=bounded_log(report/(case+'.log'));require(hashlib.sha256(raw).hexdigest()==digest)
            expected,_=device_classify(contract_raw,by[case],raw,int(original));require(expected==int(effective));observed[case]=int(effective)
        require(set(initial)==set(observed) and {f.stem for f in report.glob('*.log')}==set(initial))
    except (ValueError,OSError,TypeError,KeyError):integrity=False
    legacy=[]
    for x in plan['legacyIdentities']:
        ids=x['executionIds'];failed=[i for i in ids if observed.get(i,0)!=0];pending=[i for i in ids if i not in observed]
        if not integrity:status='HOLD_RECEIPT_INTEGRITY'
        elif failed:status='RED_EXECUTION'
        elif pending:status='HOLD_PENDING_EXECUTION'
        else:status='HOLD_SUBSTANTIVE_EQUIVALENCE'
        legacy.append((x['identity'],status,','.join(failed+pending),','.join(x['remainingHoldIds'])))
    devices={cid:'HOLD_RECEIPT_INTEGRITY' if not integrity else 'HOLD_PENDING_EXECUTION' if cid not in observed else 'RED_EXECUTION' if observed[cid] else 'EXACT_CURRENT_EXECUTION_PASS_NOT_PRODUCT' for cid in by}
    # All twelve distinct supplemental Hue obligations remain explicit. V19's
    # actual setup RED is retained as historical, not re-executed or upgraded.
    hue_status={cid:'HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION' if cid in plan['actualV19']['receipts'] else 'HOLD_PENDING_EXECUTION' for cid in plan['supplementalHue']['executionIds']}
    return legacy,devices,hue_status,integrity


V21_HUE='supplemental-hue-320-scene-hue-activate'
LABEL_ORIGINAL_1280='current-1280-zone-label-original-current-mini-stock'
LABEL_SAVE_1280='current-1280-zone-label-save-current-mini-stock'
LABEL_SETTINGS_SUBSTEPS=('label-settings-chip-attached', 'label-settings-chip-identity', 'label-settings-chip-visible', 'label-settings-context-labels', 'label-settings-denied-frame', 'label-settings-denied-other', 'label-settings-denied-owner', 'label-settings-denied-result', 'label-settings-denied-socket', 'label-settings-list-acknowledged', 'label-settings-list-captured', 'label-settings-list-denied-frame', 'label-settings-list-denied-owner', 'label-settings-list-denied-result', 'label-settings-list-forwarded', 'label-settings-list-missing', 'label-settings-modal', 'label-settings-owner', 'label-settings-picker', 'label-settings-probe-shape', 'label-settings-probe-unavailable', 'label-settings-proof', 'label-settings-settled-after-timeout', 'label-settings-value-keep', 'label-settings-watch-acknowledged', 'label-settings-watch-captured', 'label-settings-watch-denied-frame', 'label-settings-watch-denied-owner', 'label-settings-watch-denied-result', 'label-settings-watch-forwarded', 'label-settings-watch-missing')
LABEL_SETTINGS_LOCATION={'file': 'COCKPIT', 'line': 4760, 'column': 21}
AFTERRUN_SUBSTEPS=('afterrun-action-reply-observed', 'afterrun-action-wire-observed', 'afterrun-click-returned', 'afterrun-preclick-disabled', 'afterrun-preclick-hit-target', 'afterrun-preclick-not-current', 'afterrun-preclick-not-visible', 'afterrun-preclick-offscreen', 'afterrun-preclick-other-hit', 'afterrun-preclick-unavailable', 'afterrun-report-await', 'afterrun-report-denied', 'afterrun-report-owner-unconfirmed', 'afterrun-report-reply-not-observed', 'afterrun-report-reply-observed', 'afterrun-report-visible', 'afterrun-report-wire-not-observed')
V21_ROSTER_SHA='d6029e254bbcdd35c1c56c1bd47e519fb7a749dc42a17939234593af9984ebd9'
V21_LEGACY_SHA='ceab1a1b99c6313085920db435718aa595ef79322c743400ac88b093b825b9eb'
V21_HISTORY_SHA='a4e1eb938b07ae446732ddb7152782834baa056492950d67f31df665494866d6'
V21_SOURCE_SHA='a311d24cffa2a0b55d60f7a23e796ba9678628712e2bd44bf58fa47f7aee0b30'
V21_HUE_SCHEMA_SHA='8a10a22b219fdc02b77f80656359188264057bd64609aa3f75ae74f430da174b'
V21_HUE_CONTRACT_SHA='e0f69b65d21524dd93c5068f9282d402a6304f0abc8dadcd17c722b5840fcc40'
V21_FAMILY_CONTRACT_SHA='4cee8b102b0b024534cfe27e8e1c1ca81fa5f441644939fcd27d1778020f63d3'
V21_RAW_COMMIT='c025bb4ca3d4a4b9ca90ebf077c1360739a0dcd1'
V21_RAW_TREE='eadf720faf351b6594a42de4e2d2b5627d12aa05'
V21_SELECTOR_TREE='672665bfe194a06ece0671d2b47ae6c77e5e4cff'
V21_ACTUAL20_SHA='78c58a4cb8f4086e2e2e73d2fb9fb3b5c2a7198cd9dddb02367cab35a5c593c8'
def canonical_sha(value):
    return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode()).hexdigest()

def v21_view(plan,tranche):
    require(type(plan) is dict and tranche in ('a','b') and set(plan['tranches'])=={'a','b'})
    require(plan['baseTree']==V21_SELECTOR_TREE and plan['selected']==[V21_HUE,LABEL_ORIGINAL_1280])
    require(plan['tranches']['a']['selected']==[V21_HUE] and plan['tranches']['b']['selected']==[LABEL_ORIGINAL_1280] and all(type(plan['tranches'][k]['boundSeconds']) is int and plan['tranches'][k]['boundSeconds']==125 for k in ('a','b')))
    require(plan['selectedDirectModes']==1 and plan['selectedSupplementalHueModes']==1 and plan['selectedComponentIdentities']==0 and plan['selectedMaximumSecondsIncludingKillGrace']==125 and plan['totalSelectedMaximumSecondsIncludingKillGrace']==250)
    require(len(plan['execution'])==151 and len(plan['legacyIdentities'])==215 and canonical_sha(plan['execution'])==V21_ROSTER_SHA and canonical_sha(plan['legacyIdentities'])==V21_LEGACY_SHA and canonical_sha(plan['pinnedFilesSHA256'])==V21_SOURCE_SHA)
    history={k:v for k,v in plan.items() if k.startswith('actualV') or k in ('priorAttempt','previousRetry')}
    require(canonical_sha(history)==V21_HISTORY_SHA and canonical_sha(plan['actualV20'])==V21_ACTUAL20_SHA and plan['actualV20']['status']=='HISTORICAL_ONLY_NOT_CURRENT_RECEIPTS' and plan['pendingV20ActualReceiptDecision'] is False)
    old_hue=plan['actualV19']['receipts'];old_label=plan['actualV18']['receipts'];old_device=plan['actualV20']['receipts']
    require(len(old_hue)==3 and len(old_label)==2 and len(old_device)==4 and all(v['exit']==v['rawExit']==1 and v['status']=='HISTORICAL_ONLY' for v in [*old_hue.values(),*old_label.values()]) and all(v['exit']==v['rawExit']==0 and v['status']=='HISTORICAL_ONLY' for v in old_device.values()))
    hs=plan['supplementalHue'];ls=plan['labelOriginalWitnessCoverage']
    hraw=HUE_CONTRACT.read_bytes();fraw=DEVICE_CONTRACT.read_bytes();hm,hby=hue.load_contract(hraw);fm,fby=hue_shared.load_preview_contract(fraw)
    require(hashlib.sha256(hraw).hexdigest()==hs['contractSHA256']==V21_HUE_CONTRACT_SHA and hashlib.sha256(fraw).hexdigest()==ls['contractSHA256']==V21_FAMILY_CONTRACT_SHA)
    require(hs['contractPath']=='scripts/current_hue_preview/current-hue-supplemental-proof-contract.json' and ls['contractPath']=='scripts/current_hue_preview/current-family-proof-contract.json')
    require(hs['sourceBasisCommit']==hm['materializedFixtureCommit']==V21_RAW_COMMIT and hs['sourceBasisTree']==hm['materializedFixtureTree']==V21_RAW_TREE and hm['app']['generation']==fm['appGeneration']==plan['assetGeneration'])
    require(hs['scope']=='DISTINCT_12_SUPPLEMENTAL_SOURCE_ROWS_NO_OLD_151_OR_215_ALIAS' and hs['status']=='SOURCE_READY_RUNTIME_HOLD' and ls['status']=='SOURCE_READY_RUNTIME_HOLD' and hs['normalGateAuthorized'] is False and hs['releaseAuthorized'] is False and ls['normalGateAuthorized'] is False and ls['releaseAuthorized'] is False and ls['runtimeVerified'] is False)
    require(len(hby)==12 and hs['executionIds']==list(hby) and hs['selected']==[V21_HUE] and hs['unselected']==[i for i in hby if i!=V21_HUE] and hs['selectedBoundSeconds']==125 and hs['additionalBoundSeconds']==305 and hs['metadataStepLimitSeconds']==180)
    require(len(fby)==61 and fm['currentCaseIds']==62 and ls['normalCurrentExecutionCount']==61 and ls['normalCurrentCaseCount']==62 and not set(hby)&set(fby))
    require(not set(hby)&{x['id'] for x in plan['execution']} and not set(hby)&{i for x in plan['legacyIdentities'] for i in x['executionIds']})
    label=fby[LABEL_ORIGINAL_1280];earlier=next(x for x in plan['execution'] if x['id']==LABEL_ORIGINAL_1280)
    require(exact_typed(ls['row'],label) and ls['case']==LABEL_ORIGINAL_1280 and label['timeoutSeconds']==120 and label['primaryKind']=='single-direct' and all(exact_typed(label[k],earlier[k]) for k in ('argv','currentCaseIds','terminalMarkerSubstrings','secondaryProof')))
    require(canonical_sha(hs['telemetrySchema'])==V21_HUE_SCHEMA_SHA and exact_typed(hs['telemetrySchema'],ls['telemetrySchema']) and exact_typed(hs['telemetrySchema']['LABEL_SETTINGS_LOCATION'],LABEL_SETTINGS_LOCATION) and exact_typed(hs['telemetrySchema']['LABEL_SETTINGS_SUBSTEPS'],list(LABEL_SETTINGS_SUBSTEPS)) and exact_typed(hs['telemetrySchema']['AFTERRUN_SUBSTEPS'],list(AFTERRUN_SUBSTEPS)))
    require(all(plan['pinnedFilesSHA256'][name]==item['sha256'] for name,item in hm['sourceFixturePins'].items()))
    require(all(plan['pinnedFilesSHA256'][name]==digest for name,digest in ls['sourcePins'].items()))
    return (hraw,{V21_HUE:hby[V21_HUE]},V21_HUE,hue_classify) if tranche=='a' else (fraw,{LABEL_ORIGINAL_1280:label},LABEL_ORIGINAL_1280,label_classify)


def label_classify(contract_raw,e,raw,original):
    require(e['id']==LABEL_ORIGINAL_1280)
    status,reason=device_classify(contract_raw,e,raw,original)
    return status,'CURRENT_LABEL_PROOF_MISMATCH' if reason=='CURRENT_DEVICE_PROOF_MISMATCH' else reason


def v21_summary(plan,tranche,report,raw_rows,rows,component_rows=()):
    contract,by,selected,classifier=v21_view(plan,tranche);initial={};observed={};integrity=True
    try:
        require(type(raw_rows) is list and type(rows) is list and not component_rows)
        for row in raw_rows:
            require(len(row)==3);case,original,digest=row
            require(case==selected and case not in initial and re.fullmatch(r'0|[1-9][0-9]{0,2}',original) and int(original)<=255 and re.fullmatch(r'[a-f0-9]{64}',digest))
            raw=bounded_log(report/(case+'.log'));require(hashlib.sha256(raw).hexdigest()==digest)
            initial[case]=(original,digest)
        for row in rows:
            require(len(row)==4);case,original,effective,digest=row
            require(case in initial and case not in observed and initial[case]==(original,digest) and re.fullmatch(r'0|[1-9][0-9]{0,2}',effective) and int(effective)<=255)
            raw=bounded_log(report/(case+'.log'));require(hashlib.sha256(raw).hexdigest()==digest)
            want,_=classifier(contract,by[case],raw,int(original));require(want==int(effective))
            observed[case]=int(effective)
        require(set(initial)==set(observed)=={selected} and {f.stem for f in report.glob('*.log')}=={selected})
    except (ValueError,OSError,TypeError,KeyError):integrity=False
    legacy=[]
    for x in plan['legacyIdentities']:
        ids=x['executionIds'];failed=[i for i in ids if observed.get(i,0)!=0];pending=[i for i in ids if i not in observed]
        if not integrity:status='HOLD_RECEIPT_INTEGRITY'
        elif failed:status='RED_EXECUTION'
        elif pending:status='HOLD_PENDING_EXECUTION'
        else:status='HOLD_SUBSTANTIVE_EQUIVALENCE'
        legacy.append((x['identity'],status,','.join(failed+pending),','.join(x['remainingHoldIds'])))
    label_status='HOLD_RECEIPT_INTEGRITY' if not integrity else 'HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION' if LABEL_ORIGINAL_1280 not in observed else 'RED_EXECUTION' if observed[LABEL_ORIGINAL_1280] else 'EXACT_CURRENT_EXECUTION_PASS_NOT_PRODUCT'
    hue_status={}
    for cid in plan['supplementalHue']['executionIds']:
        hue_status[cid]='HOLD_RECEIPT_INTEGRITY' if not integrity else ('RED_EXECUTION' if observed[cid] else 'EXACT_SUPPLEMENTAL_EXECUTION_PASS_NOT_NORMAL') if cid in observed else 'HOLD_HISTORICAL_RED_PENDING_CAUSAL_CORRECTION' if cid in plan['actualV19']['receipts'] else 'HOLD_PENDING_EXECUTION'
    return legacy,{LABEL_ORIGINAL_1280:label_status},hue_status,integrity


if __name__=='__main__':
    mode,planfile=sys.argv[1:3];plan=json.loads(Path(planfile).read_bytes(),object_pairs_hook=strict_object)
    if mode=='check':
        case,log,code,tranche=sys.argv[3:];contract,by,selected,classifier=v21_view(plan,tranche);require(case==selected)
        require(re.fullmatch(r'0|[1-9][0-9]{0,2}',code) and int(code)<=255);original=int(code)
        raw=bounded_log(Path(log));status,reason=classifier(contract,by[case],raw,original)
        print(f'[current-diagnostic] {case} exit={status} raw_exit={original} sha256={hashlib.sha256(raw).hexdigest()} outcome={reason}'+(stage_for_failure(raw,{'telemetrySchema':plan['supplementalHue']['telemetrySchema']},case) if status and original!=0 else ''))
        sys.exit(status)
    if mode=='summary':
        report=Path(sys.argv[3]);candidate=sys.argv[4];tranche=sys.argv[5];require(re.fullmatch(r'[a-f0-9]{40}',candidate) is not None)
        rows=lambda name:[line.split('\t') for line in (report/name).read_text().splitlines()]
        results,label_status,hue_status,integrity=v21_summary(plan,tranche,report,rows('raw.tsv'),rows('receipts.tsv'),rows('components.tsv'))
        for attempt in (plan['priorAttempt'],plan['previousRetry'],*(plan['actualV'+str(i)] for i in range(4,21))):
            for case,prior in attempt['receipts'].items():
                print(f"[prior-receipt] {case} historical_exit={prior['exit']} sha256={prior['sha256']} commit={attempt['candidate']} status=HISTORICAL_ONLY")
            for case,hold in attempt.get('holds',{}).items():
                print(f"[prior-disposition] {case} {hold['status']} requires={hold['requires']} commit={attempt['candidate']} status=HISTORICAL_ONLY")
        for case,prior in plan['actualV7']['componentReceipts'].items():
            print(f"[prior-component-receipt] {case} historical_exit={prior['exit']} sha256={prior['sha256']} commit={plan['actualV7']['candidate']} status=HISTORICAL_ONLY_COMPONENT_NOT_PRODUCT")
        for deferred in plan['deferredCorrectionHolds']:
            if deferred['id'] not in label_status:print(f"[retry-disposition] {deferred['id']} {deferred['status']}")
        for deferred in plan['pendingNewFunctionalCoverage']:
            print(f"[functional-hold] {deferred['mode']} widths=320,1280 {deferred['status']}")
        for case,status in label_status.items():print(f'[retry-disposition] {case} {status}')
        for case,status in hue_status.items():print(f'[supplemental-hue-disposition] {case} {status}')
        for row in results:print('[legacy-hold] '+'\t'.join(row))
        for row in plan['deferredHistoricalMobileSteps']:print('[other-step-hold] '+row['name']+' '+row['status'])
        print('[diagnostic-summary] identities='+str(len(results))+' statuses='+json.dumps(collections.Counter(r[1] for r in results),sort_keys=True)+' receipt_integrity='+str(integrity).lower()+' tranche='+tranche)
        print('[supplemental-hue-summary] identities=12 statuses='+json.dumps(collections.Counter(hue_status.values()),sort_keys=True)+' current_executions='+str(int(tranche=='a'))+' normal_gate_authorized=false release_authorized=false')
        print('TRANSITION_HOLD: bounded Hue activation and Label Original diagnostic only; not normal or release pass.')
        sys.exit(1)
    raise SystemExit(2)
