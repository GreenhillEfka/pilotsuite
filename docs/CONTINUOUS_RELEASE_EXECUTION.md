# Arbeitskette bis zum gemeinsamen PilotSuite-Release

**Ein Kandidat, fünf sichtbare und benutzbare Stränge.** Einzelaufgaben und
Abhängigkeiten stehen in der [Arbeitswarteschlange](COMBINED_IMPLEMENTATION_QUEUE.md),
die Lieferschwellen im [Releaseplan](NEXT_COMBINED_RELEASE_ACCEPTANCE.md).

## Startpunkte

| Strang | Jetzt erledigen | Danach unmittelbar |
|---|---|---|
| 1 · Brain und Zonen | Regel-Inspector, Originalregler und Mini-Brain mit vorhandenen nativen Zuständen verbinden. | Navigation, Rückweg und keine Aktion beim Öffnen prüfen. |
| 2 · Nachlauf | Berechtigte Datenquelle für tatsächlich belegte Timerläufe und aktuelle Bindung anschließen. | Lesende Vorschau am Originalregler, Testphase und eng begrenztes Opt-in vervollständigen. |
| 3 · Habitus | Eigene Beobachtungen und belegte Herkunft an die lokale Auswertung anbinden. | Gegenbeispiele und Einstellungen durchgängig prüfen; keine Herkunft aus Zeitnähe ableiten. |
| 4 · Wegkarte | Recorder-/Berechtigungsweg prüfen und die bestätigte Topologie sauber anbinden. | Erklärten Vorschlag in Brain und Zone bis zur ausdrücklichen, revisionsgeprüften Übernahme bringen. |
| 5 · Aktivität und Szenen | Priorität: Companion-Szenen vom Speichern bis zur stabilen nativen Registrierung und zum Aufruf verbinden; parallel Undo und Gerätedetails. | Tatsächliche Wirksamkeit, klare Statusanzeige, kein Schalten beim Speichern oder Öffnen. |

## Weiterlauf

1. Verwende pro Aufgabe **bereit → in Arbeit → Prüfung → integriert** oder
   **blockiert**. Als integriert gilt nur der nachgewiesene Produktpfad;
   Fixture, CI, GitHub und Haushalt sind getrennte Status.
2. Beginne unabhängige bereite Aufgaben parallel. Nutze genau einen Integrator
   für gemeinsame Dateien. Starte nach geprüfter Fertigstellung sofort die
   nächste bereite Aufgabe; arbeite bei einem Blocker an anderen Strängen.
3. Sichere nach jeder integrierten Aufgabe Revision, Tests, Ergebnis,
   offene Grenze und nächste Aufgabe so, dass ein neuer Lauf davon wieder
   übernehmen kann. Bei Abbruch zuerst vorhandene Arbeit und laufende Tests
   finden, nicht doppelt beginnen.
4. Der bestehende Fünf-Minuten-Lauf dient Bericht und Wiederanlauf. Er ist
   keine feste Arbeitsdauer und löst nicht selbst bei jedem lokalen Jobende aus.
   Informiere im Chat getrennt über Funktion und Design; wenn ein Test länger
   läuft, nenne den geprüften Zwischenstand statt ein Ergebnis vorwegzunehmen.
5. Sind alle fünf Stränge im Kandidaten, folgt die gemeinsame Vorprüfung,
   die Vorabversion, mindestens fünf getrennte Qualitätsrunden und der
   abgestimmte native Rollout mit Backup. Die echte Abnahme findet beim Nutzer
   statt. Gezieltes Schalten ist dort möglich, aber kein Pflichtpunkt. Erst
   nach abgeschlossenem Release/Rollout oder ausdrücklichem Stopp endet die
   Arbeitskette.
