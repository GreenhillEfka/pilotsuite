# Abnahme des nächsten gemeinsamen PilotSuite-Kandidaten

**Stand 2026-12-23.** Dieser Plan supersediert die frühere Abnahmebasis
`dbd4c95` / Alpha 125, nicht deren historische Testergebnisse. Er reserviert
keine Versionsnummer und erteilt keine Freigabe. Öffentliche Baseline:
[Alpha 139 / native 0.1.11](../CURRENT_STATE.md), exakt veröffentlichte
Quelle und native ZIP-/Receipt-Artefakte. Das ist keine Abnahme der
installierten Komponenten, des geladenen nativen Standes oder der echten
Bedienwege. Der nächste Kandidat ist vor Freigabe separat mit Commit,
App-Paket, nativer Integration und CI-Lauf zu belegen.
Der einzige tägliche Veröffentlichungspunkt ist 06:00 Uhr (Europe/Berlin);
Vorbereitung und CI laufen davor, Freigabe nur bei belegtem Ergebnis.
Zusätzliche, ausdrücklich authentifizierte Anfragen aus dem Development Hub
folgen demselben [Release-Runbook](RELEASE_RUNBOOK.md).

## P0: Ein Einstieg, ein Rückweg, keine doppelte Bedienung

- **Home Assistant → PilotSuite → Übersicht → Zone → Teilraum → Original.**
  Ein primärer Eintrag und dieselbe HA-Sitzung. Top-Level **3D-Brain**;
  unter **Habitus-Zonen** die reinen Zonennamen, nicht Geräte, Status oder
  doppelte Kategorien. Separater **Zonen-Editor** für Geräte und Labels,
  **Automationen und Szenen**, **Styx**, **Einstellungen** und **Diagnose**.
  **Dokumentation** vereint Wiki/Changelog, **Swagger** ist klar getrennt.
- **Verbindung:** HA-Zugänge in unterstützten HTTP- sowie HTTPS-Konstellationen
  und auf realem Telefon prüfen; reine Browser-Emulation separat ausweisen.
  Keine Popups, zusätzlichen Fenster/Tabs oder erneute Anmeldung im normalen
  Bedienweg. Abgelaufene HA-Sitzung normal neu anmelden, nur erlaubten Kontext
  wiederherstellen und nie einen alten Schaltauftrag wiederholen. Unsichere
  Transportwege, Zertifikatsfehler und fehlende Rechte nicht umgehen; der
  getrennte App→Host-Testkanal bleibt HTTPS mit expliziter Bindung.
- **Tastatur und Darstellung:** 1280, 320 und 393 px; Hell/Dunkel und reduzierte
  Bewegung. Menüfokus, Pfeil/Tab/Escape, Zusammenhang und genaue Rückkehr nach
  Browser-Zurück. Nutzbare Bedienelemente mindestens 44 px im mobilen
  Abnahmefall. Kein horizontaler Überlauf, gespaltenes „Anwesend“,
  winzige Achsen oder redundante Vollbreiten-Graphen.
- **Original und Daten:** Originaldetails oder unterstützte native Editoren
  innerhalb der bestehenden Sitzung. HA-Labels aus dem originalen Register,
  direkter Tag vs. Vorschlag vs. Mehrfachzuordnung sichtbar, andere Labels
  nicht überschreiben. Gerätewerte und Regelzustände bleiben HA-geführt.
  Fehlt eine nachweisbare Zuordnung, Fähigkeit oder Berechtigung, bleibt
  die Aktion ausgeblendet oder begründet gesperrt. Kein Seitenaufruf steuert
  ein Gerät, startet eine Szene oder übermittelt Chatdaten. Eine sichtbare,
  bestätigte Kamerakarte in der ausdrücklich gewählten normalen Zone darf
  ein Standbild mit begrenztem Zugriff abrufen; die Brain-Übersicht bleibt
  ohne Bildabruf, bis die Kamera bewusst geöffnet wird. Kein automatischer
  Livestream und keine Aufnahme. [Kameravertrag und Nachweisgrenze](APP_LOCAL_ENTITY_DETAILS.md).

## Fünf prüfbare Lieferstränge

