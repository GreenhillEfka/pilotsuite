#!/usr/bin/env python3
"""Private source preview: bind exact five existing synthetic screenshot outputs.

No subprocess, browser, upload, checkout write, scheduler or normal gate. The
qualified ordinary collector alone binds source, tools, actual child process
and logs. This helper preserves the immutable descriptor and captures bytes
from only a newly owned output directory created for its existing occurrence.
"""
from dataclasses import dataclass
from pathlib import Path
import hashlib, json, os, re, stat, struct, tempfile, zlib
import ordinary_context as ordinary

PLAN_SHA = '24cddc53492e63bc29e3b7b58a4a997efa71b583e679605f5d486137be9d3068'
# Reviewed archive-only adapter correction on exact eabae5d3. All five
# screenshot descriptors are unchanged; preserve historical map pin separately.
CURRENT_ADAPTER_SHA='43b371906bb927da2bdb05db32c3cbd254c1cdf958203fb8daf455c505eca514'
PRIOR_ADAPTER_SHA='8ddf73ce322ed0e7ca1a6b4e8610a9305bf8738f072398f59ddefab9d31b62f3'
IDS = ('browser:ordinary-07:001','browser:ordinary-08:002','browser:ordinary-09:003',
       'browser:ordinary-10:004','browser:ordinary-13:007')
COUNTS = (10,2,2,2,9)
OUT_ENV='PILOTSUITE_SCREENSHOTS'
FORBIDDEN_SELECTORS=('PILOTSUITE_LIGHT_ONLY','PILOTSUITE_LIGHT_RESTART','PILOTSUITE_LIGHT_FIXTURE_DIR',
                     'PILOTSUITE_ZONE_DETAIL_STOCK','PILOTSUITE_ZONE_TEST_INGRESS','PILOTSUITE_TEST_INGRESS',
                     'PILOTSUITE_BROWSER_ENGINE','PILOTSUITE_WEBKIT_PATH','PILOTSUITE_CHROMIUM')
MAX_FILE=32*1024*1024
MAX_TOTAL=128*1024*1024
MAX_INFLATED=128*1024*1024
PNG=b'\x89PNG\r\n\x1a\n'
HEX=re.compile(r'[a-f0-9]{64}\Z')
FILE=re.compile(r'[a-z0-9][a-z0-9-]*\.png\Z')
_TOKEN=object()


def require(value):
    if not value: raise ValueError('HOLD_ORDINARY_SCREENSHOT_CUSTODY')


def sha(raw): return hashlib.sha256(raw).hexdigest()


def plan():
    raw=Path(__file__).with_name('ordinary-screenshot-source-map.json').read_bytes()
    require(sha(raw)==PLAN_SHA)
    q=json.loads(raw);rows=q['occurrences']
    require(q['schema']=='pilotsuite-normal-ordinary-screenshot-source-impact/1' and not q['normalGateAuthorized'] and not q['releaseAuthorized'] and not q['runtimeVerified'])
    require(tuple(r['id'] for r in rows)==IDS and tuple(r['expectedPNGCount'] for r in rows)==COUNTS)
    names=[n for r in rows for n in r['expectedFlatFilenames']]
    require(len(names)==len(set(names))==25 and all(FILE.fullmatch(n) for n in names) and sorted(names)==q['exactDisjointFlatExpectedSuccessNames'])
    require(q['existingUXArtifactOnly']=={'condition':'always()','job':'browser','name':'usability-review','path':'ui-review/*.png','retentionDays':7,'uses':'actions/upload-artifact@v4'})
    require(q['ordinaryContextAdapterSHA256']==PRIOR_ADAPTER_SHA and sha(Path(ordinary.__file__).read_bytes())==CURRENT_ADAPTER_SHA)
    return {r['id']:r for r in rows}


