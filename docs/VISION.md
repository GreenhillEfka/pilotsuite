# PilotSuite — ein verständlicher Zonenassistent

## Aktuelles Produkt: Habituszonen sauber aufbauen

Neue Nutzerentscheidung vom 30.09.2026 nach Auslieferung von Alpha.72: PilotSuite
auf **Erstellung, Darstellung und Dokumentation von Habituszonen** reduzieren.
Die Oberfläche wird dafür von Grund auf neu geordnet. Vergleiche, Präsenz-/Licht-
einrichtung, Automationswerkzeuge, Lernen und weitere Module vorerst ausblenden.

PilotSuite beantwortet zunächst: **Welche Zonen habe ich? Was gehört dazu?
Wie ist die Zuordnung begründet und dokumentiert?** HA-Bereiche und manuelle Tags
werden in einem verständlichen Zonenweg zusammengeführt. Vorhandene Daten,
stabile Identitäten und die bestehenden Speicher bleiben erhalten.

Verbindlicher nächster Umfang und Abnahme:
[HABITUS_FOUNDATION_RESET.md](HABITUS_FOUNDATION_RESET.md), ADR-044.
Alpha.77 setzt diese Richtung fort und ist nach geprüfter Auslieferung installiert. Reale strukturelle Zonenabnahme ist ausdrücklich beauftragt
und läuft über den angemeldeten Abgleich der tatsächlichen Zuordnungen. Aktive Lichtsteuerung bleibt offen. Erst nach tragfähiger Struktur folgen Präsenz/Helfer, dann Licht und später
Klima, Multimedia und Mustererkennung.

HA-Bestandsabgleich vom 04.10.2026: sechs öffentliche Habituszonen-Anker sind
vorhanden; weitere Zonen sollen ohne feste Anzahl ergänzt werden können. Jede der
sechs HA-Zonen besitzt eine Lichtgruppe; bei Eingangsbereich sind bislang nur
Teilraum-Freigaben für Vorder- und Hintereingang bestätigt, keine globale.
Vier Zonen (Bad, Gang, Küche, Wohnen) besitzen außerdem eine optionale
präsenzgeführte Sonos-Sound-Cloud-Kopplung. Das sind HA-eigene Funktionen, keine
PilotSuite-Licht-/Medienmodule. PilotSuite dokumentiert diese Beziehungen für
alle sechs Referenzzonen identitätsgeprüft; die gespeicherten Zonen sind überwiegend
noch nicht vollständig mit den breiten HA-Labels abgeglichen. Die spätere Einbindung nutzt denselben geklärten Zonen- und
Präsenzbezug, ohne eine konkurrierende Licht- oder Sound-Engine zu bauen.

## Nachgelagerte Vision und bestehende fachliche Grundlagen

Die folgenden Abschnitte bewahren Ziele und technische Invarianten des bisherigen
Produkts. Sie sind kein Auftrag, diese Module jetzt sichtbar zu lassen oder weiter
auszubauen. Der frühere Nachtauftrag steht in [HABITUS_SETUP_PLAN.md](HABITUS_SETUP_PLAN.md).

Konsolidiertes Zielbild vom 28.09.2026, zur schrittweisen Umsetzung im bestehenden
Projekt. Dies ist kein Nachweis neuer Laufzeitfunktionen. Den Funktionsstand führt
[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md), die Installation
[RELEASE_STATE.json](RELEASE_STATE.json).

Präzisierung vom 29.09.: zuerst vorhandene Habituszonen vollständig und verständlich
einrichten, noch keine neue Intelligenz. Übersicht, Einrichtung, thematisch gebündelte
Automationen und Diagnose gehören zur Zone. Bestehende Helfer/Regeln wiederverwenden,
notwendige Lücken konkret planen. ADR-043 und [UX_WORKSPACE.md](UX_WORKSPACE.md)
definieren diesen Nutzerweg; Fähigkeiten nicht aus dem Zielbild ableiten.

## Nutzen vor Funktionsumfang

PilotSuite soll drei Fragen zuverlässig beantworten: **Was passiert in meiner
Zone? Warum wird das so bewertet? Was muss ich gegebenenfalls ändern?**

Präsenz ist die erste Priorität. Licht, Klima und Medien nutzen diesen Kontext,
bekommen aber keine zweite Präsenzlogik. Bestehende HA-Automationen werden zuerst
verstanden; PilotSuite ersetzt sie nicht ungefragt. Ein ideales System bedeutet
hier weniger Bedienaufwand bei nachvollziehbaren Aussagen, nicht möglichst viele
Module oder eine behauptete mathematisch optimale Haussteuerung.

## Der kleinste tragfähige Kern

1. **Zone:** stabile Identität, vorhandene HA-Referenzen, relevante Quellen und
   explizites Verhalten. Ein HA-Bereich ist nicht automatisch eine Habitus-Zone.
2. **Bewertung:** typisierte Quellen, ein deterministischer Präsenzkern, begrenzte
   Historienanalyse und eine erklärbare Entscheidung mit Zeit- und Qualitätsbezug.
