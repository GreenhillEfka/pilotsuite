# In-App-Projektwiki aktualisieren

Benutzerpfad: **PilotSuite → Dokumentation**. Der Link öffnet die lokal vom
gleichen Ingress-App-Build gelieferte Seite. Die Zone-eigene Dokumentation und
ihre Exporte bleiben getrennt. Die Wiki-Seite hat keine Zugriffe auf Recorder,
Geräte, Provider, VPN oder GitHub und sendet nichts nach außen.

Bei der Vorbereitung jedes Releases:

1. Architektur, Benutzerabläufe, vorhandene Zustände und die fünf Soll/Ist-Einträge
   in `pilotsuite/pilotsuite/web/project-wiki.html` gegen den aktuellen geprüften
   Stand abgleichen. Plan, Fixture, native Abnahme und Live-Nachweis getrennt
   behandeln; keine Haushaltskennungen, Verläufe oder Zugangsdaten eintragen.
2. Version unten in der Release-Geschichte samt relevanter Änderung ergänzen,
   zurückgestellte Arbeit benennen; parallel den Release-Changelog pflegen.
3. Erst danach `PROJECT_WIKI_TARGET` im App-Workspace-Modul auf die Build-Version
   setzen. Der Build zeigt seine Version unabhängig davon und weist bei einer
   Abweichung sichtbar auf die nicht passende Dokumentationsausgabe hin.
4. Über den realen Dokumentations-Link in der App prüfen: Inhalt, interner
   Rückweg, schmale Oberfläche, Diagramm-Textalternative und keine Netzwerk-
   Aktionen außerhalb des ausgelieferten Stylesheets. Das Werk dokumentiert
   das Produkt, nicht den Zustandsbericht einer konkreten Installation.

Die native Hausansicht bietet dieselbe Fassung unter **Dokumentation**.
Nach jeder Änderung am kanonischen HTML oder der Zielversion
`python3 scripts/sync_native_wiki.py` ausführen und
`custom_components/pilotsuite_single_action/project_wiki.json` mitveröffentlichen.
Diese gebündelte Ausgabe liest keine Haushaltsdaten und verwendet die bestehende
Home-Assistant-Sitzung. Der native Swagger-Link steht daneben, sofern registriert.

Der native Swagger-Bereich enthält zusätzlich eine getrennte, nicht ausführbare
Referenz des kanonischen App-REST-Routers. Vor Veröffentlichung
`PYTHONPATH=pilotsuite python3 scripts/sync_native_app_openapi.py` ausführen.
Die generierte Ausgabe wird gegen denselben registrierten Build geprüft; sie
ist keine Schnittstellenabfrage der laufenden Home-Assistant-Installation.