def describe(semantic, occurrence_id):
    require(type(occurrence_id) is str and occurrence_id in IDS)
    spec=plan()[occurrence_id];row=ordinary.describe(semantic,occurrence_id)
    require(row['job']=='browser' and row['context']==spec['sourceContext']=='current-app' and row['sourceOrigin']==spec['sourceOrigin']=='current')
    require(row['step']==spec['ordinaryStep'] and row['wholeStepSHA256']==spec['wholeStepSHA256'] and row['originalCommand']==spec['originalCommand'])
    require(row['argv']==tuple(spec['originalCommand'].split()) and row['envSet']==spec['originalEnv']=={OUT_ENV:'ui-review'} and row['collector']=='single')
    require(row['sourcePins']==spec['sourcePins'] and row['artifactDelivery'] is False and row['normalGateAuthorized'] is False)
    pins=dict(row['sourcePins'])
    for path,pin in spec['additionalExactSupportPins'].items():
        require(path not in pins or pins[path]==pin);pins[path]=pin
    return {'occurrence':row,'expectedNames':tuple(spec['expectedFlatFilenames']),
            'sourcePins':pins,'forbiddenInheritedSelectors':FORBIDDEN_SELECTORS,
            'outputEnvironmentKey':OUT_ENV,'originalLogicalOutput':'ui-review',
            'normalGateAuthorized':False,'releaseAuthorized':False}


def canonical_directory(path):
    p=Path(path);require(p.is_absolute() and p.resolve(strict=True)==p)
    fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        info=os.fstat(fd);require(info.st_uid==os.geteuid() and stat.S_ISDIR(info.st_mode) and stat.S_IMODE(info.st_mode)==0o700)
        linked=os.stat(p,follow_symlinks=False);require((linked.st_dev,linked.st_ino)==(info.st_dev,info.st_ino))
        return fd,(info.st_dev,info.st_ino)
    except BaseException:os.close(fd);raise


@dataclass(frozen=True)
class _Output:
    occurrence_id: str
    receipt: str
    workspace: str
    parent: str
    parent_identity: tuple
    path: str
    path_identity: tuple
    names: tuple
    _token: object


def _fresh_output(spec,receipt,workspace,collector_root):
    work=Path(workspace);require(work.is_absolute() and work.resolve(strict=True)==work and work.is_dir())
    parent=Path(collector_root);fd,identity=canonical_directory(parent)
    try:
        require(parent!=work and not parent.is_relative_to(work))
        path=Path(tempfile.mkdtemp(prefix='ordinary-synthetic-png-',dir=parent))
        child,child_identity=canonical_directory(path)
        try:require(not os.listdir(child) and path.parent==parent and not path.is_relative_to(work))
        finally:os.close(child)
        require((os.stat(parent,follow_symlinks=False).st_dev,os.stat(parent,follow_symlinks=False).st_ino)==identity)
        return _Output(spec['occurrence']['id'],receipt,str(work),str(parent),identity,str(path),child_identity,spec['expectedNames'],_TOKEN)
    finally:os.close(fd)


def _source_before_after(semantic,bound):
    require(type(bound) is dict and 'group' not in bound and type(bound.get('receipt')) is str)
    meta=ordinary.recheck(semantic,bound);spec=describe(semantic,bound['occurrence']['id']);require(spec['occurrence']==bound['occurrence'])
    work=Path(meta['workspace']);require(str(work)==bound['before']['workspace'] and work.resolve(strict=True)==work)
    for rel,pin in spec['sourcePins'].items():
        f=work/rel;require(f.resolve(strict=True)==f and f.is_file() and sha(f.read_bytes())==pin)
    return spec,str(work)


def prepare_output(semantic,bound,private_collector_root):
    """Use only the external ordinary collector's exact existing bound context."""
    spec,workspace=_source_before_after(semantic,bound)
    return _fresh_output(spec,bound['receipt'],workspace,private_collector_root)


