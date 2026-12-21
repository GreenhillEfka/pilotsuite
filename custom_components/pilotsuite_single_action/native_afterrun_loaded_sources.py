"""Read-only pinned-Core evidence for a specifically reviewed cap macro/rule."""
from collections.abc import Mapping
from copy import deepcopy
from hashlib import sha256
import re

from homeassistant.const import __version__ as CORE_VERSION
from jinja2 import Environment,TemplateSyntaxError,nodes

from .automation_yaml import revision
from .native_automation_identity import native_automation_identity

_PATH="action/0/choose/6/sequence/0"
_PROFILE="fp2_occupancy_steps_v1"
_FILE=re.compile(r"(?:[a-zA-Z0-9_-]+/){0,4}[a-zA-Z0-9_-]+\.jinja\Z")
_MACRO=re.compile(r"[a-zA-Z_][a-zA-Z0-9_]{0,80}\Z")
_HASH=re.compile(r"[a-f0-9]{64}\Z")
_AXES={"baseline","maximum","occupied_step_minutes","extra_per_step"}
_LIMIT=64_000
_EXTERNAL=(nodes.Include,nodes.Import,nodes.FromImport,nodes.Extends)


def _transport_import(duration,file,name):
    if not isinstance(duration,str) or len(duration)>_LIMIT:return False
    tree=Environment().parse(duration)
    dependencies=tuple(tree.find_all(_EXTERNAL))
    if len(dependencies)!=1:return False
    dependency=dependencies[0]
    if (type(dependency) is not nodes.FromImport or type(dependency.template) is not nodes.Const
        or dependency.template.value!=file or len(dependency.names)!=1):return False
    binding=dependency.names[0]
    alias=binding if binding==name else binding[1] if (
        isinstance(binding,tuple) and len(binding)==2 and binding[0]==name) else None
    return bool(alias and any(type(call.node) is nodes.Name and call.node.name==alias
                for call in tree.find_all(nodes.Call)))


def attest_loaded_cap_sources(hass,user,scope,review):
    """Provide only the internal proof expected by project_cap_scope.

    The caller must supply a server-owned independently reviewed descriptor.
    The effective Home Assistant loader memory is read synchronously; do not
    evaluate a template, fall back to a file or create a missing loader.
    """
    if (CORE_VERSION!='2026.12.2' or not user or not user.is_active or not user.is_admin or user.system_generated
        or not isinstance(review,Mapping) or type(scope) is not tuple or len(scope)!=4
        or scope!=review.get("scope") or scope[3]!=_PATH):
        return None
    from homeassistant.components.automation.const import DATA_COMPONENT
    from homeassistant.components.automation.entity import AutomationEntity
    from homeassistant.helpers.template import HassLoader,_HASS_LOADER

    anchor,rule,helper,_=scope
    if any(not isinstance(item,str) or not re.fullmatch(domain+r"\.[a-z0-9_]{1,128}",item)
           for item,domain in zip(scope[:3],('binary_sensor','automation','input_number'),strict=True)):
        return None
    file,name,approved=(review.get(k) for k in ("macro_file","macro_name","macro_sha256"))
    axes=review.get("helpers")
    if (not isinstance(file,str) or len(file)>160 or not _FILE.fullmatch(file)
        or not isinstance(name,str) or not _MACRO.fullmatch(name)
        or not isinstance(approved,str) or not _HASH.fullmatch(approved)
        or not isinstance(axes,Mapping) or set(axes)!=_AXES or axes.get("maximum")!=helper):
        return None
    identity=native_automation_identity(hass,user,anchor,rule)
    component=hass.data.get(DATA_COMPONENT)
    active=component.get_entity(rule) if component else None
    if (not identity or type(active) is not AutomationEntity or active.hass is not hass
        or active.entity_id!=rule or active.unique_id!=identity[-1]
        or active.raw_blueprint_inputs is not None or identity[-1]!=review.get("native_rule_id")):
        return None
    config=active.raw_config
    if (not isinstance(config,Mapping) or config!=review.get("config")
        or config.get("id")!=identity[-1]):
        return None
    loader=hass.data.get(_HASS_LOADER)
    if type(loader) is not HassLoader:return None
    source=loader.sources.get(file)
    if not isinstance(source,str) or len(source)>_LIMIT:return None
    try:
        if sha256(source.encode("utf-8")).hexdigest()!=approved:return None
        duration=config["actions"][0]["choose"][6]["sequence"][0]["data"]
        if (not isinstance(duration,Mapping) or duration!=review.get("duration_data")
            or not _transport_import(duration.get("duration"),file,name)):return None
        tree=Environment().parse(source)
        if any(tree.find_all(_EXTERNAL)) or sum(type(node) is nodes.Macro and node.name==name for node in tree.body)!=1:
            return None
        return dict(config=deepcopy(config),native_rule_id=identity[-1],revision=revision(config),
                    verified_macro=dict(profile=_PROFILE,revision=approved,axis_helpers=dict(axes)))
    except (TemplateSyntaxError,KeyError,IndexError,TypeError,ValueError):
        return None
