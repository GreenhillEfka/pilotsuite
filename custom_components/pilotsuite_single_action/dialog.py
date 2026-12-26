"""Styx room answers run only on a real, current HA user connection. No service calls."""
import re
import unicodedata
from hashlib import sha256
import json
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from .parameters import brightness

WORDS = {'light':r'licht(?:er)?|leuchten?|lampen?|beleuchtung|helligkeit|dimm\w*',
         'switch':r'schalter|steckdosen?', 'fan':r'ventilator(?:en)?', 'media_player':'medienplayer',
         'climate':'heizung|thermostat', 'cover':'rollladen', 'vacuum':'sauger|staubsauger'}

# These are explicit measurement intents, not a setting/brightness command.
MEASUREMENTS={
    'temperature':(r'(?:raum)?temperatur(?:en|wert)?','Temperatur',{'°C','°F'}),
    'humidity':(r'luftfeucht(?:e|igkeit)|feuchte|feuchtigkeit','Luftfeuchtigkeit',{'%'}),
    'illuminance':(r'lux|beleuchtungsstärke|lichtstärke|helligkeits(?:mess)?wert','Beleuchtungsstärke',{'lx','lux'}),
    'coverage':(r'raumausleuchtung|(?:raum)?beleuchtungsgrad','Raumausleuchtung (gemeldeter Referenzwert)',{'%'}),
}
_ACTION_WORDS=r'(?:schalt|stell|setz|änder|dimm|einschalt|ausschalt|erhöh|senk|regulier)\w*'



def tokens(value):
    return re.findall(r'[^\W_]+',unicodedata.normalize('NFKC',value).casefold())


def matches(query,name):
    parts=tokens(name)
    return bool(parts) and any(query[i:i+len(parts)]==parts for i in range(len(query)))


def reply(code,text,choices=None):
    return {'code':code,'answer':text+' Kein Geräteauftrag.','choices':choices or []}


def denied():
    return reply('read_denied','Die Leserechte reichen für diese Auskunft nicht aus.')


def changed():
    return reply('changed','Die Auswahl hat sich geändert. Bitte erneut prüfen.')


def visible_rooms(hass,registry,user):
    devices=dr.async_get(hass);areas=ar.async_get(hass)
    def readable(row):return user.permissions.check_entity(row.entity_id,POLICY_READ)
    def device(row):return devices.async_get(row.device_id) if row.device_id else None
    markers=[e for e in registry.entities.values() if e.domain=='binary_sensor' and 'habitus_zone' in e.labels]
    visible=[e for e in markers if readable(e)]
    rooms=[]
    for e in visible:
        if e.disabled or e.hidden_by or not e.unique_id:continue
        area=areas.async_get_area(e.area_id or getattr(device(e),'area_id',None))
        if not area or not lr.async_get(hass).async_get_label('habitus_zone'):continue
        tags={t for t in area.labels & e.labels if t!='habitus_zone' and lr.async_get(hass).async_get_label(t)}
        if len(tags)!=1:continue
        tag,=tags
        if sum(tag in a.labels for a in markers)!=1:continue
        state=hass.states.get(e.entity_id)
        if not state or state.attributes.get('device_class') not in ('presence','occupancy') or (e.device_id and (not device(e) or device(e).disabled_by)):continue
        name=area.name
        if not name or not name.isprintable() or len(name)>120:continue
        rooms.append((name,e,tag,state))
    return markers,visible,rooms


def scoped_presence_example(hass,registry,user,anchor):
    """Offer text only for the same unique native mapping the answer uses."""
    _,_,rooms=visible_rooms(hass,registry,user)
    scoped=[room for room in rooms if room[1].entity_id==anchor]
    if len(scoped)!=1:return None
    name=scoped[0][0]
    draft=f'„{name}“: Ist das Präsenzsignal aktiv?'
    query=tokens(draft)
    if any(re.fullmatch(pattern,word) for pattern in WORDS.values() for word in query):
        return None
    exact=[room for room in rooms if matches(query,room[0])]
    return {'area':name,'draft':draft} if exact==scoped else None