| Strang | Reproduzierbarer Testfall | Darf nicht als bestanden gelten, wenn … |
|---|---|---|
| 1 · Brain und Zonen | Zone → Teilraum → Sensor/Gerät → originale Details → gleicher Fokus. Zone, Mini- und Gesamt-Brain nutzen dieselben zugeordneten Identitäten. Beobachteten Sensorimpuls, belegten ausgeführten Zweig, aktiven Nachlauf und manuellen Gerätewechsel getrennt prüfen. Stufenlos zoomen; unbekannte Werte sowie Verlaufslücken bleiben sichtbar. | Eine Farbe/alte Spur wird als Live-Verbindung gelesen, ein später Regelzweig verschwindet, ein Nachbargerät erscheint oder Ansichtswechsel löst eine Aktion aus. |
| 2 · Nachlauf | Im exakten Originaleditor aktuelle Obergrenze und nahe Werte ±1/2 vergleichen; denselben historischen Datensatz, Zähler und Lücken zeigen. Bewusste befristete Beobachtung mit Stop/Reset ohne Automatikwechsel; Anwendung nur über getrennte, begrenzte und nachprüfbare Freigabe. | Manuelles Timer-Ende, Neustart, frühere Rückkehr oder Recorder-Lücke fälschlich als reguläres Ende zählt; Vergleich am falschen Helper oder alter Regelversion hängt; lediglich synthetische Belege als eigene Empfehlung erscheinen. |
| 3 · Habitus und Einstellungen | In einer bestätigten Zone Beobachtung, belegte Ankünfte/Einschaltungen, Gegenbeispiele und unbekannte Abdeckung unterscheiden. Ungespeicherten Entwurf ansehen. Native Verbindung/Version/Sicherung/Diagnose verständlich finden und Änderungsgrenzen prüfen. | Recorder-Nähe allein Ursache wird; eine Vorschau schreibt; ein App-Speicherpunkt als vollständige HA-Sicherung erscheint oder das Laden einer Ansicht einen Provider aufruft. |
| 4 · Wegkarte | Richtungen einzeln zählen; bestätigte Strecke, beobachtete Folge und Live-Aktivität separat; Scope Zone/Teilraum, Null und unbekannte Abdeckung korrekt. Vorschlag führt in vorhandenen Editor, ohne zu speichern. | Reihenfolge mit Personentracking verwechselt, Gegenseite zusammengelegt, Datenlücke geglättet oder bestehende SoundCloud-Automation ersetzt wird. |
| 5 · Aktivität, Szenen und Geräte | Je Zone Zeitleiste mit exakten Belegen; letzte belegte Aktionen einzeln und 2–5 zur bestätigten Umkehr vorschauen. Szene aus eindeutigen Istwerten einschließlich Aus/Dimmung als Entwurf, Differenz und bewusst getrennte Speicherung/Start. Medienzustand, geteilte Sonos-Gruppe und zugeordnetes Kameradetail passiv öffnen. | Recorder-Zustand automatisch Undo wird; ein Ablehnen blind wiederholt wird; ein Szene-/Medienansichtsaufruf schaltet, eine Kamera ungefragt lädt/aufzeichnet oder eine Nachbarzone angezeigt wird. |

**Nachlauf-Abnahme:** Der qualifizierte Qualitätsindex 1–10 bleibt offen.
Helferwerte, beobachtete Rückkehrabstände und einzelne echte Core-Testläufe
sind getrennte Nachweise, kein Index. Alle Vergleichsvarianten benötigen
denselben nachweislich vollständigen und nicht nach Ergebnis ausgewählten
Datensatz; Freigabe und Nachweis auf der geladenen nativen Ziellaufzeit
werden separat festgehalten.

**Habitus-Abnahme:** Die begrenzte 15-Minuten-Lichtbeobachtung separat
prüfen: exakt zugeordnetes Licht, bestätigte Sitzung, unabhängiger
Recorder-Abgleich und kein Wiederanlauf nach Abbruch. Fehlende oder
widersprüchliche Belege erhöhen keine Lernsumme. Das ist keine Abnahme
einer mehrtägigen Musterbewertung oder Empfehlung; beides bleibt gesperrt.

Für **Styx/Hermes** getrennt protokollieren: lokale Zonenauskunft,
bestätigter Katalog-/Modelllisten-Test, bewusst gesendeter manueller Chat
und exakt zugelassener nativer AI Task. Keines davon belegt die übrigen
Funktionen. Keine Provider-Fallbacks oder pauschale Weitergabe von Hausdaten.
Spätere House-State-/Equalizer-Arbeit baut auf diesen Nachweisen auf und
ersetzt keinen der fünf Pfade.

## Freigabebelege und aktueller Blocker

1. **Quelle/Paket:** Prüfe Versionen, Release-Notizen, generiertes Wiki,
   Asset-Parität und exakt denselben Quell-/Paketstand. Anwendungs- und native
   Version separat; veröffentlichen, Store-Angebot und Installation getrennt.
2. **Tests:** Kennzeichne „synthetisch“, „isolierter echter Core“,
   „isolierter echter Supervisor + Core“ und „am Ziel geprüft“ korrekt.
   Wiederhole nach jeder Korrektur den betroffenen Weg. Für CI zusätzlich
   exakte Fallzahlen, Fehler und die geprüfte Revision festhalten.
3. **App-only Update:** Positiver Nachweis am
   [stabilen nativen Host](STABLE_NATIVE_HOST_DESIGN.md) erfordert echte
   Supervisor-Aktualisierung A→B, unveränderte offene Core-Sitzung, bestätigte
   neue App-Daten, gleiche HA-Originaldialoge und fail-closed bei fremder,
   alter oder entfernter Discovery/Autorisierung. Core-/TLS-Fixtures und
   Supervisor-Speicherprüfungen allein ersetzen diesen Test nicht.
4. **Zielabnahme:** Nur bei Freigabe und geprüfter Sicherung/Recovery den
   normalen Updateweg verwenden. Einstieg und alle fünf Wege zuerst
   lesend prüfen. Echte Geräteaktionen sind separate, begrenzte Prüfungen,
   kein Nebeneffekt und keine Voraussetzung für eine reine Lesefreigabe.
   [Release-Runbook](RELEASE_RUNBOOK.md) bleibt maßgeblich.

Die bisherigen Spezialfälle zu Lux/Originalhelfern, Beschattung,
sicherem Kamera-Widerruf und manuellem Modus bleiben in den
[Implementierungsverträgen](IMPLEMENTATION_STATUS.md) sowie im jeweiligen
[Änderungsverlauf](../CHANGELOG.md); diese Querschnittsabnahme ersetzt
sie nicht.
