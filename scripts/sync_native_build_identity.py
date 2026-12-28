"""Deterministic source stamps, not a runtime measurement or release attestation.

The backend stamp covers reviewed Python and manifest/service metadata.
The frontend stamp covers every approved other native ZIP member. Its entry
reports a package identity, not proof of bytes loaded from browser caches.
The App copies the expectation, and contributes no digest inputs. Runtime
never rereads the package, invokes Git or contacts an external service.
"""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import re
import runpy

ROOT=Path(__file__).resolve().parents[1]
MEMBERS=runpy.run_path(str(Path(__file__).with_name('native_package_members.py')))
DOMAIN=Path(MEMBERS['PREFIX'])
APP_MODEL=Path('pilotsuite/pilotsuite/web/workspace-model.js')
APP_ZONE=Path('pilotsuite/pilotsuite/web/app-panel/zone-v27.js')
ZERO='0'*64
BACKEND=re.compile(rb'^NATIVE_BACKEND_BUILD = "[a-f0-9]{64}"$',re.M)
TUPLE=re.compile(rb'const PS_NATIVE_BUILD=Object\.freeze\(\{"version":"[0-9.]+","protocol":[0-9]+,"backend":"[a-f0-9]{64}","frontend":"[a-f0-9]{64}"\}\);')
SOURCE_TUPLE=re.compile(rb'^'+TUPLE.pattern+rb'$',re.M)


def replace_once(content,pattern,replacement):
    if len(pattern.findall(content))!=1:raise ValueError('missing/ambiguous generated build marker')
    return pattern.sub(lambda _:replacement,content,count=1)


def backend_identity(records):
    digest=sha256(b'PilotSuite native backend source v1\0')
    for name,content in sorted(records.items()):
        if name=='native.py':content=replace_once(content,BACKEND,b'NATIVE_BACKEND_BUILD = "'+ZERO.encode()+b'"')
        digest.update(name.encode('utf-8')+b'\0'+str(len(content)).encode()+b'\0'+content)
    return digest.hexdigest()


def marker(version,protocol,backend,frontend):
    return ('const PS_NATIVE_BUILD=Object.freeze('+json.dumps(dict(version=version,protocol=protocol,backend=backend,frontend=frontend),separators=(',',':'))+');').encode()


# Track only one historical, byte-identical candidate. Older installed hosts
# continue to run without this tool; arbitrary v1/unstamped packaging is refused.
V1_REPRODUCIBLE={'af1d0e2ec67f8cabd668e11175ad3e2a0d51ed65': '0.1.10'}


def frontend_identity(records):
    digest=sha256(b'PilotSuite native frontend ZIP source v2\0')
    for name,content in sorted(records.items()):
        if MEMBERS['classify'](name)!='frontend':
            continue
        if name=='zone.js':
            # Normalize only the producer's self-hash field, leaving the
            # version/protocol/backend fields and every other byte intact.
            found=SOURCE_TUPLE.findall(content)
            if len(found)!=1:raise ValueError('missing/ambiguous generated build marker')
            producer=found[0]
            empty=re.sub(rb'("frontend":")[a-f0-9]{64}(")',lambda m:m[1]+ZERO.encode()+m[2],producer,count=1)
            content=replace_once(content,SOURCE_TUPLE,empty)
        digest.update(name.encode('utf-8')+b'\0'+str(len(content)).encode()+b'\0'+content)
    return digest.hexdigest()


def source_stamps(records, *, historical_commit=None):
    MEMBERS['validate_records'](records,historical_commit=historical_commit)
    native=records['native.py'];version=json.loads(records['manifest.json'])['version']
    protocol=int(re.search(rb'^NATIVE_CONTROL_PROTOCOL = ([0-9]+)$',native,re.M).group(1))
    if not re.fullmatch(r'\d+\.\d+\.\d+',version) or not 1<=protocol<=999:raise ValueError('invalid native version/protocol')
    backend=backend_identity({name:value for name,value in records.items() if MEMBERS['classify'](name)=='backend'})
    entry=replace_once(records['zone.js'],SOURCE_TUPLE,marker(version,protocol,backend,ZERO))
    if historical_commit is None:
        frontend=frontend_identity({**records,'zone.js':entry})
    else:
        if V1_REPRODUCIBLE.get(historical_commit)!=version:
            raise ValueError('unsupported historical native package')
        frontend=sha256(b'PilotSuite native zone entry source v1\0'+entry).hexdigest()
    return replace_once(native,BACKEND,b'NATIVE_BACKEND_BUILD = "'+backend.encode()+b'"'),marker(version,protocol,backend,frontend)


def expected(root=ROOT):
    records=MEMBERS['collect_worktree'](root)
    native,stamp=source_stamps(records)
    zone=replace_once(records['zone.js'],SOURCE_TUPLE,stamp)
    app_model=(root/APP_MODEL).read_bytes()
    app_zone=(root/APP_ZONE).read_bytes()
    model=replace_once(app_model,TUPLE,stamp)
    projected_zone=zone.replace(b"import('/pilotsuite-single-action/",b"import('./")
    if (b"PS_APP_PANEL_BUILD" in app_model or b"PS_APP_PANEL_BUILD" in app_zone
            or (root/APP_MODEL.parent.parent/'app_asset_identity.json').exists()):
        helper=runpy.run_path(str(Path(__file__).with_name('app_panel_identity.py')))
        web=helper['read_app_web_assets'](root/APP_MODEL.parent)
        if web.get('workspace-model.js')!=app_model or web.get('app-panel/zone-v27.js')!=app_zone:
            raise ValueError('App source changed during canonical projection')
        if b"PS_APP_PANEL_BUILD" not in app_model or b"PS_APP_PANEL_BUILD" not in app_zone:
            raise ValueError('Missing App panel generation marker')
        package=root/APP_MODEL.parent.parent
        reviewed=helper['reviewed_panel_manifest'](helper['read_regular_app_asset'](package/'panel_assets.py'))
        panel={name.removeprefix('app-panel/'):value for name,value in web.items() if name.startswith('app-panel/')}
        if set(panel)!=set(reviewed['PANEL_ASSETS'])|set(reviewed['PANEL_DATA_ASSETS']):
            raise ValueError('Unexpected App panel asset inventory')
        for name,expected_hash in reviewed['PANEL_DATA_SHA256'].items():
            if sha256(panel[name]).hexdigest()!=expected_hash:
                raise ValueError('Unexpected App static data asset checksum')
        version=None
        if (package/'__init__.py').exists():
            versions=re.findall(rb'^VERSION = "([^"]+)"$',helper['read_regular_app_asset'](package/'__init__.py'),re.M)
            if len(versions)!=1:raise ValueError('Missing App package version')
            version=versions[0].decode('ascii')
        model,projected_zone=helper['project_decorated_app_panel'](zone,model,app_zone,web,version)
    return {DOMAIN/'native.py':native, DOMAIN/'zone.js':zone, APP_MODEL:model, APP_ZONE:projected_zone}


def sync(check,root=ROOT):
    projection=expected(root)
    for name,content in projection.items():
        path=root/name
        if path.read_bytes()==content:continue
        if check:raise SystemExit(f'Stale generated native build identity: {name}')
        path.write_bytes(content)
    print('Verified deterministic native backend and frontend ZIP source identities.')
    return projection


if __name__=='__main__':
    parser=ArgumentParser(description=__doc__);mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check',action='store_true');mode.add_argument('--write',action='store_true')
    sync(parser.parse_args().check)
