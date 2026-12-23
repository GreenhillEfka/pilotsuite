"""Entry source copied ONLY into the separate disposable test image.

No CLI options, no credentials, no Supervisor calls or automatic enrollment.
The future hosted harness must prove actual container/process and Core actor.
"""
import json
import logging
import os
from pathlib import Path
import re
import socket
import stat
from types import SimpleNamespace
from uuid import uuid4

FIXTURE_HOST='local-ps-pair-fixture'
FIXTURE_SLUG='local_ps_pair_fixture'
ROOT=Path('/opt/ps-test-fixture')
DATA=Path('/data')
RUN=Path('/run/ps-pair-fixture')
OPTION='private_maintenance_public_binding'
CONFIRM='private_maintenance_confirmed_revision'
MAX_BYTES=131072


def pairs(items):
    result={}
    for key,value in items:
        if key in result:raise ValueError('duplicate')
        result[key]=value
    return result


def read_object(path,limit):
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as file:
        info=os.fstat(file.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink!=1 or not 1<=info.st_size<=limit:raise ValueError('file')
        raw=file.read(limit+1)
        if len(raw)!=info.st_size:raise ValueError('size')
        value=json.loads(raw,object_pairs_hook=pairs)
        if type(value) is not dict:raise ValueError('object')
        return value


def descriptor_valid(value):
    return (type(value) is dict and set(value)=={'fixture_only','slug','hostname','source_commit','app_version','run_id'}
            and value['fixture_only'] is True and value['slug']==FIXTURE_SLUG and value['hostname']==FIXTURE_HOST
            and type(value['source_commit']) is str and re.fullmatch('[a-f0-9]{40}',value['source_commit'])
            and type(value['run_id']) is str and re.fullmatch('[a-f0-9]{32}',value['run_id'])
            and type(value['app_version']) is str and re.fullmatch(r'0\.1\.0-alpha\.[1-9][0-9]{0,3}',value['app_version']))


def public_fields_only(value):
    if (type(value) is not dict or set(value)!={OPTION,CONFIRM}
            or type(value[OPTION]) is not str or type(value[CONFIRM]) is not str):return 'invalid'
    if value[OPTION]==value[CONFIRM]=='':return 'blank'
    if not 1<=len(value[OPTION])<=32768 or not re.fullmatch('[a-f0-9]{64}',value[CONFIRM]):return 'invalid'
    return 'candidate'


def create_private_json(path,value):
    with os.fdopen(os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o600),'w',encoding='ascii') as file:
        json.dump(value,file,sort_keys=True,separators=(',',':'));file.flush();os.fsync(file.fileno())


def main():
    # The source-tree copy is intentionally non-runnable. No arbitrary data or
    # manifest path; actual image placement/hostname must be independently proven.
    if Path(__file__).resolve()!=ROOT/'fixture_start.py' or socket.gethostname()!=FIXTURE_HOST:
        raise ValueError('fixture environment unavailable')
    descriptor=read_object(ROOT/'fixture.json',2048)
    if not descriptor_valid(descriptor) or DATA.resolve()!=DATA or not DATA.is_dir():raise ValueError('fixture descriptor')
    delivered=read_object(DATA/'options.json',MAX_BYTES)
    phase=public_fields_only(delivered)
    if phase=='invalid':raise ValueError('fixture options')
    from pilotsuite import VERSION,stable_presentation_publisher as publisher,stable_private_maintenance as private
    from pilotsuite import stable_private_enrollment as enrollment,stable_private_retirement as retirement
    if VERSION!=descriptor['app_version'] or publisher.PUBLISHER_READY is not False:raise ValueError('fixture source')
    # Only this explicit test process substitutes the fixed TEST identity.
    publisher.HOST=FIXTURE_HOST;publisher.SLUG=FIXTURE_SLUG;publisher.PUBLISHER_READY=True
    settings=SimpleNamespace(canonical_build=True,data_dir=DATA,options_path=DATA/'options.json')
    marker=DATA/'ps-test-run.json';children=set(os.listdir(DATA))
    if children=={'options.json'} and phase=='blank':
        create_private_json(marker,descriptor)
        identity=publisher.provision_identity(DATA,confirmed=True)
    else:
        if not children<={'options.json','ps-test-run.json',publisher.IDENTITY_DIR,retirement.DIRECTORY} or read_object(marker,2048)!=descriptor:
            raise ValueError('not owned fixture data')
        identity=publisher.load_identity(DATA)
    if identity is None:raise ValueError('fixture identity')
    if phase=='candidate' and enrollment.enrollment_from_options(settings) is None:raise ValueError('invalid public candidate')
    # Delivering data is NOT consent. Never initialize/apply retirement in
    # startup; only a previously independently admitted ledger can open mTLS.
    admitted=retirement.current(settings)
    async def synthetic_rows():return [{'valid':True,'scope':'pilotsuite_zone_configuration','created_at':'2026-01-01T00:00:00+00:00'}]
    candidate=private.create_private_maintenance_application(settings,version=VERSION,enrollment=admitted,
        current_enrollment=lambda:retirement.current(settings),read_rows=synthetic_rows) if admitted else publisher.create_presentation_application(settings,version=VERSION)
    if candidate is None:raise ValueError('fixture candidate')
    app,context=candidate
    from aiohttp import web
    generation=uuid4().hex
    async def started(_app):
        RUN.mkdir(mode=0o700,parents=False,exist_ok=True)
        info=RUN.lstat()
        if not stat.S_ISDIR(info.st_mode) or stat.S_IMODE(info.st_mode)!=0o700 or info.st_uid!=os.geteuid() or len(list(RUN.iterdir()))>=32:
            raise ValueError('fixture receipt directory')
        create_private_json(RUN/(generation+'.json'),{'fixture_only':True,'source_commit':descriptor['source_commit'],'run_id':descriptor['run_id'],
            'boot_generation':generation,'options_public_fields_valid':True,'private_candidate_prepared':admitted is not None,
            'supervisor_proof':False,'human_authority_proof':False})
    # Test harness verifies actual container generation and socket externally;
    # this startup receipt alone cannot establish either kind of proof.
    app.on_startup.append(started)
    logging.disable(logging.CRITICAL)  # fixed diagnostic outcomes only; never raw options/request data
    web.run_app(app,host='0.0.0.0',port=publisher.PORT,ssl_context=context,access_log=None,print=None)


if __name__=='__main__':
    try:main()
    except Exception:raise SystemExit('Disposable fixture start unavailable') from None
