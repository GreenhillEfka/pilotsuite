# Nächste gemeinsame PilotSuite-Vorabversion

Plan, keine Freigabe und keine Reservierung einer Versionsnummer. Die Nummer
erst nach Abgleich der vorhandenen Tags, Add-on- und Companion-Versionen setzen.
Basis dieses Plans: gemeinsamer Entwicklungsstand dbd4c95. Auf dem Haushaltssystem
wurde im Zuge dieser Arbeit nichts geändert. Die bestehenden Einzelpläne und die
[gemeinsame Reihenfolge](COMBINED_RELEASE_SEQUENCE.md) gelten weiter.

## Lieferumfang: fünf nutzbare Pfade in einer Version

| Strang | Sichtbar und benutzbar im Kandidaten | Entscheidende Abnahme |
|---|---|---|
| 1 · Brain und Zonen | Gemeinsame Karte, Zone → Gerät → Entität, Mini-Brain, Zustände, belegte Pfade, Bedienung und Sprung zum Originaleditor. | Richtiger Geräte- bzw. Reglerpfad, Rückweg und Tastatur; Zoomen sendet keinen Gerätebefehl. |
| 2 · Nachlauf | Vergleich direkt am vorhandenen Nachlaufregler, mit belegten Fällen und getrennt ausgewiesener Testphase; enge Opt-in-Grenzen, standardmäßig aus. | Verifizierte Regel-, Helfer- und Timerbindung; vorzeitiges Ende, Rückkehr, Neustart und Datenlücke zählen nicht als regulärer Ablauf. Reproduzierbare manuelle Übernahme und Rückkehr im Testsystem. |
| 3 · Habitus und Einstellungen | Lokale Auswertung mit Beispielen, Gegenbeispielen und Datenlücken; vereinbarte Engine-, Styx-, Diagnose-, Update- und Backup-Einstellungen. | Beobachtete Lichtwechsel nicht mit belegten Handlungen verwechseln. Keine stille Regeländerung, kein Cloud-Ausweichen, keine zweite Schlüsselpflege. |
| 4 · Wegkarte und Vorschläge | Gerichtete Wege im Brain mit Zone und Teilraum; bestätigte Struktur getrennt von beobachteten Folgen. Vorschlagskarte mit Gründen, bearbeitbarer Entwurf und getrennte, ausdrückliche Übernahme. | Echter Recorder mit Startzustand, Lücken und ausgeschlossenen Sensoren; keine Personenzuordnung. Entwurf ändert nichts, native Übernahme schützt neuere Änderungen. SoundCloud bleibt unverändert. |
| 5 · Aktivität, Szenen und Geräte | Ereigniszeitleiste und letzte fünf Schaltaktionen je Zone; Einzel-Undo und bestätigtes Sammel-Undo. Dauerhafte Szenen mit Auswahl, gespeichertem „Aus“ und Soll-Ist-Vorschau. Mediensteuerung, feste Remote-Tasten, Kamera-Standbild und bewusst geöffneter Livezoom. | Undo prüft Vorzustand und neuere Aktionen; Rückmeldungen über Speicherung und native Verfügbarkeit sind getrennt. Szenen über Companion ohne YAML-Einbindung, bleiben nach Neustart verfügbar und sind nativ aufrufbar. Mit Testgeräten nachweisen, dass Speichern, Vorschau und Zoomen nicht schalten; Wiedergabe endet beim Verlassen. Kein hausweiter Rücklauf. |

## Zonen-Labels als gemeinsame Abnahme über alle fünf Stränge

