# PilotSuite-Speicherpunkte in der nativen Wartung

Die App bleibt Eigentümerin ihrer lokalen Konfigurations-Speicherpunkte. Ihre
bestehende Ingress-Route `GET /api/v1/maintenance/savepoint-summary`
liefert nur Anzahl, Anzahl nicht lesbarer Einträge und den letzten geprüften
Zeitpunkt. Sie gibt keine Konfiguration, Schlüssel, Dateipfade oder IDs aus.
Die Route ist keine Schnittstelle für Home-Assistant-Sicherungen, Profile oder
Wiederherstellung.

## Integration in das Haus-Panel

- Platz: **Einstellungen → Wartung**, eigener Container vor dem Link zur
  App-Verwaltung. **Version und Sicherungen** bleibt getrennt.
- Die Oberfläche liest erst auf Klick. Bei fehlender Verbindung gibt es keinen
  Aufruf und keine scheinbar bestätigte Null. Bei Ansichts- oder Benutzerwechsel
  muss eine laufende Antwort verworfen werden.
- Ein Adapter darf ausschließlich den bekannten PilotSuite-App-Eintrag und die
  obige feste Route verwenden. Die App muss laufen. Verwende nur Home Assistants
  regulären, für den aktuellen Nutzer autorisierten Ingress-Weg. Keine neuen
  Dauer-Zugangsdaten, keine direkte Container-Adresse, kein freier Proxy und
  kein zweiter Login. Keine Sitzung oder App-Adresse auf der Oberfläche ausgeben.
- Ohne eine nachgewiesene Ingress-Unterstützung bleibt der Adapter aus. Die
  Wartungsseite oder das Vorhandensein des Supervisor beweisen allein weder
  Zugriff noch einen verfügbaren Speicherpunkt.
- Ein Test mit isoliertem Supervisor und App muss Zugriff, fehlerhaften oder
  fehlenden App-Eintrag, verweigerten Nutzer, Ansichtswechsel und fehlende
  Schreibzugriffe nachweisen. Erst dann an das Haus-Panel anschließen.

Wiederherstellen und Anlegen bleiben eigenständige Funktionen. Dieser
Lesepfad führt keines davon aus. Alte gespeicherte Testläufe oder eine Übernahme
der App-Daten sind keine Voraussetzung für die native Vorschau.

## Prüfnachweis und offene Grenze

Isoliert geprüft: App-Antwort ohne Inhaltsdaten und Schreibmethode; feste
Leseadresse ohne automatischen Abruf; WebKit bei 320 Pixeln für den gemeinsamen
Anzeige- und Lesetest, samt nicht verfügbarer Route, entfallender Anzahl und
erhaltenem Tastaturfokus. Die Rollenwechseltests verwenden bewusst Simulation.
Kein echter Supervisor ist damit nachgewiesen; der Adapter wird nicht als
native Standardfunktion aktiviert.

## Gemeinsamer Nachweis für rein lesende App-Karten

Der Ingress-Code von Core 2026.12.2 prüft beim Lesen der App-Information und
beim Anlegen einer Ingress-Sitzung den zugelassenen Nutzer. Das zeigt, wie
Home Assistant sein eigenes App-Panel öffnet, aber noch nicht, dass eine
native Haus-Karte denselben unterstützten Weg ohne zweite Oberfläche nutzen
kann. Eine App-Adresse allein ist keine autorisierte Sitzung.

Vor Aktivierung der Speicherpunkt- oder Profilkarte ist mit einem isolierten
Supervisor zu prüfen, dass der Abruf als derselbe Nutzer funktioniert, eine
abweichende oder fehlende App abgelehnt wird und eine erneute Anmeldung
weder heimlich ausgelöst noch vorgetäuscht wird. Beim Lesefehler bleiben die
nativen Zoneneinstellungen benutzbar. Keine private Login- oder
Browser-Sitzung lesen, speichern oder kopieren. Fehlt der Nachweis, bleibt
die jeweilige Karte unverbunden; der vorhandene App-Einstieg bleibt verfügbar.
