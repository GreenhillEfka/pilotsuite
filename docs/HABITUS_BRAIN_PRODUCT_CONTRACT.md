# Habitus Brain: Bestand, Ausführung und lernende Assistenz

Produktvertrag für das kanonische PilotSuite-Projekt. Beschreibt Zielbild und Abnahme, keine Aussage über bereits ausgelieferte Funktionen. Die bisherige Reihenfolge (tragfähige Zonen, überprüfbare Bedienung, dann Lernen) bleibt erhalten; der Endzustand wird hier konkretisiert.

## Ziel

Das Zuhause lernt aus erlaubten, relevanten Signalen, bietet im richtigen Moment Hilfe an und prüft, ob seine Regeln im Alltag noch passen. Nutzer müssen weder eine Automatisierung erfinden noch den Namen eines Helfers kennen. Der Nutzen geht über Gerätebedienung und über die optische Darstellung des Gehirns hinaus: **Ein und dasselbe nachvollziehbare Modell erklärt Beobachtung, Regelwirkung und Verbesserungsvorschlag.**

## Einen Bestand übernehmen, kein zweites Smart Home bauen

- Bestehende Habitus-Zonen und Teilräume eins zu eins über stabile Identitäten abbilden. Native Sensoren, Helfer, Automatisierungen, Skripte und Szenen verknüpfen, nicht duplizieren. Zonenansicht, Status, Szene und freigegebene Bedienung gehören zusammen. Home Assistant bleibt Eigentümer der Ausführung und des Gerätezustands.
- Vorhandene, auch manuell angelegte Regeln als **aktive Ausgangsbasis** der Lernschleife einordnen. Sie sind funktional so zu behandeln wie bereits angenommene Regeln, tragen aber ausdrücklich die Herkunft **„aus Home Assistant übernommen“**. Niemals einen alten PilotSuite-Vorschlag, eine Zustimmung oder einen Effekt nachträglich erfinden.
- Küchenlicht, Duschschutz, Mediengruppen und besondere Abgänge zeigen, warum ein neuer Vorschlag immer gegen bestehende Regeln und bestätigte Ausnahmen geprüft werden muss. Gemeinsame Begriffe erlauben Zonenkonfiguration; sie rechtfertigen keine Gleichschaltung unterschiedlicher Räume.

## Sichtbares 3D-Brain und Styx

Eine eigene Ansicht im Habitus-Zonen-Arbeitsbereich: oben ein dreidimensionales, gehirnförmiges Netz, darunter **Styx** als regulärer Chat-Zugang zu Home Assistant. Cluster ordnen Zonen und Themen wie Präsenz, Licht, Medien und Klima. Fokus auf einen Raum oder eine Kette, lesbare 2D-/Text-Alternative und reduzierte Bewegung gehören zur Nutzbarkeit.

| Darstellung | Quelle und Bedeutung |
| --- | --- |
| Neuron leuchtet | Ein tatsächlich beobachteter Sensor-/Eingangszustand ist aktiv. Unbekannt oder veraltet ist nicht dasselbe wie inaktiv. Eine neu eingelesene Momentaufnahme ist noch kein Ereignis. |
| Synapse ist als Struktur sichtbar | Eine native Regel verbindet Ein- und Ausgänge. Die gespeicherte Verbindung allein belegt keine Ausführung. |
| Laufimpuls folgt der Synapse | Ein konkreter nativer Trigger-/Regellauf ist über eine belegte Beziehung zugeordnet. Ein ohne Herkunft gemeldeter Start hat einen eigenen Status; eine Korrelation darf keinen bestätigten Pfad vortäuschen. |
| Ausgang reagiert | Ein Befehl, eine Rückmeldung von HA und ein bestätigter Zielzustand sind getrennt. Nur letzterer darf als beobachtete Wirkung angezeigt werden. Abbruch, keine Rückmeldung oder noch unklare Zuordnung bleiben sichtbar. |

Historische Wiederholung nutzt dieselbe Semantik wie Live-Daten und wird klar als Wiedergabe markiert. Details zeigen Quelle, Zeitpunkt, Gültigkeit und Zuordnung. Styx liest dieselbe Evidenz und verweist vom Gespräch auf den passenden Ausschnitt. Eine explizite Chat-Bedienung bleibt an die native, separat erteilte Freigabe und Identität gebunden.

