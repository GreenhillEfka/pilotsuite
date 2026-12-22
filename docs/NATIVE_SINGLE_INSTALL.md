# PilotSuite als eine Home-Assistant-Integration

**Ziel:** ein Eintrag mit Haus-Symbol, dieselbe Home-Assistant-Anmeldung und ein unterstützter Installations- und Updatevorgang. Die Haus-Oberfläche bleibt der einzige dauerhafte Nutzereinstieg. Ein technischer Unterbau ist kein zweiter Menüpunkt.

## Stand dieser Entwicklung

- Das PilotSuite-Seitenpanel kann als eigener Home-Assistant-Konfigurationseintrag eingerichtet werden. Das gibt der Integration weder einen eigenen Dauer-Token noch Supervisor-Zugriff. Das Einrichten schaltet kein Gerät und legt keine Szene an.
- Vorhandene YAML bleibt zuerst maßgeblich; eine neue Einrichtung überschreibt oder übernimmt sie nicht ungefragt. Verwaltete Szenen behalten ihre separate, optionale Freigabe mit demselben vorhandenen Speicher.
- Nach einer bereits für Szenen geladenen Integration erfordert das erstmalige Aktivieren des Seitenpanels einen Home-Assistant-Neustart. Der Code registriert keine parallelen HTTP- oder WebSocket-Handler.
- Eine entfernte native Einrichtung ist sofort widerrufen. Home Assistant kann zum vollständigen Entfernen seiner beim Start installierten Handler einen Neustart verlangen.
- Die App-REST-Referenz und das Wiki sind auch bei einer frischen nativen Einrichtung im Haus-Menü verfügbar. Swagger bleibt ohne eingerichtete Licht-API eine reine Referenz. Interaktive Lichtaktionen brauchen ausdrücklich aktivierten, an den genauen Home-Assistant-Ursprung gebundenen HTTP-Zugriff; der neue Dialog aktiviert diesen nicht automatisch.

## Vor der Umstellung einer vorhandenen Installation

1. Funktionen, Daten und Rechte für den vorhandenen Stand belegen: native Zonen und Szenen, Styx-Anbieter, App-Konfiguration, Diagnostik, lokale Verläufe und gespeicherte Profile. App-Funktionen nicht kommentarlos verlieren oder als portiert ausweisen.
2. Der Marketplace-Resolver von Core 2026.12.2 hat die native Integration im gemeinsamen Repository und das versionierte `pilotsuite-native.zip` im lokalen Test erkannt. Downloads, echte Marketplace-Aufnahme und die Freigabe auf einem Zielsystem stehen noch aus. Kein Installationsskript in einer App soll `homeassistant_config` beschreiben oder die Schutzfunktionen abschalten.
3. Das native ZIP wurde in isoliertem Core von 0.1.7 und 0.1.9 auf 0.1.10 aktualisiert und jeweils zurückgerollt. Vorhandenes YAML und die HA-Szene blieben erhalten; bei 0.1.9 zusätzlich die verwaltete Szene sowie ihre Konfiguration mit unveränderter Kennung. Das ist kein App-Datenimport und kein Test am Zielsystem. Bei bestehender YAML vor jedem Wechsel die exakten Einstellungen anzeigen, sichern und die Übergabe bewusst bestätigen. Niemals einen zweiten aktiven Besitzer registrieren.
4. Erst mit funktionierenden Rückwegen, bestätigter nativer Funktionsabdeckung und erfolgreichem Backup darf der alte App-Einstieg ausgeblendet werden. Beim nächsten Update darf der Betreiber keine Dateien von Hand zwischen zwei Release-Kanälen zusammenpassen müssen.

### Getrennte Datenbereiche beim Rückweg

| Bereich | Was erhalten bleiben muss |
| --- | --- |
| Home Assistant | YAML-Konfiguration und Zonen/Labels sowie vorhandene Recorder-Daten bleiben an Ort und Stelle. Native PilotSuite-Grants, Nachlaufphasen, gespeicherte Szenen und deren Automationsbindungen bleiben unter derselben Integrationskennung. |
| Supervisor-App | Die App-Konfiguration, `selections.sqlite3` (unter anderem Auswahl und Kontext), Styx-Präferenzen sowie weitere App-Daten bleiben bis zur einzeln geprüften Übernahme erhalten. Die App-Sicherung und die Sicherung der Home-Assistant-Konfiguration sind nicht austauschbar. |
| Styx-Zugangsdaten | `styx-provider-secrets` ist von regulären App-Sicherungen bewusst ausgeschlossen. Der erneute Provider-Zugang muss unterstützt werden, bestehende Zugangsdaten müssen aber nicht migriert werden und blockieren die Vorschau nicht. Keine Schlüssel anzeigen oder in die Produktartefakte kopieren. |