3. **Ausgabe:** dieselbe Entscheidung in der Oberfläche und optional im geprüften
   eigenen HA-Ausgangspaket. Analyseberechtigung und Schreibrechte bleiben getrennt.

Home Assistant besitzt Geräte, Zustände, Recorder und Ausführung. PilotSuite besitzt
seine Zonen, Regeln, begrenzten Belege und Änderungspläne. Oberfläche, Graph und
optionale Sprachassistenz sind Ansichten dieser Daten, keine weiteren Entscheider.
Ein Prozess, die bestehende SQLite-Datenbank und der vorhandene HA-Client genügen.
Kein neuer Broker, Plugin-Unterbau, Graphspeicher oder separater KI-Dienst.

## Verbindliche Präsenzsemantik

Dauerpräsenz, Bewegungsimpuls und TV-/Nutzungsindiz bleiben verschieden.
Ein positiver tragender Beleg kann Anwesenheit begründen. Frei wird eine Zone erst
nach nachvollziehbarem Nachlauf und geklärter erforderlicher Abdeckung.
Unklar oder unavailable ist niemals stillschweigend frei. Polling und Neustarts
verlängern keine Frist; ein laufender Fernseher beweist keinen Menschen.
Eigene Ausgaben dürfen sich nicht als Eingang selbst bestätigen.

Der interne Boolean hält den Zustand; allein bildet er keine Ungewissheit ab.
Der öffentliche Anwesenheits-Binärsensor berücksichtigt deshalb zusätzlich
Gültigkeit und deren Ablauf. Vorhandene gleichnamige Sensoren werden weder übernommen
noch durch einen `_2`-Doppelgänger umgangen. Details: [ZONE_INSTANCE_V2.md](ZONE_INSTANCE_V2.md).

Der erste Bestandsweg lässt vorhandene Automationen bewusst zuständig: deren
Boolean, Nachlauf und öffentlicher Sensor werden zugeordnet, gelesen und mit der
unabhängigen PilotSuite-Bewertung verglichen. „Verbinden“ bedeutet keine Übergabe
der Steuerung. Verbraucher werden sichtbar gemacht, nicht automatisch umgestellt.
Die neuere Nutzerfreigabe erlaubt ausdrücklich die kontrollierte Übernahme bestehender
Automationen. Weiterverwendung ist der bevorzugte Ausgangspunkt, kein dauerhafter
Vergleichszwang. Eine spätere Anpassung oder Steuerungsübergabe braucht konkrete
Änderungen, geklärte Schreiber, Verhaltensprüfung, Freigabe und Wiederherstellung.
Die bestehende Prüfung bereitet dies vor; ein ausführbarer Übernahmepfad ist noch offen.

## Bedienung und Analyse

Im Alltag zuerst Zone, Zustand, Grund, verbleibender Nachlauf und Datenlücke.
Seit Alpha.70 erscheint bei ausdrücklich verbundener Bestandskette ihr öffentlicher
HA-Sensor als Bestandsmeldung, die eigene Bewertung getrennt als Vergleich. Ohne
Verbindung bleibt sie klar als PilotSuite-Berechnung gekennzeichnet. Ein unklarer
Bestandsstatus darf niemals unbemerkt durch die eigene Berechnung ersetzt werden.
Diese Darstellungsrichtung ist keine bereits erfolgte Steuerungsübergabe.
Quellenkonfiguration, Verlauf und Diagnose werden bei Bedarf geöffnet. Das Dashboard
„Habituszonen“ bleibt ontologische und gestalterische Referenz, nicht Wahrheitsbeweis.
Alle gespeicherten Zonen und die laufende Entitätsbereinigung bleiben erhalten;
vier war der dokumentierte PilotSuite-Bestand am 30.09.2026, keine feste Obergrenze.

`relevant` autorisiert Live- und verfügbare historische Auswertung ohne weitere
Datenfreigabe. Pause, Aufbewahrung, Export und Löschen sind eigene Funktionen.
Legacy-Lernschalter sind noch vorhandene Kompatibilität, kein neues Produktprinzip.
Lernbelege, Präferenzen und Schaltfreigaben dürfen nicht vermischt werden.

## Bewusst später

Adaptive Komfortvorschläge erst bei einem messbaren Vorteil gegenüber festen Regeln.
Keine erfundenen Vertrauensprozente, keine Belohnungsschleife durch eigene Aktionen.
LLM, RAG, native Zusatzintegration und Sprache nur bei belegtem Zusatznutzen;
der Grundbetrieb bleibt lokal und unabhängig davon. HA Assist wird wiederverwendet.

Freigegebene Änderungen brauchen einen konkreten Plan, erneute Vorbedingungen,
erforderliche Sicherung, Verifikation und aktionsspezifische Wiederherstellung.
Weniger sichtbare Komplexität darf diese Schutzmaßnahmen nicht entfernen.

