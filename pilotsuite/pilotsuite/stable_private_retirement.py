"""Dormant durable App-side retirement fence for private maintenance pairing.

One atomic local metadata record, not another database or a user profile.
No startup hook, config UI, network, enrollment API, or automatic acceptance of
changed Supervisor options. All mutations require explicit reviewed CAS input.
"""
from contextlib import contextmanager
from hashlib import sha256
import fcntl
import json
import os
import secrets
import ssl
import stat
from . import stable_private_enrollment as options
from . import stable_private_maintenance as private
from . import stable_presentation_publisher as publisher

DIRECTORY='stable-private-maintenance-retirement'
RECORD='retirement.json'
LOCK='lock'
SCHEMA='pilotsuite/private-maintenance-retirement/1'
LIMIT=32


def _pair(value):
    return (type(value) is dict and set(value)=={'revision','client_sha256'}
            and all(type(x) is str and private.DIGEST.fullmatch(x) for x in value.values()))


def _valid(value):
    if (type(value) is not dict or set(value)!={'schema','installation','instance','generation','active','retired'}
            or value['schema']!=SCHEMA or not all(type(value[k]) is str and private.HEX32.fullmatch(value[k]) for k in ('installation','instance'))
            or type(value['generation']) is not int or not 1<=value['generation']<=2*LIMIT+1
            or type(value['retired']) is not list or len(value['retired'])>LIMIT
            or not all(_pair(row) for row in value['retired'])):return False
    active=value['active'];retired=value['retired']
    if active is not None and (not _pair(active) or len(retired)>=LIMIT):return False
    rows=retired+([active] if active is not None else [])
    return all(len({row[key] for row in rows})==len(rows) for key in ('revision','client_sha256'))


def _entry(candidate):return {'revision':candidate.revision,'client_sha256':candidate.client_sha256}


def _identity(settings,candidate):
    """The independently accepted current App instance/leaf, not an option alone."""
    identity=publisher.load_identity(settings.data_dir)
    if identity is None or identity.instance!=candidate.app_instance:return False
    leaf=(identity.directory/'server.pem').read_text('ascii')
    return sha256(ssl.PEM_cert_to_DER_cert(leaf)).hexdigest()==candidate.server_sha256


@contextmanager
def _locked(settings,*,initialize=False):
    if settings.canonical_build is not True:raise ValueError('not canonical App')
    parent=os.open(settings.data_dir,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        if initialize:
            os.mkdir(DIRECTORY,0o700,dir_fd=parent);os.fsync(parent)
        directory=os.open(DIRECTORY,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=parent)
    finally:os.close(parent)
    try:
        info=os.fstat(directory)
        if info.st_uid!=os.geteuid() or stat.S_IMODE(info.st_mode)!=0o700:raise ValueError('unsafe retirement directory')
        flags=os.O_RDWR|os.O_NOFOLLOW|os.O_NONBLOCK
        if initialize:flags|=os.O_CREAT|os.O_EXCL
        lock=os.open(LOCK,flags,0o600,dir_fd=directory)
        try:
            info=os.fstat(lock)
            if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.geteuid() or stat.S_IMODE(info.st_mode)!=0o600 or info.st_nlink!=1:raise ValueError('unsafe retirement lock')
            fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
            if set(os.listdir(directory))!=({LOCK} if initialize else {LOCK,RECORD}):raise ValueError('missing or unexpected retirement record')
            yield directory
        finally:os.close(lock)
    finally:os.close(directory)


def _read(directory):
    value=json.loads(publisher._private_file(directory,RECORD),object_pairs_hook=options.pairs)
    if not _valid(value):raise ValueError('invalid retirement record')
    return value


def _write(directory,value):
    if not _valid(value):raise ValueError('invalid retirement change')
    # Same private fsync/replace pattern as existing App provider persistence;
    # additionally persist the containing directory for crash durability.
    name='.pending-'+secrets.token_hex(16)
    fd=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=directory)
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as file:
            json.dump(value,file,sort_keys=True,separators=(',',':'),allow_nan=False);file.flush();os.fsync(file.fileno())
        os.replace(name,RECORD,src_dir_fd=directory,dst_dir_fd=directory);os.fsync(directory)
    finally:
        try:os.unlink(name,dir_fd=directory)
        except FileNotFoundError:pass


def _receipt(value):
    return {'generation':value['generation'],'revision':value['active']['revision'] if value['active'] else None}


def status(settings):
    """Explicit read-only metadata, no options/credentials or enrollment."""
    try:
        with _locked(settings) as directory:return _receipt(_read(directory))
    except (OSError,ValueError,TypeError,UnicodeError,RecursionError):return None


def initialize(settings,*,confirmed_revision):
    """Explicit first creation only. Existing/missing/corrupt record not repaired.

    The operator must independently establish first-ever enrollment. Absence
    of the entire directory is not proof of no earlier enrollment (backup loss).
    """
    candidate=options.enrollment_from_options(settings)
    try:
        if candidate is None or confirmed_revision!=candidate.revision or not _identity(settings,candidate):return None
        with _locked(settings,initialize=True) as directory:
            if options.enrollment_from_options(settings)!=candidate:return None
            value={'schema':SCHEMA,'installation':candidate.installation,'instance':candidate.app_instance,'generation':1,'active':_entry(candidate),'retired':[]}
            _write(directory,value);return _receipt(value)
    except (OSError,ValueError,TypeError,UnicodeError,ssl.SSLError):return None


def current(settings):
    """Options and durable current exact pairing must agree; no automatic admit."""
    try:
        with _locked(settings) as directory:
            value=_read(directory);candidate=options.enrollment_from_options(settings)
            if candidate is None or value['active'] is None or value['installation']!=candidate.installation or value['instance']!=candidate.app_instance or value['active']!=_entry(candidate) or not _identity(settings,candidate):return None
            return candidate
    except (OSError,ValueError,TypeError,UnicodeError,RecursionError,ssl.SSLError):return None


def apply(settings,*,operation,expected_generation,expected_revision,confirmed_revision):
    """Explicit rotation/revocation on known ledger generation and prior revision."""
    if operation not in ('admit','revoke') or type(expected_generation) is not int:return None
    try:
        with _locked(settings) as directory:
            value=_read(directory);receipt=_receipt(value);old=value['active'];retired=value['retired']
            if expected_generation!=receipt['generation'] or expected_revision!=receipt['revision']:return None
            if operation=='admit':
                candidate=options.enrollment_from_options(settings)
                if (candidate is None or confirmed_revision!=candidate.revision or value['installation']!=candidate.installation
                        or value['instance']!=candidate.app_instance or not _identity(settings,candidate)):return None
                new=_entry(candidate)
                if any(row['revision']==new['revision'] or row['client_sha256']==new['client_sha256'] for row in retired+([old] if old else [])):return None
                # Always reserve space to revoke a currently active credential.
                if len(retired)+(1 if old else 0)>=LIMIT:return None
                if options.enrollment_from_options(settings)!=candidate:return None
            else:
                if old is None or confirmed_revision!=old['revision']:return None
                new=None
            next_value={**value,'generation':value['generation']+1,'active':new,'retired':retired+([old] if old else [])}
            _write(directory,next_value);return _receipt(next_value)
    except (OSError,ValueError,TypeError,UnicodeError,ssl.SSLError):return None
