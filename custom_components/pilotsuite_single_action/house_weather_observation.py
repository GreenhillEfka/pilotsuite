"""One voluntarily marked native HA weather reference, no forecast or action."""
import re
from dataclasses import dataclass
from hashlib import sha256

WEATHER_LABEL = "pilotsuite_wetterreferenz"
WEATHER_LABEL_NAME = "PilotSuite Wetterreferenz"
_ENTITY = re.compile(r"weather\.[a-z0-9_]{1,128}\Z")
_REGISTRY_ID = re.compile(r"[a-f0-9]{32}\Z")
# Closed current condition vocabulary from HA Core weather/const.py.
_CONDITIONS = frozenset(("clear-night","cloudy","exceptional","fog","hail","lightning",
    "lightning-rainy","partlycloudy","pouring","rainy","snowy","snowy-rainy","sunny",
    "windy","windy-variant"))


def _exact_readable(row, *, lookup, can_read):
    entity,ident=getattr(row,"entity_id",None),getattr(row,"id",None)
    return (type(entity) is str and _ENTITY.fullmatch(entity) is not None
            and getattr(row,"domain",None)=="weather"
            and type(ident) is str and _REGISTRY_ID.fullmatch(ident) is not None
            and not getattr(row,"disabled",True) and not getattr(row,"hidden_by",None)
            and lookup(entity) is row and can_read(entity))


def _exact_label(label):
    return getattr(label,"label_id",None)==WEATHER_LABEL and getattr(label,"name",None)==WEATHER_LABEL_NAME


@dataclass(frozen=True)
class WeatherReferenceBinding:
    entity: str
    registry_id: str
    labels: frozenset
    selected: str | None
    revision: str
    # Retain exact registry objects in the bounded session proof, so process
    # identities cannot be reused if the entity/label is replaced mid-preview.
    entity_row: object
    label_row: object
    selected_row: object

    def summary(self):
        return {"entity":self.entity,"registry_id":self.registry_id,
                "present":self.selected==self.entity,"assign_available":self.selected is None,
                "remove_available":self.selected==self.entity,"revision":self.revision}

    def permits(self, desired):
        return type(desired) is bool and (self.selected is None if desired else self.selected==self.entity)

    def changed_labels(self, desired):
        if not self.permits(desired):return None
        return set(self.labels | {WEATHER_LABEL} if desired else self.labels-{WEATHER_LABEL})


def bind_weather_reference(entity, registry_id, claims, *, label, lookup, can_read):
    """Exact admin-checked registry snapshot for one reserved-label edit.

    No automatic transfer: zero direct claims permits explicit assignment;
    singleton exact current reference permits explicit removal only.
    All other labels are preserved and concurrent registry edits invalidate
    the existing connection/session-bound single-use preview.
    """
    if (type(entity) is not str or _ENTITY.fullmatch(entity) is None
            or type(registry_id) is not str or _REGISTRY_ID.fullmatch(registry_id) is None
            or not _exact_label(label) or type(claims) is not list or len(claims)>1):
        return None
    row=lookup(entity)
    if not _exact_readable(row,lookup=lookup,can_read=can_read) or row.id!=registry_id:
        return None
    marker=claims[0] if claims else None
    if marker is not None and (not _exact_readable(marker,lookup=lookup,can_read=can_read)
            or WEATHER_LABEL not in marker.labels):
        return None
    selected=marker.entity_id if marker is not None else None
    current=frozenset(row.labels)
    if (WEATHER_LABEL in current)!=(selected==entity):return None
    revision=sha256(repr((entity,registry_id,sorted(current),selected,
                getattr(marker,"id",None),id(row),id(label),id(marker))).encode()).hexdigest()
    return WeatherReferenceBinding(entity,registry_id,current,selected,revision,row,label,marker)


def project_weather_choices(candidates, claims, *, label, lookup, can_read):
    """Deliberate admin Settings catalog, exact authorized registry rows only.

    No weather State lookup, mutation or automatic marker transfer. Missing
    label is distinct from an existing but unassigned label; inaccessible or
    ambiguous marker assignments are generic conflicts.
    """
    base={"schema":"pilotsuite/house-weather-choices/1","status":"unavailable","label_status":"unknown","items":[]}
    if type(candidates) is not list or len(candidates)>128 or type(claims) is not list:
        return base
    rows=[];entities=set();ids=set()
    for row in candidates:
        if not _exact_readable(row,lookup=lookup,can_read=can_read):
            continue
        if row.entity_id in entities or row.id in ids:return base
        entities.add(row.entity_id);ids.add(row.id)
        name=getattr(row,"name",None) or getattr(row,"original_name",None)
        if type(name) is not str or not name.strip() or any(ord(char)<32 or ord(char)==127 for char in name):
            name=row.entity_id
        rows.append({"entity":row.entity_id,"registry_id":row.id,"name":name.strip()[:120],"selected":False})
    label_status="conflict"
    if label is None and not claims:label_status="missing"
    elif _exact_label(label):
        if not claims:label_status="unassigned"
        elif (len(claims)==1 and _exact_readable(claims[0],lookup=lookup,can_read=can_read)
                and WEATHER_LABEL in getattr(claims[0],"labels",()) and claims[0].entity_id in entities):
            label_status="selected"
            for item in rows:item["selected"]=item["entity"]==claims[0].entity_id
    return {**base,"status":"observed","label_status":label_status,
            "items":sorted(rows,key=lambda item:(item["name"].casefold(),item["entity"]))}


