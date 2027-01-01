# Zonenpfade · Arbeitsstand ab Alpha 173

## Datenvertrag und Abnahme

HA-Registry und direkt belegte Labels → Zonenanker und lokale Mitglieder → konfigurierte Schritte und Referenzen → Modulplan, Brain und native Karte. Ein Snapshot bestimmt die Identität; spätere Meldungen dürfen nur aktuell gebundene Einträge mit neuerem Zeitstempel aktualisieren. Ein Anker ist keine zusätzliche Schaltfläche. Geteilte Geräte erscheinen in jeder belegten Zone. Ein Reset ersetzt alte Referenzen, nicht die HA-Konfiguration.

| Fragestellung | Beleg | Gegenprobe |
|---|---|---|
| Welche Regel folgt? | Gleiche Helferidentität als Ziel einer Regel und Eingang der anderen | Gleichnamige Fremdzone, abweichende Revision oder deaktivierte Regel nicht als Ausführung werten |
| Wann schaltet Licht? | Expliziter Zweig, Lux, Zeit oder Sonnenstand | 0 lx ist ein Wert, fehlendes Lux keine Freigabe; mehrere Zweige nicht linearisieren |
| Ist Musik gestartet? | Controllerabsicht, HA-Start und Playerzustand getrennt | Pause, Ende, manuelle Wiedergabe; keine erfundene Playerkante |
| Was fehlt? | Lokale Einzelquellen und belegte Blueprint-Eingänge | Fehlende Lesbarkeit und fehlende Regel auseinanderhalten, kein Ersetzen besonderer Abschaltlogik |
| Was ist änderbar? | Vorschau → Entscheidung → HA-Quittung → neue Beobachtung | Ohne Quittung keine erfolgreiche Anlage behaupten. Szenen und bestehende Tags im Original bearbeiten |
| Wie navigiere ich? | Ein Gesamtmodell, lokales Segment, an Geräte gebundene Punkte, erreichbare Liste | Filter, Zurück, veralteter Fokus, kleine Breite und reduzierte Bewegung |

Keine zweite Engine. Das Regelmodell ist eine begrenzte Konfigurationsprojektion (bis 128 Schritte, begrenzte Verschachtelung), kein Jinja-Interpreter. Komplexe oder dynamische Angaben bleiben offen. Die Zustandsanzeige ist keine rückwirkende Rekonstruktion einer Kausalkette. Für einen belegten Effekt braucht es den konkreten Lauf und eine passende spätere Zustandsbeobachtung. Der Lernvergleich benötigt darüber hinaus geeignete historische Daten vor und nach einer bewusst übernommenen Änderung.

## Entwurfsgrundlagen

- [HA Labels](https://www.home-assistant.io/docs/organizing/labels/) und [Gruppen](https://www.home-assistant.io/integrations/group/): vorhandene Identitäten und Gruppenzugehörigkeit statt zweiter Zuordnung.
- [Blueprint-Schema](https://www.home-assistant.io/docs/blueprint/schema/) und [Trigger-IDs](https://www.home-assistant.io/docs/automation/trigger/#trigger-id): dieselbe Vorlage kann mehrere unabhängige Instanzen haben. Trigger und Zweig explizit verknüpfen.
- [HA WebSocket](https://developers.home-assistant.io/docs/api/websocket/), [Automationsdiagnose](https://www.home-assistant.io/docs/automation/troubleshooting/), [Timer](https://www.home-assistant.io/integrations/timer/) und [Szenen](https://www.home-assistant.io/docs/scene/): Lauf, aktive Bedingung, Szene und tatsächlicher Gerätezustand sind verschiedene Beobachtungen.
- [Edge-Path Bundling](https://arxiv.org/abs/2108.05467): Das Risiko mehrdeutiger Linien motiviert hier die Markierung belegter gemeinsamer Übergänge statt künstlicher Abkürzungen. Kein Anspruch, den Publikationsalgorithmus selbst zu implementieren.
- [W3C Zielgrößen](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) und [reduzierte Bewegung](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html): alternative Auswahl neben dichten Punkten und keine ausschließlich animierte Zustandsanzeige. Kein Konformitätszertifikat.
