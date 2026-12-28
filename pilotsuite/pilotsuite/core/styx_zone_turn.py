"""Local boundary for German room questions. Never inspect a service inventory here."""
import re
import unicodedata

_SUBJECT = re.compile(r'\b(?:licht(?:er)?|leuchte[n]?|lampe[n]?|beleuchtung|schalter|steckdose[n]?|ventilator(?:en)?|medienplayer|rollladen|rollladensteuerung|heizung|thermostat|sauger|staubsauger|gerät(?:e|en)?|sensor(?:en)?|helligkeit|timer|nachlauf|minutenbasis|automation(?:en)?|helfer|temperatur|anwesen\w*|abwesen\w*|abwesend|präsenz\w*|anwesend|belegt|jemand|niemand|leer|habitus\w*|zone[n]?|raum|räume[n]?)\b')
_LOCATION = re.compile(r'\b(?:im|am|in|auf|für|vom|von|aus|beim|unter|unser\w*|mein\w*|hier|daheim|zuhause)\b')
_DIRECT = re.compile(r'\b(?:schalt\w*|dimm\w*|mach\w*|stell\w*|steuer\w*|kannst|funktion(?:en)?|nachgewiesen|habitus\w*)\b')


def zone_turn(text):
    normalized=unicodedata.normalize('NFKC',text).casefold()
    phrase=' '.join(normalized.split())
    if re.fullmatch(r'präsenzsignal (?:erklären|definition|bedeutung|interpretieren|verstehen)\??',phrase):
        return None
    if not (re.fullmatch(r'ist (?:die präsenz|das präsenzsignal)(?: (?:in|im) .+)? aktiv\??',phrase)
            or re.fullmatch(r'präsenzsignal (?:(?:in|im) )?(?:[\w.-]+|„[^“]+“)\??',phrase)
            or (_SUBJECT.search(normalized) and (_LOCATION.search(normalized) or _DIRECT.search(normalized)))
            or (re.search(r'\b(?:schalt\w*|dimm\w*|mach\w*|stell\w*)\b',normalized)
                and re.search(r'\b(?:licht|lampe|leuchte|heizung|steckdose|rollladen)\w*\b',normalized))
            or re.search(r'\b(?:anwesend|abwesend|anwesenheit|präsenz|habituszone[n]?)\b',normalized)):

        return None
    # No forwarding to a provider. The client cannot supply an actor, zone or rights.
    return {'mode':'zone_review','answer':(
        'Im App-Chat kann ich deine HA-Leserechte nicht prüfen. '
        'Öffne die Auskunft in Home Assistant, um die Zuordnung mit deinem Konto zu prüfen. '
        'Ohne Beleg kann ich weder Funktionen noch Anwesenheit bestätigen. Es wird nichts geschaltet.')}
