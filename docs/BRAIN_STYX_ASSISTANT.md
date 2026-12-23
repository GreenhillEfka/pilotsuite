# Brain-Suche und Styx: eine Oberfläche, getrennte Datenflüsse

Die deterministische Brain-Suche bleibt der direkte Weg zu Habituszone, Gerät, Entität und vorhandener Automation. Die vorhandene Kamerafahrt und die erneute scoped Prüfung eines gefundenen Elements bleiben unverändert. „Styx im Brain öffnen“ öffnet die vorhandene lokale Zonenauskunft unter derselben Karte; kein Provider wird dabei gelesen oder gewählt. „Suchtext als lokale Frage übernehmen“ kopiert den ausdrücklich ausgewählten Suchtext nur in das bearbeitbare lokale Formular. Erst „Auskunft prüfen“ fragt die lokale native Auskunft ab; kein Gerät wird gesteuert. Beim Schließen, Sichtbarkeitswechsel oder Sitzungsverlust werden offene Antworten verworfen. Die Karte und der gewählte Punkt bleiben erhalten.

Die nativ freigegebene Styx-Textoberfläche wird nur bei positiver vorhandener Capability eingebettet. Anbieterfreigaben, Agentenauswahl und Sendebestätigung bleiben eigene, ausdrückliche Schritte. Der lokale Suchtext wird niemals in den freien Chat übertragen. Ohne freigegebene native Textoberfläche bleibt die lokale Auskunft nutzbar.

Im App-Ingress führt „Freien Styx-Chat öffnen“ in denselben vorhandenen Styx-Dialog innerhalb PilotSuite. Es gibt keinen zweiten Chat-State, keinen zusätzlichen Tab und keine automatische Übernahme von Suchtext, Zonen- oder Gerätedaten. Die Modellauswahl wird beim Brain-Einstieg erst nach „Textanbieter prüfen“ geladen; selbst der Wechsel zur Einstellungs-Unteransicht liest davor keine Anbieter. Der Rückweg schließt den Dialog und erhält Kamera, Suchbezug, lokalen Entwurf und Fokus. Eine vollständig im Brain selbst gerenderte App-Textchat-Komponente bleibt als spätere Architekturverbesserung offen; die bereits vorhandene Chatoberfläche wird bewusst nicht dupliziert.

## Lokale, aktuelle Sensormesswerte

Die bestehende authentifizierte native Styx-Zonenauskunft (auch im
App-Ingress/Brain) beantwortet jetzt ausdrückliche Fragen nach dem
Temperatur-, Luftfeuchtigkeits- oder Lux-Messwert einer **vollständig
benannten, eindeutig zugeordneten** Habitus-Zone. Sie verwendet die bereits
geprüften aktuellen nativen Referenzmesswerte mit Geräteklasse und
Originaleinheit, und prüft zusätzlich dieselbe ausdrücklich zugeordnete
Sensorliste ohne fremde Zonenmarkierung. Mehrere Kandidaten werden nicht
durch Weglassen eines geteilten Sensors auf einen scheinbar eindeutigen
Kandidaten reduziert. Fehlende, nicht lesbare, unbekannte, angenommene,
wiederhergestellte, mehrdeutige oder geteilt zugeordnete Werte bleiben
neutral. Es wird nicht gemittelt, umgerechnet oder geschätzt. Eine
unbestätigte Zonenreferenz liefert keinen Messwert.

„Helligkeit“ allein ist keine eindeutige Messgröße: Die lokale Auskunft
fragt nach Beleuchtungsstärke in Lux oder Lichtdimmung. Leuchtdichte ist
nicht als Lux-Messwert ausgegeben. Einstell- oder kombinierte Anfragen
werden nicht als bestätigter Messauftrag interpretiert. Die drei
Formularbeispiele sind lediglich bearbeitbarer Text; erst der ausdrückliche
Auskunftsbutton liest genau einmal über den bestehenden nativen Dialog.
Es gibt keinen Modell-/Provideraufruf, keine Datenübergabe, keinen
Recorder-Verlauf und keine Schaltung. Dies ist keine Freischaltung der
separaten nativen AI-Task-Fähigkeiten oder des Hermes-Chats.

Die lokale Projektionsprüfung nutzt die tatsächlichen vorhandenen
nativen Referenz- und Sensorfunktionen mit isolierten Core-förmigen
Zuständen. Browserprüfungen zeigen dieselbe Native-/App-Formularlogik
bei 320 und 1280 Pixeln, einschließlich verworfener verspäteter Antworten.
Die erweiterte reale disposable Core-Fixture (.2/.3) fragt drei tatsächlich
registrierte Sensorsignale über den authentifizierten nativen WebSocket
ab und prüft zusätzlich doppelte/geteilte/unverfügbare Werte.
Der echte Core-Lauf bleibt bis zur offiziellen Ausführung unbestätigt.

### Native Textvorschau und Rückkehr aus dem Hintergrund

Der getrennte lokale Bereich bleibt verfügbar, auch wenn der optionale freie
Textchat nicht positiv freigegeben ist. Im nativen Styx-Hauptbereich wird diese
fehlende Fähigkeit ausdrücklich angezeigt, wie bereits im Brain. Das Öffnen
sendet keine Anbieteranfrage. In der weiterhin nur optionalen Textvorschau
verwirft ein Wechsel in den Hintergrund die geprüfte Anbieterauswahl, den
Chatentwurf und verspätete Ergebnisse. Nach der Rückkehr ist eine neue,
bewusste Anbieterprüfung erforderlich; es gibt keine automatische Anfrage,
Wiederholung oder Übernahme von Zonendaten. Eine bereits übermittelte Nachricht
wird dadurch nicht beim Anbieter zurückgerufen. Der native Adapter bleibt
standardmäßig ausgeschaltet; seine bisher geprüfte Agenten-Auswahl beschränkt
sich weiterhin auf die exakt überprüfte Core-Implementierung für 2026.12.2.
Die lokalen 2026.12.2/2026.12.3-Quellen für die Ollama- und OpenAI-Conversation-
Klassen sowie den Conversation-Einstieg sind byte-identisch, aber die bisherige
isolierte Core-Transportprüfung ersetzt sowohl die Provider-Auswahl als auch
den Provider-Aufruf durch inerte Testantworten. Das beweist keinen tatsächlich
konfigurierten Anbieter unter 2026.12.3 und rechtfertigt weder Aktivierung noch
Übernahme der App-Anbieterschlüssel. Ein echter, explizit gewählter nativer
Anbieter mit passender Berechtigung und dokumentiertem Text-only-Vertrag bleibt
als gesonderter Nachweis erforderlich.
