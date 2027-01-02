# PilotSuite

> **Alpha 204 · 02.01.2027** · [Anleitung zur PilotSuite-App](pilotsuite/DOCS.md). Die offizielle Home-Assistant-App-Berechtigung ersetzt die persönliche HTTPS-Einrichtung der Alpha 146. Für Zonen, Regelpfade, eigene HA-Automationen und direkte Einzelgerätebefehle genügt der bestehende App-Eintrag. Weiter unten beschriebene frühere Oberflächen und Integrationen sind historische Referenzen.

**Beyond Smart Home**

PilotSuite ergänzt Home Assistant um verständliche Habitus-Zonen: relevante
Quellen kombinieren, Präsenz mit begrenztem Nachlauf erklären und verfügbare
Verläufe auswerten. Home Assistant bleibt Eigentümer von Geräten, Zuständen und
Ausführung. Dieses Repository ist die einzige weitergeführte Implementierung.

## Stand und Grenzen

Die Quellversion steht in [VERSION](VERSION), historische Installationsbelege
in [docs/RELEASE_STATE.json](docs/RELEASE_STATE.json). Dessen `published_source` nennt die verifizierte öffentliche Alpha-142-Quelle;
der [aktuelle Stand](CURRENT_STATE.md) trennt diesen historischen Beleg vom aktuellen Quellstand.
Ein Release-Receipt ersetzt keine aktuelle Live-Prüfung. [CURRENT_STATE.md](CURRENT_STATE.md) nennt den nächsten
Schritt; [IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) trennt vorhandene
Funktionen von offenen Abnahmen.

Das passive Profil liest aus Home Assistant; Öffnen und Anzeigen ändern keine
Geräte, Regeln, Rollen oder Tags. Vorhandene eng begrenzte native Bedien- und
Verwaltungspfade verwenden ausschließlich die aktuellen HA-Rechte und eine
ausdrückliche Bedienentscheidung. Allgemeine automatische Ausführung bleibt
gesperrt; Zonen und Konfiguration können lokal in PilotSuite gespeichert werden. Styx erklärt die von dir geprüfte Auswahl standardmäßig lokal. Optional wählst du Hermes oder Ollama und bestätigst die Empfänger in der App. Laufinspektor, Styx und Wissensatlas erfinden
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
