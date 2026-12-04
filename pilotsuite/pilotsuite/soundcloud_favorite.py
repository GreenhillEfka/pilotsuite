"""Read-only projection of the evidenced HA favorite branch for Arbeitsbereich.

This does not execute the controller. An empty value is an observed absence of
an FV candidate; None is missing evidence. The catalog belongs to the bound
Sonos system and must be current; None means it cannot validate candidates.
"""

from dataclasses import dataclass
from html import escape
from typing import Literal, Mapping


@dataclass(frozen=True, slots=True)
class FavoriteEvidence:
    room_choice: str | None
    saved_room: str | None
    central_choice: str | None
    saved_central: str | None
    catalog: Mapping[str, str] | None
    branch: Literal['favorite', 'active', 'guarded', 'unknown']

    def effective(self):
        if self.branch == 'active':
            return 'Kein Favorit · vorhandene Sonos-Quelle hat Vorrang.'
        if self.branch == 'guarded':
            return 'Kein Favorit · Schutzbedingung verhindert den Start.'
        if self.branch != 'favorite':
            return 'Unbekannt · Favoritenzweig nicht belegt.'
        for name, value in (('Raumwahl', self.room_choice), ('Gespeicherter Raumwert', self.saved_room),
                            ('Zentralwahl', self.central_choice), ('Gespeicherter Zentralwert', self.saved_central)):
            if value is None:
                return f'Unbekannt · {name} nicht belegt.'
            if not value.startswith('FV:'):
                continue
            # The native template chooses the first FV: candidate BEFORE catalog validation.
            if self.catalog is None:
                return 'Unbekannt · aktueller Sonos-Katalog nicht belegt.'
            if value not in self.catalog:
                return f'Unbekannt · {name} verweist auf einen veralteten Favoriten. Kein Fallback belegt.'
            return f'{self.catalog[value]} · {name}'
        return 'Kein Favorit · keine Favoritenwahl belegt.'

    def display_value(self, value):
        if value is None:
            return 'Unbekannt'
        if not value.startswith('FV:'):
            return 'Keine Favoritenwahl'
        if self.catalog is None:
            return 'Unbekannt · Katalog nicht belegt'
        return self.catalog.get(value, 'Veralteter Favorit')


def favorite_section(evidence: FavoriteEvidence | None):
    if evidence is None:
        provenance = 'Kein aktueller gebundener Nachweis für den Arbeitsbereich.'
        room, saved, central, persisted = ('Unbekannt',) * 4
        effective = 'Unbekannt · kein aktueller gebundener Nachweis.'
    else:
        provenance = 'Synthetische Favoritendaten · kein aktueller HA-Wert und kein Wiedergabenachweis.'
        room, saved, central, persisted = (escape(evidence.display_value(value)) for value in (
            evidence.room_choice, evidence.saved_room, evidence.central_choice, evidence.saved_central))
        effective = escape(evidence.effective())
    return ('<section aria-labelledby="soundcloud-favorite"><h2 id="soundcloud-favorite">Welcher Favorit gilt hier?</h2>'
            f'<p><strong>Arbeitsbereich</strong> · {provenance}</p><dl>'
            f'<dt>Raumwahl</dt><dd>{room}</dd><dt>Gespeicherter Raumwert</dt><dd>{saved}</dd>'
            f'<dt>Zentralstandard</dt><dd>Zentralwahl: {central}<br>Zentralwert gespeichert: {persisted}</dd>'
            f'<dt>Wirksame Auswahl</dt><dd>{effective}</dd></dl>'
            '<p>Die Auswahl gilt nur im Favoritenzweig. Eine laufende Sonos-Quelle oder eine Schutzbedingung kann Vorrang haben.</p></section>')
