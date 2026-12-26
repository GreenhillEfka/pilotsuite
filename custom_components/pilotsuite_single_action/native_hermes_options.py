"""One fixed native read of the existing Supervisor App configuration.

No new credential store, browser secret, generic Supervisor route or token.
The caller owns live human-session proof; this read verifies it before and
after each stock Supervisor await and never caches the returned options.
"""
import asyncio
from dataclasses import dataclass,field
from hashlib import sha256
import json
from pathlib import Path
import re

from . import native_hermes_entry as entry
from .hermes_transport.hermes_models_contract import (DEFAULT_HERMES_BASE,canonical_base,valid_key,
    option_password_fingerprint,model_contains_other_password)
from .hermes_transport.hermes_manual_chat import MODEL
from .hermes_transport.hermes_catalog_tls import MAX_CA_BYTES
from .hermes_transport import hermes_native_contract as gate

SLUG='0d79c5e8_pilotsuite'
REPOSITORY='0d79c5e8'
REPOSITORY_URL='https://github.com/GreenhillEfka/pilotsuite'
SUPERVISOR_VERSION='2026.12.4'
EXPECTED_APP_VERSION=gate.NATIVE_HERMES_APP_VERSION
SOCKET=Path('/run/supervisor/api/supervisor.sock')
READ_TIMEOUT=4
OTHER_PASSWORD_FIELDS=('styx_assist_key','styx_assist_hermes_key','styx_litellm_key')


@dataclass(frozen=True)
class AppProfile:
    status:str
    model:str
    password:str=field(repr=False)
    ca:str=field(repr=False)
    revision:str=field(repr=False)
    other_password_fingerprints:tuple=field(repr=False)


def profile_from_options(options):
    """Project only the existing dedicated fields, never echo a raw record."""
    try:
        if type(options) is not dict or not {'styx_hermes_catalog_url','styx_hermes_catalog_key','styx_hermes_manual_enabled'}<=options.keys():
            return None  # Redacted/missing options is not a trusted empty setup.
        origin=options['styx_hermes_catalog_url']
        key=options['styx_hermes_catalog_key']
        enabled=options['styx_hermes_manual_enabled']
        ca=options.get('styx_hermes_catalog_ca','')
        model=options.get('styx_hermes_manual_profile','')
        # Only transient digests of the known other password values leave
        # this stock options read; preserve their field order for revalidation.
        other_passwords=tuple(option_password_fingerprint(options.get(name)) for name in OTHER_PASSWORD_FIELDS)
        if (type(origin) is not str or canonical_base(origin)!=DEFAULT_HERMES_BASE or
                type(key) is not str or key and (not valid_key(key) or
                re.fullmatch(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',key) or
                any(key==options.get(name) for name in OTHER_PASSWORD_FIELDS)) or
                type(enabled) is not bool or type(model) is not str or
                model and (not MODEL.fullmatch(model) or '://' in model or bool(key) and key in model or
                model_contains_other_password(model,other_passwords) or
                re.fullmatch(r'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+',model)) or
                type(ca) is not str or len(ca)>MAX_CA_BYTES or not ca.isascii() or
                ca and not (ca.strip().startswith('-----BEGIN CERTIFICATE-----') and ca.strip().endswith('-----END CERTIFICATE-----'))):
            return None
        status='not_configured' if not key else 'manual_disabled' if not enabled else 'model_unselected' if not model else 'configured'
        revision=sha256(json.dumps([SLUG,REPOSITORY,EXPECTED_APP_VERSION,origin,key,ca,enabled,model,other_passwords],
                                   separators=(',',':')).encode()).hexdigest()
        return AppProfile(status,model,key,ca,revision,other_passwords)
    except (ValueError,TypeError,AttributeError,RecursionError):return None


def stock_supervisor_client(hass):
    """Existing pinned Core Unix transport only; never construct a token."""
    try:
        if 'hassio' not in hass.config.components:return None
        from aiohttp import UnixConnector,DummyCookieJar
        from aiohasupervisor import SupervisorClient
        from aiohasupervisor.models import InstalledAddonComplete,AddonState
        from homeassistant.components.hassio import get_supervisor_client
        from homeassistant.components.hassio.handler import (get_supervisor_connection,
            KEY_SUPERVISOR_CONNECTION,KEY_SUPERVISOR_CLIENT)
        if KEY_SUPERVISOR_CONNECTION not in hass.data or KEY_SUPERVISOR_CLIENT not in hass.data:return None
        connection=get_supervisor_connection(hass)
        session=connection.session
        if (connection.unix_socket!=SOCKET or str(connection.base_url)!='http://localhost' or
                session.closed or not isinstance(session.connector,UnixConnector) or
                Path(session.connector.path)!=SOCKET or not isinstance(session.cookie_jar,DummyCookieJar)):
            return None
        client=get_supervisor_client(hass)
        # Pinned aiohasupervisor 0.11.0: both stock singleton wrappers must
        # refer to the exact same Unix-only session, never a foreign client.
        if (type(client) is not SupervisorClient or client._client.session is not session or
                client._client.unix_socket!=SOCKET or client._client.api_host!='http://localhost' or
                client._client.source!='core/aiohasupervisor'):return None
        return client,InstalledAddonComplete,AddonState.STARTED
    except Exception:return None


async def read_app_profile(hass,source,current):
    """Bounded exact installed App snapshot for one actual current human."""
    async def exact():
        return (entry.available(hass,source) and not entry.matching_entries(hass) and
                (await current()) is True and entry.available(hass,source) and not entry.matching_entries(hass))
    try:
        async with asyncio.timeout(READ_TIMEOUT):
            if not await exact():return None
            stock=stock_supervisor_client(hass)
            if stock is None:return None
            client,info_type,started=stock
            supervisor=await client.supervisor.info()
            if (not await exact() or supervisor.version!=SUPERVISOR_VERSION or
                    supervisor.healthy is not True or supervisor.supported is not True):return None
            info=await client.addons.addon_info(SLUG)
            if (not await exact() or type(info) is not info_type or info.slug!=SLUG or
                    info.repository!=REPOSITORY or info.url!=REPOSITORY_URL or info.version!=EXPECTED_APP_VERSION or
                    info.state is not started or info.available is not True):return None
            return profile_from_options(info.options)
    except Exception:return None
