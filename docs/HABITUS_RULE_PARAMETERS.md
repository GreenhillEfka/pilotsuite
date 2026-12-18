# Bestehende Regeln über Parameter nachjustieren

Ziel ist, Werte bestehender Automationen in der Zone einzustellen. PilotSuite ist kein zweiter grafischer Regelgenerator: Auslöser, Bedingungen, Aktionen, Szenen und bestehende Vorränge bleiben erhalten.

1. **Bestehende Helfer zuerst.** Ist ein freigegebener nativer Helfer als tatsächliche Quelle für genau diesen Parameter belegt, zeigt PilotSuite denselben Helfer mit Einheit und Grenzen im Regelkontext. Sie erstellt keine Kopie. Berechtigung und tatsächlicher neuer Wert kommen aus Home Assistant. Ist die Verknüpfung nicht eindeutig belegt, zeigt die Ansicht keinen scheinbar wirksamen Regler.
2. **Fest eingebaute Werte separat.** Der Entwurf prüft aktuell einfache Zustands-Auslöser in Sekunden, eine direkte Zustandsbedingung und die Helligkeit einer direkten Lichtaktion. Er lehnt Vorlagen, mehrdeutige Pfade, nicht zugeordnete Ziele und veraltete Regelstände für diese Änderung ab. Unveränderte Teile der Automation bleiben unverändert. Das ist zunächst interne Vorschau, noch keine Zonen-UI und kein Speichern.
3. **Speichern nur für die bestätigte Quelle.** Der [HA-Core-Editor in 2026.12.0](https://github.com/home-assistant/core/blob/2026.12.0/homeassistant/components/config/view.py) sperrt und schreibt zwar atomar, nimmt aber keine erwartete Revision an. Ein getrenntes Lesen und anschließendes Schreiben in PilotSuite schützt nicht gegen parallele Änderungen. Außerdem kann der [Automations-Editor](https://github.com/home-assistant/core/blob/2026.12.0/homeassistant/components/config/automation.py) eine fehlende ID neu anlegen oder anderen Einträgen IDs geben. Für fest eingebaute Werte sind deshalb eine gemeinsame atomare Revisionsprüfung, exakt ein vorhandener Treffer ohne Eingriff in andere Regeln, Sicherung und bestätigte Rücklesung nötig. Paket-YAML und Blueprints bleiben ohne passenden Adapter unverändert.

Die Abnahme erfolgt ohne Haushaltsschaltungen: Helferwert nach Regelverknüpfung finden und prüfen, parallele Änderung nicht überschreiben, nicht bestätigte Änderung nicht wiederholen. Keine Freigabe zur Regelbearbeitung aus einem Sensorimpuls oder einer Grafik ableiten.

## Zonenübergreifendes Lichtmodell

Die Regel bekommt drei getrennte Eingänge: einen Schalter für die dynamische Lichtregelung, einen Schalter für Stimmungsakzente und ein Ausleuchtungsziel je Zone. Jeder Eingang verwendet einen vorhandenen und fachlich bestätigten Helfer, soweit vorhanden; ein Schalter nur für Tageslichtdimmung gilt nicht als Schalter für die Einschaltgrenze. Ein reines Regenprofil ist nicht ungeprüft ein allgemeiner Stimmungsregler. Doppelte Rollen bleiben in der Ansicht unbestätigt.

* Mit dynamischem Licht aus schaltet bei bestätigtem Betreten die Zonenautomatik unabhängig von der Helligkeit. Spätere Änderungen der Helligkeit lösen darüber nichts aus.
* Mit dynamischem Licht ein entscheidet der kalibrierte Ausleuchtungsgrad. Lux ist der Messwert, nicht das Bedienziel. Historische Vergleiche müssen frische und alte Sensorwerte, Eigenlicht und vorhandene Ersatzregeln trennen. Bis zur Kalibrierung bleibt bei bisherigen Lux-Zonen die bestehende Regel maßgeblich.
* Stimmungslicht ergänzt nur einen zulässigen Lichtstart oder das zulässige Hochfahren. Es schaltet das Grundlicht nicht ein. Handbedienung oder aktive Szenen gehen vor.
* `zone_light_policy` deckt diese Zweige als reinen Testbaustein ab; das Modul schaltet nichts. Die Zuordnung und Prüfung der tatsächlich geladenen Zonenregeln erfolgen separat, bevor die neuen Bedienelemente als wirksam gelten.
