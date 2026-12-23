# Native Home-Assistant-Aktion: Habitus-Zonenkontext lesen

Der neue native PilotSuite-Arbeitsbereich stellt nach Installation des zugehörigen nativen Pakets die Home-Assistant-Aktion `pilotsuite_single_action.get_zone_context` bereit. Im älteren nativen Paket oder allein durch ein App-Store-Update ohne diese native Komponente steht sie nicht zur Verfügung.

Die Aktion ist ein reiner Lesezugriff mit Antwort (`SupportsResponse.ONLY`). Wähle in Home Assistants Entwicklerwerkzeugen unter Aktionen einen vorhandenen Habitus-Zonenanker (Binärsensor). Die Aktion prüft den tatsächlichen Home-Assistant-Aufrufkontext; sie akzeptiert nur einen aktiven menschlichen Administrator mit Leserecht für den gewählten Anker. Kontextlose oder systemgenerierte Aufrufe, etwa automatisierte Läufe ohne Benutzerzuordnung, werden nicht zu einem Administrator gemacht. Ein nicht geladener oder entfernter nativer Arbeitsbereich wird klar abgewiesen.

Beispiel mit einem **synthetischen** Ankernamen:

```yaml
action: pilotsuite_single_action.get_zone_context
data:
  anchor: binary_sensor.fixture_zone
response_variable: zone_context
```

Antwortbeispiel (nur zur Erklärung, keine Haushaltsdaten):

```yaml
zone: Beispielzone
presence: "on"
readings:
  - kind: temperature
    value: 21.5
    unit: "°C"
```

`presence` kann `on`, `off` oder `unknown` sein. Nur die bereits für diese Zone eindeutig und berechtigt ermittelten Messwerte für Temperatur, Luftfeuchte, Helligkeit und Ausleuchtung werden zurückgegeben. Mehrdeutige, nicht bestätigte oder fehlende Werte werden nicht geraten; bei unbekannter Zonenpräsenz bleiben die Messwerte leer. Die Antwort enthält keine Entitätslisten, Attribute, Historien, IDs, Rohkonfiguration oder Gerätebefehle. Es wird nichts geschaltet, gespeichert oder eingerichtet.

