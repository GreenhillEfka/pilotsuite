# PS-022 · Zonenbefunde im Lesepfad

## Was die Oberfläche belegt

- **Meine Zonen → Zone öffnen.** Vor Alltagsbrief, Präsenz- und Lichtlogik steht der letzte relevante Zonenbefund. Im Stock-Profil wird der Prozess-Schnappschuss beim Öffnen gelesen. Die synthetische Laufquelle bleibt wie in PS-021 ausdrücklich zu lesen. „Fundstelle öffnen“ ist per Tastatur erreichbar und zeigt Originalzeit, Herkunft und Alter zum Lesezeitpunkt. Ein beobachtetes Ende des Nachlaufs ist weder ein nachgewiesener Abgang noch ein Recorder-Eintrag.
- **Styx, Verlauf und Inspektor** bleiben an Zone und Zonenrevision gebunden. Der synthetische Küchenpfad verwendet den bestehenden PS-021-Resolver, einschließlich Ursprungssignal, geprüfter Regelspur oder expliziter Lücke. Ein separates Gerätesignal oder eine Fremdspur wird nicht als Ursache eingesetzt. Historische Nachweise werden nicht als geladene Regeln, heutiger Handvorrang oder aktive Schutzlogik bezeichnet. Stock-Styx und Laufinspektor übernehmen den lokalen Zonenpin; ohne gebundenen Verlauf zeigt die Dokumentation die Lücke, statt einen Verlauf vorzutäuschen.
- **Küche (%) vs. Speisekammer (lx).** Die Ansicht trennt Messgröße und Zieleinheit von Roh-Lux, deren Quelle und Zeit sowie Referenz und Kalibrierung. Vorbereitete Null ist offen. Nur explizit bestätigte `0 %` ist ein Nullziel (kein Quotient, keine Zusatzlichtanforderung). Ohne qualifizierte Volllichtreferenz wird ein positives Prozentziel nicht berechnet. `0 lx` als gültiger Istwert ist ein Messwert, auch wenn ein vorbereitetes Luxziel von `0 lx` noch offen ist. Eigenlicht und der E0/E100-Entwurf begründen weder eine Abschaltung noch eine laufende Regel. Im Stock-Profil werden nur typisierte Lux-Messungen eines stabil zugeordneten Messpunkts verwendet, kein Küchenziel erfunden.
- **B8** zeigt Vorschau, synthetisch angeforderten Wechsel und bestätigten Zustand getrennt. Nur eine frische, spätere, exakt der Anforderung und der Zonenrevision zugeordnete Rückmeldung bestätigt den Zustand. Ein Ausfall zeigt „nicht bestätigt“. Es gibt keinen Schalter, Schreibpfad, Grant, automatischen Wiederholungsversuch oder Erfolgstext. Ein verspäteter HTTP-200-Readback kann weder eine andere Zone noch eine neuere Revision derselben Zone überschreiben.

## Repro am exakten Git-Export

Aus dem Repo-Root mit Python 3.14 (in einer virtuellen Umgebung mit `pip install -r pilotsuite/requirements.txt`), Node, Playwright (`npm install --no-save --package-lock=false playwright@1.62.1`) und Chromium Headless Shell (`node node_modules/playwright/cli.js install chromium`; unter Linux ggf. zusätzlich Systembibliotheken mit `--with-deps`):

```bash
export PYTHON=/absolute/path/to/python3.14
export PILOTSUITE_PLAYWRIGHT=/absolute/path/to/node_modules/playwright
export PILOTSUITE_CHROMIUM=/absolute/path/to/chrome-headless-shell
bash scripts/repro_ps022_evidence.sh <exact-commit> <new-output-directory>
# Oder direkt aus dem entpackten Git-Archiv, ohne .git:
bash scripts/repro_ps022_evidence.sh --archive <new-output-directory>
```

Im Commit-Modus exportiert der Runner nur den gewählten Commit und protokolliert Commit, Trees und Archivdigest. Im Archivmodus kann der Runner den Commit nicht selbst verifizieren; bei Bedarf den Commit mit `git get-tar-commit-id < source.tar` vor dem Entpacken prüfen. Beide Modi brauchen weder zusätzliche Git-Objekte noch andere Worktrees oder private Daten. Die historischen synthetischen Kontrollen (`test_operator_ingress_browser.cjs`, `zone_diagnosis_fixture.py`, `test_zone_diagnosis_browser.cjs`, `incident-loopback.sb`) liegen unverändert unter `scripts/`, statt aus Entwickler-Refs nachgeladen zu werden. Die Ausgabe trennt mobilen Wartungsfokus und Wartungsabläufe (direkt und mit synthetischem Ingress), PS-021 (explizite Leseresolver), PS-022 (GET-only-Panel mit SQLite-Vergleich), die benachbarten Kontrollen und die HTTP-/Node-Tests.

Root und synthetischer Präfix sind keine native HA-Ingress-, Touch- oder Hilfstechnologieabnahme. Die Küchen-, Bad- und Optikbefunde sind synthetisch; kein Zugriff auf den Haushalt, kein Produktivbetrieb und keine Veröffentlichung. Qualifizierte E0/E100-Paare und historisch gültige Haushaltsregeln benötigen eigene geprüfte Quellen.