def output_environment(binding,selected_child_environment):
    # The existing qualified collector constructs the full environment; this
    # helper returns ONE overlay. Never inherit a branch-changing selector.
    require(type(binding) is _Output and binding._token is _TOKEN and type(selected_child_environment) is dict)
    require(not any(k in selected_child_environment for k in FORBIDDEN_SELECTORS))
    require(selected_child_environment.get(OUT_ENV) in (None,'ui-review'))
    parent,pi=canonical_directory(binding.parent)
    try:
        require(pi==binding.parent_identity and Path(binding.path).parent==Path(binding.parent))
        child,ci=canonical_directory(binding.path)
        try:require(ci==binding.path_identity and not os.listdir(child))
        finally:os.close(child)
    finally:os.close(parent)
    return {OUT_ENV:binding.path}


def png_record(raw):
    require(type(raw) is bytes and 0<len(raw)<=MAX_FILE and raw.startswith(PNG))
    pos=8;header=None;data=[];seen=set();idat=False;ended=False;gamma=None;chroma=None;srgb=False
    # Deliberately narrow expected Chromium screenshot encoding: opaque RGB
    # or RGBA, 8 bits per channel, sequential rows. No claim to implement
    # all valid PNGs. Unsupported formats or metadata are HOLD for actual
    # source qualification, never silently accepted or converted.
    allowed={b'IHDR',b'IDAT',b'IEND',b'sRGB',b'gAMA',b'cHRM',b'pHYs'}
    srgb_chroma=(31270,32900,64000,33000,30000,60000,15000,6000)
    while pos<len(raw):
        require(not ended and pos+12<=len(raw))
        n=struct.unpack_from('>I',raw,pos)[0];kind=raw[pos+4:pos+8];end=pos+12+n
        require(end<=len(raw) and kind in allowed)
        body=raw[pos+8:pos+8+n];crc=struct.unpack_from('>I',raw,pos+8+n)[0]
        require(zlib.crc32(kind+body)&0xffffffff==crc)
        if kind==b'IHDR':
            require(header is None and pos==8 and n==13)
            w,h,depth,color,compression,filter_,interlace=struct.unpack('>IIBBBBB',body)
            require(1<=w<=32768 and 1<=h<=32768 and w*h<=32*1024*1024 and depth==8 and color in (2,6) and compression==filter_==interlace==0)
            stride=w*(3 if color==2 else 4)+1;length=stride*h;require(length<=MAX_INFLATED)
            header=(w,h,stride,length)
        else:require(header is not None)
        if kind==b'IDAT':idat=True;data.append(body)
        elif kind==b'IEND':require(n==0 and idat and end==len(raw));ended=True
        elif kind!=b'IHDR':
            # Exact harmless optional color/density chunks, each once and
            # before image data. No PLTE/tRNS/indexed/grayscale/ICC/text/EXIF.
            require(not idat)
            if kind==b'sRGB':require(n==1 and body[0]<=3);srgb=True
            elif kind==b'gAMA':require(n==4);gamma=struct.unpack('>I',body)[0];require(gamma>0)
            elif kind==b'cHRM':
                require(n==32);chroma=struct.unpack('>8I',body)
                require(all(x>0 and y>0 and x+y<=100000 for x,y in zip(chroma[::2],chroma[1::2],strict=True)))
            elif kind==b'pHYs':
                require(n==9);dx,dy,unit=struct.unpack('>IIB',body);require(dx>0 and dy>0 and unit in (0,1))
        if kind!=b'IDAT':require(kind not in seen);seen.add(kind)
        pos=end
    require(ended and header is not None and data and sum(map(len,data))>0)
    if srgb:require(gamma in (None,45455) and chroma in (None,srgb_chroma))
    w,h,stride,length=header
    try:
        stream=zlib.decompressobj();pixels=stream.decompress(b''.join(data),length+1)
    except zlib.error:raise ValueError('HOLD_ORDINARY_SCREENSHOT_CUSTODY') from None
    require(len(pixels)==length and stream.eof and not stream.unused_data and not stream.unconsumed_tail and all(pixels[i]<=4 for i in range(0,length,stride)))
    return {'bytes':len(raw),'width':w,'height':h,'sha256':sha(raw)}