def project_house_weather(claims, *, label, lookup, can_read, state_lookup):
    """Only direct singleton marker, from the existing overview registry loop.

    All invalid, duplicate, unavailable and denied references produce the
    same unknown response, never naming inaccessible or ambiguous entities.
    No weather discovery, inherited labels, location, forecast or mood.
    """
    unknown = {"basis": "explicit_native_house_weather_reference", "status": "unknown"}
    if not _exact_label(label) or type(claims) is not list or len(claims)!=1:
        return unknown
    row=claims[0]
    if not _exact_readable(row,lookup=lookup,can_read=can_read) or WEATHER_LABEL not in getattr(row,"labels",()):
        return unknown
    entity=row.entity_id
    state=state_lookup(entity)
    if (state is None or getattr(state,"entity_id",None)!=entity
            or type(getattr(state,"state",None)) is not str
            or state.state not in _CONDITIONS
            or state.attributes.get("restored") or state.attributes.get("assumed_state")):
        return unknown
    return {**unknown,"status":"observed","entity":entity,"condition":state.state}


RAIN_SCENE_LABEL = "pilotsuite_atmosphare_regen"
RAIN_SCENE_LABEL_NAME = "PilotSuite Atmosphäre Regen"
WORK_SCENE_LABEL = "pilotsuite_absicht_arbeit"
WORK_SCENE_LABEL_NAME = "PilotSuite Absicht Arbeit"
INTENT_SCENE_LABELS = {
    "rain_atmosphere": (RAIN_SCENE_LABEL, RAIN_SCENE_LABEL_NAME),
    "work": (WORK_SCENE_LABEL, WORK_SCENE_LABEL_NAME),
}
_SCENE = re.compile(r"scene\.[a-z0-9_]{1,128}\Z")
_ANCHOR = re.compile(r"binary_sensor\.[a-z0-9_]{1,128}\Z")
_REVISION = re.compile(r"[a-f0-9]{64}\Z")


def _intent_scene_reference(anchor, claims, admitted, *, intent, label, lookup, can_read):
    """Explicit scene reference, never a scene command or mood guess.

    Claims are the current direct selected-zone marker roster; admitted
    is only the existing current native static scene inventory. Do not select
    a dashboard-only, inaccessible or ambiguous scene by its name.
    """
    marker=INTENT_SCENE_LABELS.get(intent) if type(intent) is str else None
    if (not marker or type(anchor) is not str or _ANCHOR.fullmatch(anchor) is None
            or getattr(label,"label_id",None)!=marker[0]
            or getattr(label,"name",None)!=marker[1]
            or type(claims) is not list or len(claims)!=1
            or type(admitted) is not list or len(admitted)>32):
        return None
    row=claims[0];entity=getattr(row,"entity_id",None);ident=getattr(row,"id",None)
    if (type(entity) is not str or _SCENE.fullmatch(entity) is None
            or getattr(row,"domain",None)!="scene" or getattr(row,"platform",None)!="homeassistant"
            or type(ident) is not str or _REGISTRY_ID.fullmatch(ident) is None
            or getattr(row,"disabled",True) or getattr(row,"hidden_by",None)
            or marker[0] not in getattr(row,"labels",())
            or lookup(entity) is not row or not can_read(entity)):
        return None
    matches=[item for item in admitted if type(item) is dict and item.get("entity")==entity]
    if len(matches)!=1:return None
    scene=matches[0];revision,name=scene.get("revision"),scene.get("name")
    if (type(revision) is not str or _REVISION.fullmatch(revision) is None or type(name) is not str
            or type(scene.get("targets")) is not int or not 1<=scene["targets"]<=32
            or scene.get("from_dashboard") is True):
        return None
    return {"name":name,
            "preview":{"type":"pilotsuite_single_action/scene_difference","anchor":anchor,
                       "entity":entity,"revision":revision}}


def project_rain_scene_preview(anchor, weather, claims, admitted, *, label, lookup, can_read):
    """Weather-dependent dry proposal, never a scene command or mood guess."""
    none={"basis":"explicit_zone_rain_scene_reference","status":"no_suggestion"}
    if type(weather) is not dict or weather.get("status")!="observed" or weather.get("condition") not in ("rainy","pouring"):
        return none
    reference=_intent_scene_reference(anchor,claims,admitted,intent="rain_atmosphere",label=label,lookup=lookup,can_read=can_read)
    return {**none,"status":"suggestion","condition":weather["condition"],**reference} if reference else none


def project_selected_intent(anchor, intent, claims, admitted, *, label, lookup, can_read):
    """Deliberate user choice and exact existing direct scene label; never actuation."""
    if type(intent) is not str or intent not in INTENT_SCENE_LABELS:return None
    none={"basis":"explicit_selected_zone_intent","intent":intent,"status":"no_suggestion"}
    reference=_intent_scene_reference(anchor,claims,admitted,intent=intent,label=label,lookup=lookup,can_read=can_read)
    return {**none,"status":"matched",**reference} if reference else none


def project_selected_rain_intent(anchor, claims, admitted, *, label, lookup, can_read):
    return project_selected_intent(anchor,"rain_atmosphere",claims,admitted,label=label,lookup=lookup,can_read=can_read)
