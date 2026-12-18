# Habitus-Zonen, 3D-Brain und Routineprüfung (Alpha.116)

Die dokumentierte Funktion bezieht sich auf den Quellstand. Ein sichtbarer
Versionsname ist kein Nachweis dafür, dass ein Build installiert wurde.
GitHub-Tests, Store-Angebot und installierte Laufzeit sind getrennte Belege.

## Was leuchtet im Brain?

- **Blau:** Der bestätigte Eingang hat eine Zustandsänderung gemeldet, auch
  wenn keine Automation zugeordnet ist. Es wird keine Synapse ergänzt.
- **Grün:** Eine separat bestätigte native Regelspur belegt den Zweig.
  Ein statischer, auch zonenübergreifender Regelbezug bedeutet dagegen nur:
  Die geprüfte Definition referenziert ein bestätigtes Element der Zone.
- **Orange:** Ein geeignetes Gerät hat einen eigenen neuen Zustand gemeldet.
  Das ist auch ohne Regelverbindung sichtbar und beweist weder einen
  steuernden Regelpfad noch die physische Gerätewirkung.

Live-Anzeige ist zeitlich begrenzt und muss für die betreffende Zone bewusst
zugeschaltet werden. Fehlende Gerätedaten und zweifelhafte Zuordnungen bleiben
unbestätigt. Eine Simulation wird ausdrücklich als solche bezeichnet. Das Brain
schickt keine Schaltbefehle. Mit „In Styx erklären“ liest der lokale Styx dieselbe
geprüfte Aufzeichnung erneut, ohne sie an ein Modell weiterzugeben.

## Bedienen und auswerten

Die native HA-Ansicht bleibt für Freigaben und Ausführung zuständig.
Ein bestätigter nativer Zonenanker kann nach separater Vorschau als lokales
Beobachtungsprofil übernommen werden. Dazu werden weder HA-Einstellungen noch
Lernfreigaben geändert. Alle gemeldeten nativen Zuordnungen bleiben lesbar.
Lichtgruppen verwenden nur eindeutig zugeordnete, berechtigte, bestätigte
Einzelleuchten. Boolesche Helfer brauchen eine ausdrückliche Zuordnung und
die Kontrollkennzeichnung; ein nicht freigegebener Helfer bleibt lesbar.
Die erweiterten Aktionen setzen die dazu passende native Integration
`pilotsuite_single_action` 0.1.1 (Bedienprotokoll 2) voraus. Die App
ersetzt diese nicht automatisch und bietet die erweiterten Aktionen mit
einer älteren Begleitkomponente nicht an.

Routine-Beobachtung ist optional und standardmäßig aus. Nur freigegebene
Ein-/Ausgänge und der überprüfte Regelbestand gehören zur Auswertung. Eine
manuelle Schaltung wird nur bei übereinstimmendem HA-Kontext gewertet.
Angenommen, abgelehnt und zurückgestellt sind zunächst lokale Entscheidungen
in der App, keine Ausführung und keine Freigabe einer Automation.

## Abnahme vor dem Update

1. App- und Begleitpaket-Kompatibilität prüfen und den exakten Quellstand samt
   CI, Versionsmarkern und Änderungsübersicht erfassen.
2. Bestehende Zonen anhand ihrer stabilen Identitäten vergleichen. Gleiche
   Summen ersetzen keine Prüfung einzelner Zuordnungen.
3. Vor Store-Veröffentlichung bei aktiven Auto-Updates das bestehende
   PilotSuite-Paket und seine Daten separat sichern und die Sicherung prüfen.
4. Über den nativen Store aktualisieren; danach Version, Start und
   lesenden Zonen-/Brain-/Styx-Zugriff prüfen. Automationen für die Abnahme
   nicht im Haushalt auslösen.
