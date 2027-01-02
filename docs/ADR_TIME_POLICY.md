# ADR: Gemeinsamer nativer Zeitbezug für Habituszonen

**Status:** lokaler, prüfbarer Entwurfsstand; keine Auslieferung, keine native
Migration und keine neue ausführbare Haushaltsregel. Historischer Entwurf, Bezugsfassung: Alpha 200.

## Entscheidung

Home Assistant bleibt Uhr, Scheduler, Quelle tatsächlicher Zustände und Besitzer
der Regeln. PilotSuite verwendet eine gemeinsame getypte Zeitsicht für alle
Module, aber speichert keine parallele Zeittabelle und berechnet keine zweite
laufende Phase. Der gemeinsame Resolver wertet *nur einen ausdrücklich
angeforderten hypothetischen Entwurf* aus. Das verhindert, dass die Änderung
einer Musikzeit die Beleuchtung oder alte Sonderregeln überschreibt.

Bestehende native Zeit-/Tageszeit-/Sonnenbedingungen, Zeitfenster und
SoundCloud-Controller bleiben an ihren tatsächlichen Zweigen, mitsamt eventuell
gemeinsamen Bedingungen. Kein automatisches Harmonisieren von derzeit
unterschiedlichen Phasendefinitionen. Ein Modul muss eine eigene Begrenzung
nativ und revisionsgenau belegen, bevor sie als aktive Konfiguration gelten kann.

## Herkunft und technische Stufen

1. **Native Lesequelle**: bestehende zugelassene HA-Inventur. Eigentümerbezogen
   dürfen native TOD-Binärsensoren und zeit-only input_datetime-Helfer als
   Kandidaten gezeigt werden. Entity-/Registry-ID, Integration, ConfigEntry,
   Area und tatsächlicher Bericht werden getrennt gehalten. Weder Namen noch
   Area-Assoziation allein bestimmen Rollen. Ein native TOD-Binärsensor meldet
   einen datierten Intervallzustand. Seine `after`/`before`-Attribute sind
   **nicht** die statische tägliche Optionskonfiguration (z. B. Sonnenereignis,
   Sommerzeit, nächste Periode).
2. **Belegte Bestandsregel**: aus den bereits gelesenen nativen Definitionen
   und unveränderter geladener Revision werden wörtliche Zeitbedingungen,
   TOD-Trigger/-Bedingungen und Sonnenbezüge mit strukturellem Pfad ausgegeben.
   Unterzweige und fremde Skript-/Template-Inhalte werden nicht als globale
   Bedingung erfunden. Der Beleg ist ausdrücklich ein Snapshot, keine
   Aussage darüber, ob eine Bedingung erfüllt war. Auswahl einer Kandidatenphase
   darf nicht als Bestandsverknüpfung erscheinen.
3. **Entwurf**: Eigentümer wählt die Herkunft jeder Hausphase explizit anhand
   der nativen Member-ID und Quellrevision. Bei TOD sind die abgelesenen
   Intervall-Wandzeiten nur Entwurfsreferenz, bei einem Paar nativer
   Uhrzeithelfer echte gemeldete Uhrwerte; die gewünschte neue Beziehung bleibt
   ein Entwurf. Keine parallele Speicherung der Auswahl.
4. **Zone**: `inherit`, ein gemeinsamer begrenzter Wandzeit-Shift ±720 Minuten
   oder ausdrücklich gewählte Grenzen einzelner Phasen. Gleiche Werte bei
   ausdrücklich gewähltem Override behalten nachvollziehbare Herkunft.
5. **Modul**: `inherit` oder engere zeitliche Schnittmenge mit den wirksamen
   Zonenphasen. Das Modul darf keine Zeit außerhalb der geerbten Zeit hinzufügen;
   keine Änderung fremder Module. Rücksetzen auf erben bedeutet im Entwurf
   Weglassen des Overrides, **nicht** Löschen einer HA-Regel.
6. **Prüfung**: ein neu gelesener, live autorisierter HA-Inventurausschnitt wird
   gegen den gewählten Snapshot verglichen; fehlende oder ersetzte Quellen
   sperren die Vorschau. Die Antwort markiert ihre Herkunft (house/zone/module),
   Quell-IDs, Überlappungen, leere Phasen, Lücken und optional den historischen
   oder hypothetischen Kalendertag mit HA-Zeitzone. Kein Client-Uhrwert.
