#!/usr/bin/env python3
"""Actual retained WebKit capture adapter for the existing two-shard scheduler.

Only the exact immutable step15 owners are runnable. Source/toolchain and
actual process/raw evidence are retained in a caller-owned private directory,
never reflected or uploaded. This is not a trusted outer seal or gate PASS:
imperative browser completion does not invent a skip count.
"""
from __future__ import annotations
import argparse,hashlib,json,os,re,signal,stat,subprocess,sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
sys.path[:0]=[str(HERE),str(ROOT/'scripts/normal_unit_gate_preview')]
import contract,custody,context_pilot as common
import verify_receipts as v

HEADER='retained-context-header.json'
SCHEMA='pilotsuite-retained-context-capture/1'
LABEL=re.compile(r'[a-z0-9][a-z0-9-]*')
HEX=re.compile(r'[a-f0-9]{64}')
INLINE={'PILOTSUITE_TEST_PACKAGED_HISTORY':'1','PILOTSUITE_TEST_SEMANTIC_HISTORY':'1','PILOTSUITE_TEST_SUBROOM_HISTORY':'1','PILOTSUITE_BROWSER_ENGINE':'webkit'}
PROBE="""const lab=require(process.argv[1]),env={PILOTSUITE_PLAYWRIGHT:process.argv[2],PILOTSUITE_WEBKIT_PATH:process.argv[3]},d=lab.resolvePinnedPlaywright(env); const problem=lab.browser(env,false,0); if(d.problem||problem)process.exitCode=1; else console.log(JSON.stringify({entry:d.entry,core:d.core,webkit:env.PILOTSUITE_WEBKIT_PATH}));"""

def need(ok):
    if not ok:raise ValueError('HOLD_RETAINED_CONTEXT_CAPTURE_INTEGRITY')

def sha(b):return hashlib.sha256(b).hexdigest()

def canonical(value):return v.canonical(value)+b'\n'

def descriptor_rows(p,context):
    need(context in custody.CONTEXTS)
    rows=[r for r in p['retainedComponents'] if r['identity'].startswith('step15:') and r['executionContext']==context]
    counts={'current-app':6,'archived-native':24,'mixed-comparator':55}
    # Original runner order, not the order of historical metadata.
    expected=[r['identity'][7:] for r in p['legacyIdentities'] if r['step']==15]
    by={r['identity'][7:]:r for r in rows}
    need(len(rows)==len(by)==counts[context] and all(LABEL.fullmatch(k) for k in by))
    need(set(by)<=set(expected))
    return {k:by[k] for k in expected if k in by}

def owner_arguments(row,argv=None):
    original=row['argv'];need(type(original) is list and all(type(x) is str for x in original))
    if argv is not None:need(original==list(argv))
    actual=list(original);inline={}
    if actual[:1]==['env']:
        need(len(actual)>=4 and '=' in actual[1])
        k,val=actual[1].split('=',1);need(INLINE.get(k)==val);inline[k]=val;actual=actual[2:]
    need(len(actual)>=2 and actual[0]=='node' and actual[1]==row['script'] and row['script'].startswith('scripts/'))
    need(all(re.fullmatch(r'--[a-z0-9-]+',a) for a in actual[2:]))
    return tuple(actual[1:]),inline

def regular_pin(path,max_bytes=64*1024*1024):
    p=Path(path);s=p.lstat()
    need(p.is_absolute() and p.resolve()==p and stat.S_ISREG(s.st_mode) and 0<=s.st_size<=max_bytes)
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    t=p.lstat();need((s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns)==(t.st_dev,t.st_ino,t.st_size,t.st_mtime_ns))
    return {'path':str(p),'sha256':h.hexdigest(),'bytes':s.st_size}

def dependency_tree(directory):
    root=Path(directory);need(root.is_dir() and root.resolve()==root)
    rows=[];total=0
    for p in sorted(root.rglob('*')):
        need(not p.is_symlink())
        if p.is_dir():continue
        pin=regular_pin(p);total+=pin['bytes'];need(total<=256*1024*1024 and len(rows)<20000)
        rows.append([p.relative_to(root).as_posix(),pin['sha256'],pin['bytes']])
    need(bool(rows));return {'root':str(root),'files':len(rows),'bytes':total,'sha256':sha(canonical(rows))}

def private_collection(path,work):
    root=common.private_dir(path);work=Path(work)
    need(ROOT!=root and ROOT not in root.parents and root not in ROOT.parents and work!=root and work not in root.parents and root not in work.parents)
    return root

