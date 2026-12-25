# PilotSuite: fünf Arbeitspakete, historischer Ablauf vor Alpha 123

> Historischer Plan, nicht der heutige Releaseauftrag. Die frühere Alpha-123-Sperre, separate Vorabversion und fünf vorgeschriebenen Reviewrunden sind durch den aktuellen täglichen Morgenslot mit exakter gemeinsamer CI und ausdrücklich autorisierten Zusatzfreigaben ersetzt. Die Paketgrenzen bleiben als Design-Historie erhalten. Maßgeblich: [aktueller Releaseplan](NEXT_COMBINED_RELEASE_ACCEPTANCE.md), [Arbeitssteuerung](CONTINUOUS_RELEASE_EXECUTION.md) und [Runbook](RELEASE_RUNBOOK.md).

## Neue Reihenfolge

1. Alle fünf abgestimmten Pakete in der bestehenden PilotSuite fertigstellen. Für jedes Paket eigene abnehmbare Änderungen, Testnachweise und Changelog-Einträge führen.
2. Paketprüfungen bereits beim Bauen ausführen. Nach vollständiger Integration den gemeinsamen Kandidaten separat in Home Assistant testen und CI prüfen. Den grünen Kandidaten als GitHub-Vorabversion veröffentlichen, nicht auf dem bestehenden Home Assistant installieren.
3. Am integrierten Kandidaten mindestens fünf getrennte Iterationen für Erweiterung, Fehlerbehebung und Regression durchführen. Jeweils Ausgangsrevision, Befunde, Änderungen, Prüfnachweis und offene Punkte festhalten. Teiltests während der Umsetzung zählen nicht als eine dieser Runden.
4. Eine neue finale Version veröffentlichen und einmal über den vorhandenen nativen Backup- und Updateablauf installieren. Version und Zustand anschließend lesend prüfen. Bis dahin bleibt Alpha 123 unangetastet.

## Paketgrenzen

| Paket | Umfang und entscheidende Abnahme |
|---|---|
| 1 · Brain und Zonen | Eine räumliche Karte mit Geräte- und Entitätszoom, bestehende native Bedienung, belegte Pfade, Nachlauf, sichtbarer manueller Modus, Mini-Karte und Originaleditor. Prüfen: Zonenwechsel, Gerätenavigation, Tastatur, native Rechte, Regelpfade und keine Geräteaktion beim Öffnen. |
| 2 · Nachlauf-Lernpilot | Arbeitsbereich, genau der vorhandene Nachlaufparameter. Beobachtung und paarweise historische Simulation trennen; explizite Testphase und eng begrenzte Opt-in-Autonomie. Bestehende manuelle Schutzregeln unverändert lassen. Keine Aktivierung auf dem Live-System. |
| 3 · Habitus-Engine und Einstellungen | Lokale Erkennung ergänzter Lampen mit Gegenbeispielen; Einstellungen für Engine, Styx, Updates, Diagnose und Backups. Keine Regeländerung durch Erkennung, keine stille Cloud-Ausweichroute, keine doppelte Schlüsselpflege oder automatische Wiederherstellung. |
| 4 · Wegkarte und neue Vorschläge | Gerichtete Sensorfolgen zwischen bestätigten Zonen/Teilräumen, keine Personenzuordnung. Erklärbare neue Automationsentwürfe oder Ergänzungen im Brain und der Zone; Konfiguration und Übernahme nur über nativen expliziten Editor. SoundCloud bleibt unverändert. |
| 5 · Historie, Szenen und Gerätedetails | Ereigniszeitleiste und letzte fünf Schaltaktionen je Zone mit Zeitstempel, sicheres Einzel-Undo und bestätigtes Sammel-Undo. Dauerhafte native Szene mit auswählbaren Entitäten einschließlich „aus“ und Soll-Ist-Vorschau. Medien, feste Fernbedienungstasten über vorhandene Integration und Kamera-Standbild zu bewusst geöffnetem Livebild. Keine hausweite Timelapse. |

Die bestehenden Details der fünf Pakete gelten unverändert; dies ist keine Ersetzung der Einzelpläne. Gemeinsame Prüfung: tatsächliches isoliertes Home Assistant Core, Desktop priorisiert, WebKit-Testdaten ausdrücklich von Safari bzw. Core, GitHub und Live trennen.

## Ausgangspunkt dieser Änderung

Paket 1 bei privater Revision dc6b33d; Gerätezoom, Timer und ergänzende Anzeige mit Browser-Testdaten geprüft. Die Anbindung für die explizite Zuordnung des manuellen Modus an den nativen Arbeitsbereich sowie die echte Core-Abnahme sind offen. Pakete 2–5 sind nicht als fertig umgesetzt verifiziert. Keine der fünf Reviewrunden begonnen.
