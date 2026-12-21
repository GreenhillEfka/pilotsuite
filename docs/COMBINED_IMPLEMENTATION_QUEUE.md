# Offene Arbeit bis zur gemeinsamen PilotSuite-Vorabversion

> Aktuell: Die echte Systemabnahme erfolgt auf dem vorhandenen Home Assistant des Nutzers, nicht auf einer separaten Instanz. Gezieltes Schalten ist dort bei Bedarf erlaubt, aber kein Pflichtkriterium. Bei Abweichungen zur älteren Reihenfolge gelten der [aktuelle Releaseplan](NEXT_COMBINED_RELEASE_ACCEPTANCE.md) und die [Arbeitssteuerung](CONTINUOUS_RELEASE_EXECUTION.md).

Die fünf bereits abgestimmten Pakete bleiben getrennte Arbeitsstränge. Dieser Wiederanlaufplan fasst die offenen Stücke nach ihren Abhängigkeiten zusammen; er ersetzt nicht die Detailabsprachen. Ein Takt ist ein Start-/Prüfpunkt von fünf Minuten, keine zugesicherte Dauer für einen komplexen Schritt. Pro Strang den ersten erfüllbaren Punkt bearbeiten; unabhängige Zeilen parallel. Gemeinsame Dateien und Integrationsprüfungen haben genau einen Bearbeiter. Funktionsnachweis vor grafischer Folgearbeit.

Legende: **T** = Teilstand mit Testdaten geprüft; **I** = im Produkt eingebunden, integrierte Abnahme offen; **O** = offen. Kein Paket vollständig abgenommen. Priorität im gemeinsamen Checkout: echte, berechtigte Daten → bedienbarer Pfad → Test und Design derselben Funktion.

## Gemeinsame Bindung: registrierte native HA-Labels

Vor weiteren Funktionsanschlüssen zuerst die vorhandenen, in Home Assistant registrierten
Label-IDs und die lesbaren Anker abgleichen. `habitus_zone` am bestätigten Anker und die
explizit zugeordneten Zonen-Labels bestimmen die PilotSuite-Zonen; nicht ein ähnlicher
Name, die Zimmerliste, ein Dock oder bloße HA-Bereichszugehörigkeit. HA-Bereiche und
Geräte bleiben nützliche Strukturinformationen, dürfen aber allein weder eine
Habituszone noch eine Erfassung oder Bedienung begründen. System-, Rollen- und
beliebige sonstige Labels werden nicht automatisch Zonen-Labels.

Eine Entität kann ausdrücklich mehreren bestätigten Zonen angehören. Das ist keine
Kollision, keine neue Entität und kein neues Schaltrecht. Auswertung je expliziter
Zone filtern; in zonenübergreifenden Summen dasselbe Originalereignis, dieselbe
Automation und dasselbe Gerät nicht vervielfachen. Eine mehrdeutige *Rolle* (etwa
zwei konkurrierende Nachlaufhelfer) dagegen bleibt ungeklärt, bis Quelle und Regel
eindeutig nachgewiesen sind. Vorrang: aktuelle native Registrierung und Rechte →
explizite Mitgliedschaft → genaue Regel-/Helferbindung und belegte Recorder-/Trace-
Quellen. Keine Priorität aus Labelreihenfolge, Namen, zeitlicher Nähe oder UI-Auswahl
ableiten. Inaktive, fremde, nicht lesbare oder unbestätigte Zuordnungen nicht
verwenden und keine laufenden Regeln umetikettieren.

| Strang | Bindung und Guardrail |
|---|---|
| 1 · Brain | Original-Entität und ihre direkten HA-Labels im lesbaren Knotenumfang; bewusst geteilte Entitäten als Verweis auf dasselbe Original. Die Labelanzeige ist standardmäßig aus (5a21d43: WebKit 1280/320 mit synthetischen Daten). Anzeigen, Zoomen und native Originaldetails schalten und ändern nichts. |
| 2 · Nachlauf | Jeder Befund und die optionale Übernahme binden an ausdrücklich gewählte Zone, genau dieselbe bestehende Regelrevision, ihren bestätigten Helfer und Timer. Keine Testphase, neue Automation, zweiter Helfer oder Autonomie durch Labeländerung. |
| 3 · Habitus | Nur lesbare, explizit zugewiesene Entitäten der ausgewählten Zone; unzugeordnete Entitäten allenfalls als ungeklärter Kandidat nach gesondert berechtigter Sichtung. Regelziele, Gruppenauflösung und Herkunft separat prüfen; keine automatische Zuordnung oder Personenzuordnung. |
| 4 · Wege und Vorschläge | Nur explizit zugeordnete Sensoren, bestätigte Topologie und bestandene Datenabdeckung. Geteilter Sensor beweist keinen Weg zwischen seinen Zonen. Vorschläge verwenden bestätigte Zonen- und Zielbindungen; keine Ausführung, kein Koordinator und keine SoundCloud-Änderung. |
| 5 · Aktivität, Szenen und Geräte | Lesbare, explizite Zone als Filter; gemeinsame Ereignisse bei Gesamtsicht entdoppeln. Aktuelle Originalberechtigung und unveränderte Zielbindung vor Undo/Übernahme erneut prüfen. Kein pauschales Schalten eines HA-Bereichs; Speichern, Vorschau, Medien- und Kameradetails schalten nichts von selbst. |

