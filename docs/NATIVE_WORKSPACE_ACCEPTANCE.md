# PilotSuite: Abnahme des nativen Hauseinstiegs

Ziel: Ein angepinnter PilotSuite-Einstieg mit Haus-Symbol und der laufenden
Home-Assistant-Sitzung. Keine zweite PilotSuite-Anmeldung und kein zweiter
Sidebar-Punkt. Eine vorhandene App darf intern weiterlaufen; sie bleibt
Eigentümerin ihrer Daten, bis eine getrennt geprüfte Migration vorliegt.

| Weg ab Haus-Symbol | Erwartung | Wo der Nachweis zählt |
| --- | --- | --- |
| Zonenübersicht → Zone → Teilraum → Gerät | Eine Oberfläche; Zustand, Bedienrecht und Freigabe bleiben getrennt. Zurück erhält den genauen Standort. | Isolierter Core mit Testgerät; echtes iPhone lesend und durch Navigation. |
| Zone → Automationen und Szenen → Regel → zurück | Originalregel und zugeordnete Szene; Bearbeiten/Entwurf sichtbar, keine Ausführung durch Navigation. | Testregel in isoliertem Core; live ausschließlich lesender Navigationscheck. |
| Zone/Regel → 3D-Brain → zurück | Belegte Pfade und tatsächliche Gerätezustände bleiben getrennt, Browser-Zurück ohne Verlust von Zone oder Teilraum. | WebKit bei 320/393 px, danach echte Pinch-Geste auf dem iPhone. |
| Dokumentation → Inhalt → zurück | Lokale, passende Edition; kein erneuter Login, Browser-Zurück erhält die Zone. | Isolierter Core und tatsächlicher HA-Einstieg. |
| Swagger → App-REST-Referenz und native Licht-API | App-Build und Live-Freigabe klar getrennt. Keine generische Ausführung; native Lichtaktion nur mit expliziter Prüfung/Bestätigung. | Fixture prüft bewusst einen Testbefehl; auf dem echten System nur lesend. |
| Styx → Beispiel → Eingabe → Auskunft | Beispiel ist nur Text; erst „Auskunft prüfen“ liest. Präsenzsignal und mögliche Funktionen, kein freier Chat oder Geräteauftrag. Auskunft und Fehler bieten die ursprüngliche Frage zur Bearbeitung an. | Browser-Fixture zählt genau die ausdrücklich gesendeten Anfragen; reale Antwort mit zugelassener Testzone prüfen. |
| Einstellungen → Zonentags und Lichtparameter | Native Zuordnungen und vorhandene Home-Assistant-Helfer sind dort erreichbar. Keine Vermischung mit PilotSuite-Profilen oder KI-Anbietereinstellungen. | Testhelfer im isolierten Core; live Anzeigen und Rechte lesend prüfen. |
| Einstellungen → freie Styx-Konversation, Anbieter, gespeicherte Profile/Lernen | Derzeit **keine native Parität**. Nichts als fertig kennzeichnen, keine leeren Schalter und keinen zweiten Einstieg als Lösung anbieten. | Erst nach Nachweis einer delegierten, eng begrenzten Sitzung und des bisherigen Datenbesitzes freigeben. |

**Drei eindeutige Abnahmestufen:** Browser-Fixture beweist Bedienweg und
Anzahl der Aufrufe. Isolierter Core beweist registrierte Panels, Sitzung und
Rechtepfad. Erst auf dem tatsächlichen Supervisor lässt sich beweisen, dass
genau ein Sidebar-Eintrag den installierten Build öffnet; erst auf dem echten
iPhone lässt sich das tatsächliche mobile Verhalten bestätigen. Kein Prüfschritt
bedeutet automatisch Freigabe für echte Schaltungen oder Anbieteraufrufe.
