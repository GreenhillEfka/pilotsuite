# PS-021 V2 · Laufbeleg aus dem Zustandsverlauf (lokales Labor)

Nur der bestehende synthetische Belegpfad. Unter **Hauschat → Küche → Belegfrage → Laborfenster** bleibt der Verlauf eine Recorder-/Signalansicht. Ein eindeutig zugeordnetes Ereignis bietet **Laufbeleg öffnen**. Das Öffnen liest genau den gebundenen Lauf und zeigt ihn separat; der Verlauf lädt vorher keine Spur und zeichnet keinen Trace-Puls. Bei mehrdeutiger Zuordnung bleibt die Auswahl offen. Der Laufbeleg übernimmt weder Gerätemeldung noch Regelrevision als Ersatz für eine Spur. Eine fehlende Spur sagt nicht, dass die Regel nicht lief.

## Repro am exakten Git-Stand

Aus einem sauberen Export des Kandidaten, mit Node, Python 3.14 + aiohttp, installiertem Playwright und Chromium. Die Python-Fixture startet die echte Anwendung und einen Modellkatalog-Testdienst ausschließlich auf `127.0.0.1`; die Browser-Anfrageliste erlaubt nur diese App. Keine HA-Zugangsdaten, Modellinferenz oder Mutationen. Unter macOS optional zusätzlich in einer Loopback-only `sandbox-exec`-Policy mit Chromium Headless Shell ausführen.

```sh
export PYTHON=/absolute/path/to/python3.14
export PILOTSUITE_PLAYWRIGHT=/absolute/path/to/node_modules/playwright
export PILOTSUITE_CHROMIUM=/absolute/path/to/chrome-headless-shell
node scripts/test_bound_kitchen_browser.cjs
```

Der Test erwartet **je einen `verified`-Datensatz** für 1280×960 und 320×850. Er benutzt Tab/Enter auf den Belegwegen und vergleicht die vollständigen HTTP-Projektionen, inklusive Original-UTC, Quell-IDs und Scope. Der Inspektor zeigt die passive Vergleichsnotiz separat, Styx formuliert sie als zusätzlichen Satz.

| UTC (20.11.2026) | Erwartung an den Laufbeleg |
|---|---|
| 10:02 | Keine Vorauswahl/kein Öffner: konkurrierende Zeitkandidaten; auch eine direkte Wahl bleibt offen. |
| 10:08 | `kit-manual-trace`: Handvorrang, kein Aus-Auftrag. Separate An-Meldung. |
| 10:12 | `kit-automatic-trace`: Aus-Auftrag, separate Aus-Meldung. |
| 10:16 | `kit-recorder-gap` (10:16:01Z): fehlende Regelspur, Ursache offen, kein ausgeführter Zweig belegt und kein Trace-Puls. `kit-recorder-report` (10:16:02Z) ist davon getrennt. |
| 10:21 | Fremdspur bleibt ausgeschlossen. Kein ersetzender Trace, keine Regelrevision. |

Der Lauf testet auch fremde Ereignis-/Lauf-IDs und einen alten Verlaufs-Pin per Loopback-HTTP: jeweils keine Belege und keine Quellenabfrage. Beim ausdrücklichen Öffnen wird zuerst das gebundene Recorder-Ereignis erneut geprüft und nur danach der Lauf gelesen. Die HTTP-Tests in `test_scoped_chat_evidence.py` prüfen zusätzlich ein inzwischen fehlendes Recorder-Ereignis und eine widersprüchliche Spur, die eine explizite Spurlücke nicht verdrängen darf. Abschließend: unveränderte SQLite-Datei und null Live-Regel-/Aktoraufrufe. Das ist keine Abnahme des Haushalts oder einer nativen Regelfassung und keine Freigabe zur Installation.
