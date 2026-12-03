# Einzelansicht für gespeicherte Habituszonen

In **Habituszonen** führt **Zone öffnen** in die vorhandene Zonendokumentation. Dort stehen Bereiche, Label, gespeicherte Licht-/Sound-Verknüpfungen, Mitglieder und ihre Darstellungsrollen. Die Tabs wechseln zwischen Zonen, der Link **Habituszonen** führt zur Übersicht. Normales Öffnen und Wechseln löst weder Geräteaktionen noch einen Labelabgleich aus. Anlegen, Bearbeiten sowie der bestehende HA-Prüf- und Bestätigungsablauf bleiben unverändert.

Die Liste **Zugeordnete Entitäten** enthält nur die gespeicherten `profile.members`. Bereiche, native Labels, Zusatzentitäten ohne gewählte Mitglieds-Checkbox und Auswertungsrelevanz füllen die Liste nicht auf. Eine bewusst leere Liste (0 Mitglieder) ist nicht dasselbe wie eine Altzone ohne Strukturprofil. Fehlende, deaktivierte oder umbenannte Registry-Identitäten bleiben als gespeicherte Mitglieder sichtbar; eine fremde Entität an der alten ID wird nicht als Ersatz verwendet.

Nur in Home Assistant erkannte Zonen bleiben im bestehenden Abschnitt **In Home Assistant erkannte Habituszonen** mit Quellenhinweis auf das HA-Label `habitus_zone` lesbar. Das Öffnen dieser nativen Ansicht legt kein Profil an; ihre Zuordnungen und Referenzen werden nicht in die Liste der gespeicherten Mitglieder übernommen. Bestands-, Styx- und Laufinspektor-Einstiege behalten ihre bestehenden Voraussetzungen.

Die Zustandszeilen sind aus dem HA-Bestand gelesen, keine Live-Prüfung. `/structure` bestimmt die Mitgliedschaft; der Detail-GET ergänzt Zustände und Einheiten nur für die gleiche Zonen-ID, Revision und aufgelöste Bindung. `0` und `off` sind Werte; `unavailable`, `unknown` und fehlende Beobachtungen werden separat dargestellt. Ist die Quelle oder die explizite Strukturprüfung nicht bestätigt, bleiben die gespeicherten Mitglieder lesbar, ohne übernommene Ist-Werte auszugeben. Eine nicht mehr gefundene Zone zeigt keine Mitglieder oder Aktionen der vorherigen Zone und bietet einen Rückweg zur Übersicht.

## Offen – nicht Teil dieser Lieferung

- Eigene Zonen-URL, Deep-Link, Browser-Historie und zonengenaues Neuladen; die bestehende Ansicht behält ihren bisherigen Hash.
- Umfang, Gruppierung, Aktualisierung und Frischegrenzen aktiver Live-Werte. Die Ansicht hat keinen eigenen Polling- oder Push-Kanal für Zustände.
- Neue Bedienelemente, Regel- oder Lernmodule und neue Styx-/Timeline-/Inspektor-Einstiege. Die optionale Logikvorschau aus anderen Kandidaten ist nicht eingebunden.

Lokaler Chromium-Regressionslauf: `node scripts/test_zone_detail_browser.cjs` mit installierten Projektabhängigkeiten und Chromium; keine Verbindung zu einer Haushaltsinstanz.