**Einstellungen → Habitus-Zone bearbeiten → Entitäten und Tags:** Den vorhandenen
nativen Zoneneinstieg verwenden. Direkte Mitgliedschaften, gemeinsame Nutzung und
bloße Bereichs-/Gerätehinweise getrennt anzeigen. Die Entitätensuche soll eine
vorhandene, lesbare Originalentität hinzufügen, nicht neu anlegen. Hinzufügen und
Entfernen ändern nach Vorschau nur das registrierte Label der ausgewählten Zone;
andere Zonenlabels, fachfremde Tags, Standort, Gerätezuordnung und bestehende
Automationen bleiben erhalten. Nur die bestehende native HA-Berechtigung erlaubt
die Änderung; bei veralteter Vorschau neu laden, nicht überschreiben. Die frühere
PilotSuite-Profilzuordnung nicht automatisch migrieren oder parallel aktualisieren.
Kein Öffnen, Auswählen oder Speichern löst eine Geräteaktion aus.

**Zuordnungsvorschläge im Zoneneditor:** Lesbare, noch nicht zugeordnete Entitäten
anhand registrierter Geräte-Labels und eindeutiger HA-Bereiche zur Prüfung
vorschlagen. Grund pro Treffer anzeigen. Ausgeblendete/deaktivierte Einträge und
Diagnose-Unterentitäten nicht automatisch als Lücke werten. Bewusste Zuweisungen
zu anderen Zonen bleiben erhalten und gelten nicht als Fehler; geteilte Nutzung
kann der Nutzer zusätzlich ausdrücklich zuweisen. Ein Treffer ist keine
Mitgliedschaft. Erst Auswahl, Vorschau und Speichern ändern das eine Zonenlabel.

**Einstellungen → Labels verwalten:** Native Home-Assistant-Labelverwaltung zur
allgemeinen Erstellung, Bearbeitung und Zuordnung bereitstellen, bevorzugt über
die bestehende HA-Oberfläche mit ihren Berechtigungen. Ein neu erstelltes
allgemeines Label wird nicht allein durch seinen Namen zu einer Habitus-Zone.


## 1 · Brain, Zonen und Originaleditor

| ID | Funktion in Reihenfolge | Design und Abnahme | Stand |
|---|---|---|---|
| 1.01 | Übersichts-Orbit, Zone → Gerät → Entität, exakter Rückweg und stale Links | Desktop-Mausrad, Touch-Ausweichweg, Fokus, leerer Zustand; Browser Back/Forward mit nativem Panel | T |
| 1.02 | Vorhandene Licht-/Steckdosenbedienung und Originaldialoge; Gerätewerte, zugeordnete Medien und separates Signal | Bedienelemente neben Regeln, Messwert zuerst, exakte Entität, kein Befehl beim Zoomen | T |
| 1.03 | Gemeldete Anwesenheit, Nachlauf, Ablauf bzw. Fortsetzung und ausdrücklich zugeordneter manueller Modus | Status statt geschätzter Ursache; bei unbekannten Daten ehrlich leer; sichtbarer manueller Pfad getrennt | I |
| 1.04 | Native Entscheidungsknoten, belegte Stopps, keine erfundenen Ketten, gruppierte Ziele und zugehörige Helfer | Hover/Focus markiert nur betroffene Pfade, gleicher Inspector mit Tastatur und Touch | O |
| 1.05 | Native Route vom konkreten Arbeitsbereich-Regelbaustein zu exaktem Nachlaufhelfer und Originaleditor | Aktueller Wert, Quelle, Rückweg und sichere normale Bearbeitung; keine zweite Schreibstelle | O |
| 1.06 | Mini-Brain in geöffneter Zone, gleiche Daten und Renderer, unabhängiger Blickwinkel | Erst beim Öffnen, kein neues Polling, gleiche Entitätsdialoge/Regelpfade, Sprung in große Karte | O |
| 1.07 | Echter nativer Core-Browsertest: Verbindungen, Rollen, Link-Rückwege, TV-Haltefall nach Timerende und fehlende Teilquellen | Desktop/WebKit und bedienbare 320px-Variante; getrennte Status- und Aktivitätsanzeige, kein Live-Schalten | O |

