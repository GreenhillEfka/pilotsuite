# PilotSuite — das eigene Haus verstehen und bedienen

**Zielentscheidung 2026-12-27.** Der [Neustart vom September](HABITUS_FOUNDATION_RESET.md)
mit Fokus auf Zonenstruktur war die damalige Lieferphase. Seine Regeln für
Datenhoheit und Sicherheit gelten weiter. Die aktuelle [Roadmap](ROADMAP.md)
und [gemeinsame Abnahme](NEXT_COMBINED_RELEASE_ACCEPTANCE.md) legen den
weiteren Umfang fest, nicht ein früherer Installationsbericht. Die neue
Zielentscheidung ersetzt ältere Vorgaben einer gemeinsamen App-/Integrations-
Auslieferung; deren Funktionsanforderungen und historische Belege bleiben erhalten.

## Eine Oberfläche, eine Quelle

- Eine PilotSuite-App im Store und ein regulärer Einstieg in Home Assistant.
  Die App nutzt die bestehende persönliche HA-Sitzung und unterstützte
  Home-Assistant-Schnittstellen direkt. Ziel ist eine vollständige App ohne
  zusätzliche oder versteckte PilotSuite-Core-Integration, zweiten Einstieg,
  zweite Anmeldung oder eigene Zwischenschicht. Bestehende HA-Zustände,
  Register, Regeln und Ausführung bleiben bei Home Assistant; PilotSuite-eigene
  Darstellung, Entwürfe, überprüfbare Auswertung und Einstellungen bleiben in
  der bestehenden App. Eine ältere Integration wird erst nach vollständiger
  Funktionsabnahme, geprüfter Bestandsübernahme und gesonderter Freigabe entfernt.
- Neben Übersicht und 3D-Brain stehen aufklappbare **Habitus-Zonen** mit
  lesbaren Zonennamen. **Automationen**, **Szenen**, **Zonen-Editor**, **Styx**,
  **Einstellungen** und **Diagnose** haben je eine Aufgabe. **Dokumentation**
  vereint Wiki und Änderungsverlauf; **Swagger** bleibt als API-Referenz
  separat. Technische Wartung ist keine zweite Hauptoberfläche oder Anmeldung.
- HA bleibt Quelle für Entitäten, Zustände, Labels, Regeln, Helfer und Rechte.
  Originaldetails oder unterstützte native Editoren öffnen sich in derselben
  Sitzung und geben den Kontext zurück. PilotSuite kopiert keine
  Gerätekonfiguration und gibt keine eigene Karte als Original aus.
  Ein Zonenlabel ist eine Zuordnung, keine Schreibfreigabe. Andere Labels
  bleiben erhalten, mehrdeutige Zuordnungen werden sichtbar.
- Gestaltung zuerst im Browser, danach auf schmalen und echten mobilen
  Ansichten prüfen. Einheitliche Typografie, kompakte Messwert- und
  Gerätekarten, deutliche Zustände und leere Ansichten mit einer Erklärung.
  Ausführung und Rückmeldung bleiben getrennt; Tastatur, Zoom und Zurück
  gehören zur Bedienung und nicht erst zur optischen Nacharbeit.

## Fünf zusammenhängende Arbeitswege

1. **Brain und Zonen:** Ein räumliches Modell aus benannten, farbigen Zonen,
   ihren Entitäten und belegten Wechselwirkungen. Übersicht → Zone →
   Teilraum → Sensor/Gerät/Regel und zurück behalten die Orientierung.
   Die Zonenfarbe meint Zugehörigkeit, keine Live-Aktivität. Messwerte,
   Zeitstempel und kurze Verläufe zeigen echte Daten einschließlich Lücken.
   Mini-Brain und großes Brain teilen dieselbe Logik. Sensorimpuls,
   Regelausführung, aktiver Nachlauf und manuell eingeschaltetes Gerät
   brauchen unterschiedliche Belege. Keine erfundenen Pfade oder
   stillschweigend abgeschnittenen belegten Regelzweige.
