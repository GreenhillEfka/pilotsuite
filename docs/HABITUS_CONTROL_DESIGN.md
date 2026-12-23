# Habitus im Alltag: Bedienung vor Visualisierung

## Vergleich und Produktentscheidung

| Geprüfter Maßstab | Was PilotSuite übernimmt | Worin PilotSuite darüber hinausgehen soll |
|---|---|---|
| [Home Assistant: Bereichskarte](https://www.home-assistant.io/dashboards/area/) und [Apple Home: Räume und Favoriten](https://support.apple.com/en-bw/guide/iphone/iph22d98bbca/ios) | Ein klarer Raumeinstieg; wichtige Geräte und Szenen direkt erreichbar. | Dieselbe Zone verknüpft Gerät, Raumzustand, die konkrete Regelentscheidung und Rückmeldung, ohne Seitenwechsel zum Schalten. |
| [Home Assistant: Test und Ablaufspuren](https://www.home-assistant.io/docs/automation/testing) und [Homey: Advanced Flow](https://support.homey.app/hc/en-us/articles/32633685428380-Get-started-with-Advanced-Flow) | Auslöser, Bedingungen, ausgeführte Schritte und Fehler nicht zu einer Linie verschmelzen. | Aus der Zone kann man beim konkreten Vorfall denselben Beleg in der Zeitleiste, im Brain und in Styx öffnen. Eine vorhandene Regel und zeitliche Nähe reichen nicht als Ursache. |
| [Shneiderman: visuelle Übersicht und Details nach Bedarf](https://drum.lib.umd.edu/items/155a868e-fb83-4115-9899-9187ea8c0498) und [WCAG 2.2](https://www.w3.org/TR/WCAG22/) | Zonenübersicht zuerst, dann Auswahl einer Zone, dann Details. Farbe nie als einziges Signal. | 3D als optionale Aktivitätskarte, mit gleichwertiger lesbarer Zeitleiste, reduzierter Bewegung, Tastaturpfad und Filtern. Echte Zonengrenzen sind keine Dekoration. |
| [Amershi u. a.: Guidelines for Human-AI Interaction](https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/) | Erklären, korrigieren, ablehnen und pausieren können. | Änderungsvorschläge an belegte Verläufe und nachvollziehbare Gegenproben binden. Bestehende Regeln sind die Ausgangslage; Zustimmung zu einem Vorschlag ist keine pauschale Automationsfreigabe. |

Das ist eine überprüfbare Produktthese, kein Nachweis von Marktführerschaft.

## Reihenfolge und Abnahme

1. **Bedienung in jeder bestätigten Habitus-Zone:** erreichbar ohne Weiterleitung und ohne Sprung ans Seitenende. Wichtige Werte und favorisierte Geräte vor dem technischen Inventar. Keine zweite Liste mit denselben Aufgaben. Status „Auftrag angenommen“ bleibt getrennt vom späteren Gerätezustand; Offline, fehlende Rechte und unbekannter Zustand sind unterscheidbar. Ein fehlgeschlagener Auftrag wird nicht blind wiederholt.
2. **Große Aktionen mit verständlichem Umfang:** „Zone beenden“ und Szenen als eigene Aktionen mit Zielübersicht. Eine Strukturzuordnung reicht nicht für Ausführung. Bestehende native Rechte und nachgewiesene Zielgrenzen bleiben maßgeblich; unbestätigte Aktionen werden nicht als verfügbar dargestellt. Ein Haushaltsgerät ist keine Testvorrichtung.
3. **Logik sichtbar, aber nicht im Weg:** eine Stelle „Logikvisualisierung“. Brain zeigt im Überblick Zonen und ihre Aktivität, beim Drilldown Sensor, statischen Regelbezug, belegten Zweig und eigenständige Gerätemeldung. Jede Serie hat Form/Text zusätzlich zur Farbe. Gegenseitige, zyklische oder zonenübergreifende Verbindungen nur aus belegten Beziehungen, nicht aus ähnlichen Namen.
4. **Gleiche Belege für Vorschläge:** Änderung zunächst an vorhandenen Verläufen prüfen. Unsicherheit, Ausschlussfälle und fehlende Daten zeigen. Erst dann fragt Styx; Ablehnung oder „später“ ist ebenso leicht wie Zustimmung.

Die Abnahme zählt bestätigte Zonen einzeln, nicht nur sichtbare Kacheln: Auswahl, Zustände, zugelassene Steuerziele, gesperrte Ziele, Auftrag und Rückmeldung. Für eine neue Ausgabe auf Desktop und Mobilgeräten prüfen, dass dabei dieselbe Ansicht sichtbar bleibt und die Regeln und Zustände getrennt nachvollziehbar sind. Ein Test mit synthetischen Zonen belegt Schnittstelle und Verhalten, nicht den Zustand einer bestimmten Hausinstallation.

In der Wiedergabe markiert eine gerichtete Kante ausschließlich den belegten Weg vom Sensor zum ausgeführten Regelzweig. Eine Geräterückmeldung bleibt unabhängig. Die Belegliste benennt dieselbe Unterscheidung ohne 3D.

Für verschachtelte Lichtgruppen prüft die native Begleitkomponente vorhandene Mitglieder bis zu den konkreten Leuchten. Ein fremdes, fehlendes oder nicht freigegebenes Mitglied sperrt den Auftrag. Die erste Anbindung deckt Ein/Aus ab; Dimmen verschachtelter Gruppen und die bestätigte Einzelwirkung sind noch keine Freigabekriterien, die dieser Entwurf erfüllt.

### Gefühl reference-point projection (not a score)

`zone_light_observation.project_light_observation(readings)` is a pure
contract over the already authorized `workspace_readings` reference list. It
admits one exact canonical `sensor.*` with a finite nonnegative numeric value
(including zero) and original `lx`/`lux` unit, independently of one bounded
0–100 `%` coverage reference. Missing or duplicate candidates, conflicting
identities, invalid units and invalid values remain unknown. Coverage is not
confidence or an inferred desired light level. This input does not attest
freshness, physical role, complete zone inventory, trend, recommendation or
quality; neither the projection nor its tests read HA or dispatch commands.
The existing selected-zone `workspace` response now includes this observation
after its original scope/actor validation, using its final returned `readings`
without another data read. Overview and search remain unchanged. No separate
endpoint, control or score is introduced. The existing chart surface remains
the UI source; do not feed a controller until separate evidence is qualified.