def actual_context(p,context,receipt):
    receipt=Path(receipt);work=receipt.parent/'workspace'
    meta=custody.verify(p,receipt,context,work)
    need(work==Path.cwd().resolve() and meta['context']==context and meta['runtimeAcceptance'] is False)
    return meta,sha(receipt.read_bytes()),work

def browser_file(root,relative):
    root=Path(root);name=root/relative;resolved=name.resolve(strict=True)
    need(root in resolved.parents and name.is_absolute())
    return {'relative':relative,'target':regular_pin(resolved)}


def live_tool_source(candidate):
    # The current harness is executed outside the immutable case worktree;
    # every actual collector dependency must be the exact committed tool.
    rels=('scripts/normal_app_gate/retained_context_capture.py','scripts/normal_app_gate/context_pilot.py','scripts/normal_app_gate/contract.py','scripts/normal_app_gate/custody.py','scripts/normal_app_gate/archive_git_context.py','scripts/normal_unit_gate_preview/verify_receipts.py','scripts/normal_unit_gate_preview/unit_context_bridge.py','scripts/normal_unit_gate_preview/produce_unittest.py','scripts/check_app_direct_lab.cjs')
    for rel in rels:
        file=ROOT/rel;need(file.resolve()==file and file.is_file() and file.read_bytes()==custody.git('show',candidate+':'+rel))


def tool_inspection(p,root,playwright,webkit):
    # Existing pilot tool checks (exact App Python + Node), and original
    # Playwright/WebKit resolver, not a second installer or browser engine.
    tools=common.qualify_tools(root)
    need(Path(playwright).is_absolute() and Path(playwright).resolve()==Path(playwright) and Path(webkit).is_absolute() and Path(webkit).resolve()==Path(webkit))
    lab=ROOT/'scripts/check_app_direct_lab.cjs'
    need(regular_pin(lab)['sha256']==p['sharedDirectFixturePins']['scripts/check_app_direct_lab.cjs'])
    out=root/'browser-toolchain';out.mkdir(mode=0o700)
    cap=common.process_capture(tools['node']['path'],['-e',PROBE,str(lab),playwright,webkit],ROOT,out)
    need(common.process_ok(cap) and cap['executable']==tools['node'])
    raw=v.safe_read(out,'process.log',common.LIMIT_RAW);need(sha(raw)==cap['rawProcessLogSha256'])
    data=v.decode(raw);need(set(data)=={'entry','core','webkit'} and data['entry']==playwright and data['webkit']==webkit)
    paths=[Path(data[k]) for k in ('entry','core')]
    need(all(x.name=='index.js' and x.is_absolute() and x.resolve()==x for x in paths))
    need(paths[0].parent!=paths[1].parent)
    browser=Path(webkit).parent;need(browser.name=='webkit-2336')
    verified={'node':tools['node'],'python':tools['python'],'pythonVersion':tools['pythonVersion'],'nodeVersion':tools['nodeVersion'],'dependencies':tools['dependencies'],
              'playwright':regular_pin(paths[0]),'playwrightCore':regular_pin(paths[1]),'webkit':common.file_identity(webkit),
              'moduleTrees':[dependency_tree(x.parent) for x in paths],
              'browserFiles':[browser_file(browser,x) for x in ('INSTALLATION_COMPLETE','minibrowser-wpe/MiniBrowser','minibrowser-wpe/bin/MiniBrowser')],
              'actualProbes':{'python':tools['pythonProbe'],'node':tools['nodeProbe'],'browser':cap}}
    return verified

def verify_toolchain(root,t,*,full):
    app=common.qualified_python()
    need(set(t)=={'node','python','pythonVersion','nodeVersion','dependencies','playwright','playwrightCore','webkit','moduleTrees','browserFiles','actualProbes'})
    need(len(t['moduleTrees'])==2 and [x['root'] for x in t['moduleTrees']]==[str(Path(t[k]['path']).parent) for k in ('playwright','playwrightCore')])
    need([x['relative'] for x in t['browserFiles']]==['INSTALLATION_COMPLETE','minibrowser-wpe/MiniBrowser','minibrowser-wpe/bin/MiniBrowser'] and set(t['actualProbes'])=={'python','node','browser'})
    need(app['python']==t['python'] and app['pythonVersion']==t['pythonVersion'] and app['dependencies']==t['dependencies'] and t['nodeVersion']=='24.24.0')
    if full:need(common.file_identity(t['node']['path'])==t['node'])
    for k in ('playwright','playwrightCore'):need(regular_pin(t[k]['path'])==t[k])
    need(common.file_identity(t['webkit']['path'])==t['webkit'])
    if full:
        browser=Path(t['webkit']['path']).parent
        need([browser_file(browser,x['relative']) for x in t['browserFiles']]==t['browserFiles'])
    for k,sub in (('python','python-toolchain'),('node','node-toolchain'),('browser','browser-toolchain')):
        c=t['actualProbes'][k];raw=v.safe_read(root/sub,'process.log',common.LIMIT_RAW)
        need(public_capture(c) and len(raw)==c['rawProcessLogBytes'] and sha(raw)==c['rawProcessLogSha256'])
    if full:
        need([dependency_tree(x['root']) for x in t['moduleTrees']]==t['moduleTrees'])