## 2 · Parameter-Lernpilot am vorhandenen Nachlaufblock

| ID | Funktion in Reihenfolge | Design und Abnahme | Stand |
|---|---|---|---|
| 2.01 | Exakte Verknüpfung von Arbeitsbereich, Regelrevision, Helfer und Timer aus 1.05; historische Belege normalisieren | Bei fehlender eindeutiger Zuordnung konkret erklären, nicht aus Namen raten | O |
| 2.02 | Paarweiser Replay auf gleichen geeigneten Fällen, Abdeckung, Gegenbeispiele und unklare Fälle | Baseline und Variante klar voneinander; separate Simulation ohne Geräteeffekt | T |
| 2.03 | Berechtigte Recorder-/Trace-Daten bis zum Ergebnis im Originalregelblock verbinden | „Simulieren“ dort, Eingabegitter, Vergleich und Lücken in einer Ansicht | O |
| 2.04 | Befristete Testphase speichern, autorisierte manuelle Übernahme gegen Originalrevision prüfen, danach getrennt auswerten | Datumsbereich, Grund für Abbruch, Beobachtung auf Abruf/täglich ohne Neuanlage | T – Auswertungslogik, nicht Speicherung |
| 2.05 | Begrenzter Opt-in nur am exakten Helfer: 5–30 Minuten, kleine Schritte, maximal täglich, Hold/Rollback, Schutz bei jüngerer Änderung | Separat und standardmäßig aus; Begründung und Rückweg; keine Haushaltstestphase | O |
| 2.06 | Integrationsprüfung mit Wiederkehr, Schutzfällen, unvollständiger Historie und neueren Änderungen | Kein Vorschlag, wenn Belege fehlen; Anzeige und Zeitgrenzen mit Keyboards prüfen | O |

## 3 · Habitus-Engine und Einstellungen

| ID | Funktion in Reihenfolge | Design und Abnahme | Stand |
|---|---|---|---|
| 3.01 | Historie, bestehende Regel und Gruppenrevision für Arbeitsbereich zusammenführen; manuelle Aktionen separat belegen | Beispiele aus der Zone, unklare Herkunft sichtbar statt geraten | O |
| 3.02 | Ergänzte Lampen gegen Gruppenbestand und Fremdautomationen prüfen, negative Beispiele und späteren Prüffall werten | Erklärbarer Trefferbericht, keine stille Regeländerung | T |
| 3.03 | Lokales versionsgebundenes Modul mit Profilen, Grenzen, Aus/Ein und begrenzten Auswertungsdaten | Habitus erster Reiter, Datenlücken/Parameter sichtbar, keine parallele Schreibstelle | O |
| 3.04 | Styx-Anbieter, Tests und Modelle mit bestehenden Berechtigungen verbinden | Lokal/extern klar, kein stiller Anbieterwechsel, Schlüssel nie im Browser | T – Navigation |
| 3.05 | Add-on-Formular und vorhandene Vorgaben, Updates, Sicherungen und Diagnose abgleichen | Neustartbedarf, installierte/verfügbare Version, App-Sicherung vs HA-Sicherung, Restore nur ausdrücklich | T – Navigation |
| 3.06 | HA-Core-/Ingress-Tests für Migration, Einstellungen und Datenabschottung | Keyboard 1280/320 für Einstellungswege geprüft; echte Betreiberaktionen nicht durchgeführt | I |

## 4 · Bewegungswege und neue Automationsvorschläge

| ID | Funktion in Reihenfolge | Design und Abnahme | Stand |
|---|---|---|---|
| 4.01 | Zuordnungen, sechs Stunden lesende Recorder-Abfrage, Richtungszählung, Lücken und Duplikate | Zu-/Abfluss bedeuten Folge, keine identifizierte Person; getrennte unbekannte Wege | I |
| 4.02 | Bestätigte Nachbarschaften/Treppe nativ hinterlegen und revisionsfest abgleichen | Graue belegte Struktur; beobachtete Kandidaten separat; keine automatische Verbindung | O |
| 4.03 | Wegkarte im Brain mit Zone/Teilraum/Sensor und 2D-Ausweichansicht | Pfeile je Richtung, Häufigkeitsbreite, Filter und leere Daten; Core-Kommandoweg prüfen | I |
| 4.04 | Reale vergleichbare Ereignisse für mehrere Ziele; vorhandene, überlappende und unklare Regeln trennen | Neue Vorschläge optisch von bestehenden Regeln abheben, Beispiele und Gegenbeispiele | T – Logik |
| 4.05 | Zusatz-Auswertungsumfang und Entität nur als Zuordnungskandidat anbieten | Bestätigen, nur mit auswerten oder ignorieren; keine heimliche Verschiebung | O |
| 4.06 | Gemeinsames Vorschlagsobjekt in Brain und Zone; nativer Editor und Revisionscheck bei Übernahme | Konfigurieren, Vorschau, ausdrückliche Übernahme; keine SoundCloud-Änderung, kein Koordinator | O |

