# PilotSuite für Home Assistant

> Dokumentation für PilotSuite 0.1.0-alpha.150.

- Release: `0.1.0-alpha.150`

## Öffnen

Aktualisiere den vorhandenen Eintrag **PilotSuite** im App-Store deines Home Assistant. Die Fassung verlangt bewusst die App-Berechtigung für die Core-API. Prüfe die Änderung vor dem Update und sichere die App. Nach dem Start öffnest du **PilotSuite** im HA-Menü mit deinem Administratorkonto. Eine HTTPS-Adresse, ein API-Schlüssel und eine zweite Anmeldung in PilotSuite entfallen.

Der vorherige Eintrag für die Adresse bleibt beim Update zulässig und wird ignoriert. Alte persönliche Freigaben kannst du in deinem HA-Profil widerrufen. Die App verbindet sich über ihren eigenen von HA vergebenen Zugang mit Core. Dieser bleibt im App-Prozess. Die bisherige Zusatzintegration ist für diesen Einstieg nicht erforderlich. Der alte persönliche Verbindungsordner wird weder importiert noch gelöscht.

Öffne den Eintrag mit dem **Gehirnsymbol**. Falls eine ältere Zusatzintegration auch ein Haussymbol zeigt, blende nur diesen alten Eintrag in der Seitenleiste aus. Ein bereits geöffnetes Fenster nach dem Update einmal neu laden. Eine Versionsanzeige bestätigt zunächst nur die Oberfläche. Erst wenn die ausgewählte Zone und ihre aktuellen Werte erscheinen, ist der Datenweg für diese Ansicht belegt.

Bei verzögertem Start bleibt eine Statusmeldung sichtbar. **Erneut laden** öffnet die Oberfläche neu. Wenn „Beim Start fehlte die HA-App-Verbindung“ erscheint, kontrolliere die Version und die Zeile „HA app environment“ im App-Protokoll. „missing“ bedeutet, dass die App beim Start keine Verbindungsvorgabe erhielt. „present“ bestätigt die Übergabe. Die Antwort von Home Assistant wird gesondert geprüft. Bitte keine Schlüssel, Zugangsdaten oder vollständigen Protokolle veröffentlichen.

## Eine Zone auswählen

Wähle die **Habituszone**. Das gemeinsame Kennzeichen ist standardmäßig `habitus_zone`. Der jeweilige sichtbare binäre Anwesenheitssensor trägt es und sein Zonenlabel und meldet die Geräteklasse `occupancy` oder `presence`. Wenn HA Bereichslabels meldet, muss genau ein passendes Label des Sensors zu seinem eindeutigen Bereich gehören. Dasselbe Zonenlabel darf an mehreren HA-Bereichen stehen. Ein sichtbares Gerät erscheint in jeder Zone, deren Label an der Entität oder am zugehörigen Gerät steht. Dasselbe Label an Gerät und Entität ergibt nur einen Eintrag. Der Bereich allein ordnet kein Gerät zu. Automationen, Szenen und Skripte benötigen ihr eigenes Label. Ein geteilter Lautsprecher behält in allen Zonen seine HA-Identität. Temperatur und Feuchte richten sich nach den Sensorreferenzen des jeweiligen HA-Bereichs, der Geräteklasse und der Einheit. **Zonen aktualisieren** holt einen neuen Stand.

**Automationen**, **Szenen** und **Skripte** zeigen direkte Zuordnungen. Öffne den Regelpfad oder folge einem verknüpften Gerät. Der Graph zeigt auslesbare Konfiguration. Dynamische Ziele und fehlende Definitionen bleiben offen. Aktiviert bedeutet, dass HA die Automation eingeschaltet meldet. Ob sie lief und ob eine Wirkung eintrat, sind getrennte Fragen.

Die Hausübersicht zählt Zonen mit bestätigter Meldung und macht fehlende Abdeckung sichtbar. Temperatur, Sollwerte, Medienquelle, Lautstärke und Stummschaltung stammen vom jeweiligen Gerät. Ein aktiver HA-Timer nennt seine geplante Endzeit, ein pausierter seine gemeldete Restdauer, soweit verfügbar. Die Regelwartezeit und der Timerstatus sind getrennte Angaben. Für ein eingeschaltetes Licht mit gemeldeter Helligkeit öffnet **Helligkeit prüfen** die Vorschau.

### Ein Gerät in der Zone finden

Öffne **Gerät finden** und gib einen Teil des Namens oder der Entitäts-ID ein. Wähle bei gleichen Namen die passende ID. **Zurück zur Auswahl** führt von der Karte und nach dem Laden eines Messverlaufs wieder zum Treffer. Beim Zonenwechsel wird das Suchfeld geleert.

Am Diagramm steht bei Platz für eine kurze Beschriftung der letzte belegte Messwert mit Einheit und Messzeit. Die Uhrzeit ist in UTC angegeben. Eine spätere Messlücke lässt die Zusatzbeschriftung entfallen. Der letzte Messpunkt kann älter als der angezeigte aktuelle Zustand sein.

Im Regelpfad kennzeichnen **Wenn**, **Dann**, **Sonst** und nummerierte Varianten die konfigurierten Zweige. Welcher Zweig tatsächlich lief, lässt sich daraus allein nicht ablesen.

### Das Brain erkunden

