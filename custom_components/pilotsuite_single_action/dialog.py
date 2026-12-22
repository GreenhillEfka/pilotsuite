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


def answer(hass,user,text,selection):
    from .native import current, capable
    registry=er.async_get(hass);devices=dr.async_get(hass)
    def readable(row):return user.permissions.check_entity(row.entity_id,POLICY_READ)
    def device(row):return devices.async_get(row.device_id) if row.device_id else None
    query=tokens(text)
    markers,visible,rooms=visible_rooms(hass,registry,user)
    if markers and not visible:return denied()
    exact=[r for r in rooms if matches(query,r[0])]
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
    if target and 'im' in query:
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
    _,observed=result
    on=capable(hass,observed,'turn_on');off=capable(hass,observed,'turn_off')
    actions=['Ein- und Ausschalten'] if on and off else ['Einschalten'] if on else ['Ausschalten'] if off else []
    if on and brightness(observed) is not None:actions.append('Dimmen')
    if not actions:return reply('unsupported',f'{name}: Keine passende Funktion bestätigt.')
    return reply('capability',f'{name} · {observed.name}: Technisch belegt: '+', '.join(actions)+'. Das ist keine Bedienfreigabe.')