## 5 · Aktivität, Szenen und Geräte-Details

| ID | Funktion in Reihenfolge | Design und Abnahme | Stand |
|---|---|---|---|
| 5.01 | Native Zonenereignisse/Trace lesend laden; Timestamps, Filter und unklare Zusammenhänge | Zeitleiste über separatem Aktionslog; Sensorwerte keine Undo-Einträge | T – Ansicht und Normalisierung separat |
| 5.02 | Letzte fünf echte Schaltaktionen, Vorzustand und nachfolgende Änderungen prüfen; sicherer eigener Undo-Befehl | Einzeln direkt, Sammelwahl 2–5 ziehbar/Tastatur, genau eine Bestätigung, Ergebnis/Teilerfolg | T – Planung und Ansicht, keine Ausführung |
| 5.03 | „So gefällt’s mir“ mit globaler Auswahl je Zone, Unterräumen, Kategorien und exakt abwählbaren Entitäten | Aktueller Zustand einschließlich „aus“, Namensvorschau, native persistente Szene ohne Aktuation beim Speichern | O |
| 5.04 | Gespeicherte Szene lesend mit Ist vergleichen, offene/nicht vergleichbare Werte und unverändert getrennt | Inline im bestehenden Szenenabschnitt, getrennte bestehende Ein-Klick-Aktion | O |
| 5.05 | Media-/Remote-Detail in tiefstem Zoom, nur belegte Tasten und bestehende Berechtigung | Titel/Cover oder TV-Quelle, feste Fire-TV-ADB-Tasten im Testmodell, kein Befehl auf Zoom | O |
| 5.06 | Autorisiertes Kamerastandbild und bewusster Live-Detailzoom, beim Ausstieg Wiedergabe beenden | Klare Quelle/Zeit und Ausweichansicht, keine Aufzeichnung und kein Live-Haushaltsfeed im Test | O |
| 5.07 | Bestehende Zonen-/Licht-/Anwesenheitsaktionen und Statuszahlen konsistent prüfen | Keine zweite Schaltlogik oder Haus-Timelapse; klarer Umfang und tatsächlicher Zustand | O |

## Liefer- und Prüfprotokoll

- Pro Takt: Datum/Zeit, Paket-ID, Commit bzw. Testlauf, geprüftes Verhalten, offene Einschränkung und nächster konkreter Schritt. Je ein kurzer Chatbericht „Funktion“ und danach „Design“. Ist eine UI vom Funktionsschritt abhängig, explizit sagen, welcher Teil noch fehlt.
- Ein Stück ist erst integriert, wenn Einstieg, Berechtigung, Datenquelle, Wirkung/Nichtwirkung und Rückweg nachgewiesen sind. Unit- und WebKit-Fixtures sind keine Core- oder Live-Abnahme.
- Nach Umsetzung aller fünf Pakete: gemeinsame Vorabversion nach Grundabnahme und CI, keine Installation vor mindestens fünf getrennten Qualitätsrunden. Danach ein finales Release, geprüfte HA-Sicherung und genau ein natives Update mit lesender Abnahme. Keine Live-Gerätetests, keine stillen Opt-ins.

### Generelle Freigabe innerhalb der Habituszone

Eine explizit zugeordnete Entität braucht für die vorgesehene Auswertung und Bedienung in PilotSuite keinen zusätzlichen manuellen Freigabeschritt. Die bestehende Home-Assistant-Autorisierung gilt weiterhin pro Nutzer, Entität und Aktion. Zonenzuordnung vergibt keine Administratorrechte und bedeutet keine Erlaubnis für autonome Automationsänderungen, für real ausgeführte Entwicklungstests oder für Entitäten anderer Zonen. Gerätefunktionen bleiben an das konkrete Original gebunden; beispielsweise gehören Fernbedienungstasten nur zu einer explizit zugeordneten Fernbedienung des ausgewählten Players.
