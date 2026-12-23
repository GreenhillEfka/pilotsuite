# Szenenentwurf – aktueller Umfang und spätere Abnahme

## Jetzt (lokale Vorschau)
- Ausschließlich die durch den bestehenden nativen Szenenvorschau-Endpunkt
  bestätigten originalen Leuchten. Ein/Aus und optionale Helligkeit sind
  lokal editierbar, keine Farb-/Effektumdeutung. Eine vorhandene native Szene
  ist nur bei vollständig vergleichbaren Ziel- und Istwerten eine Kopie.
- Das Vergleichen liest einmal ausdrücklich den aktuellen bestätigten
  Bereich bzw. die unveränderte Szenenrevision. Unbekannte oder nicht mehr
  bestätigte Zielzuordnungen sind nicht vergleichbar. Änderungen am Entwurf,
  Schließen und Ansichtswechsel entwerten ausstehende Vergleiche.
- Es gibt in diesem Entwurf keinen Aufruf zum Schalten oder Speichern.
  Bestehendes Speichern der geprüften **aktuellen Momentaufnahme** ist ein
  unabhängiger, unveränderter Ablauf. Legacy bleibt bei seiner bisherigen
  Nur-Lese-Momentaufnahme.

## Vorbereitete Erweiterungen: Abnahme vor Freigabe

Der getrennte Live-Test für genau eine bestätigte Ein/Aus-Leuchte und das
Erstellen einer neuen bearbeiteten Szene sind vorbereitet, bleiben bis
zur echten Core-Abnahme deaktiviert. Details: [Live-Test-Vertrag](SCENE_LIVE_TEST_CONTRACT.md)
und [bearbeitete Szenenspeicherung](EDITED_SCENE_SAVE.md).
- Originale, weiterhin freigegebene Einzelgeräte und genaue Sollwerte in
  einer serverseitig gebundenen Vorschau prüfen. Kein Rückgriff auf Gruppen,
  verlorene Zuordnungen oder angenommene Fähigkeiten. Istzustand und
  Rückweg nachvollziehbar darstellen.
- Live-Test muss getrennt vom Bearbeiten und Speichern bewusst ausgelöst
  werden; begrenzter Testumfang, sichtbarer Istabgleich, klarer Abbruch.
  Unbestätigte Teilwirkungen nicht als Erfolg darstellen oder blind
  erneut ausführen. Rückkehr nur mit aktuell bestätigten Voraussetzungen.
- Speichern als neue Szene und Aktualisieren einer vorhandenen Szene sind
  getrennte Vorhaben. Eine neue Szene darf keine vorhandene ersetzen;
  Änderung einer bestehenden benötigt bestätigte unveränderte Revision und
  einen geeigneten konfliktgeschützten Original-Speicherweg.
- Abnahme mit synthetischen Testfällen: aktuelle Zuordnung, Rechtewechsel,
  geänderte Zustände, nicht unterstützte Helligkeit, Verbindungsabbruch,
  veraltete Vorschau, Konflikt im Original und unbestätigte Wirkung. Ein
  isolierter Test ist kein Nachweis echter Haushaltswirkung.
- Das bestehende zonenbegrenzte Rückgängig aus bestätigten Laufbelegen
  wird nicht zu einem allgemeinen Undo für alle Szenen erweitert.
