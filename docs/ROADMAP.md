# Roadmap — abhängige Pakete, eine gemeinsame Abnahme

**Stand 2026-12-24.** Aktueller öffentlicher Ausgangspunkt und lokaler
Kandidatenstatus: [CURRENT_STATE](../CURRENT_STATE.md). Die September-Entscheidung
„zuerst Zonenstruktur“ ([ADR-044](../DECISIONS.md#adr-044--limit-the-current-product-to-habitus-zone-structure))
bleibt als historische Phase erhalten. Die fünf folgenden Lieferstränge sind
inzwischen gemeinsam vereinbart; der Architekturwechsel hebt keine
bestehenden Rechte- oder Sicherheitsgrenzen auf.

| Reihenfolge | Paket | Abschluss, der den nächsten Schritt freigibt |
|---|---|---|
| P0 | Einstieg, Navigation, Darstellung | Eine Standardoberfläche und eine native HA-Sitzung; keine Popups als normaler Weg; Top-Level-Brain, reine Zonennamen, vollständiger Rückweg. Browser bei 1280/320/393 px und echte Mobilprobe gekennzeichnet. |
| 1 | Brain und Zonen | Eine Karten-/Zonenidentität, dieselben originalen Entitäten und Regler, belegte Aktivität getrennt von Struktur, kompakte Verläufe und synchronisierte Werte. |
| 2 | Nachlauf | Gegenüberstellung am Originalregler, belegte Baseline und nahe Werte; freiwillige befristete Testphase, Abbruch/Reset und keine Anwendung ohne klare Freigabe. |
| 3 | Habitus und Einstellungen | Native Status-/Verbindungs-/Sicherungsanzeige; belegte Muster und Unsicherheit, bestehender HA-Editor für Regeln, getrennte Styx-/Hermes-Funktionen. |
| 4 | Wegkarte, Vorschläge und Zonenübergabe | Hin/Rück unabhängig, Quellabgang und Zieleintritt getrennt, Restbelegung/unbekannt und manuelle Vorgaben schützen; bestehende Regeln/Szenen wiederverwenden. Vorhandener Originaleditor mit Vorschau, getrenntem Speichern/Aktivieren und überprüfbarem Widerruf. [Technischer Entwurf und gestufte Abnahme](ARCHITECTURE.md#erweiterung-23122026--zonenübergabe-und-automationsentwürfe) im gemeinsamen Entwicklungsplan, Funktionen erst nach tatsächlichem Nachweis. |
| 5 | Zeitleiste, Szenen und Geräte | Zonenbezogene, belegbare Undo-Auswahl; Szenenvorschau, transparente Medien-/Kameradetails und kein Seitenwechsel zur Normalbedienung. |
| Ergänzend (schrittweise) | House State / Equalizer: Intent, Vorausschau, Systemgesundheit | Erste lesende Achsen und begrenzte Bedienwege auf den fünf bestehenden Pfaden; die Rücknahme der Anwesenheits-Sammelanzeige bei Registry-Wechsel wurde auf beiden isolierten App-Core-Pins nachgewiesen; tatsächlicher Zielstand und übergreifende Abnahme bleiben offen. Der vollständige Equalizer und weitergehende Ableitungen bleiben Ausbau, keine zweite Konfiguration oder eigene Ausführung. [Technische Architektur und Abnahme](ARCHITECTURE.md#ergänzung-23122026--intent-vorausschau-und-systemgesundheit). |

P0 ist quer zu allen Strängen und kein sechster Featurebereich. Unabhängige
Implementierung und Prüfung können parallel laufen, aber abgenommen wird ein
gemeinsames Paket mit den [prüfbaren Kriterien](NEXT_COMBINED_RELEASE_ACCEPTANCE.md).
Verbleibende Lücken werden sichtbar benannt, nicht durch Tests mit falscher
Ebene verdeckt. Für verfügbare CI-Runner sind zwei Browser-Prozesse eine
messbare Option, nicht der neue ungeprüfte Standard. Die vollständige
Einzeltestliste und Fehlerstatus bleiben erhalten.

## Auslieferung und Update

1. Exakten App-/Companion-Quellstand, Paketbezug, Release-Notizen und
   CI-Lauf festhalten. Browser- und echte isolierte Core-Tests unterscheiden.
2. Vor freigegebenem Zielupdate Sicherungsumfang und Rückweg verifizieren;
   normale Home-Assistant-/Store-Aktionen verwenden. Tatsächliche Version,
   Sitzung und Oberfläche danach zurücklesen. Installation ist nicht
   gleich Funktionsabnahme.
3. Den [stabilen nativen Host](STABLE_NATIVE_HOST_DESIGN.md) gesondert härten:
   App- und Host-Version, Identität und Rechte unabhängig bestätigen. Erst ein
   echtes Supervisor-Update A→B bei weiterlaufendem Core und gleicher Sitzung
   erlaubt die Aussage „App-Update ohne wiederholtes Core-Update“. Bis dahin
   bleibt der bisherige native Einstieg erhalten.

Der aktuelle Veröffentlichungsrhythmus ist **ein Morgenslot täglich um
06:00 Uhr (Europe/Berlin)**, erstmals genutzt am **24.12.2026**. Die früheren
Slots um 00:00, 12:00 und 18:00 entfallen. Eine zusätzliche Veröffentlichung
setzt den ausdrücklich authentifizierten Auftrag und denselben Prüfgang voraus.
Die sechs fünfminütigen Arbeitslinien Technik, Design, Struktur, Gefühl,
Integrität und Observer sind um 50 Sekunden versetzte Start-/Prüfpunkte am
gemeinsamen Board. Sie sind keine weiteren Produktpakete und ändern weder
Release-Takt noch Freigabekriterien; ihr tatsächlicher Laufzustand ist live
am Board zu prüfen.
Kandidatenbindung, CI und Paketprüfung gehören vor den Morgenentscheid;
laufende Prüfungen nicht ohne Anlass wiederholen.

Eine Veröffentlichung ist keine automatische Installation jeder Version. Die
[HA-Anleitung zu automatischen App-Updates](https://www.home-assistant.io/common-tasks/general/updating/#updating-apps-automatically)
beschreibt die Option. Im
[geprüften Supervisor 2026.12.4](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/misc/tasks.py#L29-L75)
läuft der automatische App-Update-Check alle 16 Stunden und die Store-/App-Daten
werden alle 3 Stunden neu geladen. Die
[Update-Logik](https://github.com/home-assistant/supervisor/blob/2026.12.4/supervisor/misc/tasks.py#L95-L145)
wartet zusätzlich mindestens 24 Stunden ab erstmaliger Sichtung des neuesten
passenden Stands und prüft weitere Bedingungen. Für ein sofort gewünschtes,
angebotenes Update ist der normale ausdrückliche HA-Updateweg maßgeblich; die
Automatik-Einstellung wird nicht geändert. Diese Angaben belegen keine konkrete
Installation.