def capture_shape(c):
    fields={'executable','environmentSha256','rawProcessLogSha256','rawProcessLogBytes','exitCode','signal','timedOut','outputTruncated','residualGroupDetected','cleanupConfirmed','durationMs','normalGateAuthorized'}
    need(type(c) is dict and set(c)==fields and c['normalGateAuthorized'] is False)
    need(all(type(c[x]) is bool for x in ('timedOut','outputTruncated','residualGroupDetected','cleanupConfirmed')))
    need(all(type(c[x]) is str and HEX.fullmatch(c[x]) for x in ('environmentSha256','rawProcessLogSha256')))
    need(type(c['rawProcessLogBytes']) is int and 0<=c['rawProcessLogBytes']<=common.LIMIT_RAW and type(c['durationMs']) is int and c['durationMs']>=0)
    need((type(c['exitCode']) is int and 0<=c['exitCode']<=255 and c['signal'] is None) or (c['exitCode'] is None and type(c['signal']) is str and c['signal'] in signal.Signals.__members__))
    return True


def public_capture(c):
    return capture_shape(c) and common.process_ok(c) and c['rawProcessLogBytes']>0

def prepare(p,context,receipt,collection,playwright,webkit):
    # Local nonqualified interpreter stops before source custody/fixture access.
    common.qualified_python()
    meta,digest,work=actual_context(p,context,receipt)
    root=private_collection(collection,work);need(not any(root.iterdir()))
    live_tool_source(meta['candidateCommit']);tools=tool_inspection(p,root,playwright,webkit)
    verified=actual_context(p,context,receipt);need(verified==(meta,digest,work))
    rows=descriptor_rows(p,context);(root/'cases').mkdir(mode=0o700)
    header={'schema':SCHEMA,'status':'QUALIFIED_RETAINED_CAPTURE_PREPARED_NOT_NORMAL_GATE','context':context,'candidate':meta,'receiptSHA256':digest,'semanticSHA256':contract.SHA,'roster':list(rows),'toolchain':tools,'normalGateAuthorized':False,'releaseAuthorized':False}
    raw=canonical(header);common.save(root/HEADER,raw);return sha(raw)

def read_header(p,context,receipt,collection,header_sha,*,full=False):
    common.qualified_python();need(type(header_sha) is str and HEX.fullmatch(header_sha))
    # Every actual invocation rejects unsafe Git metadata before HEAD access.
    custody.qualified_repo()
    receipt=Path(receipt);work=receipt.parent/'workspace';root=private_collection(collection,work)
    need(work==Path.cwd().resolve() and receipt.is_absolute() and receipt.resolve()==receipt and receipt.name=='source-custody.json')
    custody.owner_mode(receipt.parent,0o700,'directory');custody.owner_mode(receipt,0o400,'file')
    custody.owner_mode(root/HEADER,0o600,'file');raw=v.safe_read(root,HEADER,128*1024);need(sha(raw)==header_sha)
    h=v.decode(raw)
    need(h['schema']==SCHEMA and h['status']=='QUALIFIED_RETAINED_CAPTURE_PREPARED_NOT_NORMAL_GATE' and h['semanticSHA256']==contract.SHA and h['context']==context and h['normalGateAuthorized'] is False and h['releaseAuthorized'] is False)
    need(h['receiptSHA256']==sha(receipt.read_bytes()) and v.decode(receipt.read_bytes())==h['candidate'])
    need(h['candidate']['workspace']==str(work) and h['candidate']['context']==context and h['candidate']['candidateCommit']==custody.git('rev-parse','HEAD').decode().strip())
    live_tool_source(h['candidate']['candidateCommit']);common.private_dir(root/'cases')
    rows=descriptor_rows(p,context);need(h['roster']==list(rows))
    # Parent/shard validates whole source custody. Individual owner capture
    # checks exact owner/child bytes before and after, plus actual final whole
    # inventory at finish; no transient source or skip proof is fabricated.
    if full:need(actual_context(p,context,receipt)==(h['candidate'],h['receiptSHA256'],work))
    verify_toolchain(root,h['toolchain'],full=full)
    return root,work,h,rows