## Dieselben Ereignisse machen proaktive Hilfe möglich

1. **Beobachten:** Nur relevante und zugelassene Sensor-, Status-, Regel- und Bedienereignisse erfassen. Historie und Live-Daten deduplizieren. Unterschiedliche Melder derselben Anwesenheit nicht als mehrere Personen oder unabhängige Besuche zählen. Ausfälle und bereits ausgelöste Automationen verfälschen das Lernsignal nicht unbemerkt.
2. **Lücken und Wirkung finden:** Wiederholte Handlungen ohne passende Regel und Abweichungen bei aktiven Regeln getrennt auswerten. Vorhandene Szenen und Automatisierungen sind Referenz, nicht positive Trainingsbelege allein durch ihr Vorhandensein. Ein Vorschlag nennt belegte Fälle, Gegenbeispiele und Unsicherheit; fehlende Sicht darf nicht zu `leer` werden.
3. **Zuerst fragen:** Eine einzelne relevante, begründete und direkt beantwortbare Frage zur passenden Gelegenheit. Beispiel: „An mehreren Werktagen schaltest du nach dem ersten Besuch der Küche ein Gerät ein. Beim nächsten passenden Anlass fragen, ob ich es einschalten soll?“ Eine andere Gruppe von Vorschlägen betrifft bestehende Regeln: „In acht bestätigten, frei belegten Fällen blieb das Küchenlicht nach dem Abgang mehrere Minuten an. Eine kürzere Frist prüfen?“ Zahlen sind Beispiele, keine Behauptungen über einen Haushalt. Ein stiller Melder allein ist kein Abgangsbeweis.
4. **Rückmeldung nutzen:** Zustimmen, einschränken, später, ablehnen oder manuell übersteuern. Feedback wirkt auf zukünftige Vorschläge; nicht dauernd erneut fragen. Freigabe einer konkreten Rückfrage ist keine Freigabe zum automatischen Schalten. Schreibrechte bleiben getrennt, auf den sichtbaren Änderungsumfang begrenzt, mit Rückweg und Erfolgskontrolle.
5. **Nach dem Anwenden nachsehen:** Trifft die neue Variante bessere Entscheidungen? Gibt es mehr Gegensteuerungen, unerwünschtes Abschalten oder weiterhin unnötige Laufzeit? Den Ausgangsstand erhalten, Unterschiede messbar machen und bei schwacher Evidenz nichts ändern.

Lokal und sparsam bleiben, Lernen getrennt widerrufbar halten und keine personenspezifischen Routinen aus ununterscheidbaren Mehrpersonen-Signalen erfinden. Keine Haushaltsdaten oder privaten Verläufe in Repository, Testfixtures oder Telemetrie ablegen. Das Brain ist eine Darstellung überprüfbarer Beziehungen, nicht automatisch ein neuronales Netz.

## Lieferfolge und Abnahme

1. **Bestand und Identität:** Einen vorhandenen Zonenlauf komplett vom nativen Bestand bis zur genehmigten Bedienung lesen; zusätzlich eine andersartige Zone nachweisen. Keine zweite Regel erzeugen.
2. **Eine echte Kette im Brain:** Sensor, native Regel und beobachtetes Ziel unterscheiden; gemeinsame Events für Brain und Styx. Drei Nachweise durchspielen: bestätigter Lauf, Start ohne bestätigte Zielwirkung, Momentaufnahme oder Wiederverbindung ohne Animation. Alte Signale dürfen keinen neuen Lauf vortäuschen. Reale Geräte nicht zur Entwicklung schalten; isolierte Testdaten und autorisierte natürliche Belege trennen.
3. **Erster Vorschlag über denselben Beleg:** Ein Opt-in-Szenario lesend auswerten, gegen bestehende Regel bzw. manuelle Eingriffe prüfen, als beantwortbare Rückfrage ausspielen und Rückmeldung berücksichtigen. Aus einer Zurückweisung entsteht keine Regel. Ein Vorschlag für eine Nachlaufänderung braucht belastbare Abgangsbelege und berücksichtigt Ausnahmen.
4. **Ausweitung nach Abnahme:** Weitere Zonen, Szenen und Vorschlagstypen mit demselben Vertrag, nicht mit eigenen parallelen Automatisierungs- oder Lernsystemen. Status jeder Etappe trennt Code/Tests, im Haus sichtbare Ansicht und tatsächlich beobachtete Ausführung.

