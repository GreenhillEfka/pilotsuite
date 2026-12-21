"""Exact native read-only helper projection for reviewed cap-comparison scopes."""
from collections.abc import Mapping
from copy import deepcopy
from datetime import datetime, timezone
import re

from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components.input_boolean import InputBoolean
from homeassistant.components.input_number import InputNumber
from homeassistant.components.timer import Timer
from homeassistant.helpers import area_registry as ar,device_registry as dr,entity_registry as er,label_registry as lr

from .afterrun_cap_scope import MODEL,project_cap_scope
from .automation_yaml import revision
from .native_afterrun_loaded_sources import attest_loaded_cap_sources
from .parameters import native_component,whole
from .native_afterrun_recorder import ReviewedRecorderScope, read_native_reviewed_rows
from .native_afterrun_recorder_inputs import recorder_inputs

_PATH="action/0/choose/6/sequence/0"
_AXES=("baseline","maximum","occupied_step_minutes","extra_per_step")
_ROLE_DOMAINS={"source":"binary_sensor","latch":"input_boolean","usage_timer":"timer","timer":"timer"}
_NATIVE={"input_number":InputNumber,"input_boolean":InputBoolean,"timer":Timer}
_STATES={"binary_sensor":{"on","off"},"input_boolean":{"on","off"},"timer":{"active","idle","paused"}}


def _entity(value,domain):
    return isinstance(value,str) and re.fullmatch(domain+r"\.[a-z0-9_]{1,128}",value)


def _fingerprint(row,state,device,live):
    attr=state.attributes
    return [row.id,row.entity_id,row.platform,row.unique_id,row.area_id,sorted(row.labels),
            getattr(device,"id",None),sorted(getattr(device,"labels",())),getattr(live,"unique_id",None),
            [attr.get(key) for key in ("min","max","step","unit_of_measurement")]]


def project_native_cap_helpers(hass,user,scope,review):
    if (not user or not user.is_active or not user.is_admin or user.system_generated
        or not isinstance(review,Mapping) or review.get("model")!=MODEL
        or type(scope) is not tuple or len(scope)!=4 or scope[3]!=_PATH or scope!=review.get("scope")):
        return None
    loaded=attest_loaded_cap_sources(hass,user,scope,review)
    if not loaded:return None
    anchor,rule,helper,_=scope
    registry=er.async_get(hass)
    roots=[row for row in registry.entities.values() if row.domain=="binary_sensor" and "habitus_zone" in row.labels]
    zone=registry.async_get(anchor)
    area=ar.async_get(hass).async_get_area(zone.area_id) if zone and zone.area_id else None
    if not area:return None
    labels=lr.async_get(hass)
    tags={tag for tag in zone.labels&area.labels if tag!="habitus_zone" and labels.async_get_label(tag)}
    if len(tags)!=1:return None
    tag=next(iter(tags))
    known_zone_tags=set().union(*(row.labels for row in roots))-{"habitus_zone"}
    if any(row.id!=zone.id and tag in row.labels for row in roots):return None
    devices=dr.async_get(hass)

    def authorized(entity,domain,*,global_macro=False):
        if not _entity(entity,domain) or not user.permissions.check_entity(entity,POLICY_READ):
            return None
        row,state=registry.async_get(entity),hass.states.get(entity)
        if (not row or row.entity_id!=entity or row.domain!=domain or row.disabled or row.hidden_by
            or row.entity_category is not None or not row.unique_id or not state
            or state.attributes.get("restored") or state.attributes.get("assumed_state")
            or ("entity_id" in state.attributes)):
            return None
        device=devices.async_get(row.device_id) if row.device_id else None
        if row.device_id and (not device or device.disabled_by):return None
        own=(row.labels|set(getattr(device,"labels",())))&known_zone_tags
        # The global axis is accepted only from the reviewed macro and only
        # when not assigned to a zone; never borrow a helper from another zone.
        if (global_macro and (own or row.labels&{"habitus_zone"})) or (not global_macro and own!={tag}):
            return None
        live=None
        if domain in _NATIVE:
            component=native_component(hass,domain)
            live=component.get_entity(entity) if component else None
            if (row.platform!=domain or type(live) is not _NATIVE[domain]
                or live.hass is not hass or live.entity_id!=entity or live.unique_id!=row.unique_id):
                return None
            if domain=="input_number":
                attr=state.attributes
                if (whole(state.state)!=whole(live.native_value)
                    or tuple(attr.get(k) for k in ("min","max","step","unit_of_measurement"))!=
                    (live.native_min_value,live.native_max_value,live.native_step,live.native_unit_of_measurement)):
                    return None
            elif live.state!=state.state:
                return None
        if domain in _STATES and state.state not in _STATES[domain]:return None
        return _fingerprint(row,state,device,live),state

    entities={anchor,rule}
    identities=[]
    for role,domain in _ROLE_DOMAINS.items():
        entity=review.get(role)
        if not _entity(entity,domain) or entity in entities:return None
        owned=authorized(entity,domain)
        if not owned:return None
        identities.append(owned[0])
        entities.add(entity)
    axes=review.get("helpers")
    if not isinstance(axes,Mapping) or set(axes)!=set(_AXES) or axes["maximum"]!=helper:return None
    helpers={}
    for role in _AXES:
        entity=axes[role]
        global_macro=role=="extra_per_step"
        if not _entity(entity,"input_number") or entity in entities:return None
        checked=authorized(entity,"input_number",global_macro=global_macro)
        if not checked:return None
        proof,state=checked
        attr=state.attributes
        if attr.get("unit_of_measurement")!="min":return None
        low,high,step,value=tuple(whole(attr.get(k)) for k in ("min","max","step"))+(whole(state.state),)
        if (None in (low,high,step,value) or not low<=value<=high or not 1<=step<=high-low
            or (value-low)%step):return None
        helpers[role]=dict(entity=entity,value=value,revision=revision(proof),available=True,
            authority="reviewed_global_macro" if global_macro else "native_zone")
        if role=="maximum":helpers[role]["grid"]=(low,high,step)
        entities.add(entity)
    current={**loaded,"scope":scope,"timer":review["timer"],"helpers":helpers,
             "scoped_entities":frozenset(entities-{axes["extra_per_step"]}),
             "revision":revision((loaded["revision"],identities))}
    return current if project_cap_scope(scope,review,current,
        readable=lambda entity:user.permissions.check_entity(entity,POLICY_READ)) else None