Vor der Abnahme jeder Funktion die [gemeinsamen Bindungsregeln](COMBINED_IMPLEMENTATION_QUEUE.md#gemeinsame-bindung-registrierte-native-ha-labels) anwenden.
Mindestens eine echte, lesbare Entität mit genau einem bestätigten Zonen-Label,
eine ausdrücklich geteilte Entität und einen HA-Bereich oder Dock ohne
Habitus-Anker getrennt prüfen. Der geteilte Fall ist zulässig und behält dieselbe
Originalidentität; der bloße Bereich/Dock darf keine PilotSuite-Zone, Analyse,
Schaltung oder neue Automation auslösen. Bei fehlender Quelle oder konkurrierender
Regel-/Helferrolle lautet das Ergebnis „nicht bestätigt“, nicht eine Vermutung.

Für die 3D-Karte prüfen: Labels beim Start aus, nach bewusster Wahl nur direkte
registrierte Labels im lesbaren Knotenumfang, keine Geräteaktion durch Anzeigen
oder Zoom. 5a21d43 ist mit synthetischen Daten in WebKit 1280/320 geprüft, nicht
gegen den Haushaltsbestand. Die native Redaktion der Zuordnung über
**Zonen-Editor → Geräte verwalten → Entitäten und Tags** separat abnehmen:
Entität suchen, hinzufügen, anschließend auch in HA sehen; dieselbe Entität aus
einer Zone entfernen und ihre Labels für andere Zonen sowie fachfremde Tags in
der HA-Registry erneut lesen. Rückrichtung ebenfalls prüfen: eine Labeländerung
in HA muss in der passenden PilotSuite-Zone sichtbar werden, ohne offene Eingaben
zu überschreiben. Abbrechen schreibt nichts; ein geänderter Stand oder fehlende
native Berechtigung verweigert das Speichern. Dabei keine Geräte schalten,
keine Automationen auslösen oder umschreiben und kein PilotSuite-Profil erzeugen.
Für die Dokumentation oder diese Planung werden keine HA-Labels live geändert.

Drei Vorschlagsfälle gezielt vergleichen: unbeschriftete Entität am passend
gelabelten Gerät (prüfbarer Hinweis), bewusst anders zugeordnete Entität (kein
Fehler) und Diagnose- oder ausgeblendete Entität (kein Vorschlag). Ablehnung
oder Verlassen schreibt nichts, Übernahme verwendet dieselbe Label-Vorschau.
Die separate native Labelverwaltung darf allgemeine Labels anlegen und
bearbeiten, erzeugt dadurch aber keine Habitus-Zone und umgeht keine HA-Rechte.


## Durchgängige Übergänge im gemeinsamen Stand

| Ablauf | Isolierter Nachweis | Noch nicht freigegeben |
| --- | --- | --- |
| Brain → Originalregler → Testphase → zurück | Originalwert, Regelschritt, Fokus und Blickwinkel blieben in WebKit 1280/320 unverändert. | Native Regel-/Timerdaten und belastbare Beobachtungen auf Home Assistant. |
| Wegkarte → Entwurf → dieselbe Zone | Der Rückweg liest die richtige Zone neu; ein entzogenes Ziel sperrt den Entwurf. | Echte Vorschlagsquelle und Abnahme der Übernahme; kein automatisches Speichern. |
| Zonenansicht → Zeitleiste und Szenenvorschau → zurück | Sicht und Verbindung sind getrennt geprüft; verspätete Antworten werden verworfen. Rücknahme einer belegten Einzelleuchte in WebKit geprüft. | Registrierte Szenen/Automationsaufruf in Core; ältere Recorder-Zeilen und Sammel-Undo sind nicht als rücknehmbar abgenommen. |
| Wiki → Swagger → Wiki | Gemeinsamer isolierter App-Server, lokales Swagger, ausdrückliche Leseabfrage und korrekter Wiki-Rückweg. | Nativer HTTP-Schaltweg ist noch nicht veröffentlicht oder in Swagger ausführbar. |
| HA-Labels → native Zone → Brain | Kombinierter WebKit-Lauf bei 1280/320 mit simuliertem Register grün. Direkte und geerbte Labels erzeugen keine Duplikate. | Gegen echte Registry-Ereignisse auf dem Zielsystem prüfen. |

Der gezielte gemeinsame Vorlauf ist grün. In echten, lokal geladenen Core-
Komponenten sind der Timer-Ablauf, die Registrierung einer verwalteten Szene
ohne Aktivierung und der HTTP-Schaltweg mit Anmeldung und Testlampe belegt.
Das war keine Haushaltsabnahme. Der frühere breite Lauf hatte 1.595 bestandene,
3 übersprungene und 7 durch lokale Socket-Beschränkungen blockierte Fälle.
Diese Zahl beschreibt den früheren Lauf, nicht den aktuellen Qualitätsstatus.

## Schritte zur Freigabe

1. **Schließen und zusammenführen:** Für jeden Strang Datenquelle, Berechtigung,
   Benutzerpfad, Wirksamkeit bzw. Nichtwirkung und Rückweg nachweisen. Leere
   Platzhalter, deaktivierte Funktionen und ein reiner Fixture-Pass zählen nicht
   als Lieferung für die Vorabversion.
2. **Vorprüfung:** App und Companion als zusammengehörigen Stand bauen. Die
   verfügbaren automatisierten Prüfungen, Browserfixtures und CI ausführen;
   keine separate HA-Instanz als Voraussetzung für die echte Abnahme.
   Fixture-Evidenz separat ausweisen.
3. **Eine GitHub-Vorabversion:** Changelog und Nachweis getrennt nach den fünf
   Strängen. Echte Abnahme bleibt bis zum Test auf dem Home Assistant des
   Nutzers ausdrücklich offen; keinen unvollständigen Stand installieren.
4. **Gezielter Freigabecheck statt Wiederholung:** Bestehende Nachweise
   übernehmen, wenn sich die betreffende Schnittstelle nicht geändert hat.
   Nur betroffene Pfade erneut prüfen, insbesondere die Auslieferung von App
   und Companion. Kurze zusätzliche Praxistests gehören auf das Zielsystem,
   sobald der Kandidat verfügbar ist.
5. **Rollout und echte Abnahme auf dem vorhandenen Home Assistant:** Erst
   Backup und App-/Companion-Version prüfen, dann das vereinbarte native
   Update. Alle fünf sichtbaren Pfade mit echten Zuständen und Verlaufsdaten
   prüfen. Gezieltes Schalten ist bei Bedarf erlaubt, aber nicht verpflichtend
   und kein Freigabekriterium. Durch Installation oder Öffnen einer Ansicht
   wird nichts geschaltet oder automatisch aktiviert.

## Bekannte offene Abnahme

Verbleibende Implementierung und Haushaltsabnahme nicht vermischen:
Der native HTTP-Schaltweg und die zugehörige Swagger-Seite sind im Companion
für eine explizit konfigurierte Home-Assistant-Adresse eingebunden. Der
Browser-Test bestätigt die Bedienfolge und den Rückweg mit einem simulierten
HA-Client; der HTTP-Schaltweg wurde separat in echtem Core mit einer
Testleuchte geprüft. Die Abnahme auf dem installierten Zielsystem ist offen.
Verwaltete Szenen und das optionale Aktionsgerät lassen sich ausdrücklich
einrichten. Die dedizierte Geräteaktion für eine verwaltete Einzelleuchte
ist im isolierten Core mit nativer Freigabe und Testleuchte geprüft.
Der HA-Regelschritt und seine Freigabe bleiben getrennt; bestehende
Automationen werden nicht umgebaut. Die Haushaltsabnahme bleibt offen.
Der Nachlauf-Adapter hat die Folge Präsenzwechsel, native Automation, Timer
und abschließende Regelspur im isolierten Core bestätigt. Der progressive
Vergleich am Maximalwert der vorhandenen Regel ist vom angemeldeten Editor-
WebSocket bis zum nativen Recorder geprüft (simulierte Zustandswechsel im
isolierten Core). Er zeigt fünf Vergleichswerte, nimmt keine Änderung vor und
empfiehlt aus Recorder-Indizien allein keinen Wert. Die lokale Einbindung
der geprüften Regel und die Abnahme auf dem Zielsystem sind offen.
Die Wegkarte wurde mit echtem SQLite-Recorder geprüft; daraus allein darf
kein Automationsvorschlag entstehen. Bei Habitus und Wegkarte fehlen der
echte Vorschlagsdatenpfad beziehungsweise die native Übernahme.
Sammel-Undo für zwei bis fünf belegte Aktionen hat einen ausdrücklich
freigegebenen Ausführungspfad. Der isolierte Core-Test mit zwei Testleuchten
und der Browser-Test der Bestätigung sind getrennt bestanden. Bei einer
unbestätigten Aktion stoppt die Folge und meldet das Teilergebnis, ohne
bereits bestätigte Schritte erneut anzufassen. Die Abnahme auf dem
installierten Zielsystem ist offen.

### Original-Helfer im Synapsenpfad (Folgestand)

Nur für die bereits nachgewiesene eindeutige Minutenbindung (`input_number`, 5–30 Min.) zeigt Gesamt- und Mini-Brain den Wert direkt am konfigurierten Helferknoten. Die Verbindung bleibt eine Konfigurationszuordnung, kein Ausführungsbeleg. Bei einem geänderten oder fehlenden Wert muss die Regel vor dem Öffnen erneut geprüft werden. Der ausdrückliche Klick liest die aktuelle Zonen- und Regelzuordnung mit derselben aktiven Sitzung erneut. Im nativen HA-Panel öffnet danach der Originaldialog; im App-Zugang führt der interne Weg zum vorhandenen, revisionsgesicherten Automationsregler. Kein neuer Schaltbefehl, keine zweite Konfiguration. Weitere Helfertypen erfordern eine eigene eindeutige Zuordnungs- und Bedienprüfung und werden nicht allein anhand ihres Namens freigeschaltet.

### Beschattung in der Zone und im Brain (Folgestand)

Direkt und eindeutig der Zone zugeordnete HA-Entitäten der Klassen Rollladen, Jalousie, Vorhang und Rollo erhalten einen gemeinsamen Zustandsbericht (offen/geschlossen/öffnet/schließt; Position nur als gültiger, tatsächlich gemeldeter Prozentwert). Die Zuordnung ist keine Aussage über den physischen Montageort. Garagen-, Tor-, Tür-, Fenster-, Markisen-, unbekannte Klassen, Gruppen, angenommene und wiederhergestellte Werte werden nicht freigeschaltet. Der App-Zugang zeigt ausschließlich Zustände. Im nativen HA-Panel kann die Originalentität nach ausdrücklich gewähltem Klick, erneuter exakter Zonen-/Entitäts-/Revisions- und Berechtigungsprüfung geöffnet werden; etwaige Bedienung dort unterliegt ausschließlich der bestehenden HA-Berechtigung. PilotSuite gibt keine Bewegungsbefehle ab, erweitert keine vorhandenen Freigaben und bietet kein unbeaufsichtigtes oder simuliertes Bewegen an. Ein eigener eng begrenzter Bewegungsdienst würde eine separate Freigabe und tatsächliche Core-Prüfung benötigen.


### Kamera: lokale Wiedergabe und Zuordnungsänderungen

Der native Kamera-Zugriffsbeleg führt die unmittelbar bestätigten
Abhängigkeits-IDs der Kamera und ihres Zonenankers mit (Entity-/Registry-,
Area-, erforderliche Device- und Label-IDs). Nur ein geöffnetes Kameradetail
beobachtet die vorhandenen Registry-Ereignisse. Relevante, anhand dieser
IDs oder der mitgelieferten Label-Änderungen erkennbare Änderungen
verwerfen das lokale Standbild, den Player, dessen Quelle und laufende
Anfragen. Unbeteiligte Registry-Meldungen und reine Namensänderungen
der Entität lösen keinen zusätzlichen Abruf aus. Erneutes Öffnen erfordert
eine frische Scope-Bestätigung und einen bewussten Livezoom.

Der UI-Test weist lokale Freigabe und Disposal mit synthetischem HLS nach,
nicht die Wiedergabe echter Bilder oder das Beenden eines Streams auf dem
Home-Assistant-Server. Serverereignisse, die keine erkennbaren
Abhängigkeits- oder Label-IDs enthalten, sind keine vollständige
Widerrufsbescheinigung (beispielsweise ein fremder neuer Zonenanker ohne
mitgeteilte neue Labels). Jeder neue Zugriff wird weiterhin vom Server
erneut geprüft. Bei älteren nativen Antworten ohne Scope-Watch-Feld
gelten die bisherigen Zugriffs-, Sitzungs- und Zustandsprüfungen; ein
Registry-Watch wird dafür nicht vorgetäuscht. Enthält eine aktuelle
Antwort keinen gültigen Watch-Beleg, wird das Kameradetail nicht geöffnet.
### Original-Lux-Grenze an der Regelverbindung (Folgestand)

Eine mit dem bereits vorhandenen nativen Lux-Quellenbeweis eindeutig bestätigte oberste `numeric_state`-Bedingung kann den originalen `input_number`-Grenzhelfer am konfigurierten Bedingungsknoten anzeigen. Der Klick prüft erneut dieselbe Zone, Regel, Sensor, Richtung (oberhalb/unterhalb), Bedingungsposition, Helferwert sowie geladene Konfigurations- und Bindungsrevision mit der aktuellen Sitzung. Native öffnet den HA-Originaldialog; die App öffnet den vorhandenen revisionsgeschützten Lux-Regler und kehrt intern zurück. Keine neue Freigabe und keine Änderung durch Anzeige/Zoom/Klick. Ein Lux-Trigger wird nicht aufgrund eines Namens oder desselben Sensors als Bedingung dargestellt. Unklare, entfernte oder abweichende Zuordnungen bleiben ohne Bedienlink.

### Ausleuchtungsziel als echter Zustandsauslöser (Folgestand)

Der bereits nachgewiesene native Prozent-Helfer mit eindeutiger Unterraum-Zuordnung und wörtlichem `state`-Auslöser wird am **vorhandenen Eingang dieser Regel** als „Ausleuchtungsziel · x %“ dargestellt. Es entsteht keine zweite Verbindung und keine Aussage über den tatsächlich eingestellten Dimmerwert oder die nachfolgende Aktion einer Leuchte. Die bestehende Freigabe und Prüfung aller geladenen Verbraucher bleibt maßgeblich; der Klick bestätigt erneut Zielwert, Original-Helfer, Auslöser, Regel und geladene Bindungs-/Konfigurationsrevision mit derselben Sitzung. Native öffnet den Originaldialog, App den vorhandenen Regler mit internem Rückweg. Unklare, entfernte oder abweichende Belege bleiben ohne Bedienlink. Alle Anzeigen und Navigationen sind ohne Schaltauftrag.

### Manueller Modus: vorhandener Helfer in Zone und Brain (Folgestand)

Die eindeutige bestehende manuelle Zonen-Markierung zeigt den beobachteten Helferzustand unabhängig vom Zustand der zugeordneten Leuchten. Ein Schaltursprung wird daraus ausdrücklich nicht abgeleitet. Derselbe Helfer ist in Zone, Mini- und Gesamt-Brain nach bewusster Auswahl intern erreichbar: Die aktuelle direkte `pilotsuite_control`-Mitgliedschaft und Bindungsrevision müssen bestätigt sein; danach wird mit der bestehenden `inspect`-Prüfung die tatsächliche, aktuell freigegebene Aktion nachgewiesen und die Zuordnung nochmals geprüft. Ohne passende Freigabe bleibt die Anzeige lesend. Native öffnet den HA-Originaldialog nur, wenn beide Richtungen bereits freigegeben sind, andernfalls wird höchstens die bestehende exakt freigegebene Aktion in der gleichen PilotSuite-Steuerkarte angeboten. Im App-Zugang gilt ausschließlich diese vorhandene Karte mit ausdrücklicher Vorschau und Bestätigung. Anzeige, Öffnen und Schließen schalten weder den Helfer noch Leuchten; bestehende Automationen können erst auf eine tatsächlich bestätigte Helferänderung reagieren. Keine neue Freigabe, keine zweite Konfiguration.