Bezüge: [Vision](VISION.md), [Roadmap](ROADMAP.md), [Architektur](ARCHITECTURE.md), [Lernen und Aktionen](LEARNING_AND_ACTIONS.md).

## Konfigurierbare Fachmodule, gemeinsames Ereignismodell

Ein Modul **interpretiert dieselben belegten Ereignisse** und liefert beobachtbaren Zustand, begründete Vorschläge oder Lückenhinweise. Es besitzt weder eine Kopie der Gerätewahrheit noch eine zweite Steuerung. Konfiguration pro Zone referenziert native Helfer und ihre Einheit/Quelle. Den Ausgangswert per Regelinspektion übernehmen; vorhandene Helfer nicht automatisch durch neue ersetzen.

| Modul | Vertrag |
| --- | --- |
| Präsenz | Bewegungsflanken, verlässliche Präsenz, Tür- und manuelle Signale typisieren. Grundfrist, Stufen, Obergrenze und geschützte Nutzung getrennt behandeln. Nicht erkannt, bestätigt frei und unbekannt unterscheiden. |
| Helligkeit | Messort, Einheit, Aktualität und Eigenlicht-Einfluss abbilden. Einen Solar-Ersatz als solchen kennzeichnen. Sollwerte, Schwellen, Bestätigungszeiten und Ruheband getrennt halten. |
| Licht | Native Leuchtenbesitznahme, Startprofil, Übergang und Auslöser erklären. Lichtbedarf, Dimmstufe und Akzent nicht als eine einzige Einstellung behandeln. Prüfen, ob ein beobachteter Effekt überhaupt einer Automatik zugerechnet werden kann. |
| Stimmung | Verifizierte Quellen wie Wetter oder eine manuelle Stimmungsauswahl von der gewünschten Atmosphäre unterscheiden. Ein sicherer Normalzustand und nachvollziehbare Vorrangregeln statt einer Mischung beliebiger Signale. In Soundcloud hat die laufende Gruppe Vorrang vor einem Stimmungsfavoriten. |
| Anomalien | Zuerst Datenqualität, Sensor-/Quellenverlust und Regelverhalten auseinanderhalten. Eine wiederholt abweichende Laufzeit oder ein unerwarteter Eingriff braucht passende Vergleichsfälle, Kontext und Gegenbeispiele. Ein Lernvorschlag ist kein Alarm; saisonale Unterschiede, bewusstes Handeln und aktive Schutzregeln sind keine Fehler. |

Historische Module, Tests und Dokumentation sind eine Fundgrube für Datenverträge und überprüfbare Algorithmen. Wiederverwendung erst nach Abgleich von Lizenz, Herkunft, Datenqualität und Überschneidungen. Kein alter Broker, keine zweite Konfigurationsdatenbank und kein eigener Aktorpfad nur deshalb übernehmen, weil er im Altcode vorhanden ist.

## Release-Nachweis

Ein Entwurf, ein Testlauf, ein veröffentlichtes Update und eine im Haus laufende Version sind vier verschiedene Zustände. Für einen Release mit geändertem App-Baum: neuen Versionsstand in den Release-Markern nachziehen, den tatsächlichen zuletzt veröffentlichten Commit feststellen, den Kandidaten dagegen prüfen und CI für genau diesen Commit verifizieren. Eine ältere gespeicherte Release-Quittung ist kein Beweis für den aktuellen Veröffentlichungspunkt. Hausinstallation ist ein separater Schritt: App-bezogene Sicherung, Rückweg und Übereinstimmung von Store-Version/Quelle prüfen, dann erst aktualisieren und die bewilligten Ingress- und Funktionenabnahmen separat dokumentieren.
