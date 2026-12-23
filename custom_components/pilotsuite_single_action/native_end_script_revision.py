"""Content identity of the loaded, role-tagged native end script.

Core script/config reads the loaded ScriptEntity.raw_config on the two
reviewed versions; the loader compares that raw_config on reload. This
is not an effects/causality proof or authority for unattended execution.
"""
from hashlib import sha256
import json
from math import isfinite
import re

CORE_PINS=frozenset(('2026.12.2','2026.12.3'))
_RESERVED=frozenset(('turn_on','turn_off','toggle','reload'))
_MAX_CONFIG_NODES=8192
_MAX_CONFIG_BYTES=256*1024


def content_revision(raw, blueprint):
    """Strict bounded JSON, preserving mapping order (variable order matters)."""
    if not isinstance(raw,dict) or not isinstance(raw.get('sequence'),(list,dict)) or not raw['sequence']:
        return None
    if blueprint is not None and not isinstance(blueprint,dict):return None
    remaining=_MAX_CONFIG_NODES
    chars=_MAX_CONFIG_BYTES
    def check(value,depth):
        nonlocal remaining,chars
        remaining-=1
        if remaining<0 or depth>40:return False
        if value is None or type(value) is bool:return True
        if isinstance(value,str):
            chars-=len(value)
            return chars>=0
        if type(value) is int:return value.bit_length()<=256
        if type(value) is float:return isfinite(value)
        if isinstance(value,list):return all(check(item,depth+1) for item in value)
        if isinstance(value,dict):
            return all(isinstance(key,str) and check(key,depth+1) and check(item,depth+1)
                       for key,item in value.items())
        return False
    try:
        if not check([raw,blueprint],0):return None
        encoded=json.dumps([raw,blueprint],ensure_ascii=False,allow_nan=False,separators=(',',':')).encode('utf-8')
        if len(encoded)>_MAX_CONFIG_BYTES:return None
        return sha256(encoded).hexdigest()
    except (TypeError,ValueError,RecursionError,OverflowError):
        return None


def loaded_end_script_revision(hass,entry):
    """Find the exact registered original; never read disk/draft or guess a script."""
    from homeassistant.const import __version__ as core_version
    from homeassistant.components.script.entity import ScriptEntity
    from homeassistant.core import SupportsResponse
    if core_version not in CORE_PINS:return None
    entity=entry.entity_id
    service=entry.unique_id
    # Named script services are registered by unique_id, not a mutable entity
    # registry ID. The existing dispatch uses the entity suffix: deny a rename
    # rather than accidentally dispatch another script under that suffix.
    if (not isinstance(entity,str) or not isinstance(service,str)
            or not re.fullmatch(r'[a-z0-9_]{1,220}',service) or service in _RESERVED
            or entity!='script.'+service):return None
    try:
        component=hass.data.get('script')
        loaded=component.get_entity(entity) if component else None
        if (type(loaded) is not ScriptEntity or loaded.hass is not hass
                or loaded.entity_id!=entity or loaded.unique_id!=service
                or loaded.available is not True or loaded.is_on is not False
                or not hass.services.has_service('script',service)):
            return None
        # Core named script services bind the original ScriptEntity handler.
        # Inspect the public per-domain registry snapshot; never invoke or
        # emulate the private handler. A replaced same-named service is not
        # the reviewed native script. The normal Executor still calls Core.
        registered=hass.services.async_services_for_domain('script').get(service)
        handler=registered.job.target if registered else None
        if (handler is None or registered.supports_response is not SupportsResponse.OPTIONAL
                or getattr(handler,'__self__',None) is not loaded
                or getattr(handler,'__func__',None) is not ScriptEntity._service_handler):
            return None
        return content_revision(loaded.raw_config,loaded.raw_blueprint_inputs)
    except (AttributeError,TypeError,ValueError,KeyError,RuntimeError):
        return None
