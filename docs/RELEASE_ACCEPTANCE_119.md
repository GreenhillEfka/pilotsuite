# PilotSuite: gemeinsame Abnahme Alpha 119

Alpha 119 und die Core-Begleitkomponente 0.1.4 (Protokoll 3) sind ein gemeinsamer Kandidat. Eine getestete Quellfassung ist keine installierte Version. Freigabe und Rollout erst nach den unten aufgeführten Nachweisen.

| Bedienweg | Maßgebliche Quelle | Grenze |
|---|---|---|
| Habitus-Zone öffnen und steuern | Aktuelle Home-Assistant-Zuordnung, native Geräterechtprüfung und vorhandene Dashboard-Aktionen | Keine erfundenen Szenen-Inversen oder Sammelziele. Schaltauftrag ist nicht gleich bestätigte physische Wirkung. |
| Akzentlicht und SoundCloud direkt in der Zone | Sichtbarer, expliziter Habitus-Dashboard-Eintrag plus native Home-Assistant-Berechtigung | Akzentlicht nutzt die hinterlegte Einzelszene oder das Zonenskript mit seinen Voraussetzungen. Gesamtzone und ausdrücklich verlinkter sichtbarer Teilraum nutzen getrennte Akzentaktionen. Ein nativer Wrapper kann explizit Timeout bzw. Szenenaufruf zurückmelden; kein gemeldeter Aufruf gilt als Nachweis des Lichtzustands. Bestätigte Akzent-Aufrufe haben ein eigenes begrenztes Antwortfenster, das länger ist als die Wartezeit des vorhandenen Lichtskripts. SoundCloud nutzt den vorhandenen Zonensteuerungsschalter; ein geteilter Schalter bleibt eine Aktion mit einem Zustand. Keine zweite Musiklogik. |
| Brain: Übersicht → Zone → Detail | Home-Assistant-Zustände, Recorder und native Regelspur | Konfigurierte Kante, blauer Sensorimpuls, bestätigter grüner Regelzweig und bekanntes Geräteziel sind unterschiedliche Aussagen. Lange Regeln blättern; eine belegte Aktion hinter Schritt acht bleibt gezielt erreichbar. |
| Automationseditor: Auslöser → Regel → Ziele | Geladene Originalautomation und vorhandene Home-Assistant-Helfer | Kein zweiter Helfer, kein zweiter Regelbesitzer. Vorschau benennt bekannte gemeinsame Verbraucher und Zonen. Unvollständige Auswirkungen bleiben erkennbar. |
| Erweitert: YAML | Genau eine vom nativen Core-Editor verwaltete Originalregel | YAML und native Automationsstruktur prüfen. Zwischenzeitliche Änderungen ablehnen. Private Einzelregel-Sicherung vor dem Speichern. Zurücklesen, gezielt neu laden und zur aktualisierten Blockansicht zurückkehren. |
| Styx | Angemeldete, begrenzte Zonenauskunft | Erklärt und führt zu Einstellungen; ist kein zweiter Schaltpfad. |

## Auf doppelte Wege geprüft

- Der reguläre Einstieg bleibt die Home-Assistant-Seitenleiste „PilotSuite“. Der Supervisor-Add-on-Einstieg bleibt ausdrücklich getrennt für Add-on-Aufgaben und ist kein zweites Zonen-Panel.
- Sensorverlauf gehört an den Sensorknoten. Kein zweiter allgemeiner Verlaufswähler im Brain.
- Ist ein vorhandener Lichthelfer im zonenbezogenen Automationseditor schreibbar, führen die Einstellungen zu diesem Editor statt einen zweiten Regler einzubauen.
- Ein YAML-Entwurf wird nicht beim Ansichtswechsel gespeichert oder in einen scheinbar vollständigen Satz Blöcke umgerechnet. Das Original bleibt maßgeblich; die Blockansicht markiert unvollständig projizierte Verbindungen.
- Native Datei- und YAML-Editoren sind nicht durchgängig dasselbe: Pakete, eigene Includes, nicht eindeutige oder nicht im nativen Editor verwaltete Regeln bleiben lesend. Bei inkompatiblem Core bleibt Inline-YAML aus.

## Release-Gates

1. Genau die gemeinsam gepinnte App- und Core-Fassung bauen; alle Jobs zum exakten Commit auswerten.
2. Isoliert mit Anmeldung im mobilen Format durchgängig prüfen: Zone → Gerät → Brain → Regelzweig → Sensorverlauf → Zonen-Editor → gemeinsame Regler → gültiges und ungültiges YAML → Rückkehr. Akzentlicht-Skript der Gesamtzone mit Erfolg und Timeout, einzeln verlinkte Teilräume ohne Zonenaktion sowie gemeinsam zugeordneten SoundCloud-Schalter aus zwei Zonen prüfen (nur Testgeräte; Nachbarzone ohne Aktion).
3. Schreibschutz: Zwei Entwürfe derselben Regel, eine zwischenzeitliche Änderung vom nativen Editor, keine stille Überschreibung. Prüfen, dass ein Speichervorgang nur die ausgewählte Regel ändert und eine gezielte Wiederherstellung vorbereitet ist.
4. Im Zielsystem die 13 realen Zuordnungen, verfügbaren Funktionen und Rechte nur lesend abgleichen; synthetische Fixtures nicht als Haushaltsnachweis behandeln. Gerätewirkungen ohne eindeutiges Signal offen lassen.
5. Vor einer tatsächlichen Installation beide Teile getrennt rücksetzbar sichern; den genau passenden App-Build und die Begleitkomponente zuordnen. Danach laufende Version, Navigation und reine Lesewege im Zielsystem bestätigen. Reale Geräte nicht probeweise auslösen.
