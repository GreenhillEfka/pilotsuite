# PilotSuite für Home Assistant

> Dokumentation für PilotSuite 0.1.0-alpha.148.

- Release: `0.1.0-alpha.148`

## Öffnen

Aktualisiere den vorhandenen Eintrag **PilotSuite** im App-Store deines Home Assistant. Die Fassung verlangt bewusst die App-Berechtigung für die Core-API. Prüfe die Änderung vor dem Update und sichere die App. Nach dem Start öffnest du **PilotSuite** im HA-Menü mit deinem Administratorkonto. Eine HTTPS-Adresse, ein API-Schlüssel und eine zweite Anmeldung in PilotSuite entfallen.

Der vorherige Eintrag für die Adresse bleibt beim Update zulässig und wird ignoriert. Alte persönliche Freigaben kannst du in deinem HA-Profil widerrufen. Die App verbindet sich über ihren eigenen von HA vergebenen Zugang mit Core. Dieser bleibt im App-Prozess. Die bisherige Zusatzintegration ist für diesen Einstieg nicht erforderlich. Der alte persönliche Verbindungsordner wird weder importiert noch gelöscht.

## Eine Zone auswählen

Wähle die **Habituszone**. Das gemeinsame Kennzeichen ist standardmäßig `habitus_zone`. Der jeweilige sichtbare binäre Anwesenheitssensor trägt es und sein Zonenlabel und meldet die Geräteklasse `occupancy` oder `presence`. Wenn HA Bereichslabels meldet, muss genau ein passendes Label des Sensors zu seinem eindeutigen Bereich gehören. Mitglieder tragen dieses Zonenlabel direkt. Ein geteilter Lautsprecher kann in mehreren Zonen erscheinen. Temperatur und Feuchte richten sich nach den Sensorreferenzen des jeweiligen HA-Bereichs, der Geräteklasse und der Einheit. **Zonen aktualisieren** holt einen neuen Stand.

**Automationen**, **Szenen** und **Skripte** zeigen direkte Zuordnungen. Öffne den Regelpfad oder folge einem verknüpften Gerät. Der Graph zeigt auslesbare Konfiguration. Dynamische Ziele und fehlende Definitionen bleiben offen. Aktiviert bedeutet, dass HA die Automation eingeschaltet meldet. Ob sie lief und ob eine Wirkung eintrat, sind getrennte Fragen.

Unter **Brain anordnen** kannst du die 13 Formen zuweisen oder einen Vorschlag prüfen. **Zuordnung speichern** merkt sich die Auswahl für dein Konto. Optional kannst du Geräte und Regelbezüge im Brain als symbolische Punkte anzeigen. Sie bezeichnen keine tatsächlichen Standorte. Wähle eine Zone und dann ein Mitglied. **Zurück zur Auswahl** führt zum Ausgangspunkt zurück.

Am Gerät öffnet **Verlauf · 2 Stunden** die gespeicherten Werte eines Sensors. Null ist ein Messwert. Lücken, mehrdeutige Zeitpunkte und geänderte Einheiten ergeben keine erfundenen Messungen. Der Zeitraum kann unvollständig sein. Über **In Home Assistant öffnen** erreichst du das HA-Original im eigenen Tab. Schließe ihn für die Rückkehr.

## Eigene Regeln

1. Öffne **Eigene Regeln** in der passenden Zone. Der bisherige Bestand bleibt erhalten. Prüfe die vorhandenen Automationen auf Überschneidungen.
2. Wähle Beginn oder Ende der Präsenz, die Mindestdauer in Minuten und eine Szene, ein Licht oder ein Skript. Null Minuten bedeutet sofort beim nächsten passenden Wechsel. Bei einem zugeordneten Helligkeitssensor ist eine Luxgrenze möglich.
3. **Regel prüfen** zeigt Auslöser, Dauer, Bedingung, Aktion und Zonenlabel. Der Entwurf hat keine Wirkung. Erst das Häkchen und **In HA anlegen und aktivieren** übergeben die neue Automation an HA. Sie kann danach ohne offenen Browser laufen. Wartezeiten können bei Neustart oder Neuladen verloren gehen.
4. Prüfe die neue Regel unter **Eigene Regeln** und in den HA-Automationen. Die App prüft die gespeicherte Definition und die Zonenbindung. Bei unklarer Rückmeldung prüfe zuerst in HA, ob die Automation schon gespeichert oder aktiv ist. Eine fehlende Zuordnung kann in HA durch das Zonenlabel ergänzt werden.

Die App legt nur neue Regeln an. Pro Kombination aus Zone, Präsenzwechsel und Ziel ist eine Anlage vorgesehen. Aktivieren und Deaktivieren erfolgt mit separater Vorschau und Bestätigung. Inhalte bearbeitest du in HA. Extern veränderte Definitionen bleiben als Bestand sichtbar, sobald der gespeicherte Prüfwert abweicht. PilotSuite ersetzt keine bestehende Regel. Eigene Regeln verwenden den normalen HA-Automationseditor und dessen Speicher. Bei manueller YAML-Verwaltung kann die Funktion fehlen.

## Aktionen und Verlauf

Über **Home Assistant · Alle Entitäten, Verlauf und Aktionen** findest du auch Entitäten ohne Zonenlabel. Der Katalog stammt aus dem aktuellen HA-Bestand. Der Verlauf zeigt bis zu 500 Meldungen der letzten zwei Stunden. Die App abonniert die verfügbaren Core-Ereignisse über WebSocket, solange sie läuft. Sie hält Anzahl, Verbindungsstatus und letzten Ereignistyp im Arbeitsspeicher. **Bestand und Ereignisstand aktualisieren** zeigt den aktuellen Stand. Eine Unterbrechung kann Ereignisse kosten.

Nur das aktive HA-Eigentümerkonto kann Aktionen bestätigen. Prüfe die konkrete HA-Aktion, das Ziel und die Daten vor jedem Ausführen. Nach der Auswahl einer Entität setzt **Als Aktionsziel übernehmen** das Ziel. Bei einer Szene ist die passende Aktion `scene.turn_on`. Für Aktionen ohne separates Ziel bleibt im Zielfeld `{}`. Manche Aktionen betreffen dann viele oder alle Geräte. Die App zeigt die von HA gemeldeten Felder an. HA entscheidet, welche Daten die Aktion akzeptiert.

**Vorschau prüfen** führt noch nichts aus. Erst **Jetzt in Home Assistant ausführen** sendet die angezeigte Aktion einmal an HA. Die Bestätigung gilt 60 Sekunden. HA führt die Aktion unter dem App-Konto aus. Eine HA-Antwort allein belegt keine physische Wirkung. Bei unklarer Antwort zuerst den Zustand in HA prüfen. Die App wiederholt den Befehl nicht automatisch.

## Styx

Öffne **Styx** in der ausgewählten Zone. Prüfe den sichtbaren Kontext. Ein ausdrücklich geöffneter Messverlauf ergänzt den aktuellen Wert um den letzten aufgezeichneten Punkt und die Lücken. Erst **Styx fragen** sendet diese Auswahl und deine Frage an das im Paket enthaltene lokale Modell. Es erhält keinen HA-Zugang und führt keine Aktion aus. Antworten sind Einschätzungen. Ein Wechsel der Zone verwirft den bisherigen Kontext.