Die Freigabe vergleicht **alle vereinbarten Fähigkeiten**, nicht die Übernahme alter Simulationsläufe, Testdaten oder Auswertungsergebnisse. Ein neues Ergebnis muss im Produkt funktionieren; eine alte Ausgabe muss nicht mitmigriert werden. Operative Home-Assistant-Konfiguration bleibt bestehen.

## Erster Start der nativen CI-Vorschau

Das Vorschau-ZIP ist kein Store-Update und ersetzt die Supervisor-App nicht.
Beginne erst, wenn das native Paket auf dem Testsystem eingerichtet ist.

1. Öffne als Home-Assistant-Administrator **Einstellungen → Geräte & Dienste**.
   Ist das PilotSuite-Seitenpanel bereits eingerichtet oder per YAML konfiguriert,
   verwende diese Einrichtung. Gibt es keine PilotSuite-YAML und noch kein Panel,
   füge die Integration hinzu und wähle den Einrichtungsweg für das Seitenpanel,
   nicht für verwaltete Szenen. Ein vorhandener reiner Szeneneintrag ist kein Panel.
2. Öffne **PilotSuite** mit dem Haus-Symbol. Die Home-Assistant-Anmeldung gilt
   weiter. Lass die alte App samt Seitenleisten-Eintrag während der Vorschau
   bestehen: Noch nicht alle App-Funktionen haben einen nativen Ersatz.
3. Fehlt das Haus-Symbol, notiere die Vorschauversion und den Integrationsstatus.
   Lösche nicht die vorhandene Einrichtung und lege keinen zweiten Eintrag an.
4. Nach einem bestätigten Paketwechsel auf dem Testsystem Home Assistant im Browser
   einmal ganz neu laden. Ein Wechsel innerhalb der Seitenleiste lädt das in derselben
   Seite bereits geladene Brain-Modul nicht zwingend neu. Eine zweite Anmeldung,
   Neuinstallation oder ein Löschen von Einstellungen ist dafür nicht nötig.
5. Prüfe die Ansichten anhand der [Abnahmeliste](NATIVE_WORKSPACE_ACCEPTANCE.md).
   Geräteaktionen sind separate Tests. Das Öffnen des Panels löst nichts aus.

### Warum in der Vorschau noch zwei PilotSuite-Einträge sichtbar sind

- **Haus-Symbol:** Hier den Vorschau-Stand prüfen, insbesondere Brain und Zonen.
- **Gehirn-Symbol:** Das ist die bestehende Supervisor-App. Für Wege ohne vollständigen nativen Ersatz bleibt sie vorerst erhalten. Ein sichtbarer Wartungslink im Haus-Panel ist noch kein Ersatz für freien Styx-Chat, App-Profile oder App-Sicherungspunkte.
- Die native Einstellung **Wartung → App-Verwaltung in Home Assistant öffnen** führt mit Admin-Rechten und vorhandenem Supervisor zur Home-Assistant-App-Verwaltung. Ob darüber alle verbleibenden App-Funktionen im Zielsystem ohne neue Anmeldung erreichbar sind, muss separat geprüft werden. Der Link allein erfüllt die Ein-Panel-Abnahme nicht.

### Kurzer Rundgang im Desktop-Browser

Bleib für den ersten Test in derselben Zone und ändere keine Einstellungen.

- **3D-Brain:** In den Teilraum zoomen, eine Originalentität öffnen und mit
  „Zurück“ zur vorherigen Ansicht und Auswahl zurückkehren.
- **Nachlauf:** Am Originalregler die Vorschau bei ±1 und ±2 Minuten öffnen.
  Aktuellen Wert und Obergrenze prüfen, nichts anwenden.
- **Habitus:** Labels und den Status der Auswertung prüfen. Eine Beobachtung
  muss für diesen Rundgang nicht gestartet werden.
- **Wegkarte:** Vorhandene historische Richtungen getrennt betrachten. Einen
  bereits angebotenen Entwurf ansehen, aber nicht speichern.
- **Zeitleiste:** Ereignisse und letzte Schaltaktionen ansehen, Szenenvorschau
  öffnen und Medien-/Kameradetails aufrufen, ohne eine Aktion auszulösen.
- **Wiki und Swagger:** Die Referenz öffnen und ohne erneute Anmeldung in
  dieselbe Zone zurückkehren. Optionale, noch nicht aktive Funktionen sind
  nicht Teil dieses Rundgangs.

### Test beenden oder zurückrollen

Nur den Rundgang beenden? Schließe das Haus-Panel. Ein Zurücksetzen ist dafür
nicht nötig. Wenn du auf dem Testsystem die native Vorschau bereits installiert
hast und zur vorherigen Version zurückwillst, verwende die vor dem Test
gesicherte native Version und die für dieses Testsystem vorgesehene
Wiederherstellung. Lösche dafür weder den Integrationseintrag noch YAML oder
Szenen und setze die Supervisor-App nicht mit zurück. Die unterschiedlichen
Sicherungsbereiche stehen im [Freigabe- und Rückwegplan](RELEASE_RUNBOOK.md).