def _same_file(a,b):
    return (a.st_dev,a.st_ino,a.st_uid,a.st_mode,a.st_nlink,a.st_size,a.st_mtime_ns,a.st_ctime_ns)==(b.st_dev,b.st_ino,b.st_uid,b.st_mode,b.st_nlink,b.st_size,b.st_mtime_ns,b.st_ctime_ns)


def _read_complete(binding):
    require(type(binding) is _Output and binding._token is _TOKEN and binding.occurrence_id in IDS)
    expected=tuple(plan()[binding.occurrence_id]['expectedFlatFilenames']);require(binding.names==expected)
    parent,pi=canonical_directory(binding.parent)
    try:
        require(pi==binding.parent_identity and Path(binding.path).parent==Path(binding.parent))
        child,ci=canonical_directory(binding.path)
        try:
            require(ci==binding.path_identity and sorted(os.listdir(child))==sorted(expected))
            records={};file_stats={};total=0
            for name in sorted(expected):
                pre=os.stat(name,dir_fd=child,follow_symlinks=False)
                require(stat.S_ISREG(pre.st_mode) and pre.st_uid==os.geteuid() and pre.st_nlink==1 and 0<pre.st_size<=MAX_FILE)
                total+=pre.st_size;require(total<=MAX_TOTAL)
                fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=child)
                try:
                    require(_same_file(pre,os.fstat(fd)))
                    with os.fdopen(os.dup(fd),'rb') as f:raw=f.read(MAX_FILE+1)
                    post=os.fstat(fd);require(_same_file(pre,post) and len(raw)==pre.st_size)
                    require(_same_file(post,os.stat(name,dir_fd=child,follow_symlinks=False)))
                    records[name]=png_record(raw);file_stats[name]=post
                finally:os.close(fd)
            require(sorted(os.listdir(child))==sorted(expected))
            require(all(_same_file(file_stats[name],os.stat(name,dir_fd=child,follow_symlinks=False)) for name in expected))
            require((os.stat(binding.path,follow_symlinks=False).st_dev,os.stat(binding.path,follow_symlinks=False).st_ino)==ci)
            require((os.stat(binding.parent,follow_symlinks=False).st_dev,os.stat(binding.parent,follow_symlinks=False).st_ino)==pi)
            return records
        finally:os.close(child)
    finally:os.close(parent)


def inspect_output(semantic,bound,binding,process):
    """Finite private inventory only. Actual process/source seal is external."""
    spec,workspace=_source_before_after(semantic,bound)
    require(type(binding) is _Output and binding._token is _TOKEN and binding.receipt==bound['receipt'] and binding.workspace==workspace and binding.occurrence_id==spec['occurrence']['id'])
    require(type(process) is dict and set(process)=={'exitCode','signal','timedOut','cleanupConfirmed','skipCount','rawLogSha256'})
    require(type(process['exitCode']) is int and process['exitCode']==0 and process['signal'] is None and process['timedOut'] is False and process['cleanupConfirmed'] is True and type(process['skipCount']) is int and process['skipCount']==0 and type(process['rawLogSha256']) is str and HEX.fullmatch(process['rawLogSha256']))
    records=_read_complete(binding)
    _source_before_after(semantic,bound)
    return {'status':'COMPLETE_SYNTHETIC_PNG_BYTES_NOT_RUNTIME_SEAL','occurrenceId':binding.occurrence_id,'files':records,'rawLogSha256':process['rawLogSha256'],
            'normalGateAuthorized':False,'releaseAuthorized':False,'runtimeVerified':False,'artifactDelivery':False}
