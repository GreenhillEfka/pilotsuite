# PS-020: Zonenbestand und lokale Zuordnungen

## Zwei getrennte Wege

- **Produktoberfläche:** In der Habitusübersicht bleiben native HA-Mitgliedschaft, Bereichslage, gespeicherte Rollen und vorhandene Automations-, Szenen- oder Skriptbezüge getrennt. Das Objektlabel allein belegt weder ein Regelziel noch einen ausgeführten Lauf. Für einen eindeutigen nativen Anker mit passendem gespeichertem Profil führt **Lokale Zuordnungen prüfen und bearbeiten** in den vorausgefüllten bestehenden Zonenstruktur-Editor. Öffnen und Verwerfen schreiben nichts. Speichern nutzt den bestehenden revisionsgebundenen lokalen Zonenauftrag. Ein lokaler Edit ändert keine HA-Labels, Regeln, Geräte oder Berechtigungen. Die Rücknahme im Labortest ist eine explizite Gegenänderung im selben Editor, keine automatische Wiederherstellung.
- **Offline-Bestandsvorschau:** `zone_adoption.py` bleibt der schreibfreie Reader. Die typisierte V3-Vorschau ist nicht an den Browsereditor gekoppelt. Sie interpretiert keine Bestandsdaten aus Namen oder Einheiten anderer Felder und bestätigt nichts für den Betrieb.

Aus der Habitusübersicht geöffnete Entwürfe behalten beim Speichern die Herkunft aus Anker, Zonen-ID und Basisrevision. Der Server prüft für Struktur- und Moduländerungen vor dem lokalen Write mit derselben Bindungslogik wie der aktuelle HA-Bestand. Ist der Anker nicht mehr eindeutig an genau dieses Profil gebunden oder ist die Bindung nicht prüfbar, bleibt der Entwurf bei HTTP 409 erhalten. Die ausdrücklich lokalen Einstiege **Zone bearbeiten** und **Licht und Audio konfigurieren** benötigen keine graphische Herkunft; sie behalten ihre eigenen Validierungen und Bestätigungen.

## Optionaler typisierter Lichtauszug

```sh
PYTHONPATH=pilotsuite python3 -m pilotsuite.zone_adoption snapshot.sqlite3 \
  --source-instance synthetic-store --ha-instance synthetic-ha \
  --registry registry.json --manifest manifest.json --lighting lighting.json
```

Das Inventarmanifest pinnt die unveränderten Eingabebytes per `lighting_sha256`. Das Lichtdokument enthält `schema: pilotsuite-adoption-lighting-v1`, `source_instance`, `ha_instance`, `registry_revision`, eine eigene `revision` und die Map `zones` nach gespeicherter Zonen-ID. Jeder Eintrag trägt seine exakte `zone_revision`:

| Feld | Status für einen Wert | Einheit |
| --- | --- | --- |
| `illumination` | `observed` | `%` |
| `illumination_target` | `configured` | `%` |
| `raw_illuminance` | `observed` | `lx` |
| `dimmer` | `observed` | `%` |
| `calibration` | `historical_full_light` mit `reference` oder eine Lücke | – |

Für einen Zahlenwert sind `status`, `value`, `unit`, `point` und die stabile `entity` (`entity_id`, `platform`, `unique_id`) erforderlich. `{"status":"not_configured"}` und `{"status":"unreadable"}` sind Lücken ohne Wert; ein nicht enthaltener Eintrag ist `not_attested`. Eingerichtetes Soll `0 %`, beobachtetes `0 lx` und Dimmer `0 %` sind eigenständige Aussagen. Rename folgt nur derselben stabilen Entität; bei Ersatz, Mehrdeutigkeit oder fehlender Quelle liefert der Slot `source_unresolved` statt eines Werts. Historisches Volllicht liefert immer `operational_evidence: false`.

Falsche Pins, Instanzen, Revisionen oder Typen liefern für Licht `unavailable`, ohne die unabhängige Inventarabdeckung hochzustufen. Ohne Lichtdatei und Pin bleibt die frühere Ausgabe unverändert. SHA-256 bindet Bytes, nicht Eigentümer, Messzeit, Zulässigkeit, Regelabdeckung oder Wirkung.

## Lokale Reproduktion

- `PYTHONPATH=pilotsuite:pilotsuite/tests python3 -B -m unittest -v test_inventory_preview test_zone_adoption test_zone_adoption_retained_context`
- `PYTHON=<Python-mit-App-Abhängigkeiten> PILOTSUITE_PLAYWRIGHT=<Playwright-Modul> PILOTSUITE_CHROMIUM=<Chromium-Headless-Shell> node scripts/test_zone_workspace_browser.cjs`

Der Browser prüft den realen kanonischen App-Handler und eine Wegwerf-SQLite-Datenbank in zwei unterschiedlich aufgebauten synthetischen Zonen, bei 1.280 und 360 px. Er vergleicht auch die nach Neustart beobachteten Revisionsstände und die gespeicherten Strukturen nach der Gegenänderung. Für entzogene Bindungen folgen direkte PATCH-Gegenproben und der Vergleich vollständiger SQLite-Dumps vor und nach der Ablehnung; ein weiterer Fall entzieht die Bindung erst während der Modulverifikation. Der HA-Doppeladapter ist ausschließlich ein synthetischer Bestandslieferant; das ist weder eine echte Bestandsübernahme noch ein Nachweis des separaten Rechte-/Ingress-Pfads.
