"""Generate a small SOURCE artifact for an isolated Supervisor test, not a release."""
import argparse
from hashlib import sha256
import json
import os
import stat
from pathlib import Path
import re
import subprocess

ROOT=Path(__file__).resolve().parents[1]
OPTION='private_maintenance_public_binding'
CONFIRM='private_maintenance_confirmed_revision'
BASE='ghcr.io/home-assistant/base-python:3.14-alpine3.24-2026.06.1@sha256:f5a3334bf992c36fbf2d1a0fbd7138cc5689967c1f98e3982111195be273eb76'
FILES=('pilotsuite/__init__.py','pilotsuite/stable_presentation_publisher.py','pilotsuite/stable_private_maintenance.py',
       'pilotsuite/stable_private_enrollment.py','pilotsuite/stable_private_retirement.py','pilotsuite/core/__init__.py',
       'pilotsuite/core/savepoint_summary.py','pilotsuite/core/selections.py','pilotsuite/web/project-wiki.html',
       'pilotsuite/web/native-presentation-layout.json','requirements-amd64.lock')


def git_blob(commit,path):
    return subprocess.check_output(['git','-C',str(ROOT),'show',commit+':pilotsuite/'+path],stderr=subprocess.DEVNULL)


def encoded(value):return (json.dumps(value,ensure_ascii=True,sort_keys=True,separators=(',',':'))+'\n').encode()


def generate(commit,run_id,destination):
    if not re.fullmatch('[a-f0-9]{40}',commit) or not re.fullmatch('[a-f0-9]{32}',run_id):raise ValueError('exact fixture source/run')
    destination=Path(destination).resolve()
    if destination.name!='ps_pair_fixture' or destination.is_relative_to(ROOT) or destination.exists():raise ValueError('fresh separate fixture directory required')
    parent=destination.parent.stat()
    if not stat.S_ISDIR(parent.st_mode) or stat.S_IMODE(parent.st_mode)!=0o700 or parent.st_uid!=os.geteuid():raise ValueError('private owned temporary parent required')
    source=subprocess.check_output(['git','-C',str(ROOT),'rev-parse','--verify',commit+'^{commit}'],stderr=subprocess.DEVNULL).decode().strip()
    if source!=commit:raise ValueError('exact source required')
    payload={name:git_blob(commit,name) for name in FILES}
    version=re.search(rb'^VERSION = "(0\.1\.0-alpha\.[1-9][0-9]{0,3})"$',payload['pilotsuite/__init__.py'],re.M)
    if not version or b'PUBLISHER_READY=False' not in payload['pilotsuite/stable_presentation_publisher.py']:raise ValueError('unexpected source gate')
    version=version.group(1).decode()
    descriptor={'fixture_only':True,'slug':'local_ps_pair_fixture','hostname':'local-ps-pair-fixture','source_commit':commit,'app_version':version,'run_id':run_id}
    manifest={'name':'PilotSuite Pairing TEST Fixture','description':'Disposable pairing diagnostic only, never production',
              'version':version,'slug':'ps_pair_fixture','arch':['amd64'],'startup':'application','boot':'manual','init':False,
              'stage':'experimental','apparmor':True,'host_network':False,'homeassistant_api':False,'hassio_api':False,
              'auth_api':False,'ingress':False,'map':[],'discovery':['pilotsuite_single_action'],
              'options':{OPTION:'',CONFIRM:''},'schema':{OPTION:'str',CONFIRM:'str'}}
    payload['config.yaml']=encoded(manifest)
    payload['fixture.json']=encoded(descriptor)
    # The receipt binds every source member, including the fixture-only hook,
    # to the same immutable Git object. Never read a dirty worktree hook.
    try:
        payload['fixture_start.py']=subprocess.check_output(
            ['git','-C',str(ROOT),'show',commit+':scripts/supervisor_private_fixture_start.py'],stderr=subprocess.DEVNULL)
    except subprocess.CalledProcessError:
        raise ValueError('reviewed source lacks fixture hook') from None
    payload['Dockerfile']=f'''FROM {BASE}
ARG BUILD_VERSION="{version}"
ARG BUILD_ARCH="amd64"
LABEL io.hass.version="${{BUILD_VERSION}}" io.hass.type="app" io.hass.arch="${{BUILD_ARCH}}" io.hass.name="PilotSuite Pairing TEST Fixture" io.hass.description="Disposable fixture only"
WORKDIR /opt/ps-test-fixture
COPY requirements-amd64.lock ./requirements-amd64.lock
RUN test "${{BUILD_ARCH}}" = amd64 && command -v openssl && pip --isolated install --no-index --no-cache-dir --only-binary=:all: --require-hashes --requirement requirements-amd64.lock
COPY pilotsuite ./pilotsuite
COPY fixture_start.py fixture.json ./
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 8444
CMD ["python3","/opt/ps-test-fixture/fixture_start.py"]
'''.encode()
    payload['fixture-receipt.json']=encoded({'fixture_only':True,'source_commit':commit,'app_version':version,
        'supervisor_proof':False,'human_authority_proof':False,'members':{k:sha256(v).hexdigest() for k,v in sorted(payload.items())}})
    destination.mkdir(mode=0o700,parents=False,exist_ok=False)
    for name,value in sorted(payload.items()):
        target=destination/name;target.parent.mkdir(parents=True,exist_ok=True)
        with target.open('xb') as file:file.write(value)
        target.chmod(0o600)
    return destination


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--commit',required=True);parser.add_argument('--run-id',required=True);parser.add_argument('--output',required=True)
    args=parser.parse_args()
    generate(args.commit,args.run_id,args.output)
    print('Disposable source artifact generated; Supervisor and human authority unproven.')
