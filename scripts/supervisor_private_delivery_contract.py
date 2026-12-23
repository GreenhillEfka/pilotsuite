"""OFFLINE contract for a future disposable Supervisor delivery fixture.

Not imported by production App/Core, no network/filesystem/credentials,
no real-mode fallback. It cannot establish the provenance of any supplied
observation. See supervisor_private_delivery_fixture.md before real hosting.
"""
from dataclasses import dataclass
import json
import re
import sys

from pilotsuite import stable_private_enrollment as options
from pilotsuite import stable_private_maintenance as private

SUPERVISOR_VERSION='2026.12.4'
CORE_VERSIONS=frozenset(('2026.12.2','2026.12.3'))
FIXTURE_SLUG='local_ps_pair_fixture'
FIXTURE_HOST='local-ps-pair-fixture'
OPTIONS_PATH='/data/options.json'
MAX_BYTES=131072
_SOURCE=re.compile(r'[a-f0-9]{40}\Z')
_VERSION=re.compile(r'0\.1\.0-alpha\.[1-9][0-9]{0,3}\Z')


@dataclass(frozen=True)
class FixtureObservation:
    # Narrow public scalar projection from future trusted harness; NEVER
    # pass entire Supervisor info/options/env responses into this object.
    supervisor_version:str
    core_version:str
    source_commit:str
    app_version:str
    slug:str
    hostname:str
    run_id:str
    boot_generation:str
    app_instance:str
    server_sha256:str
    state:str
    detached:bool
    fixture_only:bool


def _valid_observation(item,*,core_version,source_commit,app_version,run_id):
    return (type(item) is FixtureObservation and item.fixture_only is True
            and item.detached is False and item.state=='started'
            and item.supervisor_version==SUPERVISOR_VERSION
            and type(core_version) is str and core_version in CORE_VERSIONS and item.core_version==core_version
            and type(source_commit) is str and _SOURCE.fullmatch(source_commit) and item.source_commit==source_commit
            and type(app_version) is str and _VERSION.fullmatch(app_version) and item.app_version==app_version
            and item.slug==FIXTURE_SLUG and item.hostname==FIXTURE_HOST
            and type(run_id) is str and private.HEX32.fullmatch(run_id) and item.run_id==run_id
            and type(item.boot_generation) is str and private.HEX32.fullmatch(item.boot_generation)
            and type(item.app_instance) is str and private.HEX32.fullmatch(item.app_instance)
            and type(item.server_sha256) is str and private.DIGEST.fullmatch(item.server_sha256))


def _public_offer(encoded,confirmed):
    if (type(encoded) is not str or not 1<=len(encoded)<=32768
            or type(confirmed) is not str or not private.DIGEST.fullmatch(confirmed)):
        return None
    try:
        # Reuse the existing production public-field parser and exact
        # enrollment validation. No identity keys, provider or actor options.
        value=json.loads(encoded,object_pairs_hook=options.pairs)
        if (type(value) is not dict or set(value)!=options.FIELDS
                or value['schema']!=private.SCHEMA or value['revision']!=confirmed):
            return None
        candidate=private.Enrollment(**{key:item for key,item in value.items() if key!='schema'})
        return candidate if private.checked_enrollment(candidate) else None
    except (ValueError,TypeError,UnicodeError,RecursionError,OverflowError):
        return None


def prepare_fixture_options(observation,*,core_version,source_commit,app_version,run_id,offer,confirmed):
    """Return only exact public fields for future TEST App, never send them."""
    if not _valid_observation(observation,core_version=core_version,source_commit=source_commit,
                              app_version=app_version,run_id=run_id):
        return None
    candidate=_public_offer(offer,confirmed)
    if (candidate is None or candidate.app_instance!=observation.app_instance
            or candidate.server_sha256!=observation.server_sha256):
        return None
    # A separate, minimal test fixture manifest must admit exactly these two
    # fields. Production config does not. No base options/secret merging.
    return {'options':{options.OPTION:offer,options.CONFIRM:confirmed}}


def check_fixture_delivery(before,after,*,core_version,source_commit,app_version,run_id,
                           offer,confirmed,delivered_options):
    """Compare supplied public bytes + generation; explicitly NOT provenance."""
    result={'status':'offline_contract_unresolved','supervisor_proof':False,'human_authority_proof':False}
    expected=prepare_fixture_options(before,core_version=core_version,source_commit=source_commit,
        app_version=app_version,run_id=run_id,offer=offer,confirmed=confirmed)
    if (expected is None or not _valid_observation(after,core_version=core_version,source_commit=source_commit,
            app_version=app_version,run_id=run_id) or after.boot_generation==before.boot_generation
            or after.app_instance!=before.app_instance or after.server_sha256!=before.server_sha256
            or type(delivered_options) is not bytes or not 1<=len(delivered_options)<=MAX_BYTES):
        return result
    try:
        delivered=json.loads(delivered_options.decode('utf-8','strict'),object_pairs_hook=options.pairs)
        if type(delivered) is not dict or set(delivered)!={options.OPTION,options.CONFIRM}:
            return result
        candidate=_public_offer(delivered[options.OPTION],delivered[options.CONFIRM])
        if candidate is None or delivered!=expected['options']:
            return result
    except (ValueError,TypeError,UnicodeError,RecursionError,OverflowError):
        return result
    # Do NOT return bytes, cert, revision, identifiers, full options or any
    # arbitrary value. A coherent caller-supplied receipt is still not proof.
    result['status']='offline_contract_matches'
    return result


if __name__=='__main__':
    # No CLI real mode and no env configuration escape hatch. A separate
    # trusted hosted fixture is required before actual Supervisor proof.
    sys.exit('Actual Supervisor delivery unavailable: offline contract only.')
