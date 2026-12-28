# PilotSuite

**Beyond Smart Home**

PilotSuite ergänzt Home Assistant um verständliche Habitus-Zonen: relevante
Quellen kombinieren, Präsenz mit begrenztem Nachlauf erklären und verfügbare
Verläufe auswerten. Home Assistant bleibt Eigentümer von Geräten, Zuständen und
Ausführung. Dieses Repository ist die einzige weitergeführte Implementierung.

## Stand und Grenzen

Die veröffentlichte Basis ist [Alpha 144](https://github.com/GreenhillEfka/pilotsuite/commit/3a072b114738e74d46cd29054014f649753a8b06)
mit der separat veröffentlichten [nativen Integration 0.1.16](https://github.com/GreenhillEfka/pilotsuite/releases/tag/0.1.16).
[VERSION](VERSION) nennt die Quellversion. [CURRENT_STATE.md](CURRENT_STATE.md)
trennt die veröffentlichte Basis von der unveröffentlichten Weiterentwicklung.

**Alpha 145 ist eine ausdrücklich vorgesehene Testversion nur für die PilotSuite-App.**
Der bestehende HA-App-Store dient der realen Erprobung; keine vollständige
Produktabnahme und keine neue native Veröffentlichung oder Installation. Die
sechs offiziellen CI-Prüfungen bleiben verpflichtend.

[docs/RELEASE_STATE.json](docs/RELEASE_STATE.json) enthält historische Installationsbelege.
Der Eintrag `published_source` [im Quellstand von Alpha 144](https://github.com/GreenhillEfka/pilotsuite/blob/3a072b114738e74d46cd29054014f649753a8b06/docs/RELEASE_STATE.json)
dokumentiert Alpha 143. Welche Version aktuell installiert und geladen ist,
muss separat geprüft werden. [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)
führt offene Abnahmen auf.

Das passive Profil liest aus Home Assistant; Öffnen und Anzeigen ändern keine
Geräte, Regeln, Rollen oder Tags. Vorhandene eng begrenzte native Bedien- und
Verwaltungspfade verwenden ausschließlich die aktuellen HA-Rechte und eine
ausdrückliche Bedienentscheidung. Allgemeine automatische Ausführung bleibt
gesperrt; Zonen und Konfiguration können lokal in PilotSuite gespeichert werden. Der Styx-Textchat im bestehenden App-Panel nutzt zwei mitgelieferte lokale
Modelle ohne Hausdaten oder Steuerzugriff. Laufinspektor, Styx und Wissensatlas erfinden
keine Belege: Ohne die für den jeweiligen Pfad erforderliche und separat freigegebene
Quelle bleibt eine Beleglücke.

## Konzept in Kürze

Eine bestehende Zoneninstanz verbindet relevante HA-Quellen, eine deterministische
Präsenzentscheidung und eine nachvollziehbare Anzeige. Optional kommt ein geprüftes
eigenes HA-Ausgangspaket hinzu. Unklar oder unavailable bedeutet nicht frei.
TV-/Nutzungsindizien dürfen Anwesenheit nur begrenzt stützen.

Die aktuelle Konzeptkonsolidierung priorisiert eine einfache Zonenansicht statt
mehrerer konkurrierender Statuskarten. Sie ist ein Umsetzungsplan, keine bereits
ausgelieferte neue Oberfläche. Die vier gespeicherten Zonen bleiben erhalten;
`golden_zone_area_ids` ist nur Erststart-Bootstrap, kein zweiter Zoneneditor.

## Installation und Entwicklung

Der Updatekanal ist das offizielle [HA-App-Repository](https://github.com/GreenhillEfka/pilotsuite).
Diese Fassung zielt auf HAOS `x86_64` (`amd64`); auf ARM nicht installieren. Installiere
oder aktualisiere erst, wenn die beabsichtigte Version im Store verfügbar ist und ein
zugehöriges Release vorliegt. Für bestehende Installationen zuerst den Iststand und
die PilotSuite-Sicherung prüfen. GitHub-Release-ZIPs sind keine HA-App-Repositories.

- [Installation](docs/INSTALLATION.md): Einrichtung und lesende Abnahme.
- [Entwicklung](docs/DEVELOPMENT.md): Abhängigkeiten, Tests und Containerbuild.
- [Release-Runbook](docs/RELEASE_RUNBOOK.md): überprüfbarer PR, CI und PilotSuite-only-Sicherung.

## Dokumentationsweg

| Frage | Zuständiges Dokument |
|---|---|
| Was soll das Produkt leisten? | [VISION](docs/VISION.md) |
| Wer besitzt welche Logik/Daten? | [ARCHITECTURE](docs/ARCHITECTURE.md) |
| Was wird als Nächstes umgesetzt? | [ROADMAP](docs/ROADMAP.md) |
| Wie soll die Bedienung einfacher werden? | [UX_WORKSPACE](docs/UX_WORKSPACE.md) |
| Welche Präsenz-/Ausgangsregeln gelten? | [ZONE_INSTANCE_V2](docs/ZONE_INSTANCE_V2.md) |
| Warum wurden Entscheidungen getroffen? | [DECISIONS](DECISIONS.md) |
| Welche Grenzen gelten für Zugriffe? | [SECURITY](docs/SECURITY.md) |

Ältere Paketdokumente beschreiben ihren historischen oder Legacy-Funktionsumfang,
nicht automatisch den aktuellen Gesamtzustand. Einstieg für Fortsetzungen:
[AI_CONTEXT.md](AI_CONTEXT.md). Kein zweites Repository, keine zweite Lernengine.
