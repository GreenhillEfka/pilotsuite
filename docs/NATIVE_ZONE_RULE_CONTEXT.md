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

## Retained literal condition outcome (Stoppgründe)

On Core 2026.12.2 and 2026.12.3, the native rule card can deliberately request a
read-only snapshot of at most the five newest retained traces of the exact
selected automation. The existing topology read supplies a session-bound
revision only for a single literal state trigger and a single direct global
state condition where both are current readable zone members. Current actor,
refresh session, loaded automation instance and config digest, registry/area/
label bindings and ACLs are resolved before and after the trace read. Config
changes, missing scope and a changed retained selection fail closed.

Only an indexed real trigger with matching event parent context and a terminal
`failed_conditions` result with exact parent and leaf false is a blocked
observation; a finished direct action path with both condition results true is
a passed observation. Manual calls, nested/compound conditions, different
config, errors and ambiguous records are excluded, not counted as negative
cases. The denominator is only the qualified subset of the bounded retained
traces, with the oldest qualified observation. This is not a total run count,
performance score, action effect or recommendation. There is no Recorder query,
raw trace output, polling, automatic refresh or command execution. A visible
snapshot expires after 15 seconds or is discarded earlier on view, actor,
connection, registry, rule-state or visibility change. The App shell does not
offer this native-only control, and other Core pins do not register the route.

## Outgoing configured target-zone groups

The selected Brain zone already receives an authorized, bounded rule inventory.
`target_zones[entity]` is an existing exact outgoing binding for a literal
`targets` member; the destination must also be a known visible zone, different
from the selected one. The native and packaged App renderer group distinct
(rule ID, target entity ID) pairs in the existing **Andere Zielzonen** section.
The collapsed destination summary shows a count, and a keyboard-operable local
disclosure reveals at most 16 exact pairs per page. The body's existing explicit
navigation to the target zone remains available. No additional read accompanies
opening, closing or paging these groups; the 3D graph and its camera are
unchanged. The selected rule view restricts groups to that rule.

This is improved local inspectability of configured outgoing relations, not a
new whole-house graph or a reduction in rendered 3D edges. It neither implies
reciprocity nor combines historical, currently confirmed, or manual connections.
Unproven targets, self-links and unknown destination zones are not grouped.
