# PilotSuite, Home Assistant und MCP

| Schnittstelle | Aufgabe und Konfiguration |
| --- | --- |
| PilotSuite-App / Ingress | Stellt die PilotSuite-Oberfläche und die REST-API bereit. Die App registriert keinen eigenen MCP-Server. Die Ingress-Adresse ist keine MCP-Serveradresse. |
| PilotSuite-Companion | Verwendet die bestehende Home-Assistant-Sitzung für seine nativen WebSocket-Befehle. Benutzer, Entitätsrechte, exakte Bindung und nötige Bestätigungen bleiben in Home Assistant. |
| Bestehender HA-MCP-Connector | Als eigene Verbindung prüfen: Servertyp, Tool-Liste und konkreter Lesezugriff. Bestehende Berechtigungen übernehmen, nicht erweitern. Für Store-Prüfung, Sicherung und Update gilt das [Release-Runbook](RELEASE_RUNBOOK.md). |
| Offizieller Home-Assistant-MCP-Server | Separate optionale Integration auf der [konfigurierten Home-Assistant-Adresse](https://www.home-assistant.io/integrations/mcp_server/), nicht in PilotSuite-Ingress. Nicht ohne Prüfung mit dem vorhandenen Connector gleichsetzen. |
| Optionale PilotSuite-MCP-Evidenz | `core/brain_mcp.py` erwartet einen bereits konfigurierten, privaten Client für begrenzte Abfragen. Ohne gültige Quelle bleibt Evidenz unverfügbar. Das Modul stellt keinen Server bereit. |

## Konfiguration und Abnahme

1. Die bestehende Verbindung und freigegebenen Werkzeuge erfassen. Zuerst eine gezielte
   Leseoperation prüfen; fehlende Berechtigungen nicht durch Adminrechte oder einen
   zusätzlichen Supervisor-Token ersetzen.
2. Erlaubte Bereiche und Operationen nachvollziehbar dokumentieren. Geheimnisse bleiben
   in der bestehenden Client-Konfiguration und gehören weder in dieses Wiki noch in
   Swagger, Repository, Logs oder Chat.
3. Schreiboperationen getrennt von rein lesenden Tests prüfen. Weder ein MCP-Resultat
   noch ein Zonenlabel gewährt Steuerrechte. Backup, Update und Ausführung behalten
   ihre eigenen Freigabe- und Prüfbedingungen.
4. MCP und Swagger getrennt dokumentieren: Swagger ist für die HTTP-API; MCP hat eine
   eigene Werkzeugliste, Authentifizierung und Abnahme.

**Stand dieser Änderung:** App-Router und isolierte MCP-Adaptertests geprüft. Die
laufende Connector-Konfiguration wurde nicht geändert. Ein authentifizierter Test des
konkreten Servers und eine etwa nötige Konfigurationsanpassung stehen noch aus.