Entwicklungsbasis: [Home Assistant – Aktionen in Integrationen](https://contributors.home-assistant.io/core/integrations/actions/), [Registrierung in `async_setup`](https://contributors.home-assistant.io/core/quality-scale/action-setup/) und der vorhandene native PilotSuite-Zonenkontext. Die lokale Test-Doppel-Prüfung ist nicht gleichbedeutend mit einer Abnahme in einem echten Home Assistant.

## Zone aktivieren und beenden – nächste Ausbaustufe

Die vorhandene native Bedienung „Zone beenden“ bleibt möglich, wenn die eindeutige Habitus-Zone, das exakt zugeordnete Originalskript mit geprüfter Rollenmarkierung `pilotsuite_zone_end`, die aktuelle Benutzerberechtigung und die separate PilotSuite-Freigabe übereinstimmen. `end_status` liest den Status; `end_preview` erstellt einen an genau die aktuelle authentifizierte Home-Assistant-WebSocket-Verbindung gebundenen, einmaligen und zehn Sekunden gültigen Bestätigungsnachweis. Ein anderer Socket, eine abgelaufene Sitzung, ein widerrufener Grant oder ein geänderter Bindungs-/Zustandsnachweis darf ihn nicht verwenden. Die Bindungsrevision umfasst auf den geprüften Core-Quellständen 2026.12.2 und 2026.12.3 zusätzlich die tatsächlich geladene Originalskript-Konfiguration (`raw_config` und ggf. Blueprint-Eingaben), einschließlich Reihenfolge der Parameter. Der native Registry-Service muss weiter auf dasselbe `ScriptEntity` verweisen. Ein geändertes geladenes Skript oder ein ersetzter Service wird auch bei unveränderten Labels nicht mit einer alten Freigabe ausgeführt. Eine neue Revision erfordert eine neue bewusste Freigabe; frühere nur labelbezogene Freigaben werden nicht übernommen. Ein nicht eindeutig verifizierbares Original (auch bei abweichendem Entity- und Service-Namen) bleibt unverfügbar. Dies prüft die eigene geladene Skriptdefinition, nicht sämtliche indirekt aufgerufenen Regeln, Vorlagen, Gerätefolgen oder die tatsächliche Wirkung. Die Bestätigung meldet lediglich, dass das Skript übergeben wurde, nicht dass die Zone tatsächlich inaktiv ist. Der native Skriptpfad wird nicht durch einen generischen Geräteaufruf ersetzt.

Die geplanten Aktionen `activate_zone` und `end_zone` sind **noch nicht als Home-Assistant-Aktionen verfügbar**. Der Service-Aufrufkontext `Context.user_id` weist eine Benutzerzuordnung, aber keine aktuell bestätigende WebSocket-Sitzung oder ihren Refresh-Token nach. Ein Automationslauf entfernt zudem die Benutzerzuordnung selbst bei manuellem Start; `parent_id` allein belegt weder einen autorisierten Benutzer noch die konkrete Regel und ihren Schritt. Dies wird im isolierten Core-Quelltest auf 2026.12.2 und 2026.12.3 überprüft. Deswegen werden keine System- oder Automationsaufrufe stillschweigend mit Administratorrechten ausgeführt, keine beliebigen Skripte oder Helfer akzeptiert und keine Berechtigungen automatisch eingerichtet.

Für die Aktivierung ist zusätzlich die **eindeutige fachliche Rolle des echten Anwesenheitshelfers** nachzuweisen. Ein vorhandener `input_boolean` mit Zonenlabel ist dafür nicht ausreichend: auch Lichtstimmung und Dynamik verwenden solche Helfer. Der Binärsensor ist ein beobachteter Zustand, kein schreibbarer Schalter. Eine nachfolgende native Erweiterung muss den tatsächlich geladenen Zonenanker und zugehörigen Originalhelfer bzw. expliziten Start-/Endpfad inklusive seiner bestimmenden Konfiguration nachweisen, exakte Registry-IDs, Rollen, Revision, aktuellen Zustand und die getrennte Freigabe prüfen und ausschließlich die bestehende autorisierte native Ausführung benutzen. Änderungen an dieser Bindung, Rechteentzug oder Workspace-Stopp invalidieren die Freigabe. Die Bedienoberfläche zeigt fehlende Rollen und Freigaben als solche an.

Für spätere automatisierte Ausführung ist eine separate, bewusst eingerichtete Delegation für **eine** konkrete bestehende Automation, deren exakten Schritt, Revision, Zone und Originalaktion nötig, einschließlich widerrufbarem Eigentümer-Grant und einem belastbaren Core-Nachweis der tatsächlichen Aufrufherkunft. Das bestehende dedizierte native Szenenmodell ist dafür ein Architekturbeispiel, keine allgemeine Freigabe für Zonenaktionen. Bis eine solche Herkunft für die Ziel-Core-Version sicher geprüft ist, bleibt der Service nicht registriert; die fünf vorhandenen Aktionen bleiben reine Lesezugriffe.

Quellen: Core [Context und ServiceRegistry 2026.12.2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/core.py), [.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/core.py); Authenticated WebSocket [2026.12.2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/websocket_api/connection.py), [.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/websocket_api/connection.py); AutomationEntity [2026.12.2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/automation/entity.py), [.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/automation/entity.py).

Native Quellen für die Inhaltsrevision: [script/config .2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/script/__init__.py), [.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/script/__init__.py) liest das geladene Original; [ScriptEntity .2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/script/entity.py), [.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/script/entity.py) bindet den benannten Dienst am tatsächlichen Skriptobjekt; [Reload .2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/script/util.py), [.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/script/util.py) ersetzt geänderte Konfigurationen. PilotSuite liest den geladenen Zustand und erzeugt eine begrenzte Inhaltsrevision ohne Skriptinhalt nach außen weiterzugeben. Die vorgesehenen Core-Fixtures prüfen ausschließlich inerte Testskripte; ein Haushaltstest ist daraus nicht abzuleiten.