def owner_pins(work,row):
    expected={row['script']:row['scriptSHA256']}
    if row.get('childFixture'):expected[row['childFixture']['path']]=row['childFixture']['sha256']
    seen={}
    for rel,digest in expected.items():
        pin=regular_pin(work/custody.safe_path(rel));need(pin['sha256']==digest);seen[rel]=digest
    return seen

def shell_status(cap):
    # Keep the actual separate exit/signal/timeout facts in the receipt. The
    # legacy scheduler exit is only its conventional coarse terminal code.
    need(capture_shape(cap))
    if cap['timedOut']:return 124
    if cap['signal'] is not None:
        import signal
        return 128+signal.Signals[cap['signal']].value
    if not common.process_ok(cap):return cap['exitCode'] or 1
    return 0

def run_owner(p,context,receipt,collection,header_sha,label,argv):
    root,work,h,rows=read_header(p,context,receipt,collection,header_sha)
    need(type(label) is str and label in rows);row=rows[label];arguments,inline=owner_arguments(row,argv)
    out=root/'cases'/label;out.mkdir(mode=0o700)
    before=owner_pins(work,row);t=h['toolchain']
    cap=common.retained_process_capture(t['node']['path'],arguments,work,out,python=t['python']['path'],playwright=t['playwright']['path'],webkit=t['webkit']['path'],inline=inline)
    need(cap['executable']==t['node'])
    after=owner_pins(work,row)
    raw=v.safe_read(out,'process.log',common.LIMIT_RAW);need(len(raw)==cap['rawProcessLogBytes'] and sha(raw)==cap['rawProcessLogSha256'])
    record={'schema':SCHEMA,'status':'ACTUAL_RETAINED_OWNER_PROCESS_ONLY_NO_NORMAL_GATE','headerSHA256':header_sha,'label':label,'coverageKey':row['id'],'identity':row['identity'],'argv':row['argv'],'context':context,'beforeOwnerPins':before,'afterOwnerPins':after,'sourceInventorySHA256':h['candidate']['inventorySHA256'],'capture':cap,'schedulerExit':shell_status(cap),'ownerTerminalStatus':'ACTUAL_ZERO_EXIT_PROCESS_GROUP_CLEANUP' if common.process_ok(cap) else 'HOLD_ACTUAL_PROCESS_FAILURE','skipCount':None,'ownerCompletionContractStatus':'HOLD_IMPERATIVE_OWNER_SOURCE_COMPLETION_AND_FULL_CHILD_CLEANUP_QUALIFICATION','normalGateAuthorized':False,'releaseAuthorized':False}
    common.save(out/'record.json',canonical(record))
    return record['schedulerExit']

def validate_case(root,work,h,rows,label,expected_status,header_sha):
    need(label in rows);row=rows[label];out=common.private_dir(root/'cases'/label)
    custody.owner_mode(out/'process.log',0o600,'file');custody.owner_mode(out/'record.json',0o600,'file')
    raw=v.safe_read(out,'process.log',common.LIMIT_RAW);data=v.safe_read(out,'record.json',64*1024);r=v.decode(data)
    need(r['schema']==SCHEMA and r['status']=='ACTUAL_RETAINED_OWNER_PROCESS_ONLY_NO_NORMAL_GATE' and r['headerSHA256']==header_sha and r['label']==label and r['coverageKey']==row['id'] and r['identity']==row['identity'] and r['context']==h['context'] and r['argv']==row['argv'])
    need(r['sourceInventorySHA256']==h['candidate']['inventorySHA256'] and r['beforeOwnerPins']==r['afterOwnerPins']==owner_pins(work,row))
    need(r['skipCount'] is None and r['ownerCompletionContractStatus']=='HOLD_IMPERATIVE_OWNER_SOURCE_COMPLETION_AND_FULL_CHILD_CLEANUP_QUALIFICATION' and r['normalGateAuthorized'] is False and r['releaseAuthorized'] is False)
    c=r['capture'];need(capture_shape(c) and type(r['schedulerExit']) is int and c['executable']==h['toolchain']['node'] and c['normalGateAuthorized'] is False and len(raw)==c['rawProcessLogBytes'] and sha(raw)==c['rawProcessLogSha256'] and r['schedulerExit']==shell_status(c)==expected_status)
    need(r['ownerTerminalStatus']==('ACTUAL_ZERO_EXIT_PROCESS_GROUP_CLEANUP' if common.process_ok(c) else 'HOLD_ACTUAL_PROCESS_FAILURE'))
    return {'label':label,'coverageKey':row['id'],'recordSHA256':sha(data),'rawSHA256':sha(raw),'schedulerExit':expected_status,
            'actualProcessOK':common.process_ok(c),'skipCount':None,'normalGateAuthorized':False}

