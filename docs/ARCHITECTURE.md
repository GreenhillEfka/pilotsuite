# Architektur — vorhandenen Kern vereinfachen

Überprüfung vom 28.09.2026 auf Alpha.54 / Architekturkennung v23.
Diese Konsolidierung ändert weder App-Code noch Speicherformat. Ziel und Ist sind
getrennt; [ADR-042](../DECISIONS.md#adr-042--consolidate-the-product-around-the-existing-zone-instance)
begründet die Richtung.

## Datenweg und vorhandene Besitzer

`HA → WorldModel → relevante Zonenquellen → Präsenzkern → Erklärung / erlaubte Ausgabe`

Historie liefert begrenzte Analyse, niemals nachträgliche Live-Trigger.

| Verantwortung | Vorhandener Besitzer | Grenze |
|---|---|---|
| HA-Transport / aktuelle Projektion | `ha/client.py`, `ha/world.py` | Keine zweite Geräte- oder Recorder-Datenbank |
| Zone, Auswahl, gemeinsame Revision | `SelectionStore`, `ZoneStore` | Stabile IDs; Area und logische Zone unterscheiden |
| Rollen, Belege, Präsenzkonfiguration und Checkpoints | `ContextStore` mit vorhandenen Mixins | Eine SQLite-Datei, keine neue Konfigurationsquelle |
| Typisierte Präsenz / Zustandsübergang | `core/zone_presence.py` → `core/presence_kernel.py` | Kein HA-I/O im reinen Kern |
| Ablauf, Historienabfrage, Ausgang | `zone_presence_service.py` | Revision und Identität vor/nach I/O prüfen |
| Zonen-Lichtvergleich | `core/zone_lighting.py` → vorhandene `lighting_policy.py` | Nutzt die primäre Präsenz; kein zweiter Präsenzkern oder Leuchten-Executor |
| Entwürfe, Notizen, Änderungsbelege | `PlanStore` und bestehende Organisationspläne | Allgemeines Apply bleibt geschlossen |
| Darstellung | `web/` und vorhandene APIs | Keine Entscheidung oder Berechtigung im Browser |

Pfade beziehen sich auf `pilotsuite/pilotsuite/`. Die gemeinsame Datenbank heißt
`selections.sqlite3`; es existieren außerdem begrenzte Audit-/Legacy-JSONL-Dateien.
Der neue Lichtvergleich vom 30.09. speichert seine Parameter im ContextStore und
seine begrenzten letzten Lichtzwischenstände im vorhandenen `zone_operational`.
Er läuft im bestehenden Zonentakt. GET liest nur die aktuelle Projektion; Fehler
und Identitätskonflikte dürfen die primäre Präsenz nicht durch einen Lichtzustand
ersetzen. Vergleich ist keine Ausführungsfreigabe.
„Ein Besitzer“ bedeutet klare fachliche Zuständigkeit, nicht eine riesige Klasse.
Insbesondere nutzt PlanStore für aktuelle Routinen und Notizen bereits SQLite;
die frühere Aussage „Pläne bleiben JSONL“ war zu pauschal.

Die vorhandenen `domain/neurons.py`, `moods.py` und `synapses.py` bleiben erhalten:
Sie normalisieren Beobachtungen, berechnen feste Kontext-/Klimabewertungen und
erzeugen Regelvorschläge. Die Metaphern belegen kein neuronales Lernen. Im Produkt
sind „Messwert“, „Bewertung“ und „Vorschlag“ verständlicher; eine spätere gewünschte
Lichtstimmung ist davon getrennt und keine erkannte menschliche Emotion. Diese
Begriffsklärung benennt weder API-Typen noch Haushaltsentitäten automatisch um.

## Tatsächliche Komplexität, nicht nur Dateianzahl

Der gemeinsame Kernel wird heute von mehreren Pfaden verwendet:
Zoneninstanz, ausdrücklich gestarteter Alpha.48-Schattenvergleich und älterer,
öffentlich gesperrter Presence-Runtime. Gleicher Algorithmus bedeutet noch nicht
gleiche Konfiguration oder denselben Checkpoint. Die UI zeigt zusätzlich eine
Rollen-Zusammenfassung und synthetische Replays. Diese Ergebnisse dürfen nicht als
mehrere gleichwertige aktuelle Anwesenheitszustände erscheinen.

ADR-043 präzisiert die Darstellung: Ein ausdrücklich verbundener vorhandener
öffentlicher HA-Sensor liefert den benannten Bestandsstatus; die Zoneninstanz bleibt
die unabhängige PilotSuite-Berechnung, kein verdeckter Ersatz für unklare Bestandsdaten.
Schattenvergleich und Replay sind ausdrücklich benannte Diagnoseansichten.
Seit Alpha.70 im vorhandenen UI umgesetzt: reine Darstellungsentscheidung, kein
neuer Entscheider oder Controller. Eindeutige berechnete Zustände erfordern valid=true;
Bestandsmeldung, deren Gültigkeit und eigene Publikation bleiben getrennt.
Legacy-Konfigurationen bleiben
lesbar, bis eine getestete Überführung Quellen, Fristen und Bedeutungsunterschiede
erhält. Keine automatische Zusammenführung allein nach Feld- oder Anzeigenamen.

`service.py` startet heute getrennte Refresh-, Shadow-, Presence- und History-Tasks.
Alpha.59 löst die konkrete Zeit-/Frischekopplung aus dem Schattenadapter:
Der unveränderte strenge Parser liegt im vorhandenen Präsenzkernel; der Service
besitzt die gemeinsame Snapshot-Frischeprüfung. Alte Schatten-Importe und die
private Delegation bleiben kompatibel. Keine neue Service-Architektur. Die getrennten
Scheduler und gespeicherten Konfigurationen sind dadurch noch nicht konsolidiert.

## Umsetzungsentscheidung und Alternativen

| Option | Bewertung |
|---|---|
| Bestehende App konsolidieren | Gewählt: vorhandene Kernel-, Speicher-, HTTP- und Browserprüfungen weiterverwenden |
| Alles in neue HA-Automationen exportieren | Jetzt ungeeignet: Bestandsübernahme und vollständige Verbrauchermigration fehlen |
| Zusätzliche native HA-Integration | Später nur bei messbarem Nutzen; aktuell zweite Installation und zusätzliche Kompatibilitätslast |
| Framework-/Microservice-Neubau | Kein nachgewiesener Nutzen für diese Aufgaben; zusätzliche Betriebs- und Datenübergänge |

Das bestehende Ausgangspaket hat fünf Helfer: interner Zustand, Gültigkeit,
Gültigkeitsfrist, Timer und öffentlicher occupancy-Sensor. Sie dienen unterschiedlichen
Fehlerfällen. Sie allein zur Reduktion der Entitätszahl zu entfernen wäre keine
nachgewiesene Vereinfachung. Ein späterer dünner Adapter müsste dieselben
Ausfall-/Wiederanlaufgarantien und eine getestete Migration bieten.

## Kleine technische Schritte, keine neue Schicht

- Eine primäre Statusprojektion in der UI; vorhandene API-Verträge zunächst erhalten.
- Alpha.59: Zeit-/Frischefunktionen mit vergleichenden Grenz-, HTTP- und
  Ereignistests aus der Shadow-Abhängigkeit gelöst. Kein zusätzliches Datenmodell.
- Unveränderte Checkpoints und identische Ansichten möglichst nicht neu schreiben
  beziehungsweise rendern. Zuerst Schreib-/Renderhäufigkeit messen; notwendige
  Gültigkeitsaktualisierung nicht wegoptimieren.
  Im isolierten Brain-Browserfall verursachten 100 irrelevante HA-Zustandsupdates
  zuvor 1.300 beobachtete DOM-Mutationen an abgeleiteten Anzeigen (Native 320 px).
  Dieselbe Messung ergibt nach idempotenten Schreibvorgängen null Mutationen in
  App und Native bei 320/1280 px. Sensor-, Energie-, Medien-, manuelle Pfad- und
  Gültigkeitsänderungen bleiben sofort wirksam; unveränderte absolute
  Pfadfristen und Countdowns benötigen keine Neuterminierung. Das misst keine
  tatsächliche Laufzeit einer bewohnten Home-Assistant-Instanz.
- Zustandsereignisse und Deadline-Prüfung koordinieren, ohne Historien-I/O unter
  den Projektionslock zu ziehen oder einen Broker einzuführen.
- Legacy-Pfade erst nach Aufruferinventar, Migrations-/Rollbacktests und eigener
  Freigabe entfernen. Das gilt auch für gespeicherte Lernschalter.

## Ergänzung 23.12.2026 — Intent, Vorausschau und Systemgesundheit

**Entwurfsstand für den gemeinsamen nächsten Morgenkandidaten.** Drei ergänzende
Module konkretisieren den [House State / Equalizer](VISION.md#styx-hermes-und-späterer-hauszustand)
und die fünf vorhandenen Arbeitswege. Das sind keine neuen Hauptanwendungen,
kein zweiter Entscheider und noch keine Freigabe aktiver Produktfunktionen.
Die bestehende native Zielarchitektur und ihre Auslieferungs-/Abnahmegrenzen
bleiben maßgeblich; insbesondere ersetzt das Konzept nicht den Nachweis einer
installierten, einzigen PilotSuite-Oberfläche mit der echten HA-Sitzung.
Vorhandene lokale und native Module werden ergänzt, nicht verdrängt.

### 1. Gemeinsame fachliche Sprache und Zuständigkeit

`Autorisiert beobachteter Zustand → House State → Ziel / Vorhersage / Befund → Vorschlag → vorhandene Vorschau → ausdrückliche Freigabe → Original-HA-Rückmeldung`

Das ist eine fachliche Sicht auf die vorhandenen Quellen und Projektionen, kein
neuer Broker oder dauerhafter Eventstrom. Es gibt eine gemeinsame Beschreibung
von Beobachtungen und Vorschlägen; die Entität, Regel, Szene und der Helfer in
Home Assistant bleiben das Original. Native Zugriffe nutzen die aktuelle
persönliche HA-Sitzung; ein App-internes Ergebnis darf nicht ohne seinen
nachgewiesenen nativen Quellenvertrag übernommen werden.

| Beobachtung (logischer typisierter Vertrag) | Bedeutung |
| --- | --- |
| `source` | Geschlossene, bekannte Quellenart und belegter Quellbezug, z. B. HA-State, Recorder-Fenster, bestätigte Ablaufspur, qualifizierte Habitus-Beobachtung oder zugeordnete Wetterreferenz. Kein freier Endpunkt, kein Rohtrace-Export. |
| `scope` | Bestehende stabile Instanz-/Zonen-/Entitätsidentität, erforderlichenfalls Teilraum und aktuelle relevante Revision. Physisches Gerät und logische Mehrfachzuordnung bleiben getrennt. Nur aktuell zugelassener Ausschnitt. |
| `measured_at`, `value`, `unit` | Tatsächliche Mess-/Beobachtungszeit und typisierter Wert mit eindeutig passender Einheit; fehlender Zeitstempel/Wert bleibt unbekannt. Für Zeitfenster Anfang/Ende und Art des belegten Fensters ausdrücklich angeben. Leistung und Energie nicht vermischen. |
| `quality`, `coverage`, `freshness` | Beobachterstatus (belegt, unklar, nicht verfügbar), Abdeckung bezogen auf den tatsächlich geprüften Ausschnitt und Frische nach passendem Quellvertrag. Teilweise oder unbekannte Abdeckung ist nicht null und kein Vertrauenswert. Fehlende, wiederhergestellte, angenommene, mehrdeutige oder sachlich widersprüchliche Daten bleiben kenntlich. |

Aktuelle Werte, historische Beobachtungen, bestätigte Regelspuren, daraus
abgeleitete Ergebnisse und zukünftige Annahmen bleiben unterschiedliche Typen.
Frische wird aus vorhandener Zeit und Quellenregel ermittelt, nicht aus dem
Zeitpunkt, zu dem eine Karte geöffnet wurde. Ein beobachteter Wert sagt allein
nichts über die Ursache oder tatsächliche Anwesenheit einer Person. Kein
Auslesen neuer Daten nur zur Befüllung dieses Vertrages; unbekannt ist ein
zulässiges Ergebnis. Der House State führt ausschließlich die schon zugelassenen
nativen Zonen-, Energie-, Klima-, Licht-, Wetter- und Habitus-Projektionen
zusammen, unter derselben Autorität und ohne Hauskomplettheit zu behaupten.

Jeder Vorschlag benennt seinen Typ (Intent, Vorausschau, Systemgesundheit), das
konkrete Ziel bzw. den Befund, den gültigen Ausschnitt, die Quellenbezüge,
Ausgangsbedingungen, Zeitfenster, Grenzen/Unbekanntes sowie einen überprüfbaren
Entwurf mit Revision. Nur eine gemeinsame Vorschau-/Bestätigungslogik für die
bereits vorhandenen Aktionen. Aktueller menschlicher Actor, Sitzung, Rollen und
Lese-/Steuerrechte werden beim Abruf, vor/nach erforderlichem I/O, vor einem
Entwurf und unmittelbar vor einer zulässigen Bestätigung überprüft. Bei
Rollen-/Sitzungs-/Zonen-/Regel-/Zustandswechsel verfällt eine überholte Vorschau;
kein stiller Fallback, kein erneuter Schaltauftrag. Aktions- und Rücklesebeleg
sind getrennt. Keine neuen Zugriffsschlüssel, keine privaten Schlüssel,
Rohereignisse oder personenbezogenen Verhaltensprofile an Styx oder
externe Modelle weitergeben. Keine Emotionserkennung aus Hauszuständen;
„Lichtstimmung“ ist höchstens ein ausdrücklich gesetztes Ziel. Nur falls ein vorhandener Eigentümer bereits
bestätigt und dafür freigegeben ist, dürfen minimale abgeleitete Ergebnisse
revisionsgebunden gespeichert werden; keine neue Datenbank oder doppelte Historie.

### 2. Drei Module, ein vorhandener Bedienweg

| Modul und fachliche Aufgabe | MVP/Eingaben | Ausgabe und Wechselwirkung |
| --- | --- | --- |
| **Intent — ein bewusst gesetztes Ziel** | Der Benutzer wählt eine Zone, ein konkret unterstütztes Ziel und seine Grenzen (z. B. Lichtzustand/Helligkeit, Zeitpunkt oder Dauer). Bereits zugeordnete, berechtigte Originale und vorhandene Szenenziele prüfen; freie Begriffe nie als ausführbare Befehle auslegen. | Passender vorhandener Szenen-/Soll-Ist-Entwurf mit Zielen, Konflikten, nicht prüfbaren Geräten und Grenzen. Über die vorhandene Vorschau sehen, verwerfen oder gezielt bestätigen, sofern dieser Originalpfad tatsächlich unterstützt wird. Intent ist kein eigener Executor, keine automatisierte Szeneanlage und keine Erlaubnis zur Geräteänderung. Ein klarer Zieleintrag kann der Vorausschau als ausdrückliche Grenze dienen. |
| **Vorausschau — belegte Entwicklungen vorausdenken** | Bestehender House State, qualifizierte Habitus-Fälle und Gegenbeispiele, aktuelle zugelassene Referenzen für Wetter, Licht, Klima und Energie. Historische und finite Beobachtungsfenster getrennt, keine erfundenen Datenlücken oder Qualifizierung durch bloße Recorder-Nähe. Wetterbericht ist keine lokale Regenmessung; energetische Momentwerte keine Verbrauchsvorhersage. | Benannter zukünftiger Zeitraum mit belegter Grundlage, vergleichbaren Fällen, Ziel/Annahme, bekannten Grenzen und fehlender Abdeckung. Bei unzureichender Evidenz „Keine Vorausschau/kein Vorschlag“ statt glatter Kurve oder Prozentgenauigkeit. Ein möglicher zeitnaher Vorschlag führt in denselben Intent-/Szenen- oder Automation-/Nachlauf-Entwurf; niemals vorab schalten, planen, Regel ändern oder Anbieter automatisch aufrufen. Systemgesundheit kann einen konkreten Befund als Einschränkung beisteuern, nicht unverifizierte Daten ersetzen. |
| **Systemgesundheit — Daten- und Abhängigkeitsbefunde erklären** | Vorhandene Diagnose, bestätigte Geräte-/Regel-/Quellenzuordnungen, aktuelle Referenzgültigkeit, bekannte Verbindungs-/Versions-/Recorder-Abdeckung. Ausschließlich belegte konkrete Sensor-zu-Regel-Abhängigkeit, kein vollständiger Haushalts-Scan oder Ableitung allein aus Namen. | Je konkretem Ausschnitt den verlorenen/veralteten/unklaren Messwert, die bekannte Abhängigkeit und den möglichen, nicht behaupteten tatsächlichen Regel-Effekt anzeigen. Bekannter alternativer Originalpfad nur als prüfbare Option; sonst Lücke benennen. Zum vorhandenen Originaldialog, Zonen-Editor oder Diagnose führen; ein Korrekturvorschlag nutzt denselben Entwurfs-/Vorschauweg, niemals automatische Reparatur oder Rollen-/Labeländerung. Befunde begrenzen Vorausschau und Intent, ohne eine nicht bestätigte Ersatzquelle zu erfinden. |

Technische Anker im bestehenden nativen Kern (`custom_components/pilotsuite_single_action/`):
`zone_scene_snapshot.py` / `zone_scene_capture_view.js` und die getrennten
`scene_difference`-/Vorschauwege für Intent; `zone_activity_evidence.py`,
`native_finite_learning.py`, `house_presence_observation.py`,
`house_weather_observation.py`, `zone_light_observation.py` und
`zone_energy_observation.py` für die vorhandenen, unterschiedlich belegten
Vorausschau-Eingaben; `workspace_diagnostics`, vorhandene Regelmodelle und
`mountSensorFailureImpact` in `zone.js` als Ausgangspunkt für Systemgesundheit.
Es sind Integrationsstellen, keine Zusage, dass jeder benötigte Vertrag dort
bereits aktiv oder vollständig qualifiziert ist.

Alle drei Module können sich **auf denselben belegten Fall** beziehen, ohne
Entitäten zu kopieren oder das Ergebnis mehrfach zu speichern: Intent setzt
z. B. ein zulässiges zonenbezogenes Lichtziel. Vorausschau verweist auf eine
qualifizierte wiederkehrende Ankunftsbeobachtung und eine vorhandene Szene;
Systemgesundheit zeigt, dass der konkrete Helligkeits-Referenzwert derzeit nicht
bestätigt ist. Das Ergebnis ist ein begrenzter, erklärter Vorschlag mit offener
Unsicherheit, kein vorzeitiger Schaltvorgang. Die vorhandene Szene, derselbe
Regelhelfer und dieselbe Abnahmespur bleiben die zuständigen Originale.

### 3. Sichtbarkeit und Einführung

- **Zone und Brain:** dieselbe aktuelle Quellenprojektion; klare Beschriftungen
  „Ziel“, „Vorausschau“, „Systembefund“. Zonenfarbe bleibt Zugehörigkeit, verifizierte
  Aktivität behält die vorhandene pulsierende/helle Kennzeichnung, historisch
  beobachtete und hypothetische Vorschlagswege bleiben visuell und textlich
  getrennt (z. B. gestrichelt mit Zeitfenster, nie als Live-Synapse). Unbekannt
  sichtbar neutral. Bei Zoom erscheinen die existierenden Originaldetails,
  Vergleiche und Entwürfe. Kein paralleler Dashboard- oder Menübaum.
- **Automationen und Szenen:** bestehender Fluss, Originalhelfer, Soll-Ist-Abgleich,
  Vorschau, Simulation und Rückweg. Der Vorschlag darf keine zweite
  Geräte-/Szenenidentität, Steuerberechtigung oder Kopie der Konfiguration erzeugen.
  **Styx** kann den belegten Inhalt lokal erklären und zum bestehenden Einstieg
  führen, ohne automatisch private Daten oder Text an einen Anbieter abzugeben.
  **Diagnose** bleibt zentraler Ort, um einen Systembefund zu verstehen und zum
  ausgewählten Original zurückzugehen. Desktop und Mobil folgen derselben Logik.
- **Reihenfolge der MVPs:** (0) gemeinsam mit dem nächsten Morgenkandidaten dieses
  Architektur-/Abnahmekonzept aufnehmen; vorhandene Daten- und Bedienwege sowie
  native Lieferung zuerst stabilisieren. (1) Intent als ein ausdrücklich gewähltes
  Zonenziel mit vorhandener unterstützter Vorschau; (2) Systemgesundheit aus
  bestehenden konkreten Diagnose-/Abhängigkeitsbelegen; (3) Vorausschau mit
  tatsächlich qualifizierten, begrenzten Beobachtungsfenstern und transparenten
  fehlenden Fällen. Die technische Umsetzung lässt sich parallel vorbereiten,
  freigegeben wird nur die nachgewiesene zusammenhängende Funktion. Keine
  weitere Datenbank, Abfrage-Fanout, permanente Polling-Schleife, neue Engine,
  automatische Schaltung oder neue Auslieferung für einzelne Module.

### 4. Abnahmekriterien für dieselbe integrierte Fassung

| Prüfung | Mindestnachweis vor Produktfreigabe |
| --- | --- |
| Gemeinsamer Typ und Rechte | Vorhandener autorisierter Ausschnitt, korrekte Einheiten/Identitäten und gemeldete Messzeit. Fehlend/restored/unbekannt/teilweise sowie Rollen-/Sitzungs-/Zonenwechsel korrekt; keine zusätzliche Haushaltsabfrage oder Preisgabe nicht sichtbarer Daten. Keine Rohdatenpersistenz. |
| Intent | Ein ausgewähltes erlaubtes Ziel führt in dieselbe bestehende native Vorschau und zeigt die tatsächlich betroffenen Ziele und Grenzen; Abbrechen oder Schließen schreibt nichts. Änderungen am Original oder der Berechtigung machen die alte Vorschau unbrauchbar. Keine automatische Anwendung oder Ausführung. |
| Vorausschau | Gleiches geprüftes historisches bzw. qualifiziertes Fenster und Vergleichsgrundlage; unbekannte/nicht vergleichbare Fälle bleiben ausgeschlossen und sichtbar, kein Prognose-/Qualitätswert ohne unabhängig belegte ausreichende Abdeckung. Kein Schaltauftrag oder Anbieteraufruf. |
| Systemgesundheit | Ein konkret fehlender oder veralteter Messwert und nur seine bestätigten Abhängigkeiten werden nachvollziehbar gezeigt; tatsächliche Regelwirkung nicht behauptet. Keine automatische Rücksetzung oder Zuordnungsänderung. Der vorgeschlagene Rückweg nutzt das vorhandene Original. |
| Bedienung und Lieferung | Gleiche Karten, Symbole, semantischer Zoom und Rückwege im bestehenden Brain, Mini-Brain, Zone, Diagnose, Szenen und ggf. Styx. Browser 1280/320/393 px, reale isolierte gepinnte Core-Quellen und die tatsächlich unterstützte Installation/Sitzung getrennt prüfen; tatsächliches Zielsystem und iPhone ausdrücklich abnehmen. Nur die nachweislich aktive Funktion als verfügbar bezeichnen. |

## Erweiterung 23.12.2026 — Zonenübergabe und Automationsentwürfe

**Entwurfsstand für denselben nächsten Morgenkandidaten.** Zonenübergabe
vertieft Wegkarte, Habitus und bestehende Automationen/Szenen; sie ist weder
zweite Präsenzerkennung noch eigener Koordinator oder neue Regelengine. Der
oben beschriebene Beobachtungs- und Vorschlagsvertrag gilt unverändert.

### Evidenz und Übergabeentscheidung

- Die Wegkarte liefert beobachtete gerichtete Sensorfolgen (Hin- und Rückrichtung
  unabhängig) mit Zeitraum, belegter Häufigkeit und Abdeckung. Die bereits
  ausgewiesene aktuelle Zonenpräsenz, Nachlauf- und Regelbelege ergänzen diese
  Historie. Eine Sensorfolge ist kein Personenweg und allein keine Abfahrt,
  Ankunft oder Ursache. Keine personenbezogene Identifikation, Verfolgung oder
  neue Sensor-/Recorder-Abfrage nur für diesen Entwurf.
- Quellabgang und Zieleintritt separat anhand aktueller, zulässiger Originale
  prüfen. Weitere oder nicht sicher ausschließbare Belegung in der Quelle,
  überlappende Sensoren, widersprüchliche Zustände, unvollständiges Fenster,
  fehlende Zuordnung und manueller Eingriff sind eigene Einschränkungen.
  Bei belegter oder unbekannter Restbelegung bleibt die Quellzone unverändert;
  ein beobachteter Zieltrigger ist keine Freigabe zur Quellabschaltung. Ein
  ausdrücklich gesetzter Zonen-Intent, manuelle Sperre oder laufende Szene hat
  Vorrang vor einem Übergabevorschlag. Bestehende Nachlaufregler beibehalten.
- Physische Geräte und logische Mehrfachzuordnung nicht verwechseln: ein
  portabler Sonos ist dasselbe Original in mehreren Zonen. Der Entwurf darf
  weder Wiedergabe anderer Zonen übernehmen noch eine Gruppe ändern oder
  implizit erzeugen. Gemeinsame, gruppierte, unklare oder nicht berechtigte
  Ziele werden nicht in einen automatischen Schaltpfad aufgenommen. Szenenziele
  müssen exakt als bestehende autorisierte Originalzustände überprüfbar sein;
  keine Ableitung aus Namen oder Ähnlichkeit.

### Ein Vorschlag, ein Originaleditor

1. Aus belegtem gerichteten Übergang und bewusst gesetztem Ziel im vorhandenen
   Vorschlagsweg einen Entwurf bilden. Bestehende geladene Regeln im zugelassenen
   Ausschnitt auf Original-Trigger, Bedingungen, Ziele und Helfer abgleichen.
   Bei eindeutig gleichwertiger Regel auf diese zeigen; keine Kopie. Bei
   widersprüchlicher oder unvollständiger Sicht Konflikt bzw. unbekannte
   Abdeckung anzeigen, keine angeblich vollständige Duplikatprüfung.
2. Entwurf als echte HA-Automation im bestehenden Editor darstellen: Trigger
   (z. B. bestätigter Zielanstieg), Bedingungen (unabhängiger Quellabgang,
   aktuell gültiger Nachlauf, Belegungsschutz, manuelle Sperre), Aktionen
   (zulässige Originalszene/-ziele) und Grenzen (Gültigkeit, Abbruch,
   Mehrfachauslösung). Welcher Bestandteil auf bestehender Regel oder Helfer
   beruht, muss ersichtlich sein. Vorschau zeigt exakte Quell-/Zieländerungen,
   nicht betroffene Geräte, Konflikte, unbekannte Voraussetzungen und mögliche
   zeitliche Folgen über vorhandene Simulation; keine Live-Ausführung.
3. Verwerfen, korrigieren oder manuell übernehmen. Speichern und Aktivieren
   sind getrennte ausdrückliche Schritte, ausschließlich über einen tatsächlich
   unterstützten Original-HA-Konfigurationspfad mit aktueller Rolle/Sitzung,
   Identität, Regelrevision, Konfliktprüfung und Rücklesebeleg. Kein stilles
   YAML-Umschreiben oder Erzeugen einer zweiten Regel; bei fehlender sicherer
   Speichermöglichkeit bleibt es ein lesender Entwurf. Bestehende Regel nicht
   ungefragt ändern. Eine gespeicherte Regel ist kein bestätigter Lauf.
4. Erst eine gesondert ausdrücklich eingeschriebene, geprüfte Regel darf normal
   in HA laufen. Pausieren/Deaktivieren und Aufnahme widerrufen im vorhandenen
   Originaleditor; kein zweiter Scheduler, keine automatische Wiederaufnahme,
   keine Übernahme ohne aktuelle Autorität. Konfigurations-/Rollen-/Quellenwechsel
   erfordern erneute Prüfung. Keine rückwirkende Zuordnung von Wirkungen.

**Beispiel Arbeitsbereich → Kochbereich:** Häufig beobachtete Sensorrichtung
wird mit Zeitraum und Lücken angezeigt. Beim bestätigten Zieleintritt kann eine
passende bestehende Kochbereich-Szene vorgeschlagen werden. Ein Abschalten im
Arbeitsbereich ist nur ein eigener bedingter Entwurf nach unabhängig belegtem
Quellabgang und gültigem Nachlauf; bleibt dort jemand, ist die Belegung unklar
oder wurde das Licht manuell gewählt, wird die Quelle ausdrücklich nicht
verändert. Kein ungefragtes Verschieben einer Sonos-Wiedergabe. Ist eine
passende HA-Regel bereits vorhanden, öffnet PilotSuite genau diese statt einer
neuen Automation. Korrektur/Verwerfen speist nur den bestehenden zulässigen
Habitus-Feedbackweg, keine Rohbewegungsakte.

### Sichtbar im vorhandenen Bedienkonzept

- Wegkarte: gerichtete beobachtete Verbindung mit Zeitfenster, Anzahl,
  Abdeckung und bewusstem Einstieg „Übergabe prüfen“. Keine automatische
  Vorbereitung von Schaltaufträgen beim Öffnen der Karte.
- Gesamt- und Mini-Brain: dieselben Zonen/Entitäten und Verbindungen. Beobachtung
  als historisch gekennzeichnete Spur, Vorschlag gestrichelt mit Text,
  konfigurierte Originalregel separat, bestätigter aktueller Ablauf nur bei
  echter gegenwärtiger Laufspur hell/pulsierend. Kein falscher Aktivitätsimpuls
  aus Häufigkeit, gespeicherter Szene oder einem Entwurf; reduzierte Bewegung
  weiterhin respektieren. Ein Klick öffnet denselben vorhandenen Detailbereich.
- Zone: ein klarer Übergabestatus mit Beleg („Beobachtet“, „Vorschau“,
  „Freigegeben“ oder „Blockiert“); Freigabe ist nicht Ausführung. Auswahl führt
  zum vorhandenen Regel-/Szenenentwurf mit Soll-Ist-Abgleich beider Zonen,
  Originalregelspur, Gründen und Grenzen; unterstützte Speichern-, Aktivieren-
  und Pausieren-Aktionen an derselben Stelle. Kein weiterer Hauptreiter,
  keine neue Konfiguration oder externer Fenstersprung.

### Stufen und Mindestabnahme

| Stufe | Beleg vor Freigabe |
| --- | --- |
| 0 — gemeinsames Konzept | Diese Erweiterung im Morgenkandidaten aufnehmen; kein Aktivitäts- oder Funktionsversprechen aus der Dokumentation. Native Lieferung bleibt P0. |
| 1 — Beobachtung | Richtung, Zeitfenster, belegte Anzahl und unbekannte Abdeckung aus vorhandener Wegkarte. Unabhängige aktuelle Quell-/Zielbelege, Rückrichtung, Mehrfachbelegung und manuelle Sperre getrennt; keine Personenspur, kein Schaltauftrag. |
| 2 — lesender Vorschlag | Exakte vorhandene Regel/Originalszene oder nachvollziehbarer Entwurf mit Bedingungen und Konflikten, gleiche Vorschau in Zone und Brain; Mehrfachzuordnung und Quelle geschützt. Gleichwertige Regel wird nicht dupliziert; bei unbekannter Abdeckung kein unbewiesener neuer Regelvorschlag als konfliktfrei. |
| 3 — manuelle Konfiguration | Tatsächlich unterstützte autorisierte native HA-Editor-Runde mit genauer Revision, expliziter Speicherung und getrenntem Aktivieren, anschließend Rücklesen; stale/revoked/abgebrochene Vorschau schreibt nichts. Pausieren/Widerruf überprüft, keine automatische Übernahme. |
| 4 — qualifizierte Beobachtung nach Aufnahme | Nur vollständig und unabhängig belegte vergleichbare Fenster für Qualität; auch zulässige Nicht-Übergaben und Gegenbeispiele, keine erfundenen Erfolge oder negativen Fälle aus lückenhafter Historie. Normale HA-Ausführung nur nach ausdrücklicher Aufnahme; kein selbsttätiges Nachregeln. |

Die bestehenden `zone_activity_evidence`-/Habitus- und Richtungsprojektionen,
Originalregel-/Szenenvorschau sowie die bisherigen Rechte- und Laufbelege sind
die Integrationsstellen, nicht der Nachweis einer bereits aktiven Übergabe.
Abnahme am realen unterstützten nativen Core-Pfad (isoliert 2026.12.2/.3),
Desktop/Mobil 1280/320/393 px, insbesondere Quellschutz bei weiterer oder
unklarer Präsenz, geteiltes Medium, alte oder widerrufene Rechte, doppelte
Regel, unterbrochene Vorschau und fehlende Ausführungsevidenz. Auf der echten
Installation gesondert prüfen; keine simulierte Aktivität als Erfolg werten.

## Quellenkritik und wiederverwendete Erkenntnisse

Erneut gelesen wurden die
[alte HA-Konzept-Richtlinie](https://github.com/GreenhillEfka/pilotsuite-styx-ha/blob/4f78be5/docs/HA_CONCEPT_DIRECTIVE.md),
[Konzeptprüfung vom April](https://github.com/GreenhillEfka/pilotsuite-styx-ha/blob/4f78be5/team/shared/handoffs/2026-04-22_PILOTSUITE_STATE_OF_THE_ART_AND_CONCEPT_REVIEW.md),
[Core-Präsenzabschluss](https://github.com/GreenhillEfka/pilotsuite-styx-core/blob/d4e3a7b7/docs/analysis/PS_CORE_SLICE_307_CORE_HABITUS_202_CLOSEOUT_2026-04-21.md)
und [Core-Architekturabschluss](https://github.com/GreenhillEfka/pilotsuite-styx-core/blob/d4e3a7b7/docs/analysis/PS_CORE_P3_011M_HEXAGONAL_ARCHITECTURE_CLOSEOUT_2026-04-19.md).

Behalten: eindeutige Besitzer, deterministische Abläufe, bestätigte Wiederanlaufbelege
und ein vollständiger Nutzerweg. Nicht übernehmen: zwei koordinierte Produkt-Repos,
HA-eigener zweiter PilotSuite-Zonenspeicher, alte Arbeitswarteschlangen oder
„abgeschlossen“ allein wegen grüner Endpointtests. ADR-009 hat die frühere
HA-Zonenhoheit ausdrücklich durch den bestehenden App-Speicher ersetzt.
PRs #103, #105, #107 und #116 erklären den heutigen Vergleichs-, Zonen-, Recovery-
und Unknown-Pfad; deren Funktionen werden nicht neu implementiert.

HA bestätigt die Notwendigkeit expliziter Deadline-/Gültigkeitssemantik:
[Timer](https://www.home-assistant.io/integrations/timer/) unterscheidet Ablauf und
Abbruch; verpasste Ablaufereignisse werden beim Start nicht nachgeliefert.
[Template-Verfügbarkeit](https://www.home-assistant.io/integrations/template/)
erlaubt eine unbekannte Ausgabe statt eines falschen Boolean-Werts.
Das begründet Schutzmaßnahmen, beweist aber keine PilotSuite-Haushaltsabnahme.