def measurement_answer(hass,registry,user,room,kind):
    """Use only the existing current reference reading and exact canonical zone ownership."""
    from .native import workspace_readings,workspace_sensors
    from math import isfinite
    name,anchor,_,_=room
    unavailable=lambda:reply('measurement_unavailable',f'{name}: Kein eindeutiger aktueller Messwert bestätigt.')
    # Resolve the original source through both existing projections; never
    # select a different reading by removing an ambiguous/shared candidate.
    try:
        rows=[row for row in workspace_readings(hass,registry,user,anchor.entity_id) if row.get('kind')==kind]
        if len(rows)!=1:return unavailable()
        row,=rows;entity=row.get('entity')
        readable=workspace_sensors(hass,registry,user,anchor.entity_id)
        source=registry.async_get(entity)
        if not source or source.entity_id!=entity:return unavailable()
        areas=ar.async_get(hass);devices=dr.async_get(hass);labels=lr.async_get(hass)
        # Other anchors may share a generic label such as Habitus Status.
        # Only a conclusively non-zone overlap can be ignored; an unresolved
        # foreign owner or a true second zone assignment remains ambiguous.
        for marker in registry.entities.values():
            if 'habitus_zone' not in marker.labels:continue
            if marker.entity_id==anchor.entity_id:continue
            overlap=(marker.labels & source.labels)-{'habitus_zone'}
            if not overlap:continue
            if marker.domain!='binary_sensor':return unavailable()
            device=devices.async_get(marker.device_id) if marker.device_id else None
            area=areas.async_get_area(marker.area_id or getattr(device,'area_id',None))
            tags={tag for tag in marker.labels & area.labels if tag!='habitus_zone' and labels.async_get_label(tag)} if area else set()
            if len(tags)!=1 or tags & overlap:return unavailable()
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):return unavailable()
    candidates=[item for item in readable.get('items',()) if item.get('entity')==entity]
    value,unit=row.get('value'),row.get('unit')
    _,caption,units=MEASUREMENTS[kind]
    if (readable.get('truncated') or len(candidates)!=1 or candidates[0].get('unit')!=unit
            or not isinstance(unit,str) or unit not in units or type(value) not in (int,float) or not isfinite(value)
            or not user.permissions.check_entity(entity,POLICY_READ)):
        return unavailable()
    # The current state sample must still be a finite value of this same unit;
    # all reads above are synchronous inside the authenticated request.
    sample=hass.states.get(entity)
    if (not sample or sample.entity_id!=entity or sample.attributes.get('unit_of_measurement')!=unit
            or sample.attributes.get('restored') or sample.attributes.get('assumed_state')):
        return unavailable()
    if kind=='coverage':
        # The existing dashboard projection also recognizes a historical
        # name suffix. Styx may state the meaning only with the explicit,
        # currently existing native label and a classless percent source.
        coverage_tag='pilotsuite_light_coverage'
        if (source.domain!='sensor' or coverage_tag not in source.labels or not labels.async_get_label(coverage_tag)
                or sample.attributes.get('device_class') not in (None,'')
                or getattr(source,'device_class',None) not in (None,'')
                or getattr(source,'original_device_class',None) not in (None,'')
                or getattr(source,'unit_of_measurement',None) not in (None,'','%')
                or any(sample.attributes.get(flag,False) is not False for flag in ('restored','assumed_state'))
                or not isinstance(sample.state,str) or not re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?',sample.state.strip())
                or not 0<=value<=100):return unavailable()
    elif sample.attributes.get('device_class')!=kind:return unavailable()
    try:
        if float(sample.state)!=value:return unavailable()
    except (ValueError,TypeError,OverflowError):return unavailable()
    shown=str(value)
    if shown.endswith('.0'):shown=shown[:-2]
    return reply('measurement',f'{name}: {caption} {shown.replace(".",",")} {unit}. Aktueller eindeutig zugeordneter Messwert.')