def finish(p,context,receipt,collection,header_sha,scheduler_dir):
    root,work,h,rows=read_header(p,context,receipt,collection,header_sha,full=True)
    scheduler=common.private_dir(scheduler_dir)
    need(scheduler.name.startswith('pilotsuite-webkit-shards.') and scheduler!=root and scheduler not in root.parents and root not in scheduler.parents)
    observed={};labels=list(rows)
    for index in (1,2):
        data=v.safe_read(scheduler,f'cases-{index}',32768).decode('ascii').splitlines();expected=labels[index-1::2]
        need(len(data)==len(expected))
        for line,label in zip(data,expected,strict=True):
            fields=line.split('\t');need(len(fields)==2 and fields[0]==label and re.fullmatch(r'0|[1-9][0-9]{0,2}',fields[1]) and int(fields[1])<=255 and label not in observed)
            observed[label]=int(fields[1])
    need(set(observed)==set(labels) and set(x.name for x in (root/'cases').iterdir())==set(labels))
    checked=[validate_case(root,work,h,rows,key,observed[key],header_sha) for key in labels]
    actual=all(x['actualProcessOK'] for x in checked)
    before=h['candidate'];after,digest,_=actual_context(p,context,receipt);need(before==after and digest==h['receiptSHA256'])
    result={'schema':SCHEMA,'status':'ACTUAL_RETAINED_CONTEXT_CAPTURED_OUTER_COMPLETION_AND_CLEANUP_HOLD','context':context,'headerSHA256':header_sha,'sourceBefore':before,'sourceAfter':after,'rows':checked,'actualProcessCaptureComplete':actual,'normalGateAuthorized':False,'releaseAuthorized':False}
    raw=canonical(result);common.save(root/'retained-context-result.json',raw)
    return sha(raw),actual,len(checked)

def main():
    parser=argparse.ArgumentParser(description=__doc__);mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--prepare',action='store_true');mode.add_argument('--check-prepared',action='store_true');mode.add_argument('--case',metavar='LABEL');mode.add_argument('--finish',action='store_true')
    parser.add_argument('--context',required=True,choices=sorted(custody.CONTEXTS));parser.add_argument('--receipt',required=True);parser.add_argument('--collection',required=True);parser.add_argument('--header-sha');parser.add_argument('--playwright');parser.add_argument('--webkit');parser.add_argument('--scheduler-dir');parser.add_argument('argv',nargs=argparse.REMAINDER);a=parser.parse_args()
    # Existing scheduler cancellation sends TERM to the wrapper. Unwind
    # the shared capture's actual process-group finally instead of allowing
    # abruptly terminated wrapper to abandon the owned process.
    def cancelled(sig,frame):raise common.Hold('HOLD_RETAINED_CANCELLED')
    signal.signal(signal.SIGTERM,cancelled);signal.signal(signal.SIGINT,cancelled)
    try:
        p=contract.load()
        if a.prepare:
            need(not a.header_sha and not a.scheduler_dir and not a.argv and a.playwright and a.webkit)
            digest=prepare(p,a.context,a.receipt,a.collection,a.playwright,a.webkit)
            print(f'[normal-retained-prepared] context={a.context} header_sha={digest} HOLD_NO_NORMAL_GATE');return 0
        need(not a.playwright and not a.webkit and a.header_sha)
        if a.case:
            need(not a.scheduler_dir and a.argv[:1]==['--'])
            return run_owner(p,a.context,a.receipt,a.collection,a.header_sha,a.case,a.argv[1:])
        if a.check_prepared:
            need(not a.scheduler_dir and not a.argv);read_header(p,a.context,a.receipt,a.collection,a.header_sha,full=True);return 0
        need(a.finish and a.scheduler_dir and not a.argv)
        digest,ok,count=finish(p,a.context,a.receipt,a.collection,a.header_sha,a.scheduler_dir)
        print(f'[normal-retained-actual-capture] context={a.context} count={count} receipt_sha={digest} HOLD_NO_NORMAL_GATE')
        return 0 if ok else 1
    except (ValueError,TypeError,KeyError,UnicodeError,OSError,subprocess.SubprocessError):
        print('HOLD: retained actual process/source capture not qualified or incomplete.',file=sys.stderr);return 1
if __name__=='__main__':raise SystemExit(main())
