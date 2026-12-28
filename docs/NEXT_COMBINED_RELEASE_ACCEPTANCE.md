# Abnahme des nächsten gemeinsamen PilotSuite-Kandidaten

## Gültige Zielabnahme seit 27.12.2026

Der Auftrag ist die vollständige [eine PilotSuite-App](VISION.md#eine-oberfläche-eine-quelle)
direkt in Home Assistant, ohne installierte oder versteckte
`pilotsuite_single_action`-Integration, deren eigene WebSocket-Kommandos,
zweite Oberfläche oder Anmeldung. HA bleibt Eigentümer von Zuständen,
Registern, Regeln, Helfern, Recorder und Ausführung. Zugriffe der App
nutzen die bestätigte persönliche HA-Sitzung, die vorhandenen Rechte und
unterstützte HA-Schnittstellen. In der gesamten direkten Bedienrunde sind
null Aufrufe von `pilotsuite_single_action/*` (auch keine Prüfaufrufe)
nachzuweisen. Kein Ersatz durch pauschale App-Vollmacht.
Bestand, Verlauf und Bedienung dieser Runde nutzen keinen App-Systemakteur
als Stellvertreter der persönlichen Sitzung. Vorhandene ausdrücklich
freigegebene App-lokale Auswertung und Daten bleiben davon getrennt.

Die unten vereinbarten Funktionen und Sicherheitsgrenzen bleiben
Abnahmeanforderungen für diese direkte App: vollständiges Brain und
Zonen, Originale, Gerätebedienung, Automationen und Szenen, Nachlauf,
Habitus/House State, Wegkarte, Zeitleiste, Zonen-Editor, Einstellungen,
Styx und Diagnose einschließlich Darstellung, Rückweg und Rechteentzug.
Eine lesende Teillösung oder frühere Prüfung mit Begleitkomponente
erfüllt diese Abnahme nicht. Bekannte Lücken werden ausdrücklich benannt.

**Kein Release bis zur vollständigen Produktabnahme ohne PilotSuite-Core-
Integration.** Der frühere Morgenrhythmus ist keine Freigabe. Der exakte
App-Quellstand, das installierbare App-Paket, sechs verpflichtende CI-Prüfungen
mit vollständigem Funktionsumfang und die reale isolierte Abnahme auf den
unterstützten Core-Ständen müssen zusammenpassen. Die isolierte Abnahme
weist fehlende PilotSuite-Core-Integration und -Route, denselben HA-Akteur,
Originaldialoge, bewusst ausgelöste erlaubte Aktionen und den sicheren
Umgang mit verlorenen Rechten aus. Normale mobile Ansichten, tatsächlicher
Supervisor-App-Weg und echtes Telefon bleiben eigene Prüfungen; Quelltests,
Browser-Emulation und historische native Prüfungen ersetzen sie nicht.
Store-Angebot, tatsächlich installierte App und Haushaltsabnahme bleiben
getrennte Nachweise.

Vor einer gesondert freigegebenen Entfernung der bisherigen Integration am
Zielsystem: vorhandene HA-Regeln, Labels, Helfer, Szenen und Daten erhalten,
tatsächlich genutzte alte Abhängigkeiten inventarisieren, bei Bedarf
unterstützt und nachvollziehbar ersetzen, Sicherung und Rückweg verifizieren.
Alte Freigaben werden nicht in neue Ausführungsrechte umgewandelt; keine
automatische Migration oder doppelte Regelausführung.

## Historische Abnahmebasis des gemeinsamen App-/Integrations-Kandidaten

Die folgenden früheren Liefer- und Testergebnisse bleiben als
Komponentenbelege erhalten. Der damalige Begleitkomponenten-/Release-Weg
ist seit der Zielentscheidung vom 27.12.2026 keine neue
Architektur- oder Veröffentlichungsanforderung.

**Stand 2026-12-25.** Dieser Plan supersediert die frühere Abnahmebasis
`dbd4c95` / Alpha 125, nicht deren historische Testergebnisse. Öffentliche
Baseline: [Alpha 142 / native 0.1.14](../CURRENT_STATE.md), exakt veröffentlichte
Quelle und native ZIP-/Receipt-Artefakte. Die ausdrücklich angeforderte
Zusatzfreigabe bereitet Alpha 143 / native 0.1.15 vor, nicht dessen Veröffentlichung.
Die lokale Prüfung und Freigabe des exakten Kandidaten bleiben getrennt von
installierten Komponenten, geladenem nativen Stand und echten Bedienwegen.
Der tägliche Veröffentlichungspunkt bleibt 06:00 Uhr (Europe/Berlin);
zusätzliche authentifizierte Anfragen folgen demselben [Release-Runbook](RELEASE_RUNBOOK.md).
Die unten dokumentierten älteren Prüfergebnisse sind historische Komponentenbelege.
Der Kandidat bietet im exakt bestätigten gleich-originigen HA-App-Host mit
aktuell erneut geprüftem menschlichem Administrator einen begrenzten lesenden
Zonen- oder Inventarzugang und originale, HA-eigene Entitätsdialoge ohne zweite
App-Anmeldung. Der erkannte eingebettete iOS-WebView öffnet kein nicht
unterstütztes Zusatzfenster. Ohne solche Bestätigung bleibt die Aktion gesperrt.
Keine Übernahme von Zugangsdaten, keine allgemeine App-Schaltvollmacht, keine
vollständige native Funktionsgleichheit. Tatsächlicher Supervisor-, Telefon-
und Haushaltsabnahmetest bleiben eigenständig erforderlich.

## P0: Ein Einstieg, ein Rückweg, keine doppelte Bedienung

- **Home Assistant → PilotSuite → Übersicht → Zone → Teilraum → Original.**
  Ein primärer Eintrag und dieselbe HA-Sitzung. Top-Level **3D-Brain**;
  unter **Habitus-Zonen** die reinen Zonennamen, nicht Geräte, Status oder
  doppelte Kategorien. Separater **Zonen-Editor** für Geräte und Labels,
  getrennte Hauptmenüpunkte **Automationen** und **Szenen**, **Styx**,
  **Einstellungen** und **Diagnose**. Gemeinsame Zonenbezüge bleiben möglich.
  **Dokumentation** vereint Wiki/Changelog, **Swagger** ist klar getrennt.
- **Verbindung:** HA-Zugänge in unterstützten HTTP- sowie HTTPS-Konstellationen
  und auf realem Telefon prüfen; reine Browser-Emulation separat ausweisen.
  Keine Popups, zusätzlichen Fenster/Tabs oder erneute Anmeldung im normalen
  Bedienweg. Abgelaufene HA-Sitzung normal neu anmelden, nur erlaubten Kontext
  wiederherstellen und nie einen alten Schaltauftrag wiederholen. Unsichere
  Transportwege, Zertifikatsfehler und fehlende Rechte nicht umgehen; der
  getrennte App→Host-Testkanal bleibt HTTPS mit expliziter Bindung.
- **Tastatur und Darstellung:** 1280, 320 und 393 px; Hell/Dunkel und reduzierte
  Bewegung. Menüfokus, Pfeil/Tab/Escape, Zusammenhang und genaue Rückkehr nach
  Browser-Zurück. Nutzbare Bedienelemente mindestens 44 px im mobilen
  Abnahmefall. Kein horizontaler Überlauf, gespaltenes „Anwesend“,
  winzige Achsen oder redundante Vollbreiten-Graphen.
- **Original und Daten:** Originaldetails oder unterstützte native Editoren
  innerhalb der bestehenden Sitzung. HA-Labels aus dem originalen Register,
  direkter Tag vs. Vorschlag vs. Mehrfachzuordnung sichtbar, andere Labels
  nicht überschreiben. Gerätewerte und Regelzustände bleiben HA-geführt.
  Fehlt eine nachweisbare Zuordnung, Fähigkeit oder Berechtigung, bleibt
  die Aktion ausgeblendet oder begründet gesperrt. Kein Seitenaufruf steuert
  ein Gerät, startet eine Szene oder übermittelt Chatdaten. Eine sichtbare,
  bestätigte Kamerakarte in der ausdrücklich gewählten normalen Zone darf
  ein Standbild mit begrenztem Zugriff abrufen; die Brain-Übersicht bleibt
  ohne Bildabruf, bis die Kamera bewusst geöffnet wird. Kein automatischer
  Livestream und keine Aufnahme. [Kameravertrag und Nachweisgrenze](APP_LOCAL_ENTITY_DETAILS.md).

**Geräte- und Labelverwaltung:** Die getrennten Editor-Pfade bestanden
auch in echten isolierten stock App-Fällen Core 2026.12.3 (1280 px) und
2026.12.2 (320 px) auf der bestehenden Produktquelle. Der native Workspace
wurde im tatsächlichen Home-Assistant-Konfigurationseintrags-Ablauf
eingerichtet und geladen, nicht über einen YAML-Seiteneintrag autorisiert.
Echte PKCE-Anmeldung des isolierten Administrators, bestätigter nativer Einstieg und
Zonenmitgliedschafts-Prüfansicht; ein tatsächlicher lesender Nutzer durfte
die Editor-Zuordnung nicht prüfen und erhielt die Zonenmitgliedschafts-
Prüfansicht nicht. Frühere echte native Editor-Nachweise bleiben separat.

Getrennte Überschriften für Geräte und Labels sowie tatsächliches
Browser-Zurück behielten dasselbe montierte Panel/Dokument, denselben
Nutzer und authentifizierten Socket. Eine echte zurückgehaltene
Vorschauantwort wurde beim Wechsel zu Labels verworfen; kein späteres
Speicher-Bedienelement und keine Wiederholung. Erst erneute bewusste
Vorschau und einmaliges ausdrückliches natives Speichern fügten der
exakten Originalentität den ausgewählten vorhandenen Zonen-Tag hinzu.
Der ursprüngliche Zonen-Tag und das allgemeine Metadaten-Label blieben
erhalten; die erneute Abfrage zeigte die legitime Mehrfachzuordnung, und
alle drei Label-Filter behielten dieselbe Entität. Bereich, exakte
nichtleere ID des disponiblen Registry-Geräts, Entitäts-Registry-ID,
Zustand und Zustandskontext blieben unverändert. Von der Prüfung aller
Entitäts-/Geräte-/Bereichs-/Label-Registry-Ereignisse und aller
Dienstereignisse nach Fixture-Einrichtung bis zum abschließenden Beleg
genau eine Aktualisierung der gewählten Entität und keine
Dienstereignisse; kein globaler Start- oder Beendigungsnachweis.
Eine physische Authentifizierung auf demselben Socket für die geprüften
Editor-Aufrufe; nach PKCE und bei den Navigationsprüfungen ein verbliebener
Browser-Tab, kein weiteres beobachtetes Popup nach der Anmeldung.
Exakte Identität des kopierten nativen Quellstands und der tatsächlich
ausgelieferten App-Assets mit der geprüften Quelle.

Drei frühere Fixture-Fehlläufe vor dem Speichern bleiben in der
Testhistorie (ein Einrichtungs-/Importfehler sowie zwei mobile
Navigationstestfehler), kein Produktfehler- oder Schreibnachweis.
Der schmale App-Fall begann mit Desktop-Einstieg und Verkleinern der
Ansicht; tatsächlicher stock Browser mit simuliertem Supervisor-Ingress
und inerten disposiblen Registry-Geräten. Physische Geräte, echter
Supervisor, Zielsystem/geladener nativer Build und physisches Telefon
bleiben offen. Die isolierten Nachweise sind keine Release- oder
Installationsbestätigung.

**Zusätzlicher synthetischer Navigationsnachweis (25. Dezember):** Im
unveröffentlichten Stand `a08f85fe` (Tree
`2b99950976e414ddf532f08ee81543c482a0dec3`) reproduzierten beide nativen
WebKit-Breiten 320/1280 px den falschen Menüstatus nach Admin-Entzug beim
selben Nutzer und Browser-Zurück zum früheren Labels-Eintrag: Geräte-
Ansicht sichtbar, aber Labels intern noch gewählt. Die Korrektur ersetzt
nur den geprüften Historieneintrag durch die passive Geräteverwaltung,
markiert Geräte und stellt Labels bei Wiederherstellung der Rolle oder
erneutem Durchlaufen des normalisierten Eintrags nicht wieder her.
Dasselbe Dokument, derselbe Nutzer und Socket; kein automatischer Lese-
oder Schreibaufruf, eine bewusst ausgelöste lesende Zonenabfrage. Sieben
kombinierte gezielte WebKit-Gruppen bestanden (Editor, Labels-Verwaltung,
Metadaten, Registry, Aktualisierung und eigenständige Hilfsnavigation
inklusive dieser Korrektur). Eine zusätzliche Navigation der Produktläufe
benötigte Chromium; die Umgebung hatte kein ausführbares gepinntes Binary,
daher keine Produktprüfung dieses Falls und kein achtes bestandenes
Ergebnis. Kein neuer echter Core- oder Zielsystem-Nachweis.

Ein separater echter isolierter Test des Rollenentzugs scheiterte in r2
bei der Nutzereinrichtung. Revision r3 erreichte die stock HA-Anmeldung,
lief aber beim Öffnen des geschlossenen Editor-Menüzweigs vor dem
Rollenwechsel in ein Timeout. Der exakte reine Teststand r4
`959bf083c85f55ea8246d957e782504896eed8b9` auf Produkt `a08f85fe`
endete getrennt im nativen stock Core 2026.12.3 und 2026.12.2 bei
1280 px jeweils mit Exit 2. Der Server entzog in beiden Fällen demselben
Nutzer die Administratorrolle (`serverAdmin=false`), stock Frontend und
Panel meldeten zunächst weiterhin Administrator. Ein gemeinsamer Wechsel
beider zu Nicht-Administrator wurde binnen begrenzter 16 Sekunden nicht
beobachtet. Jeweils dasselbe aktive Panel, Dokument, dieselbe
verbundene physische Socket-Verbindung und serverseitig weiter entzogene
Rolle; genau ein tatsächliches Entzugsereignis, keine überwachten Dienst-
oder Registry-Ereignisse. Die echte Rollenübertragung wurde in beiden
Zeitfenstern nicht beobachtet; das anschließende Browser-Zurück und die
Wiederherstellung wurden nicht ausgeführt. Keine synthetische
Rollenänderung, Neuanmeldung oder versuchte privilegierte Aktion.
SHA-256 der getrennten rohen r4-Belege: `.3`
`91a9a8a1eeadd88e183d505e016208342659c630557f425fa7fd6cbcc8d3d0b3`,
`.2` `3dcf32f3fc2e1a09bc99df40533bd8411ea8cbdc15792da852bb479b56c7a0ce`.
Das belegt eine veraltete Rollenanzeige der stock Oberfläche, keinen
umgangenen Produktschutz. Der synthetische Navigationsnachweis bleibt
separat; keine Produkt- oder Berechtigungsänderung aus dieser echten
Einschränkung.

## Fünf prüfbare Lieferstränge

| Strang | Reproduzierbarer Testfall | Darf nicht als bestanden gelten, wenn … |
|---|---|---|
| 1 · Brain und Zonen | Zone → Teilraum → Sensor/Gerät → originale Details → gleicher Fokus. Zone, Mini- und Gesamt-Brain nutzen dieselben zugeordneten Identitäten. Beobachteten Sensorimpuls, belegten ausgeführten Zweig, aktiven Nachlauf und manuellen Gerätewechsel getrennt prüfen. Stufenlos zoomen; unbekannte Werte sowie Verlaufslücken bleiben sichtbar. | Eine Farbe/alte Spur wird als Live-Verbindung gelesen, ein später Regelzweig verschwindet, ein Nachbargerät erscheint oder Ansichtswechsel löst eine Aktion aus. |
| 2 · Nachlauf | Im exakten Originaleditor aktuelle Obergrenze und nahe Werte ±1/2 vergleichen; denselben historischen Datensatz, Zähler und Lücken zeigen. Bewusste befristete Beobachtung mit Stop/Reset ohne Automatikwechsel; Anwendung nur über getrennte, begrenzte und nachprüfbare Freigabe. | Manuelles Timer-Ende, Neustart, frühere Rückkehr oder Recorder-Lücke fälschlich als reguläres Ende zählt; Vergleich am falschen Helper oder alter Regelversion hängt; lediglich synthetische Belege als eigene Empfehlung erscheinen. |
| 3 · Habitus und Einstellungen | In einer bestätigten Zone Beobachtung, belegte Ankünfte/Einschaltungen, Gegenbeispiele und unbekannte Abdeckung unterscheiden. Ungespeicherten Entwurf ansehen. Native Verbindung/Version/Sicherung/Diagnose verständlich finden und Änderungsgrenzen prüfen. | Recorder-Nähe allein Ursache wird; eine Vorschau schreibt; ein App-Speicherpunkt als vollständige HA-Sicherung erscheint oder das Laden einer Ansicht einen Provider aufruft. |
| 4 · Wegkarte | Richtungen einzeln zählen; bestätigte Strecke, beobachtete Folge und Live-Aktivität separat; Scope Zone/Teilraum, Null und unbekannte Abdeckung korrekt. Vorschlag führt in vorhandenen Editor, ohne zu speichern. | Reihenfolge mit Personentracking verwechselt, Gegenseite zusammengelegt, Datenlücke geglättet oder bestehende SoundCloud-Automation ersetzt wird. |
| 5 · Aktivität, Szenen und Geräte | Je Zone Zeitleiste mit exakten Belegen; letzte belegte Aktionen einzeln und 2–5 zur bestätigten Umkehr vorschauen. Szene aus eindeutigen Istwerten einschließlich Aus/Dimmung als Entwurf, Differenz und bewusst getrennte Speicherung/Start. Medienzustand, geteilte Sonos-Gruppe und zugeordnetes Kameradetail passiv öffnen. | Recorder-Zustand automatisch Undo wird; ein Ablehnen blind wiederholt wird; ein Szene-/Medienansichtsaufruf schaltet, eine Kamera ungefragt lädt/aufzeichnet oder eine Nachbarzone angezeigt wird. |

**Nachlauf-Abnahme:** Der qualifizierte Qualitätsindex 1–10 bleibt offen.
Helferwerte, beobachtete Rückkehrabstände und einzelne echte Core-Testläufe
sind getrennte Nachweise, kein Index. Alle Vergleichsvarianten benötigen
denselben nachweislich vollständigen und nicht nach Ergebnis ausgewählten
Datensatz; Freigabe und Nachweis auf der geladenen nativen Ziellaufzeit
werden separat festgehalten.

**Habitus-Abnahme:** Die begrenzte 15-Minuten-Lichtbeobachtung separat
prüfen: exakt zugeordnetes Licht, bestätigte Sitzung, unabhängiger
Recorder-Abgleich und kein Wiederanlauf nach Abbruch. Fehlende oder
widersprüchliche Belege erhöhen keine Lernsumme. Das ist keine Abnahme
einer mehrtägigen Musterbewertung oder Empfehlung; beides bleibt gesperrt.
Das neue Wochenraster-Dauermodell bleibt deaktiviert; reale 900-s-Fixtures
sind keine Produktfreigabe. Die actor-gebundene historische Brain-Markierung
ist in der veröffentlichten Alpha 141 nicht aktiv. Im nächsten, noch nicht
veröffentlichten Kandidaten ist die eng begrenzte Freigabe für bewusst gewählte
datierte historische Belege aktiv, nicht für Live-Pfade: stock Core 2026.12.2/.3,
aktueller menschlicher Eigentümer oder Nutzer ausschließlich in der
nativen Standard-Administratorgruppe, normales befristetes Refresh-Token, derselbe Socket, exakt lesbare Zone und
Regel, maximal 15 Sekunden Widerrufsbeobachtung. Fünf repräsentative echte
isolierte Core-Fälle des gemeinsamen Kandidaten bestanden; der eingebettete
App-Test nutzte simulierten Supervisor-Ingress. Browser-Zurück war tatsächlich
nachweisbar, nicht die Wiederherstellung eines noch montierten BFCache-Abbilds;
synthetische Lebenszyklusprüfungen bleiben eigene Belege. Unbeobachtbare private
Berechtigungsänderungen, echter Supervisor, Zielsystem, physisches Telefon
und die dortige Anmelde-/Build-Abnahme bleiben offen. Kein Release- oder
Zielnachweis allein aus dem Kandidaten.

**Szenen-Nachkontrolle:** In der veröffentlichten Alpha 141 ist
`SCENE_AFTERCHECK_READY` deaktiviert. Für den nächsten, unveröffentlichten
Kandidaten ist die eng begrenzte Freigabe auf stock Core 2026.12.2/.3 aktiv:
aktueller menschlicher Eigentümer oder Nutzer ausschließlich in der nativen
System-Administratorgruppe, normales befristetes Refresh-Token, derselbe
authentifizierte Socket und exakt zugeordnete Originalszene, Zone, geladene
Revision und Beobachtungs-ID. Der bestehende Vorschau-/Bestätigungsweg
bleibt maßgeblich; nach bestätigter Übergabe und mindestens zwei Sekunden
Wartezeit kann innerhalb des auf 60 Sekunden ab Bestätigungsklick begrenzten
UI-Zeitfensters genau eine bewusste Ergebnisabfrage nach bestätigtem
Abonnement der actor-gebundenen Widerrufsmeldung erfolgen. Der Beleg beschreibt
beobachtete HA-Zustandswechsel und den Zustand beim Lesen, keine physische
Wirkung oder dauerhaft bestätigte Live-Aussage. Bei Widerruf, Ablauf,
Scope-Verlust oder Navigation wird der Beleg zurückgezogen; kein Polling,
kein automatischer erneuter Start. Vier gestufte Browserfälle und vier
API-Fälle (zwei standardmäßig deaktiviert, zwei gestuft aktiviert) sowie
anschließend zwei Browser- und zwei API-Fälle mit
natürlich aktiver Kandidatenfreigabe bestanden in echten isolierten
Core-Fixtures auf beiden unterstützten Versionen. Die Browserfälle mit
natürlich aktiver Freigabe bestanden auch auf dem gemeinsamen
unveröffentlichten Produkt; die früheren beiden natürlichen API-Belege
bleiben separat. Echter Supervisor,
Zielinstallation/geladener nativer Build, physisches Telefon und
unbeobachtbare private Berechtigungsänderungen einschließlich ABA bleiben
offen.

**Brain-Registry-Abnahme:** Der frühere echte App-Fehler bleibt in der
Testhistorie erhalten. Seine Korrektur bestand auf isoliertem echtem
Core 2026.12.3 in der App (1280 px, reguläre Browser-PKCE-Anmeldung,
simulierter Supervisor-Ingress) sowie Core 2026.12.2 nativ (320 px),
zunächst separat und anschließend auf dem gemeinsamen unveröffentlichten
Produkt, jeweils im Gesamt- und Mini-Brain: 48 exakt zugeordnete Entitäten,
konfigurierte Beziehungen, keine zusätzlichen Scope-/Recorder-Abfragen
oder Dienstaktionen beim Blättern. Im Gesamt-Brain öffnete jeweils die
exakte Originalentität in Home Assistant mit Rückkehr zum ursprünglichen
Fokus, Dokument und derselben Sitzung; ein bewusster Workspace-Lesezugriff
in der App, nativ kein zusätzlicher. Reale Registry-Rücknahme entfernte
den alten Karteninhalt im weiterhin montierten Gesamt-Brain bzw. in der
bestehenden Mini-Brain-Aufklappansicht. Bewusstes erneutes Lesen schloss
die entzogene Entität aus; erst echte Wiederherstellung und erneutes Lesen
stellten den Umfang wieder her. In den abschließenden kombinierten
echten Gesamt- und Mini-Brain-Fällen wurde die Abfragezählung bereits vor
dem Registry-Ereignis begonnen; im gemessenen Zeitraum bis zum Widerruf
der Ansicht und veralteten Seitenwechsel gab es keinen automatischen
erneuten Scope- oder Recorder-Lesezugriff. Der frühere separate
Gesamt-Brain-Nachweis begann erst nach Beruhigung der neutralen Ansicht
und bleibt als eigener engerer Beleg erhalten. Synthetische
Gesamt-Brain-Fälle belegten zusätzlich die Verwerfung einer verzögerten
Originaldetail-Antwort. Die Korrektur ist im unveröffentlichten gemeinsamen
Stand mit deterministischen Paketkennungen integriert; die gemeinsame
lokale Regression und die repräsentativen kombinierten echten
Brain- und Szenen-Browserprüfungen bestanden. Das ist weder ein
Veröffentlichungsbeleg noch die vollständige Abnahme des Zielsystems.
Echter Supervisor, Zielsystem, geladener nativer Build und physisches
Telefon bleiben offen.

**Geräte-Namensindex und Kamerafokus:** Im unveröffentlichten Kandidaten
fokussiert der bestehende Namensindex einen exakt zugeordneten Kartenpunkt
über die vorhandene Kamera, ohne dessen semantisches Detail oder Original-
Dialog zu öffnen. Nicht erreichbare Punkte behalten den Namenslisten-
Zugang und einen ausdrücklichen Hinweis. Der frühere synthetische
Geometriefehler und der erste echte Testfehler wegen einer festen
Kartenpunktzahl bleiben in der Historie: Die Ergänzung der ersten 32
Geräteentitäten ist keine Gesamtobergrenze der Karte. Synthetische Fälle
nativ/App bei 320/1280 px sowie getrennte Original- und Tieffokus-
Regressionen auf diesen vier Oberflächen-/Breitenkombinationen bestanden.
Echte isolierte Fälle auf der geprüften Funktionsquelle bestanden auf
Core 2026.12.3 App (1280 px, normale Browser-PKCE-Anmeldung, simulierter
Supervisor-Ingress) und Core 2026.12.2 nativ (320 px, vom Desktop auf
Mobilbreite verkleinerter bereits geöffneter Browser). Jeweils 45 exakt
zugeordnete Entitäten: 35 Kartenpunkte (erste 32 plus drei unabhängig
zugeordnete Schalter) und 10 Namen außerhalb der Karte. Lokales Blättern
erhielt alle 45. Zwei repräsentative tatsächlich gedrehte/aus dem
Ausschnitt geratene Punkte wurden zentriert und fokussiert, im selben
gewählten Gerät, Panel, Dokument und mit identischem Nutzer und Socket.
Nicht alle 35 Kamerapfade wurden geprüft. Dabei keine zusätzliche
überwachte Workspace-/Topologie-/Recorder-Abfrage, Dienstaktion oder
Originaldialog. Echter Registry-Widerruf entzog den alten Umfang; eine
bewusste neue Auswahl schloss die verschobene Entität aus (44).
Wiederherstellung derselben Registry-Identität allein führte weder zur
Wiederbelebung der Ansicht noch zu einer automatischen Abfrage; eine
weitere bewusste Auswahl stellte den Umfang 45 wieder her. Isolierte
stock Host- und inerte Zustands-Fixtures, kein physisches Gerät, echter
Supervisor, Zielsystem oder physisches Telefon. Die breitere gemeinsame
Regression bleibt ein separater Nachweis.

**Kamerabedienung, Datenzeit und Nachkontrolle (25. Dezember):** Auf dem
unveröffentlichten kombinierten Stand `e830fd7` (Tree
`9b90ec7416aa946fb32b8cf5b9e05423aaebee66`) bestanden zehn gezielte
synthetische WebKit-Gruppen: Brain-Tief-/Klickfokus, Szenen-Nachkontrolle,
Brain-Verlauf öffnen/Status, Sensor-Berichtszeiten, Luftfeuchte, dichte
Belegung, Mini-Lebenszyklus und Originale außerhalb der Karte.
Sichtbare Kameratasten für Drehen/Zoomen schließen ein fixiertes
numerisches Detail nicht mehr vor ihrer eigentlichen Aktion; Minus/Reset
behalten das bisherige Verhalten. HA `last_updated` wird als „Letzte
Datenaktualisierung“ bezeichnet, nicht als neue Sensormessung. Unveränderte
Szenen-Zustandsmeldungen erneuern nicht ständig denselben Weck-Timer;
Fristen, Autorität und bewusstes Prüfen bleiben unverändert. Ein früherer
App1280-Tieffokus-Fehllauf bleibt erhalten, die genaue natürliche Ursache
ist unbekannt. Kontrolliert zurückgehaltene tatsächliche Kamera-
Animationsframes zeigten auf altem und korrigiertem Produkt nach 600 ms
noch die unvollständige Position; nach Freigabe wurde jeweils das exakte
Ziel mit einer Verlaufsabfrage erreicht. Der kombinierte Test wartet
auf nachgewiesenen Animationsabschluss und dieselben exakten Geometrie-
und Leseanforderungen; keine Produktänderung zur Reparatur dieses Tests.
Keine neuen echten Core-, Ziel-, Supervisor- oder Telefon-Nachweise.

**Blueprint- und Regelhinweise:** Der geladene Blueprint-Verweis ist
eine begrenzte Konfigurationsmomentaufnahme, keine Dateiinspektion und keine
Aussage über gleiches Verhalten. Mögliche konfigurierte Rückkopplungen
belegen keine Ausführung. In der App werden beide Hinweise im gemeinsamen
authentifizierten Registry-Ereignisabonnement bei Widerruf des bestätigten
Umfangs zurückgezogen; erneutes Lesen erfolgt nur bewusst im aktuellen
Editor. Der frühere echte App-Fehler bleibt historisch erhalten.
Korrigierte Einzel- und anschließend kombinierte echte Core-Fälle
2026.12.3 App (1280 px) und 2026.12.2 nativ (320 px) bestanden:
zwei exakt zugeordnete Regeln mit gleichem geladenem Verweis (Filter eins,
Zurücksetzen zwei) ohne weitere Abfrage. Eine echte Registry-Verschiebung
bei unveränderter Laufzeitidentität entfernte beide alten Hinweise ohne
automatisches erneutes Lesen; die bewusste neue Zonenauswahl zeigte den
Verweis für die verbleibende Regel (Anzahl eins). Ein echter lesender
Nutzer wurde abgewiesen; fremde/verborgene Regeln und rohe Blueprint-
Eingaben wurden nicht ausgegeben. Keine Blueprint-Datei-/API-Abfrage durch
die Oberfläche, kein Dienstaufruf oder Automationslauf. In separaten
synthetischen Browserfällen bestanden Rückkopplungs-Widerruf und
YAML-Schutz beim erneuten Lesen (Entwurf behalten, kein Verwerfen während
laufendem Speichern, nur ausdrücklich verworfener Entwurf führt zu
genau einem neuen bestehenden Abfragepaar). Keine Aussage über die
vollständige Frische aller gewöhnlichen Editorkarten oder eine nicht
gemeldete Rollenänderung bei veraltetem App-Benutzerstatus.

**Rückkopplungs-Abnahme:** Auf unveränderter Produktquelle bestanden
zusätzlich getrennte echte isolierte stock Core-Fälle 2026.12.3 App
(1280 px, normale Browser-PKCE-Anmeldung, simulierter Supervisor-Ingress)
und 2026.12.2 nativ (320 px). Sichtbar waren genau zwei konfigurierte
Ketten: gegengerichtete Befehle zweier Regeln und eine Selbstbeziehung
mit gleichlautendem Zustand. Unvereinbare Zustandswechsel, deaktivierte,
dynamische oder reine Attributpfade wurden nicht als Kanten gewertet;
lesender Nutzer sowie fremder/verborgener Umfang blieben verweigert.
Regelsprung und Filter verursachten keine zusätzlichen Scope-Abfragen.
Eine echte Registry-Verschiebung bei unveränderter Laufzeitidentität und
unverändertem Zielzustand zog die alten Rückkopplungshinweise bzw. die
Übersicht ohne automatisches erneutes Lesen zurück. Die bewusst neu
gewählte Zone zeigte nur die verbleibende zulässige Selbstbeziehung
(eine konfigurierte Kette). Bei allen zehn gezielten Testregeln waren
null gespeicherte Laufspuren vorhanden; kein Dienstaufruf für ihre
Ziele oder Regeln und kein unaufgelöster/pauschaler Licht-, Schalter-
oder Automationsdienstaufruf. Das Protokoll enthält zwei getrennte,
eindeutig adressierte stock Startbefehle für eine unbeteiligte
Testleuchte, ohne weitere Aufrufe während des geprüften Bedienpfads.
Das ist keine Aussage über global null Dienstaufrufe. Die vorherige
zu breite Startvoraussetzung scheiterte vor detaillierter Protokollierung;
die wiederholten späteren Audits belegen den begrenzten Nachweis, nicht
die exakte Ursache des früheren Fehlers. Frühere Backend- und synthetische
Prüfungen bleiben eigene Belege. Keine tatsächliche Schleife, erneute
Zustandsänderung, Ausführung oder physische Wirkung nachgewiesen.
Echter Supervisor, Zielsystem/geladener nativer Build und physisches
Telefon bleiben offen.

**Zeitplan-Fenster:** Die App verwendet den bereits empfangenen bestätigten
Zustand und die exakte serverseitige Zuordnungs-/Registry-Identität.
Das gemeinsame authentifizierte Registry-Abonnement muss vor der
gewöhnlichen Workspace-Abfrage bestätigt sein; kein zweiter Datenpfad.
Neben dem getrennten nativen Nachweis bestanden die echten isolierten
App-Einzel- und kombinierten Fälle auf Core 2026.12.2 (320 px) und
2026.12.3 (1280 px). In den kombinierten Fällen erlosch die Anzeige
1.998 ms beziehungsweise 1.988 ms vor der tatsächlichen stock
`next_event`-Grenze Ein→Ein und wurde an der Grenze nicht wiederbelebt.
Eine spätere Aus-Grenze ist nur konfiguriert projiziert, nicht als
Zustandswechsel beobachtet oder ausgeführt. Tatsächlich nicht verfügbarer/
wiederhergestellter Zustand, Registry-Entzug, Zonen-/Sitzungswechsel und
ein separater lesender Nutzer wurden konservativ behandelt. Je Fall fünf
bewusste Zonenabfragen über denselben Socket, keine zusätzliche
Zeitplanabfrage, kein automatisches erneutes Lesen oder Dienstaufruf.
Die App-Fixtures verwendeten echte normale HA-Browser-PKCE-Anmeldung mit
simuliertem Supervisor-Ingress. Die gezielten kombinierten lokalen
Regressionen bestanden; die breitere gemeinsame Wiederholungsprüfung
bleibt ein separater Nachweis. Echter Supervisor, Zielsystem,
geladener nativer Build und physisches Telefon bleiben offen.

**Regelbetrieb:** Neu im unveröffentlichten Kandidaten, nicht als
Funktion der veröffentlichten Alpha 141. Der begrenzte, rein lesende
Nebenbeleg der vorhandenen Topologieantwort enthält keine flüchtigen
Zähler in der strukturellen Regelliste oder historischen Revision.
Er weist den vom selben geladenen stock HA Script zum Lesezeitpunkt
gemeldeten Betriebsmodus, Instanzenzähler und, soweit unterstützt,
das konfigurierte Maximum aus. Auch eine ausgeschaltete Automation kann
noch gemeldete Instanzen haben. Die Warteschlange zählt Lauf- und
Warteinstanzen zusammen, ohne diese zu trennen oder daraus einen
ausgeführten Pfad, Erfolg oder physische Wirkung abzuleiten.
Vorhandene Regelkarten und die bewusst ausgewählte Regel im Gesamt-Brain
zeigen diese begrenzte Momentaufnahme. Die App gleicht die exakte
Mikrosekunden-Zeitmarke über denselben authentifizierten Socket bei
aktuellem Registry-Abonnement ab. Nativ wird auf dem bestätigten
stock Core 2026.12.2/.3 ausschließlich der Serverstand beim Strukturabruf
mit einem auf Millisekunden begrenzten Frontend-Zeitabgleich ausgewiesen.
Das ist kein exakter Generationsnachweis und keine lückenlose Aktualität;
ein unbeobachteter Austausch mit Rückkehr innerhalb derselben Millisekunde
ist nicht ausgeschlossen. Die monotone lokale Anzeigefrist beträgt ab
Erfassung höchstens 15 Sekunden; beobachtete Zustands-, Zuordnungs-,
Scope-, Nutzer-, Socket- oder Lebenszyklusänderungen führen zum Rückzug.
Keine automatische Abfrage oder Aktion, kein künstlicher Live-Impuls.
Bei verzögertem Browser-Ereignisloop ist dies keine harte Echtzeitgarantie
für den Zeitpunkt des Verschwindens im DOM.

Echte isolierte repräsentative Browserfälle auf der unabhängig geprüften
Funktionsquelle bestanden: Core 2026.12.2 nativ 320 px, Core 2026.12.3
nativ 1280 px und Core 2026.12.3 App 1280 px (normale stock
Browser-PKCE-Anmeldung, simulierter Supervisor-Ingress). Gemeldete
Instanzen: Einzelbetrieb 1, Neustart 1, Parallelbetrieb 2, Warteschlange 2
bei ausgeschalteter Automation. Vorhandene Regelkarte, ausgewählte
Brain-Regel, Ablauf der Anzeigefrist und echter Registry-Widerruf waren
nachweisbar, ohne automatische Scope-Abfrage oder Dienstaktion. Lesender
Nutzer sowie fremder/verborgener Umfang blieben verweigert; die
historische Struktur blieb unverändert. Der frühere sicher verweigerte
native Zeitabgleich und der fehlgeschlagene Ablauf-Fixturetest bleiben
in der Historie erhalten. Die vollständige gemeinsame Regression des
integrierten Kandidaten ist ein separater, hier noch nicht abgeschlossener
Nachweis. Echter Supervisor, Zielsystem/geladener nativer Build und
physisches Telefon bleiben offen.

**Sensor-Meldeuhr:** Momentaufnahme der HA-Zustandsmaschine beim
Abruf (letzter Zustandswechsel, letzte Aktualisierung und letzte Meldung),
keine Aussage über die Zeit einer physischen Messung, Sensorqualität oder
physische Aktualität. Die früheren echten nativen Fälle Core 2026.12.2
(320 px) und 2026.12.3 (1280 px) für Referenz- und Galerie-Sensoren
bleiben separate Nachweise. Der erste echte App-Paritätstest scheiterte
bei fehlender Frontend-Registry; der korrigierte Pfad nutzt das bestehende
gemeinsame authentifizierte Registry-Abonnement vor der gewöhnlichen
Workspace-Abfrage, die exakte serverseitige Zuordnung und den aktuellen
Zustand als Bestätigung, einschließlich einer eventuell vorhandenen
Anzeige-Registry. Echte isolierte App-Fälle Core 2026.12.2 (320 px)
und 2026.12.3 (1280 px) bestanden auf der unabhängig geprüften Korrektur
(mit normaler stock Browser-PKCE-Anmeldung und simuliertem
Supervisor-Ingress). Drei exakt zugeordnete Sensoren zeigten
dieselben Zeitpunkte wie der Serverbeleg. Bei echter Wiederholungsmeldung
mit gleichem Wert änderte sich nur die HA-Meldezeit; die sichtbare
Momentaufnahme blieb bis zum bewussten erneuten gewöhnlichen Lesen
unverändert. Beobachtete reine Attribut- und Wertänderungen zogen die
betroffenen Anzeigen zurück; Registry-Widerruf, Zonenwechsel und echte
Sitzungsrücknahme entfernten alte Belege ebenfalls. Wiederherstellung
allein erweckte sie nicht wieder. Vier bewusste primäre gewöhnliche
Workspace-Abfragen der geprüften Zone über denselben authentifizierten
Socket, keine zusätzliche Meldeuhr-Abfrage oder Dienstaktion. Das ist
keine globale Anzahl aller Workspace-Abfragen oder Hintergrundfunktionen.
Der erste App-Fehllauf bleibt in der Testhistorie. Echter Supervisor,
Zielsystem/geladener nativer Build und physisches Telefon bleiben offen.

**Messwertreihenfolge dieser Ansicht:** Nur temporäre Anordnung bereits
vorhandener Referenzkarten, kein gespeichertes Profil und keine
Geräte-Pins. Die früheren echten nativen Fälle bleiben getrennte
Nachweise. Der alte synthetische App-Fixturetest scheiterte auf dem
aktuellen Produkt, weil er eine Anzeige-Registry ohne den aktuellen
Authentifizierungsnachweis bereitstellte. Die reine Fixture-Korrektur
nutzt die echte App-Form ohne Registry und den vorhandenen aktuellen
Registry-Nachweis. Alle sechs synthetischen Fälle nativ/App bei
320/1280/1920 px bestanden. Echte isolierte App-Fälle Core 2026.12.3
(1280 px) und 2026.12.2 (320 px) bestanden auf der bestehenden
Funktionsquelle: stock Browser-PKCE-Anmeldung, simulierter
Supervisor-Ingress; der schmale Fall mit Desktop-Einstieg und
anschließendem Verkleinern der Ansicht. Exakte Entitäts-/Registry-IDs
für Luftfeuchte und Helligkeit sowie die serverseitigen Zeitbelege
stimmten mit dem HA-Fixture überein; der gerenderte Text der Meldeuhr
wurde hier nicht erneut unabhängig geprüft. Tastatur-Anheften,
Verschieben und Zurücksetzen behielten dieselben zwei Messwertkarten
und beide fertig geladenen Diagramm-/SVG-Knoten. Nach der bereits
vorhandenen Diagramm-Erstladung lösten diese Bedienvorgänge keine
zusätzliche ausgehende WebSocket-Abfrage und keine Änderung im
localStorage des App-Iframes aus; nur dieses Bedienzeitfenster, kein
globaler Abfrage- oder Speichernachweis. Tatsächlich unbekannter Zustand
und Registry-Widerruf stellten die Ausgangsreihenfolge wieder her und
entfernten die Bedienung; bloße Wiederherstellung führte nicht zur
Wiederbelebung. Zonenwechsel und Sitzungsrücknahme entfernten alte
Anordnungen ebenfalls. Vier bewusste primäre gewöhnliche Abfragen
derselben Zone über denselben authentifizierten Socket. Nach Einrichtung
des Fixture-Dienstbeobachters keine Dienstereignisse. Nach der
PKCE-Anmeldung und bei der Abschlussprüfung war jeweils nur eine
Browserseite geöffnet. Umgebungswarnungen beim Start, kein Nachweis einer insgesamt
fehlerfreien Core-Einrichtung oder separat geprüfter Kindprozess-Enden.
Der alte synthetische Fehllauf bleibt in der Historie. Kein geändertes
Produkt-Gate, gespeichertes Profil oder Geräteverhalten. Echter
Supervisor, Zielsystem/geladener nativer Build und physisches Telefon
bleiben offen.

**Abschaltabdeckung:** Bewusster lesender Vergleich ausgewählter
Originalgeräte der Zone mit einer statischen Szene mit Aus-Ziel, keine
Abschaltempfehlung oder Aussage über das ganze Haus. Der erste echte
App-Paritätstest auf stock Core 2026.12.3 bei 1280 px scheiterte bei
fehlender Frontend-Registry am zusätzlichen Abdeckungs-Bedienelement,
trotz gültiger gewöhnlicher Workspace-Antwort und gültigem
Szenenvergleich. Dieser Fehllauf bleibt in der Testhistorie; bis dahin
keine Abfrage der Abschaltabdeckung/Kandidaten und keine verbotene
Browseraktion.

Die unabhängig geprüfte Korrektur nutzt das vorhandene authentifizierte
Registry-Abonnement und die exakte serverseitige Zuordnung; die
Registry-Identität bleibt vom jeweiligen aktuellen Kandidatenzustand
getrennt. Echte isolierte stock App-Fälle Core 2026.12.2 (320 px) und
2026.12.3 (1280 px) bestanden für die normale Szene mit echter
PKCE-Anmeldung und simuliertem Supervisor-Ingress. Ein zugeordnetes
Gerät wurde nach der Kandidatenermittlung und vor dem Vergleich
tatsächlich unverfügbar; das Ergebnis blieb korrekt unbekannt.
Bewusst gewählte Geräte, enthaltene Szenenziele, Ausnahmen sowie
außerhalb der Szene liegende ein- und ausgeschaltete Geräte wurden
unterschieden; das fremde Gerät blieb ausgeschlossen. Beim ersten
Durchgang exakt zwei bewusste Abdeckungsabfragen nach dem separaten
gewöhnlichen Szenenvergleich, keine globale Zahl aller Workspace- oder
Hintergrundabfragen. Keine automatische Kandidatenermittlung oder
Abdeckungsabfrage. Echte Zustandsänderung, Registry-Widerruf (auch
während zurückgehaltener Ermittlungs- und Vergleichsantworten),
Zonenwechsel sowie Sitzungsrücknahme mit zurückgehaltener
Vergleichsantwort zogen alte Belege zurück; bloße Wiederherstellung
berechtigte nicht zur erneuten Anzeige alter Ergebnisse. Ohne die
optionale Fähigkeit blieb der gewöhnliche Vergleich nutzbar. Keine
Dienstereignisse nach Fixture-Einrichtung, kein eingerichteter Recorder,
keine verbotene Browseraktion. Die vorigen echten nativen Fälle
für normale Szene (.2, 320 px) und gemischte Szene (.3, 1280 px)
bleiben getrennte Nachweise.

Ergänzende echte isolierte stock App-Fälle Core 2026.12.2 (320 px) und
2026.12.3 (1280 px) bestanden auch für eine statische Szene mit einem Licht
und einem Schalter, beide mit Aus-Ziel. Beide enthaltenen Ziele wurden
bewusst ausgewählt, beide Ausnahme-Bedienelemente blieben deaktiviert.
Nach dem getrennten gewöhnlichen Vergleich genau zwei bewusste
Abdeckungsabfragen im gemischten Dry-only-Modus. Eine separate tatsächlich
geladene gemischte Szene mit Ein- und Aus-Ziel zeigte den exakten
gewöhnlichen Dry-only-Vergleich, aber keine Abdeckungsprüfung oder
Kandidatenermittlung (kein Teilvergleich nur der Aus-Ziele). Auswahl,
Ausnahmen, unbekannte Zustände, außerhalb liegende Geräte sowie die
Rücknahme zurückgehaltener Antworten wurden ebenfalls geprüft; das fremde
Gerät blieb ausgeschlossen. Keine Dienstereignisse nach Fixture-Einrichtung,
kein eingerichteter Recorder, keine automatische Abdeckungsabfrage oder
verbotene Browseraktion. Zwei
frühere ergänzende Fixture-Fehlläufe (Annahme der Registry-Entitäts-ID und
exakte Beschriftung der deaktivierten Ausnahme) bleiben in der
Testhistorie, getrennt vom ursprünglichen App-Produktfehler. Das sind
isolierte Nachweise, keine installierte Produkt- oder Release-Bestätigung.
Die schmalen App-Fälle begannen mit Desktop-Einstieg und anschließendem
Verkleinern; echte PKCE-Anmeldung, simulierter Supervisor-Ingress. Echter
Supervisor, Zielsystem/geladener nativer Build und physisches Telefon
bleiben offen.

Für **Styx/Hermes** getrennt protokollieren: lokale Zonenauskunft,
bestätigter Katalog-/Modelllisten-Test, bewusst gesendeter manueller Chat
und exakt zugelassener nativer AI Task. Keines davon belegt die übrigen
Funktionen. Keine Provider-Fallbacks oder pauschale Weitergabe von Hausdaten.
Spätere House-State-/Equalizer-Arbeit baut auf diesen Nachweisen auf und
ersetzt keinen der fünf Pfade.

Für die lokale Styx-Zonenauskunft bestanden echte isolierte stock App-Fälle
Core 2026.12.3 (1280 px) und 2026.12.2 (320 px). Der eindeutig zugeordnete
isolierte Test-Temperatursensor im Arbeitsbereich meldete 21,5 °C, bei
unbekannter Anwesenheit und gemeinsam benutzten generischen, nicht
zonenbildenden Metadaten zweier Zonenanker. Vor der bewusst gesendeten
Frage „Wie hoch ist die Temperatur im Arbeitsbereich?“ keine Dialogabfrage;
genau eine Frage über denselben authentifizierten App-Workspace-Socket.
Die tatsächliche Antwort enthielt `measurement` und `choices: []`, sichtbar
21,5 °C als aktueller eindeutig zugeordneter Messwert ohne Geräteauftrag.
Drei beobachtete Workspace-Startabfragen bleiben getrennt von dieser
Frage; keine pauschale Zahl aller übrigen Abfragen. Keine Weiterleitung
über die überwachten Browserpfade für Provider, Verlauf, Geräte oder
Dienste, keine HA-Dienstereignisse nach Fixture-Einrichtung. Fremde
Browser-Ursprünge wurden blockiert; die Anzahl versuchter externer
Anfragen wurde nicht geprüft. Der erste schmale .2-Fixture-Fehllauf vor
jeder Frage bleibt in der Testhistorie. Die korrigierten Fälle nutzten
echte PKCE-Anmeldung und simulierten Supervisor-Ingress. Der 320-px-Fall
startete in schmaler Browseransicht und nutzte den sichtbaren App-Menüschalter.
Das belegt genau
diese lokale Leseauskunft, nicht sämtliche Backend-Netzwerkausgänge,
Ein-/Ausgaben oder das Beenden aller Kindprozesse, keinen Hermes-Provider-
oder Modell-/Chat-/AI-Task-Betrieb und keinen echten Supervisor,
Zielsystem/geladenen Build oder physisches Telefon. Keine Änderung der
Hermes-Freigabe.

### Aktueller Vorprüfstand (noch kein Freeze)

Die lokale gemeinsame Vorprüfung des Stands `f074ce45` ist bestanden;
auch die Mini-Brain-Fokuskorrektur `09c17745` bestand die gemeinsame
Vorprüfung (32/32). Der vorherige gemeinsame lokale Prüfstand
`5035292183e1b96a965e97fb2d87154c3491c866` (Tree
`266fa3082beb1f32e39804d9fa60a21bb3436044`) ist lokal qualifiziert:
32 von 33 Fällen liefen im vorherigen gemeinsamen Lauf der Hauskorrektur
grün. Der abweichende Dense-Registry-Fixture-Fall bleibt in der Historie;
die Testkorrektur bindet den tatsächlich aktiven Full-Brain-Watch nach dem
Haus-Einstieg. Die gezielte Wiederholung bestand bei 320/1280 px. Der
natürlich aufgetretene ursprüngliche Fehler ist nicht abschließend erklärt;
die Korrektur betrifft nur den Test, die zuvor belegten Produktbytes wurden
beibehalten. Kein zusätzlicher kompletter gemeinsamer echter Core-Lauf.
Das ersetzt weder die sechs offiziellen Prüfungen des eingefrorenen Stands
noch die Zielabnahme. Der anschließende lokale Prüfstand
`4faacde3eab02c634509c084da42d011a6ae9a8d` (Tree
`15c2effbeda7288011ab5eeeb0371e54a1c4bd59`) ergänzt den gemeinsamen
Gültigkeitsentzug für Wetter und Anwesenheit. Acht synthetische
Browser-Varianten, sechs gemeinsame lokale Regressionsgruppen und die zwei
unten bezeichneten echten isolierten App-Desktop-Fälle bestanden. Der
folgende lokale Prüfstand `53fc640e39f63f36de0917441fe4ad69db86b9da`
(Tree `e65ea978db19e0c89c2c37cd0d43f4f76a457dfe`) ergänzt die qualifizierte
relative Luftfeuchte und bestand zehn gemeinsame lokale Regressionsgruppen.
Der folgende gemeinsame lokale Prüfstand
`7a94d452895c002c227fa0aae70394ec4bf99535` (Tree
`ffac1bfba70ce37e1789483eb94e7d7b0d28ba1c`) vereint Energiekorrektur und
Brain-Namenslisten: elf Browser-Regressionsgruppen und 41 reine Testfälle
bestanden. Die Zusammenführung überschnitt sich nur in den drei generierten
Identitätskopien (`zone.js`, App `zone-v27.js` und `workspace-model.js`).
Die jeweiligen echten isolierten Teilbelege bleiben getrennt; kein weiterer
gemeinsamer echter Core-Lauf. Keine neue offizielle Release-CI oder
Zielabnahme.

- Mini-Brain: „Zur Zonensteuerung“ führt bewusst zum vorhandenen sichtbaren
  Bedienbereich, bleibt ohne aktuelles Ziel ausgeblendet und ändert den
  Full-Brain-Wechsel nicht. Echte stock App Core 2026.12.3 bei 320 px:
  Tastaturfokus und Scroll zur realen Überschrift „Schnellaktionen“ im
  gleichen Dokument, Nutzer, Zone, Frame, beiden Sockets und URLs. Keine
  zusätzliche ausgehende Nicht-Ping-WebSocket-Anfrage, Schaltung oder
  weiteres Fenster. Synthetische Native/App-Prüfungen
  bei 320/1280 px belegten den ursprünglichen wirkungslosen Knopf, das
  verspätet verfügbare Bedienziel und den Schutz vor alten Bedienelementen.
- Systemgesundheit und Geräte-Kurzwege: echte App-Prüfungen des berichteten
  Sensorbestands und seiner Rücknahme bei Registry-Wechsel; ausdrücklich
  gewählte sitzungsgebundene Kurzwege zur vorhandenen Original-Lichtkarte,
  einschließlich neuer authentifizierter Browserdokumente ohne alten Pin.
  Kein Qualitätsurteil, keine automatische Schaltung oder dauerhafte
  Einstellung. Nicht sämtliche Gerätetypen sind damit einzeln abgenommen.
- Vorausschau und Intention: bei nicht exakt übereinstimmenden
  Native-Zeitstempeln nur ein deutlich datierter Server-Abrufstand unter
  bestehender 15-Sekunden-Grenze; exakte App-Anzeige bis zum tatsächlichen
  konfigurierten Zeitpunkt bleibt erhalten. Der bewusste Arbeit-/Regen-
  Vergleich nutzt dieselbe vorhandene Registry-Beobachtung und meldet erst
  nach gültigem Soll-Ist-Ergebnis Erfolg. Echte App-Arbeitsfälle auf beiden
  Core-Pins und ein weiterer Fall mit zurückgehaltener erfolgreicher sowie
  bereits sichtbarer Antwort belegten Rücknahme ohne alte Wiederholung.
  Keine Ausführungsprognose oder Szenenausführung.
- Wegkarte: normale manuelle Prüfung vorhandener Szenen/Regeln auf beiden
  echten isolierten App-Breiten; zusätzlich echte 905-Sekunden-Testfenster
  mit bewusst gewähltem Paar und Recorder-Abgleich in beiden Richtungen.
  Die produktive qualifizierte Vorschlagsfreigabe bleibt geschlossen;
  keine autonome Umsetzung. Das getrennte direkte Undo wurde ebenfalls
  nur mit ausdrücklicher Testfreigabe belegt und bleibt produktiv gesperrt.
- Hauszustand: Der echte .3-App-Fehllauf bleibt dokumentiert. Nach Entzug
  der Zonenmarkierung blieben 13 angezeigte Zonen bei 12 serverseitig
  zugelassenen, nach Wiederherstellung 12 bei 13. Bewusste neue Abfragen
  waren korrekt, die zugehörige Registry-Nachricht erreichte den gemessenen
  App-Socket nicht. Die Korrektur `73f27c0` bestand danach bei beiden
  echten stock App-Core-Pins (.2/.3, jeweils 1280 px): die gültig
  zugeordnete Anwesenheits-Sammelanzeige wurde bei tatsächlicher Registry-Änderung
  auf demselben Socket zurückgenommen; normale Zonenkarten blieben.
  Wiederherstellung allein ließ die alte Anzeige nicht zurückkehren.
  Erst eine bewusste neue Abfrage bestätigte den aktuellen Stand. Keine
  automatische zusätzliche Abfrage oder Schaltung, kein vollständiger
  Equalizer- oder dauerhafter Verfügbarkeitsnachweis.
- Wetter und Anwesenheit: Die nachfolgende Korrektur `4faacde3` bestand
  bei beiden echten stock App-Core-Pins (.2/.3, jeweils 1280 px). Die
  isolierte Wetterquelle wechselte von „Sonnig“ zu „Regen“ mit exaktem
  HA-Zustand und -Zeitpunkt. Tatsächlicher Entzug des Wetterreferenz-Labels
  nahm Wetteranzeige/Zeit und Anwesenheits-Sammelanzeige zurück, im selben
  authentifizierten Dokument und Socket. Normale Zonenkarten blieben;
  Label-Wiederherstellung allein ließ alte Beobachtungen nicht wieder
  erscheinen. Zwei bewusste neue Übersichtsabfragen, genau ein bestehender
  Satz von vier Registry-Beobachtungen je bestätigtem Gültigkeitsbereich,
  keine doppelte Subscription, keine zusätzliche Abfrage, kein Dienst
  oder Provider-Aufruf. Die gemessenen App-Asset-Belege für `workspace.js`
  und `zone-v27.js` entsprachen dem Quellstand. Acht synthetische Fälle bei 320/1280 px deckten zusätzlich
  verspätete Antworten, fehlende/entzogene Berechtigung und Wetter ohne
  Anwesenheitsanzeige ab. Kein Nachweis an physischem Telefon, im Haushalt,
  mit echter Supervisor-App oder einer autonomen Wetter-/Szenenaktion.
- Relative Luftfeuchte: Für die qualifizierte Zonenanzeige gilt 0–100 %;
  0/100 bleiben gültig, -1/101/999 und unbekannt werden neutral als nicht
  bestätigt behandelt. Original-Entität und wörtliche Recorder-Werte
  bleiben unverändert, keine Begrenzung auf 0/100. Echte stock App Core
  2026.12.3 bei 1280 px (`128505bc`) und Native Core 2026.12.2 bei 320 px
  (`0b48543d`) belegten echten registrierten HA-Zustand und Registry-Identität,
  neutrale qualifizierte Anzeige gegenüber Rohwerten/Verlauf sowie bewusstes
  erneutes Öffnen: ungültig ohne qualifizierte Zusammenfassung, gültig nach
  frischer Abfrage wieder verfügbar. Das Aufwärmen des nativen Verlaufs
  umfasste genau drei bereichsgebundene Workspace-Abfragen (ein Geräte-/
  Regelstand, zwei Verlaufsquellenprüfungen) plus einen Verlaufsabruf der
  exakten Entität. Danach keine weiteren bereichsgebundenen Abfragen bei
  Live-Wechseln, keine
  Dienstaufrufe und derselbe Nutzer, Socket und Dokument. Der besondere
  Fall gleicher Live-/Recorder-Zeitstempel ist weiterhin nur synthetisch
  geprüft. Kein Nachweis an physischem Telefon, im Haushalt oder mit
  echter Supervisor-App.
- Qualifizierte Helligkeit: Der unveröffentlichte Stand `5ad96bd` (Tree
  `52282b06e35a1a7eb816b2f05b36eb6d5bf47286`) korrigiert die Unterdrückung
  doppelter Anzeigen. Hat der aktuelle negative Lux-Wert dieselben Werte
  und Zeitstempel wie der rohe Diagramm-Endpunkt, bleibt „Nicht bestätigt“
  in der qualifizierten Anzeige sichtbar; gültige übereinstimmende
  Null-/Positivwerte dürfen weiterhin zusammengefasst werden. Wörtlicher
  Rohverlauf und Original-Sensorwert bleiben unverändert, auch bei erneutem
  Öffnen mit ungültiger Referenz. Vier synthetische Native-/App-Fälle bei
  320/1280 px und sechs gemeinsame gezielte WebKit-Gruppen bestanden.
  Der angrenzende Test für unbekannte Zahlenwerte bestand seine vier
  nativen Fälle, scheiterte aber in der App an der erwarteten gesamten
  Zonen-Sensorstatusanzeige. Dieselbe Abweichung wurde mit identischen
  Testbytes und Umgebung auf dem vorigen exakten Stand `a956f8b`
  reproduziert; kein bestandener Fall.
- Der unveröffentlichte Stand `e19537c` (Tree
  `1c5283429a63e4aee27ba42d559de561adb4cab0`) korrigiert ausschließlich
  diesen Fixturetest, keine Produktquelle oder Berechtigung. Der bewusst
  eingeschränkte App-Lesenutzer hat keinen autorisierten vollständigen
  Mitgliedschaftsnachweis; die geschützte gesamte Zonen-Sensorstatusanzeige
  muss auch nach Registry-Änderung, bewusstem erneuten Öffnen und veralteter
  Verlaufsantwort fehlen. Die bisherigen nativen Aggregat-/Entzugsprüfungen
  sowie die erlaubten individuellen Rohverläufe, Geometrie, Fokus und
  Abfragegrenzen bleiben erhalten. Die korrigierten synthetischen
  Native-/App-Matrizen (8 Fälle sowie 4 Fälle für Label-Scroll-Geometrie)
  endeten beide mit Exit 0. Keine neue Berechtigung und kein neuer echter
  Core-, Telefon-, Haushalts- oder Supervisor-Abnahmenachweis.
- Geräteenergie: Die Korrektur `771d6d2` behandelt eine ausdrücklich
  widersprüchliche Live-Geräteklasse trotz passender Einheit auf der
  betroffenen Leistungs-/Energieachse als unbekannt. Tatsächlich klassenlose
  und korrekt klassifizierte Null-/Positivwerte bleiben unterscheidbar;
  unabhängige vorzeichenbehaftete Leistung (W) und kumulierte Energie (kWh)
  bleiben erhalten. Echte isolierte Core-WS-Prüfungen .3/.2 bestanden jeweils
  24 bewusste Zonen-Workspace-Beobachtungen plus eine nach Wiederherstellung,
  mit exakten vorhandenen Lesespuren und ohne Dienstaufrufe. Originale
  Registry- und aktuelle State-Objektidentität, Rohwerte/Einheiten und der
  nicht betroffene zweite Messwert blieben je Abfrage unverändert; keine
  zusätzliche Rohklassenangabe ausgegeben. Kein Browser-, physischer Messgeräte- oder Haushaltsnachweis.
- Brain-Namenslisten: Gleichnamige Entitäten im bereits bestätigten
  Umfang zeigen nur bei Namenskollision die exakte ID und unterscheidbare
  zugängliche Originalaktion; eindeutige Namen und bestehende Wege bleiben.
  Echte isolierte stock App Core 2026.12.3 bei 1280 px (`c420271`, Produkt
  `e2546a5`) erfasste alle 48 vorbereiteten Entitäten (tatsächlicher bestätigter
  Umfang über 40, unter 100). Zwei registrierte Steckdosen mit gleichem
  Namen und Zustand öffneten jeweils ihren tatsächlichen stock HA-Originaldialog
  und kehrten zum exakten Tastaturfokus zurück, im selben Nutzer, Socket,
  Dokument und denselben URLs. Keine zusätzliche bereichsgebundene Abfrage
  beim Öffnen der Gruppenübersicht; je bewusster App-Originalöffnung genau eine
  bestehende bereichsgebundene Abfrage, kein Dienstaufruf. Beide gemessenen
  App-Assets entsprachen dem getesteten Quellstand. Seitenübergreifende
  Kollisionen und große Gerätelisten blieben bei 320/1280 px Native/App
  synthetisch geprüft; kein physisches Telefon, Haushalt oder echte
  Supervisor-App abgenommen.

**P0-Verbindungsfalle und gemeinsamer Korrekturstand:** Für die
veröffentlichte Alpha 141 ist eine Weiterleitungsfalle gemeldet. Der
frühere Knopf `Nativen PilotSuite-Einstieg öffnen` prüfte die Verfügbarkeit
und wechselte anschließend den übergeordneten HA-Host ins native Panel,
während die App nicht angemeldet war. Die reine Diagnose `Nativen Einstieg
prüfen (keine Anmeldung)` navigierte dagegen nie. Der unveröffentlichte
App-Kandidat trennt Diagnose und Anmeldung: keine angebotene Host-Migration
bei der Verfügbarkeitsprüfung, bestehender sicherer App-PKCE-Pfad nur nach
bewusstem Anmelden. Der frühere synthetische Fehllauf bleibt erhalten;
acht korrigierte synthetische Fälle über zwei Breiten, Protokolle und
Hostformen bestanden.

Der gemeinsame unveröffentlichte Stand
`847b1d1aa55d1ad6c3a7b437109cbc922504956d` (Tree
`7828f37c5ff2476e8287ced6adba7371a0a98f83`) vereint beide Korrekturen.
Vier serielle echte isolierte stock-Fälle auf diesem exakten Stand endeten
am 25. Dezember mit Exit 0. Die App-Fälle Core 2026.12.3 bei 1280 px
(Rohbeleg-SHA-256
`3e0a8fdab580283a16e344572f71c0e72b1ba206e4eea8d6b80beb3f062b50bb`)
und Core 2026.12.2 bei 320 px
(`0db3cc990f6f181874f29fe2173655b76f244fce8dcabb742ce9a73815692dc2`):
Zurückgehaltene bzw. verweigerte Diagnoseantworten bewirkten keinen
Host-Wechsel. Ein bewusstes stock PKCE mit seinem bestehenden einmaligen
Anmeldefenster, das nach Anmeldung geschlossen wurde, stellte die eigene
App-Sitzung mit Nutzer, authentifiziertem Socket und tatsächlicher
Workspace-Abfrage der ausgewählten Zone her. Dasselbe montierte
App-Dokument, App-Verbindung, übergeordneter Host samt Verbindung und URL.
Kein weiterer Login oder überwachter Dienst-/Aktionsaufruf, eine
verbleibende Browserseite. Die YAML-Fixture blieb `nativeEntry:false`.
Simulierter Supervisor-Transport und Verfügbarkeits-Endpunkt, sicherer
Loopback: kein Nachweis unsicherer HTTP-Anmeldung, anmelde- oder
popupfreier App, echten Supervisors, Zielreparatur, physischen Telefons
oder einer einzigen vollständigen Oberfläche.

Der frühere native Rückweg hatte keinen direkten Dashboard-Link und
verbarg das HA-Menü im breiten modalen Layout. Frühere synthetische und
echte Fehlläufe bleiben erhalten: Der erste isolierte Test bestätigte
keine sichtbare Lovelace-Komponente; ein späterer echter 320-px-Fall
zeigte beim ersten Wechsel über den bloßen Lovelace-Alias Home und Zurück,
der anschließende 1280-px-Fall blieb auf einer sichtbaren Lovelace-
Komponente ohne `hui-root`. Die Korrektur nutzt direkt den exakten
freigegebenen stock Home-Eintrag (`/home`), ausschließlich wenn beide
passenden Panel-Kataloge den bloßen Lovelace-Alias (Mode null) bestätigen.
Konfiguriertes Storage-/YAML-Lovelace bleibt `/lovelace`; diese Zweige
sind nur synthetisch geprüft. Das vorhandene HA-Menü ist auch im breiten
modalen/ausgeblendeten Layout zugänglich. Die gemeinsamen echten
nativen Fälle Core 2026.12.3 (Rohbeleg-SHA-256
`4e09c0afd5eae4aa4ff667f2fb079ba97ff624946c0979713eb751754ec921e7`)
und 2026.12.2 (`38417ba6514aa5b2056a7e6346dcf9b42595dbec51588bfba8ed7a4ee715ce01`)
bestanden getrennt: je drei bewusste wiederholte Wechsel (320 px, 1280 px,
1280 px mit `always_hidden`) zur tatsächlichen `/home/overview` mit
sichtbarem stock `ha-panel-home` und `hui-root`. Derselbe authentifizierte
Nutzer, Dokument und physische Socket; Browser-Zurück stellte jeweils die
exakt vorherige Zone wieder her. Die echte breite ausgeblendete HA-Leiste
ließ sich öffnen und schließen. Kein weiterer Login oder Browser-Tab,
kein überwachter Aktions-/Dienstaufruf. Synthetisch zusätzlich veraltete,
fehlende oder fremde Kataloge und Nutzer abgesichert; kein Nachweis am
physischen iPhone bzw. seiner externen Menü-Bridge, im tatsächlichen
Haushalt, für echte Supervisor-Kontinuität oder für ungespeicherte
Entwürfe beim Verlassen des Panels. Alle vier kombinierten abgeschlossenen
Läufe bestanden die unabhängige Rohbelegprüfung. Die Logs selbst drucken
keinen START-Commit-SHA; die Herkunft ist durch das geprüfte Manifest und
den tatsächlich rekonstruierten Quell-Tree belegt. Lokale Qualifikation,
keine Release- oder Installationsbestätigung.
Kein Ausblenden des zweiten Eintrags als Ersatz für Abnahme. Regulierter
Veröffentlichungspunkt bleibt 06:00 Uhr unter vollständiger Prüfung;
kein Zwischenrelease für diese lokale Korrektur gewählt.

Echter Supervisor, physisches Telefon, installierter und tatsächlich
geladener Zielstand sowie der durchgängige einzelne Einstieg bleiben
eigenständige offene Abnahmegrenzen. Die lesende Zielprüfung am 24.12.
zeigte weiterhin zwei sichtbare Einträge. Ein gemeinsamer Login und die
App/native Kopplung sind dort nicht nachgewiesen. Die gesonderte isolierte
Supervisor-Vorbereitung blieb in Lauf `51663095455` nach bestandener
Vorprüfung bei der unveränderlichen Image-Beschaffung/Attestierung stehen;
Lauf `51663705063` bestand Vorprüfung und Supervisor-Image-Pull, scheiterte
aber am Abgleich der Image-Identität. Der separat genehmigte dritte Lauf
`51664493220` bestätigte am 24.12. beide exakt gepinnten Images und den
Start des isolierten stock Supervisor 2026.12.4 sowie Core 2026.12.3.
Der anschließende isolierte Fixture-/Onboarding-Schritt endete fehlerhaft,
noch vor einem tatsächlichen nativen Anmelde- oder Build-Beleg. Der genaue
Teilfehler dieses Laufs ist nicht abschließend geklärt.

Der neunte isolierte Lauf `51670026995` (Job `159719837056`, finaler
Quellstand `6330e4d0fee1361bd60d702346e8aefeade06458`) erreichte am
24.12. um 22:29 Uhr (Europe/Berlin) einen nativen Teilnachweis: stock
Core HTTP Port 80 direkt und ohne Weiterleitung erreichbar; nach echtem
Owner-Onboarding/PKCE nutzten unabhängiger Nicht-Owner-Administrator und
lesender Nutzer frische echte WebSocket-Verbindungen. Der isolierte native
Anmelde-, Zonen- und Build-Beleg bestand. Der Lauf blieb dennoch rot am
späteren App-Start-Übergang, noch vor `actual_blank_app_process_dns`.
Die exakte Testquelle verwendete den veralteten Befehl `hassio/api`; der
geprüfte Core .3 unterstützt `supervisor/api`. Die separat überprüfte
Testkorrektur für einen weiteren Versuch ist noch kein erfolgreicher
App-Nachweis und keine Korrektur des Ziel-Logins.

Der zwölfte isolierte Lauf `51673353656` (Job `159730899951`, 24.12.)
bestand die Meilensteine native Anmeldung, Store und healthy, blieb aber
rot mit unbekanntem Ergebnis des einen ausdrücklichen App-Installationsversuchs.
Das Datenverzeichnis wurde beobachtet, das erwartete Image und der Container
nicht. Ein vorheriger Ausgangszustand des Verzeichnisses ist nicht belegt;
daraus folgt weder eine Erklärung des Installationsfehlers noch ein
Nachweis einer erfolgreichen oder sauberen Installation.

Der fünfzehnte isolierte Lauf `51677037678` (Job `159743016281`, 24.12.)
bestand die native Anmeldung und Store-Prüfung mit exakt erhobenem
Ausgangszustand. Der eine Installationsversuch erreichte den Build-Schritt
(`build_entered=true`) und meldete einen Build-Fehler (`build_error=true`);
kein resultierendes Image, Container oder App-Start beobachtet. Der genaue
innere Fehler war an diesem Prüfpunkt unbekannt.

Der sechzehnte isolierte Lauf `51678222435` (Job `159746956072`) grenzte
den Fehler auf `builder_image_pull` ein. Eine getrennte lesende
Registry-Prüfung `51679068029` (Job `159749747492`) auf tatsächlichem
Ubuntu 26.04, Docker Engine 29.4.2, meldete für den exakten stock
CLI-Tag HTTP 404 `MANIFEST_UNKNOWN`. Das war dieselbe Runner-Familie und
dasselbe Image, kein direkter historischer Registry-Mitschnitt des
sechzehnten Laufs. Eine weitere lesende Registry-Prüfung `51679332884`
(Job `159750633188`) auf tatsächlichem Ubuntu 24.04, Engine 28.0.4,
fand den passenden öffentlichen Manifest-Deskriptor für dessen stock
CLI-Tag; dieser Prüfaufruf lud weder ein Image noch Layer herunter.

Der siebzehnte vollständige isolierte Lauf `51679678784` (Job `159751781759`)
bestätigte die exakten klassischen gepinnten Images und native Anmeldung.
Der tatsächliche stock Builder erzeugte die Ereignisse create, start,
die und destroy mit einem von Null verschiedenen Exit (`build_exit_nonzero`).
Der bisherige fehlende Tag blockierte diesen Lauf damit nicht mehr. Die
genaue Ursache des Unterprozessfehlers in diesem Lauf bleibt unbekannt.

Der achtzehnte isolierte Lauf `51680560894` (Job `159754696380`) erreichte
danach einen weiteren tatsächlichen Meilenstein: native Anmeldung,
Vorprüfungen und ausdrückliche actor-gebundene Installation akzeptiert;
die stock App wurde in der Wegwerfumgebung tatsächlich gebaut, installiert
und gestartet. Bereitschaft, laufender Container mit bestätigter
Startidentität, Schutz und Mounts wurden belegt. Die nachgeschaltete
Isolationsprüfung blieb jedoch rot. Das ist ein tatsächlicher isolierter
App-Start, keine vollständig abgenommene isolierte Installation oder
Zielabnahme.

Der neunzehnte isolierte Lauf `51681394793` (Job `159757442902`) startete
wieder die exakte geschützte App. Der Isolationsbeleg derselben
Container-Startidentität meldete `network_mode_allowed=false`,
`profile_allowed=false` und `security_options_exact=false`. Acht andere
Prüfungen waren wahr, darunter die exakte alleinige `hassio`-Netzzuordnung
sowie Prüfungen von Namespaces, Capabilities und Devices. Das sind
begrenzte Boolean-Klassifizierungen, kein Nachweis eines konkreten
rohen Network-Mode-, AppArmor- oder Security-Options-Wertes; auch kein
Nachweis eines unconfined-Profils. Der gepinnte Supervisor-Quellstand
2026.12.4 verlangt für den Host-/AppArmor-Unterstützungspfad einen tatsächlich
verbundenen OS Agent und keinen Befund „AppArmor unsupported“. Beim
Standard-Runner fehlt der positive OS-Agent-Beleg. Die Moby-28-Normalisierung
von default zu bridge ist eine plausible quellenbasierte Erklärung der
Network-Mode-Klassifizierung, kein belegter tatsächlicher Literalwert.

Isolationsprüfung nicht lockern und den unveränderten Runner-Fall nicht
wiederholen. Weitere Qualifikation erfordert eine getrennte tatsächliche
HAOS-/Testumgebung mit diesen Voraussetzungen. Die ausdrücklich einmalig
autorisierte reine Machbarkeitsprüfung `51690013495` (Job `159785875292`,
25. Dezember; exakter Diagnoseteststand
`5fac8498f7dcdf06159f9e02c7ad0abe76abb423`, Tree `bd5041586fb6b6c2873aa1d75ac2f2da09a051f7`)
lief auf einem gehosteten Ubuntu-22.04-Runner und endete fail-closed mit
Exit 1 um 23:57:04.412 UTC am 24. Dezember (25. Dezember in Europe/Berlin).
Alle fünf Offline-Schutzprüfungen bestanden. x86_64, vorhandenes
KVM-Zeichengerät sowie mindestens 40 GiB Speicherplatz und 4 GiB RAM
waren belegt;
bestehender KVM-Lese-/Schreibzugriff, QEMU und OVMF waren nicht verfügbar.
Das öffentliche Registry-Manifest für Docker `29.8.2-cli` amd64 war
vorhanden; nur sein Config-Descriptor-Verweis wurde geprüft, kein Config-
oder Layer-Abruf. Keine VM bereitgestellt, keine Installation oder
Berechtigungsänderung; Host und Haushalt blieben unverändert. Damit ist
die einmalige Erlaubnis für diese Machbarkeitsprüfung verbraucht. Dieser
Runner eignet sich nicht für die erforderliche HAOS-Qualifikation.
Kein erneuter Versuch im unveränderten Runner und keine Lockerung der
Schutzprüfungen. Eine geeignete separate Testumgebung erfordert eine
neue ausdrückliche Freigabe. Weder die vorigen isolierten App-Starts noch
diese Machbarkeitsprüfung belegen ein vollständig abgenommenes
Supervisor-A→B-Update, die Zielsitzung/Kopplung, ein physisches Telefon
oder den einzelnen Einstieg. Keine
Produkt-, Main-, Release- oder Zieländerung durch diese Diagnoseläufe;
keine Einträge zur bloßen Darstellung einer vermeintlich bestandenen
Einzeloberfläche ausblenden.

## Freigabebelege und aktueller Blocker

1. **Quelle/Paket:** Prüfe Versionen, Release-Notizen, generiertes Wiki,
   Asset-Parität und exakt denselben Quell-/Paketstand. Anwendungs- und native
   Version separat; veröffentlichen, Store-Angebot und Installation getrennt.
2. **Tests:** Kennzeichne „synthetisch“, „isolierter echter Core“,
   „isolierter echter Supervisor + Core“ und „am Ziel geprüft“ korrekt.
   Wiederhole nach jeder Korrektur den betroffenen Weg. Für CI zusätzlich
   exakte Fallzahlen, Fehler und die geprüfte Revision festhalten.
3. **App-only Update:** Positiver Nachweis am
   [stabilen nativen Host](STABLE_NATIVE_HOST_DESIGN.md) erfordert echte
   Supervisor-Aktualisierung A→B, unveränderte offene Core-Sitzung, bestätigte
   neue App-Daten, gleiche HA-Originaldialoge und fail-closed bei fremder,
   alter oder entfernter Discovery/Autorisierung. Core-/TLS-Fixtures und
   Supervisor-Speicherprüfungen allein ersetzen diesen Test nicht.
4. **Zielabnahme:** Nur bei Freigabe und geprüfter Sicherung/Recovery den
   normalen Updateweg verwenden. Einstieg und alle fünf Wege zuerst
   lesend prüfen. Echte Geräteaktionen sind separate, begrenzte Prüfungen,
   kein Nebeneffekt und keine Voraussetzung für eine reine Lesefreigabe.
   [Release-Runbook](RELEASE_RUNBOOK.md) bleibt maßgeblich.

Die bisherigen Spezialfälle zu Lux/Originalhelfern, Beschattung,
sicherem Kamera-Widerruf und manuellem Modus bleiben in den
[Implementierungsverträgen](IMPLEMENTATION_STATUS.md) sowie im jeweiligen
[Änderungsverlauf](../CHANGELOG.md); diese Querschnittsabnahme ersetzt
sie nicht.
