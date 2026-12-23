"""Dormant public-only App options contract for private maintenance enrollment.

No product manifest/route/startup wiring. A Supervisor-delivered options file
may contain only independently compared public certificate/identity fields.
"""
import json
from . import stable_private_maintenance as private

OPTION='private_maintenance_public_binding'
CONFIRM='private_maintenance_confirmed_revision'
FIELDS={'schema','installation','app_instance','server_sha256','client_ca','client_ca_sha256','client_sha256','revision'}


def pairs(items):
    out={}
    for key,value in items:
        if key in out:raise ValueError('duplicate field')
        out[key]=value
    return out


def enrollment_from_options(settings):
    """Existing canonical options file only; no secret, endpoint or actor."""
    if settings.canonical_build is not True:return None
    try:
        with settings.options_path.open('rb') as file:raw=file.read(131073)
        if len(raw)>131072:return None
        options=json.loads(raw,object_pairs_hook=pairs)
        if type(options) is not dict:return None
        encoded=options.get(OPTION);confirmed=options.get(CONFIRM)
        if type(encoded) is not str or not 1<=len(encoded)<=32768 or type(confirmed) is not str:return None
        public=json.loads(encoded,object_pairs_hook=pairs)
        if type(public) is not dict or set(public)!=FIELDS or public['schema']!=private.SCHEMA or confirmed!=public['revision']:return None
        enrollment=private.Enrollment(**{key:value for key,value in public.items() if key!='schema'})
        return enrollment if private.checked_enrollment(enrollment) else None
    except (OSError,ValueError,TypeError,UnicodeError,RecursionError):return None
