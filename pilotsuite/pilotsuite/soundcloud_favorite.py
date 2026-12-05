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

    def display_fields(self):
        result = {field: self.display_value(getattr(self, field)) for field in
                  ('room_choice', 'saved_room', 'central_choice', 'saved_central')}
        return result | {'effective': self.effective()}


def _favorite_details(evidence: FavoriteEvidence | None, *, native=False):
    if evidence is None:
        room, saved, central, persisted = ('Unbekannt',) * 4
        effective = 'Unbekannt · kein aktueller gebundener Nachweis.'
    else:
        room, saved, central, persisted, effective = map(escape, evidence.display_fields().values())
    if native:
        room, saved, central, persisted, effective = (
            f'<span data-ps-favorite="{key}">{value}</span>' for key, value in
            zip(('room_choice', 'saved_room', 'central_choice', 'saved_central', 'effective'),
                (room, saved, central, persisted, effective)))
    return (f'<dl><dt>Raumwahl</dt><dd>{room}</dd><dt>Gespeicherter Raumwert</dt><dd>{saved}</dd>'
            f'<dt>Zentralstandard</dt><dd>Zentralwahl: {central}<br>Zentralwert gespeichert: {persisted}</dd>'
            f'<dt>Wirksame Auswahl</dt><dd>{effective}</dd></dl>'
            '<p>Die Auswahl gilt nur im Favoritenzweig. Eine laufende Sonos-Quelle oder eine Schutzbedingung kann Vorrang haben.</p>')


def favorite_section(evidence: FavoriteEvidence | None):
    provenance = ('Kein aktueller gebundener Nachweis für den Arbeitsbereich.' if evidence is None else
                  'Synthetische Favoritendaten · kein aktueller HA-Wert und kein Wiedergabenachweis.')
    return ('<section aria-labelledby="soundcloud-favorite"><h2 id="soundcloud-favorite">Welcher Favorit gilt hier?</h2>'
            f'<p><strong>Arbeitsbereich</strong> · {provenance}</p>{_favorite_details(evidence)}</section>')


def unbound_zone_favorite_section():
    """Inert native shell: without an admitted GET projection every field stays unknown."""
    return ('<section aria-label="Sonos-Favorit"><h4>Sonos-Favorit · Welcher Favorit gilt hier?</h4>'
            '<p>Nur lesend · Keine Aussage zur Wiedergabe.</p>' + _favorite_details(None, native=True) + '</section>')
