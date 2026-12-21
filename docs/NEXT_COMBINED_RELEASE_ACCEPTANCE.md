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
