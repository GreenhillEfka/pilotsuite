# Gemeinsame anatomische Darstellung: vorbereitete, noch gesperrte Zuordnung

**Status:** Vorbereiteter nächster Entwicklungsstand, kein aktiver
Store-/HA-Schreibpfad. Die gemeinsame Zuordnung wird momentan nicht vom
nativen Produkt ausgeliefert. Die vorhandene Browser-Zuordnung bleibt
ausdrücklich browserlokal; bei nicht bestätigter Instanz bleibt die
Anatomie neutral. Der bestehende Core-2026.12.3-Identitätsgate wird hier
nicht aufgehoben.

## Warum ein gemeinsamer, versionierter Record nötig ist

13 feste, eindeutige anatomische Segmente lassen sich nicht für beliebige
stabile IDs kollisionsfrei und zugleich unveränderlich bei späteren
Ergänzungen allein aus einer Hashfunktion bestimmen. Eine ausschließlich
sortierte aktuelle Liste hat auf zwei Browsern mit unterschiedlichen
ersten Listen unterschiedliche Ergebnisse. Deshalb braucht die
Installation einen autoritativen, rein visuellen Record mit reservierten
Slots (Tombstones). Umbenennen, Reihenfolge, vorübergehendes Entfernen
und erneutes Auftauchen eines bekannten Registry-ID ändern keinen Slot.
Neue bestätigte IDs erhalten den nächsten freien Slot; danach bleiben
sie neutral. Unbekannte oder doppelte IDs wählen niemals einen Gewinner.

## Vorbereitete native Grundlage

- Ein privater, atomar geschriebener Core-Store pro HA-Installation;
  interner Instanz-Fingerprint, feste Meshversion, bis zu 13 Slotpaare.
  Keine Änderung an HA-Bereichen, Labels, Geräten, Helfern, Szenen oder
  Automationen. Keine zusätzlichen Steuerrechte und kein zweiter
  Konfigurationseditor.
- Die Zuweisung darf nur vom nativen Server aus einer frisch bestätigten
  **vollständigen** Registry-Projektion stammen, nicht aus einer
  vom Browser behaupteten Liste. Native Registry-ID bleibt die Identität.
  Read-only Scope für teilweise lesbare Projektionen: nur aktuell lesbare
  Identitäten mit vorhandenen Slots, keine Tombstone-Identitäten für den
  Client.
- Ein gemeinsamer Lock, erwartete Revision (CAS), frische
  Actor-/Instanz-/Roster-Bestätigung vor und nach Lesen/Schreiben und
  unabhängiger Store-Readback. Unklare, fremde, beschädigte oder
  widersprüchliche Daten bleiben gesperrt. Kein automatischer Retry,
  kein automatisches Zurücksetzen. Wenn die Rolle während eines bereits
  gestarteten Store-Saves entzogen wird, wird dem Client kein Ergebnis
  mehr ausgeliefert; ein möglicherweise geschriebener rein
  visueller Record wird nicht eigenmächtig rückabgewickelt.
- Nur eine bewusst ausgelöste Zuweisungsoperation kann initialisieren
  oder erweitern. Ein normales Lesen, Mini-Brain, Teilliste, Fehler oder
  unbekannte Identität darf niemals schreiben.

Die neue Python-Klasse und private Store-Factory sind vorbereitet; die
genuine Core-.2/.3-Store-/Registry-Fixture ist im CI-Pfad vorgesehen.
Die Produktionsfreigabe ist leer und es ist kein neuer nativer
Zuweisungsbefehl registriert. Die echte Core-Ausführung ist Voraussetzung,
nicht durch lokale Fake-Store-/Browser-Tests ersetzt.

## Vorbereiteter gemeinsamer Reader

Ein zukünftiger bereits autorisierter nativer Workspace-Beleg kann
`visual_slot_mapping` als Objekt mit exakt diesen Angaben liefern:

- `schema: "pilotsuite/anatomy-shared/1"`;
- `scope`: der vorhandene actor-gebundene bestätigte
  `visual_instance_id` (kein Roh-UUID, kein Token);
- `status: "ready"`, bestätigte Revision und
  `record` mit bestehender Mesh-/Slot-Record-Struktur, auf den
  tatsächlich sichtbaren Bereich projiziert.

Darauf beruhen Full- und Mini-Brain aus demselben Record. Wird eine
gemeinsame Zuordnung ausdrücklich geliefert, sind lokaler Browser-Record
und gemeinsame Zuordnung **keine** zwei konkurrierenden Fallbacks.
Ungültige, nicht bestätigte oder konfliktbehaftete gemeinsame
Zuordnungen bleiben neutral; der Browser schreibt dabei nichts.
Ältere Anbindungen ohne dieses Feld bleiben mit der schon vorhandenen,
als lokal gekennzeichneten Browser-Zuordnung kompatibel. Der neue
Reader wurde gegen synthetisch attestierte gemeinsame Projektionen
in unabhängigen Browser-Speichern getestet; das ersetzt keinen nativen
Store-/Release-Nachweis.

## Vor Aktivierung noch nachzuweisen

1. Vorgegebene genuine Core-.2/.3-Fixtures tatsächlich bestehen lassen:
   echte Cache-/Registry-Identität, private atomic Store-Persistenz,
   Reopen/Reload, CAS, Rollenverlust, Tombstones.
2. Serverseitige vollständige Roster-Autorisierung und Session-Lifetime
   einschließlich Reload/Abbruch beweisen; erst dann den expliziten
   aktuellen nativen Zuweisungsbefehl und die reinen Workspace-Reads
   registrieren. Die .3-Identitätsfreigabe bleibt eine getrennte echte
   Proof-Entscheidung.
3. Bestehende widersprüchliche Browser-Zuordnungen nicht ungefragt
   importieren. Vor erstmaligem Übergang zu einer gemeinsamen Zuordnung
   ist die Migration als solche deutlich auszuweisen; ein abweichender
   lokaler Farbrecord darf nicht stillschweigend den Server übernehmen.
   Keine Übernahme von Client-IDs oder Slotvorschlägen in den Store.
4. Erst dann echte Cross-Device-Abnahme auf derselben installierten
   PilotSuite/HA-Version bestätigen (kein Claim aus dem Browser-Fixture).