1. Öffne **Brain anordnen**. Prüfe **Freie Regionen vorschlagen** oder wähle für jede Zone eine freie Region. **Zuordnung speichern** merkt sich die Auswahl für dein Konto. Bestehende Zuweisungen werden wiederverwendet.
2. Springe zu **Brain**. Ziehen oder Pfeiltasten drehen das Modell. Plus und Minus ändern den Zoom, **Zentrieren** setzt die Kamera zurück. Das Mini-Brain zeigt die ausgewählte Region. Für das Modell werden WebGL und ein sicherer Browserkontext benötigt. Die Zonenliste bleibt auch ohne 3D verfügbar.
3. Über **Gerätepunkte einblenden** und dann den Zonennamen oder die farbige Region kommst du in die Zone. Wähle einen Punkt oder Gerätenamen und öffne die **Gerätekarte**. **Zurück zur Auswahl**, **Zur Zonenansicht** und **Zur Gesamtansicht** führen schrittweise zurück. Farben und Positionen sind symbolisch. Die Quellenangabe zum Modell steht unter dem Brain.

Am Gerät öffnet **Verlauf · 2 Stunden** die gespeicherten Werte eines Sensors. Null ist ein Messwert. Lücken, mehrdeutige Zeitpunkte und geänderte Einheiten ergeben keine erfundenen Messungen. Der Zeitraum kann unvollständig sein. Über **In Home Assistant öffnen** erreichst du das HA-Original im eigenen Tab. Schließe ihn für die Rückkehr.

## Eigene Regeln

1. Öffne **Eigene Regeln** in der passenden Zone. Der bisherige Bestand bleibt erhalten. Prüfe die vorhandenen Automationen auf Überschneidungen.
2. Wähle Beginn oder Ende der Präsenz, die Mindestdauer in Minuten und eine Szene, ein Licht oder ein Skript. Null Minuten bedeutet sofort beim nächsten passenden Wechsel. Bei einem zugeordneten Helligkeitssensor ist eine Luxgrenze möglich.
3. **Regel prüfen** zeigt Auslöser, Dauer, Bedingung, Aktion und Zonenlabel. Der Entwurf hat keine Wirkung. Erst das Häkchen und **In HA anlegen und aktivieren** übergeben die neue Automation an HA. Sie kann danach ohne offenen Browser laufen. Wartezeiten können bei Neustart oder Neuladen verloren gehen.
4. Prüfe die neue Regel unter **Eigene Regeln** und in den HA-Automationen. Die App prüft die gespeicherte Definition und die Zonenbindung. Bei unklarer Rückmeldung prüfe zuerst in HA, ob die Automation schon gespeichert oder aktiv ist. Eine fehlende Zuordnung kann in HA durch das Zonenlabel ergänzt werden.

Die App legt nur neue Regeln an. Pro Kombination aus Zone, Präsenzwechsel und Ziel ist eine Anlage vorgesehen. Aktivieren und Deaktivieren erfolgt mit separater Vorschau und Bestätigung. Inhalte bearbeitest du in HA. Extern veränderte Definitionen bleiben als Bestand sichtbar, sobald der gespeicherte Prüfwert abweicht. PilotSuite ersetzt keine bestehende Regel. Eigene Regeln verwenden den normalen HA-Automationseditor und dessen Speicher. Bei manueller YAML-Verwaltung kann die Funktion fehlen.

## Aktionen und Verlauf

Über **Home Assistant · Alle Entitäten, Verlauf und Aktionen** findest du auch Entitäten ohne Zonenlabel. Der Katalog stammt aus dem aktuellen HA-Bestand. Der Verlauf zeigt bis zu 500 Meldungen der letzten zwei Stunden. Die App abonniert die verfügbaren Core-Ereignisse über WebSocket, solange sie läuft. Sie hält Anzahl, Verbindungsstatus und letzten Ereignistyp im Arbeitsspeicher. **Bestand und Ereignisstand aktualisieren** zeigt den aktuellen Stand. Eine Unterbrechung kann Ereignisse kosten. Im sichtbaren Fenster prüft die App bei bestätigtem Ereignisstrom alle zwölf Sekunden, ob sich der Zonenstand geändert hat. Während du liest oder etwas bearbeitest, kannst du neue Daten über **Zonen aktualisieren** übernehmen. Speichere oder verwirf Entwürfe vorher.

Nur das aktive HA-Eigentümerkonto kann Aktionen bestätigen. Prüfe die konkrete HA-Aktion, das Ziel und die Daten vor jedem Ausführen. Nach der Auswahl einer Entität setzt **Als Aktionsziel übernehmen** das Ziel. Bei einer Szene ist die passende Aktion `scene.turn_on`. Für Aktionen ohne separates Ziel bleibt im Zielfeld `{}`. Manche Aktionen betreffen dann viele oder alle Geräte. Die App zeigt die von HA gemeldeten Felder an. HA entscheidet, welche Daten die Aktion akzeptiert.

**Vorschau prüfen** führt noch nichts aus. Erst **Jetzt in Home Assistant ausführen** sendet die angezeigte Aktion einmal an HA. Die Bestätigung gilt 60 Sekunden. HA führt die Aktion unter dem App-Konto aus. Eine HA-Antwort allein belegt keine physische Wirkung. Bei unklarer Antwort zuerst den Zustand in HA prüfen. Die App wiederholt den Befehl nicht automatisch.

## Styx

Öffne **Styx** in der ausgewählten Zone. Prüfe den sichtbaren Kontext. Ein ausdrücklich geöffneter Messverlauf ergänzt den aktuellen Wert um den letzten aufgezeichneten Punkt und die Lücken. Erst **Styx fragen** sendet diese Auswahl und deine Frage an das im Paket enthaltene lokale Modell. Es erhält keinen HA-Zugang und führt keine Aktion aus. Antworten sind Einschätzungen. Ein Wechsel der Zone verwirft den bisherigen Kontext.