[ARCHITECTURE.md](ARCHITECTURE.md) benennt vorhandene Besitzer und Altlasten;
[ROADMAP.md](ROADMAP.md) begrenzt die nächste Umsetzung auf überprüfbare Nutzerpakete.

### Sichtbare Nachläufe

Die Brain-Zone bietet bei aktivem, eindeutig zugeordnetem HA-Timer einen
Sprung zu seiner Regel, auch wenn sie in der Karte auf einer späteren
Regelseite liegt. Die Verbindung ist konfiguriert; der Laufzustand stammt
direkt vom [Home-Assistant-Timer](https://www.home-assistant.io/integrations/timer/).
Beides zusammen ist kein Ausführungs- oder Gerätewirkungsnachweis.
Unbekannte und nur indirekt zuordenbare Timer werden nicht als aktiv dargestellt.

### Regelbelege direkt in der Zone

Regelbelege sind im Brain und auf Wunsch in der jeweiligen Zonenansicht
sichtbar. Beide nutzen dieselbe begrenzte Abfrage bestätigter Sensor-Regelläufe.
Ein Regelziel ist kein Gerätebefehl und kein Wirkungsnachweis. Ein leerer
Zeitraum unterscheidet sich von einer nicht verfügbaren Abfrage. Automationen
einer Gesamtzone werden nicht als Belege ihrer Teilräume ausgegeben.

### Bedienflächen in Zone und Teilraum

Schnellaktionen, Wiedergabe, einzeln freigegebene Geräte und Szenen stehen
in getrennten Bereichen. Im Teilraum erscheinen ausschließlich dort belegte
Aktionen; eine Aktion zum Beenden der Gesamtzone bleibt bei der Zone.
Die Oberfläche übernimmt vorhandene Zuordnungen und Freigaben, statt
zusätzliche Geräte- oder Automationswege anzulegen. Wichtige Bedienelemente
behalten große Touchflächen als internes Gestaltungsziel nach
[W3C Target Size](https://www.w3.org/WAI/WCAG21/Understanding/target-size).

### Andere Zielzonen im Brain

Bei einem klaren Regelziel einer anderen Zone lässt sich diese Zielzone im
Brain öffnen, ohne ein Gerät zu bedienen. Dafür müssen die lesbare Entität
und ihr Bereich übereinstimmend dasselbe eindeutige Habitus-Label tragen;
die Zielzone muss lesbar und eindeutig sein. Ein [Home-Assistant-Label](https://www.home-assistant.io/docs/organizing/labels/)
allein bezeichnet nicht zwingend einen physischen Ort. Unklare oder
widersprüchliche Zuordnungen erzeugen daher keine Navigation. Die Anzeige
markiert konfigurierte Ziele und keinen angeblich ausgeführten Befehl.

### Lesbare Gesamtübersicht

Brain-Marker und die geöffnete Namensliste tragen dieselben Nummern.
Live-Anwesenheit erscheint als Wort und zusätzlich als Markierung, nicht
nur als Farbe ([W3C: Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)).
Unbekannt bleibt von abwesend unterscheidbar. Keine Präsenz-Markierung
wird als ausgeführter Regelpfad dargestellt.

Der Sprung aus der Zonenchronik öffnet genau den belegten Schritt. Vor
der Anzeige werden der Zonenbezug und derselbe Lauf erneut gelesen; wenn
dieser nicht mehr verfügbar ist oder der bisherige Pfad nicht mehr zur
Regel passt, bleibt die Ansicht ohne belegte Markierung. Die Chronik
startet keine Live-Beobachtung und führt keine Aktion aus.

### Sonos: Befehlsantwort und Gruppenstand getrennt

Der [Home-Assistant-Sonos-Adapter](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/components/sonos/helpers.py)
liefert für bestimmte UPnP-Fehler strukturierte Fehlerdaten. In
[Home Assistant-Skripten](https://github.com/home-assistant/core/blob/2026.12.2/homeassistant/helpers/script.py)
lässt `continue_on_error` den Ablauf weiterlaufen; ein späterer
Warte-Timeout ist damit kein Beleg einer Geräteablehnung. Ein analytischer
Testbaustein hält strukturierte Ablehnung, unklare Antwort und frisch
beobachtete Gruppenmitgliedschaft getrennt. Auch übereinstimmende
Gruppenstände beweisen keine Tonwiedergabe. Er ist nicht an eine
ausführende Automation angeschlossen und löst keinen Wiederholungsversuch aus.

Ein zweiter analytischer Schritt kann bei einer expliziten Ablehnung
(806) eine bereits konfigurierte, stabil spielend gemeldete alternative
Gruppe zur Prüfung nennen. Dafür müssen die vorherigen Gruppen frisch
und übereinstimmend erhalten sein und dieselbe Präsenzfreigabe gelten.
Nach manuellem Stopp, bei Timeout, Fremdgruppe, geändertem Präsenzlauf
oder verspätet bestätigtem ursprünglichem Join wird nichts vorgeschlagen.
Auch die Empfehlung löst keinen Befehl aus, installiert keine Automation
und erklärt nicht, warum das Gerät den Join abgelehnt hat.