2. **Nachlauf:** Originalregel und Originalhelfer ansehen. Nahe Werte
   anhand derselben historischen Fälle vergleichbar machen, mit Lücken,
   Baseline und nachvollziehbaren Folgen. Eine ausdrücklich gestartete
   und begrenzte Beobachtung ändert noch keine Einstellung. Wo vergleichbare
   Belege fehlen, gibt es keine Empfehlung. Eine spätere begrenzte Änderung
   braucht eine nachvollziehbare Übernahme und Rückkehrmöglichkeit.
3. **Habitus:** Lokal wiederkehrende Muster mit Beispielen, Gegenbeispielen
   und Abdeckung erklären, nicht pro Ereignis ein Sprachmodell aufrufen.
   Ein Vorschlag ist keine Regeländerung. Einstellungen unterscheiden
   Engine-Konfiguration, Verbindung, Rechte, Sicherungsumfang und Version.
   Präsenz ist ein unsicheres Zonensignal: Zustand, Impuls und unterstützendes
   Signal unterscheiden; unbekannt ist weder abwesend noch eine Person.
4. **Wegkarte:** Hin- und Rückrichtung unabhängig zählen, bestätigte
   räumliche Verbindung von aufgezeichneten Folgen trennen. Häufigkeit
   ist keine Live-Aktivität. Kein Personenprofil und kein zweiter
   Sonos-Koordinator. Vorschläge sind sichtbare und prüfbare Entwürfe,
   keine heimlich eingerichteten Automationen.
5. **Zeitleiste und Geräte:** Eine Zeitleiste je Zone mit Zeitstempeln,
   Belegen, begrenztem Undo und Vorschau vor Bestätigung. Szenen behalten
   ihre Originalzuordnung; Speichern und Starten sind getrennt. Medien
   zeigen echte Wiedergabe getrennt vom Helfer; ein geteilter Player bleibt
   ein Gerät. Kameradetails erst bewusst und berechtigt öffnen, weder
   automatisch laden noch aufzeichnen oder angrenzende Zonen preisgeben.

## Styx, Hermes und Hauszustand

Styx erklärt und gibt lokale Zonenauskunft. Manueller Textchat, ein bestätigter
Anbieter-/Modellkatalog und ein unterstützter HA-eigener AI Task sind getrennte Fähigkeiten,
Freigaben und Prüfungen. Keine stillen Fallbacks oder pauschale Weitergabe
von Hausdaten. Eine Hermes-Verbindung oder ein Katalogtest erlaubt weder
Chat noch automatische Analyse oder freie Gerätebefehle. Dokumentation
und Swagger unterscheiden ausführbare, begrenzte Wege von reiner Referenz.

Historische Komponentenbelege beschreiben erste lesende **House-State-Achsen**
und begrenzte ergänzende Bedienwege des früheren gemeinsamen Stands. Die Rücknahme der Anwesenheits-Sammelanzeige bei
Registry-Wechsel ist in isolierten App-Core-Tests auf beiden geprüften
Versionen belegt; dies ist kein Nachweis der vollständigen direkten App.
Aktuelle Zuordnung, Datenabdeckung und Abnahme am Zielsystem bleiben
eigenständige Anforderungen. Unbekannt bleibt unbekannt. Der weitere **House State / Equalizer** baut auf diesen
verlässlich belegten Zuständen und Berechtigungen der fünf Wege auf,
statt eine zweite Konfiguration oder Regelengine zu errichten.
**Intent, Vorausschau und Systemgesundheit** werden schrittweise an den
gemeinsamen Pfaden ergänzt. Ein vollständiger Equalizer, autonome Ableitung
neuer Regeln oder Ausführung folgen daraus noch nicht;
[technischer Entwurf und Abnahme](ARCHITECTURE.md#ergänzung-23122026--intent-vorausschau-und-systemgesundheit).
