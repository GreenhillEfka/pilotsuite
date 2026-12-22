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

## Fünf Pakete, ein Weg durch das Haus-Panel

Diese Prüfpunkte gelten für denselben Paketstand. Eine vorhandene Ansicht ist
noch keine Abnahme ihrer Schreibfunktionen.

| Paket | Lesen und Navigation | Separater Funktionsnachweis |
| --- | --- | --- |
| 1 · 3D-Brain und Habitus-Zonen | Zone und Teilraum mit Zoom öffnen; Farben, Tags und vorhandene Messwerte prüfen; eine Originalentität öffnen und mit gleichem Fokus zurück. | Nur eine ausdrücklich gewählte Geräteaktion senden; aktuelle Anzeige aus dem Originalzustand prüfen. Keine Kopie des HA-Geräts anlegen. |
| 2 · Nachlauf und Testphase | Über den belegten Regelschritt zum Originalhelfer; automatische Vorschau für ±1/±2 Minuten und Ausgangswert vergleichen. Fehlende Historie ist keine Empfehlung. | Beobachtung nur bewusst starten; Ende und manuellen Abbruch trennen; Vorschau oder Vormerken ändert den Helfer nicht. |
| 3 · Habitus-Auswertung und Einstellungen | Zustand, Verlauf und Datenlücke nachvollziehen; native Zonentags und App-Profile nicht gleichsetzen. | Gespeicherte App-Profile und deren Änderungen bleiben offen, bis ihr eigener geprüfter Weg vorhanden ist. Keine zweite Liste anlegen. |
| 4 · Bidirektionale Wegkarte und Entwürfe | Hin- und Rückrichtung getrennt lesen. Beim Nachladen steht das Zeitfenster weiterhin an der alten Karte; aus einer Lücke wird keine Quote. | Erneute Prüfung der genauen Zone und Lichtentität; Entwurf bleibt ungespeichert und startet nichts. |
| 5 · Zeitleiste, Rückgängig, Szenen, Medien und Kameras | Letzte Aktionen, Szenenvorschau und Geräteansichten in derselben Zone ansehen. Öffnen schaltet nichts und startet keine Aufnahme. | Einzel- und Sammel-Rückgängig, verwaltete Szene per Automation und ausdrückliche Geräteaktion separat am jeweils bereitgestellten Weg testen. Nicht aktivierte Wege als offen führen. |

Der gemeinsame Kandidat enthält zusätzlich Zonen-Editor und HA-Labels sowie
Wiki und Swagger im Haus-Menü. Die native Styx-Zonenauskunft ist kein freier
Styx-Chat. Die native Wartungsanzeige für App-Speicherpunkte ist erst nach
bestätigter Supervisor-Anbindung verfügbar; sie ersetzt keine Sicherung oder
Wiederherstellung.

**Drei eindeutige Abnahmestufen:** Browser-Fixture beweist Bedienweg und
Anzahl der Aufrufe. Isolierter Core beweist registrierte Panels, Sitzung und
Rechtepfad. Erst auf dem tatsächlichen Supervisor lässt sich beweisen, dass
genau ein Sidebar-Eintrag den installierten Build öffnet; erst auf dem echten
iPhone lässt sich das tatsächliche mobile Verhalten bestätigen. Kein Prüfschritt
bedeutet automatisch Freigabe für echte Schaltungen oder Anbieteraufrufe.