class NativeCapCapabilitySource:
    """Only explicit reviewed descriptors, with optional bounded read callbacks."""

    def __init__(self,hass,reviews,*,read_eligible=None,read_recorder_inputs=None):
        if type(reviews) not in (tuple,list) or len(reviews)>64:
            raise ValueError("review list must be explicit and bounded")
        self.hass=hass
        self.reviews={}
        for review in reviews:
            scope=review.get("scope") if isinstance(review,Mapping) else None
            if (type(scope) is not tuple or len(scope)!=4 or scope[3]!=_PATH
                or not all(isinstance(s,str) for s in scope) or scope in self.reviews):
                raise ValueError("review scope must be canonical and unique")
            self.reviews[scope]=deepcopy(review)
        self.read_eligible=read_eligible
        self.read_recorder_inputs=read_recorder_inputs or self._read_native_recorder_inputs

    async def _read_native_recorder_inputs(self,user,proof):
        if not isinstance(proof,Mapping) or type(scope:=proof.get("scope")) is not tuple:
            return None
        review=self.reviews.get(scope)
        if not review or type(guards:=review.get("recorder_guards")) is not tuple:
            return None
        current=project_native_cap_helpers(self.hass,user,scope,review)
        if not current or project_cap_scope(scope,review,current,
                readable=lambda entity:user.permissions.check_entity(entity,POLICY_READ))!=proof:
            return None
        binding=ReviewedRecorderScope(scope,review["source"],review["timer"],review["latch"],
                                      review["usage_timer"],guards,tuple(review["helpers"][axis] for axis in _AXES))
        batch=await read_native_reviewed_rows(self.hass,user,binding,policy_read=POLICY_READ,
                                             get_now=lambda:datetime.now(timezone.utc))
        # The reader clips to the active Recorder run. In-run gaps remain possible,
        # so the resulting projection is indicative only, never a recommendation.
        return recorder_inputs(binding,batch,known_discontinuities=())

    async def list_scopes(self,user,anchor):
        if not user or not user.is_admin or not _entity(anchor,"binary_sensor"):
            return ()
        return tuple(scope for scope in self.reviews if scope[0]==anchor)

    async def read_scope(self,user,scope):
        review=self.reviews.get(scope) if type(scope) is tuple else None
        if not review:return None
        current=project_native_cap_helpers(self.hass,user,scope,review)
        return (deepcopy(review),current) if current else None