def answer(hass,user,text,selection,*,measurement_only=False):
    from .native import current, capable
    registry=er.async_get(hass);devices=dr.async_get(hass)
    def readable(row):return user.permissions.check_entity(row.entity_id,POLICY_READ)
    def device(row):return devices.async_get(row.device_id) if row.device_id else None
    query=tokens(text)
    markers,visible,rooms=visible_rooms(hass,registry,user)
    if markers and not visible:return denied()
    exact=[r for r in rooms if matches(query,r[0])]
    # The zone name itself is not a measurement intent (e.g. a room named
    # "Lux Büro"). Exclude only the complete exact name, never a guess.
    intent=query
    if len(exact)==1:
        parts=tokens(exact[0][0]);positions=set()
        for index in range(len(query)-len(parts)+1):
            if query[index:index+len(parts)]==parts:positions.update(range(index,index+len(parts)))
        intent=[word for index,word in enumerate(query) if index not in positions]
    measurements=[kind for kind,(pattern,_,_) in MEASUREMENTS.items() if any(re.fullmatch(pattern,word) for word in intent)]
    if measurements:
        # An explicit historical, future or aggregated request cannot be
        # answered with the current reference. Room-name tokens are already
        # removed; ambiguous/negated time qualifiers stay conservative.
        noncurrent=r'(?:gestern|vorgestern|vorhin|früher|damals|morgen(?:s)?|übermorgen|abend(?:s)?|nacht(?:s)?|mittags?|vormittags?|nachmittags?|letzte[nmrs]?|vergangene[nmrs]?|vorige[nmrs]?|nächste[nmrs]?|vor|seit|bis|zwischen|uhr|montag(?:s)?|dienstag(?:s)?|mittwoch(?:s)?|donnerstag(?:s)?|freitag(?:s)?|samstag(?:s)?|sonntag(?:s)?|.*verlauf|historie|historisch\w*|zeitreihe\w*|trend\w*|prognose\w*|vorhersage\w*|voraussichtlich|durchschnitt\w*|mittelwert\w*|mittlere[nmrs]?|(?:stunden|tages|wochen|monats|jahres)mittel|minimum|maximum|minimal\w*|maximal\w*|höchstwert\w*|tiefstwert\w*)'
        if (any(re.fullmatch(noncurrent,word) for word in intent)
                or any(word in ('um','gegen') and intent[index+1].isdecimal() for index,word in enumerate(intent[:-1]))):
            return reply('type','Hier kann ich nur einen aktuellen Einzelmesswert nennen, keinen Verlauf, Mittelwert oder eine Vorhersage.')
        if (len(measurements)!=1 or any(re.fullmatch(_ACTION_WORDS,word) for word in intent)
                or any(word in ('leuchtdichte','luminanz','sollwert','zielwert','thermostat','heizung') for word in intent)
                or any(word.startswith(('anwes','abwes','präsenz')) or word in ('jemand','niemand','leer','belegt') for word in intent)):
            return reply('type','Bitte nenne genau einen aktuellen Messwert, ohne Einstell- oder Schaltwunsch.')
        if selection:return changed()
        if len(exact)!=1:
            return reply('ambiguous' if len(exact)>1 else 'unknown','Bitte nenne genau einen vollständigen Home-Assistant-Zonennamen für den aktuellen Messwert.')
        return measurement_answer(hass,registry,user,exact[0],measurements[0])
    if 'helligkeit' in intent and not any(re.fullmatch(r'dimm\w*',word) for word in intent):
        return reply('type','Meinst du Beleuchtungsstärke in Lux oder die Dimmung einer Leuchte? Bitte nenne Lux oder Dimmen.')
    if any(word in ('leuchtdichte','luminanz') for word in intent):
        return reply('type','Leuchtdichte ist nicht dasselbe wie Beleuchtungsstärke in Lux. Dafür ist kein Messwert bestätigt.')
    if measurement_only is True:
        # The free chat only delegates current measurement inquiries. A room
        # name containing "Lux" or "Temperatur" cannot authorize device reads.
        return reply('type','Bitte nenne genau einen aktuellen Messwert und den vollständigen Home-Assistant-Zonennamen.')

    # A missing qualifier must not silently resolve to a different room.
    def short_name(room):
        parts=tokens(room[0])
        if not parts or parts[0] not in query:return False
        rest=query[query.index(parts[0])+1:]
        return not rest or rest[0] in ('ein','an','aus','bitte','gerade','jetzt','ist','sind','auf')
    candidates=exact or [r for r in rooms if short_name(r)]
    if not candidates:
        if selection:return changed()
        message='Keine eindeutige sichtbare Zuordnung.'
        if any(word.startswith(('anwes','abwes','präsenz')) or word in ('jemand','niemand','leer','belegt') for word in query):
            message+=' Ob jemand anwesend ist, ist damit nicht belegt.'
        return reply('unknown',message)
    domains=[d for d,pattern in WORDS.items() if any(re.fullmatch(pattern,word) for word in query)]
    if len(domains)>1:return reply('type','Welche Geräteart meinst du? Bitte nenne genau eine.')
    presence=any(word.startswith(('anwes','abwes','präsenz')) or word in ('jemand','niemand','leer','belegt') for word in query)
    def targets(room):
        if not domains:return []
        return [e for e in registry.entities.values() if e.domain==domains[0] and
                (room[2] in e.labels or room[2] in getattr(device(e),'labels',()))]
    def stamp(room):
        name,e,tag,_=room
        ids=sorted((r.id,r.entity_id,r.name,r.original_name,r.device_id,r.area_id,sorted(r.labels)) for r in targets(room) if readable(r))
        return sha256(json.dumps([user.id,text,e.id,e.entity_id,name,tag,ids,[(r[0],r[1].id) for r in candidates]],ensure_ascii=True).encode()).hexdigest()
    partial=not exact
    if selection:
        selected=[room for room in candidates if stamp(room)==selection]
        if len(selected)!=1:return changed()
        room=selected[0]
    elif len(candidates)>1 or partial:
        names=[r[0] for r in candidates]
        if len(set(map(str.casefold,names)))!=len(names) or len(names)>10:
            return reply('ambiguous','Welche Zone meinst du? Bitte nenne eine eindeutige Bezeichnung.')
        return reply('ambiguous','Welche Zone meinst du: '+' oder '.join(sorted(names))+'?',
                     [{'name':r[0],'selection':stamp(r)} for r in candidates])
    else:room=candidates[0]
    name,anchor,tag,state=room
    if presence and not domains:
        if state.state not in ('on','off') or state.attributes.get('restored') or state.attributes.get('assumed_state'):
            return reply('unknown_state',f'{name}: Kein belastbares Präsenzsignal.')
        value='aktiv' if state.state=='on' else 'inaktiv'
        return reply('presence',f'{name}: Das Präsenzsignal ist {value}. Das ist kein sicherer Nachweis über Personen.')
    if not domains:return reply('type',f'{name}: Welche Geräteart möchtest du prüfen?')
    rows=targets(room)
    if not rows:return reply('not_mapped',f'{name}: Keine bestätigte Zuordnung für diese Geräteart.')
    allowed=[e for e in rows if readable(e)]
    if not allowed:return denied()
    if len(allowed)>1:return reply('many',f'{name}: Mehrere passende Geräte. Welches Einzelgerät meinst du?')
    row=allowed[0];target=hass.states.get(row.entity_id)
    # Reject an explicit former device name, even if only one member remains.
    # An explicit current-state question is not a request to operate the
    # device. Answer only from the same existing exact native binding.
    state_words={'an','aus','ein','eingeschaltet','ausgeschaltet'}
    device_words={'licht','leuchte','lampe','schalter','steckdose','ventilator'}
    state_question=(len(exact)==1 and domains[0] in ('light','switch','fan')
                    and intent[:1]==['ist']
                    and sum(word in device_words for word in intent)==1
                    and sum(word in state_words for word in intent)==1
                    and all(word in device_words|state_words|{'ist','das','der','die','im','in','jetzt','aktuell','gerade'}
                            for word in intent))
    if target and 'im' in query and not state_question:
        prefix=query[:query.index('im')]
        for i,word in enumerate(prefix):
            if re.fullmatch(WORDS[domains[0]],word) and prefix[i+1:]:
                suffix=prefix[i+1:]
                if suffix not in (['bitte'],['jetzt']) and not matches(tokens(target.name), ' '.join(suffix)):
                    return reply('not_mapped','Keine bestätigte Zuordnung für diese Gerätebezeichnung.')
    if not target or target.state in ('unknown','unavailable') or row.disabled:
        return reply('unavailable',f'{name}: Für dieses Gerät ist kein aktueller Zustand bestätigt.')
    result=current(hass,anchor.entity_id,row.entity_id)
    if not result:return reply('no_single',f'{name}: Kein bestätigtes Einzelziel für diese Geräteart.')
    binding,observed=result
    if state_question:
        if (binding.zone_id!=anchor.entity_id or binding.member_id!=row.entity_id or binding.registry_id!=row.id
                or observed is not target or observed.entity_id!=row.entity_id or observed.state not in ('on','off')
                or any(observed.attributes.get(flag,False) is not False for flag in ('restored','assumed_state'))
                or not readable(row)):
            return reply('unknown_state',f'{name}: Kein eindeutiger aktueller Gerätezustand bestätigt.')
        reported='eingeschaltet' if observed.state=='on' else 'ausgeschaltet'
        return reply('device_state',f'{name} · {observed.name}: Home Assistant meldet {reported}.')
    on=capable(hass,observed,'turn_on');off=capable(hass,observed,'turn_off')
    actions=['Ein- und Ausschalten'] if on and off else ['Einschalten'] if on else ['Ausschalten'] if off else []
    if on and brightness(observed) is not None:actions.append('Dimmen')
    if not actions:return reply('unsupported',f'{name}: Keine passende Funktion bestätigt.')
    return reply('capability',f'{name} · {observed.name}: Technisch belegt: '+', '.join(actions)+'. Das ist keine Bedienfreigabe.')
