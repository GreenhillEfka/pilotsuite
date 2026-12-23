# Native Aktion: bestätigte Regelparameter lesen

`pilotsuite_single_action.get_zone_rule_context` ist eine native
Antwortaktion für **eine** ausgewählte bestehende Originalautomation in
**einer** Habitus-Zone. Sie setzt auf dem identischen nativen
Zonenmitgliedschafts-, Regel- und Helferresolver wie die vorhandene
PilotSuite-Regelansicht auf. Eingaben: eindeutiger Habitus-Zonenanker und
Originalautomation. Nur aktive menschliche Administratoren mit aktueller
nativer Workspace-Zuordnung und Leseberechtigung, kein Ersatzakteur.
Der Aufruf muss einen Root-Context ohne übergeordnete Context-ID haben;
auch weitervererbte menschliche Identität wird verweigert. Home Assistant
[Core 2026.12.2](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/websocket_api/connection.py#L116-L118)
und [2026.12.3](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/websocket_api/connection.py#L116-L118)
erzeugen für den direkten nativen WebSocket-Dienstaufruf einen solchen
Context aus dem authentifizierten Benutzer. Das allein ist kein Nachweis
eines physisch anwesenden Menschen; der neue Dienst verweigert jedoch
explizit weitervererbte bzw. kontextlose Aufrufe.

Die Antwort enthält den bestätigten, geladenen, eingeschalteten
Regelbezug und höchstens 16 aktuell verifizierte Originalhelfer:

- Minutenwert mit den beiden tatsächlich geprüften Timer-Start-Pfaden.
- Luxwert mit der tatsächlich geladenen obersten numerischen Bedingung
  (Sensor, oberhalb/unterhalb und Bedingungsindex).
- Prozentwert als nachgewiesener Zustandsauslöser, nicht als
  nachgewiesener Dimmwert einer Leuchte oder Wirkung einer Automation.

`coverage: reviewed_parameters_only` bedeutet ausdrücklich, dass andere
Regelteile nicht als geprüft oder vollständig ausgegeben werden. Unbekannte
oder unlesbare Regeln, ausgeschaltete Regeln, fehlende oder nicht eindeutig
geprüfte Originalparameter sowie geänderte Identität, Zuordnung, Rechte,
Revision oder während des Aufrufs geänderte Werte verweigern die Antwort.
Private Registry-/Konfigurationsrevisionswerte dienen ausschließlich dem
erneuten serverseitigen Vergleich; kein Roh-YAML, Trace, Verlauf,
Personenbezug oder Berechtigungsschlüssel wird ausgegeben.

`enabled: true` ist der aktuell bestätigte Automationsschalter und
ausdrücklich **kein Beleg eines laufenden bzw. ausgeführten Regelpfads**.
Es erfolgt keine Schaltung, Änderung, Lernfreigabe, Simulation oder
automatische Übergabe an Styx bzw. externe Modelle. Die Antwort kann bewusst
als Eingabe eines benutzergesteuerten Vorgangs verwendet werden. Kontextlose
System-Automationen sind nicht zugelassen; deren spätere Nutzung bedarf
eines eigenen ausdrücklich gebundenen Freigabe- und Autoritätsmodells.

Die lokale Projektions- und Service-Fixture erzeugt keine Geräteaktionen.
Die bereits für Core 2026.12.2/.3 gepinnte native Service-Fixture ist um drei
tatsächlich geladene, voneinander unabhängige Minuten-/Lux-/Prozentregeln
und ihre nativen Helfer, die exakten Antworten, falsche Rolle/Zone/Regel
und entzogene Helferzuordnung ergänzt. Der echte Core-Lauf bleibt bis
zur tatsächlichen CI-Ausführung unbestätigt; lokale Python-Tests sind kein
Nachweis eines installierten Home Assistant.