7. **Künftige native Übernahme**: nur nach expliziter Einbindung einer
   nachgewiesenen bearbeitbaren HA-Quelle, Vorher-Nachher-Verbraucherprüfung,
   nativer Revisionsbindung sowie Vorschau/Bestätigung. TOD-Konfigurationsoptionen
   werden von der im App-Stand genutzten Stock-Read-Schnittstelle nicht geliefert.
   Die vorhandene HA-Oberfläche bleibt der Weg für diese Optionen. Ein
   Connector-spezifisches administratives Options-Leseergebnis ist keine
   zusätzliche Schreibberechtigung der App. Legacy-Skripte, YAML und Makros
   ohne vollständig belegten Quellenvertrag bleiben unangetastet.

## Rechenvertrag

- Lokale Wandzeiten in Sekunden, inklusive Anfang und exklusive Ende.
- Über Mitternacht: zirkuläre Intervalle mit exakt derselben Dauer. Gleiche
  Grenzen gelten als leeres/ungültiges Zeitfenster, nicht als ganzer Tag.
  Ganztägig "keine Bedingung" ist separat und wird nicht aus Gleichheit erraten.
- Überlappung bleibt sichtbar, keine künstliche Priorität oder automatische
  Wahl einer Phase; Exklusivverbraucher dürfen bei mehr als einer Phase
  nicht als eindeutig gelten. Fehlende Zeitquellen bleiben unbekannt.
- Modulfenster werden mit der Zonenzeit geschnitten. Ein leeres Ergebnis
  ist ein erklärbarer Befund, keine Erlaubnis zur Aktion.
- Datum/Zeitzone sind nur optionale Beispielprüfung, HA-Zeitzone stammt aus
  der autorisierten nativen `get_config`-Antwort. Sommerzeitlücken und
  doppelte Wandzeiten werden explizit markiert. HA entscheidet das echte
  Verhalten im Übergangszeitpunkt; PilotSuite simuliert keine Schaltung.

## Vorhandene native Quellen und Rahmen

Die Integration [Times of the Day](https://www.home-assistant.io/integrations/tod/)
dokumentiert auch Sonnenbezug und Sonderfälle bei der Sommerzeit. Native
[Zeitbedingungen](https://www.home-assistant.io/conditions/time/) können
Uhrzeithelfer referenzieren und über Mitternacht laufen. Die Stock-Implementierung
des [ConfigEntry-Readers](https://github.com/home-assistant/core/blob/dev/homeassistant/components/config/config_entries.py)
liefert Metadaten; die App erhält dadurch keine allgemeine Freigabe beliebiger
ConfigEntry-Optionen. Ein separat administrativ überprüfter Bestandsfall zeigt,
dass eine zusätzliche Mittagphase absichtlich oder versehentlich eine sonst
ganztägig abgedeckte Phasenzeit überlappen kann; deshalb kein Raten anhand
Namen. Unterschiedliche Verbraucher behalten ihre vorhandene Semantik.

## Implementierung und Grenzen des Ingress-Deltas

`ha_time_policy.py` ist ein reiner, testbarer Typ-/Intervallresolver (kein eigener
Scheduler). Die bestehende Owner-Snapshotprojektion ergänzt `time_sources`
und `native_time_rules` aus demselben HA-Inventar, ohne zusätzliche Reads im
normalen Öffnen. Das vorhandene `/zone-services` trägt den neuen rein lesenden
Modus `time-policy` mit ref/zone/label/module/draft. Das Ergebnis hat
`write_supported=false` und `configured_inheritance=false`. Kein Ticket,
keine Modifier-Persistenz, keine globale Apply-Route und keine HA-Aktion.

Der UI-Anschluss verwendet die vorhandenen Funktionsmodule, keinen neuen
separaten Zeitbesitzer. Die Admin-Bestandserhebung und lokales Modell liefern
noch keine Freigabe, alle bisherigen Zeitdefinitionen zusammenzuführen oder
die tatsächlichen TOD-Optionen per PilotSuite zu schreiben. Abnahme eines
Modul-Entwurfs in HA erfordert separat getestete native Übernahme und
Rücknahme. Quelle, Vorschau, wirksames Original und beobachtete Wirkung
bleiben unterscheidbar.
