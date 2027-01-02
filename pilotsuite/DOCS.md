# PilotSuite für Home Assistant

> Dokumentation für PilotSuite 0.1.0-alpha.206.

- Release: `0.1.0-alpha.206`

## Alpha 206: Belegte Wirkungsketten und lokale Klima-Regelprüfung

Dieser Abschnitt beschreibt die App-Fassung Alpha 206 auf Grundlage
von Alpha 205, nicht den Nachweis einer konkreten Installation,
einer separaten nativen Veröffentlichung oder realen Hausabnahme.

Im Gesundheitsblick kannst du „Belegte HA-Wirkungsketten“ öffnen.
Haus, Zone und Brain nutzen dieselben bereits bestätigten positiven
Wirkungsbelege der Brain-Ansicht. Sichtbar werden der beobachtete
binäre Eingang (Aus→Ein) mit Zeitpunkt, der zugehörige HA-Regelstart,
der beobachtete zugeordnete Einzelziel-Aufruf sowie der bestätigte
Zielwechsel mit letzter Bestätigung. Die Zwischenstufen tragen keine
eigenen übermittelten Zeitpunkte. Geteilte Belege zählen nicht
doppelt; die Zonenansicht zeigt nur ihren belegten Ausschnitt.
Bekannte Gruppen-/virtuelle Lichtziele sind wie im bestehenden
nativen Belegweg ausgeschlossen, bei unbekannter Alt-Zielart bleibt
die tatsächliche Einzelgeräte-Eigenschaft offen. Weitere Zweige,
physischer Tastendruck und Bedienabsicht sind nicht bestätigt.
Keine oder nicht mehr gültige Kette bedeutet nicht, dass eine
Funktion ausgefallen ist; aus AUS oder fehlender Meldung wird kein
Fehler abgeleitet. Die früheren passiven Meldungshinweise sind davon
getrennt. Kein neuer Lese-/Probe-/Schreibweg.

Beim bereits belegten nativen Temperatur-/Feuchte-Referenzentwurf
wählst du eine geeignete alternative lokale Einzelmessstelle und
kannst „Regelbezüge im eingelesenen Bestand prüfen“ öffnen.
Der Vergleich benennt sichtbar eingelesene lokale Regeln,
wörtliche Fundstellen und direkte Entity-ID-Bezüge an Zustands-
oder numerischen Auslösern/Bedingungen. Andere Verweise, Teilpfade
und unbekannte Stellen sind getrennt. Es handelt sich um
Konfiguration, nicht um gemessene Ausführung. Öffne bei Bedarf
den zugehörigen Regelpfad; bei der Rückkehr gilt nur dieselbe
Auswahl im selben Abruf. Bereichsreferenzen allein ändern keine
direkt benannte Entity-ID. Skript-/Szenenaufrufe, Vorlagen,
indirekte Bereichsauswahl, weitere Zonen und Integrationen können
anders wirken und werden nicht vollständig aufgelöst. Die
angezeigte Zahl geprüfter Regeln und Kürzungen sind keine Garantie
eines vollständigen Verbraucherkatalogs. Kein Treffer im Ausschnitt
bedeutet nicht „keine Verbraucher“. Kein neuer HA-/Recorder-Abruf,
keine Speicherfreigabe; native Referenz, Gruppen und Regeln bleiben
unverändert. Wechsel oder „Entwurf zurücksetzen“ verwirft den
Vergleich.

Die Messstellenwahl, die gemeinsame Detailkarte und der Detailtext
des gewählten Brain-Punkts kennzeichnen bei einer nativen
Temperatur-/Feuchte-Sammelreferenz die belegte Zugehörigkeit.
Nur ein vollständig belegter lokaler nativer Quellenbestand mit
passendem Abruf und übereinstimmenden verfügbaren Referenzangaben
erlaubt die Aussage „Teil“ oder „Nicht Teil“. Offene, fehlende oder
widersprüchliche Quellenbezüge bleiben offen; eine Einzelreferenz
wird nicht als Gruppe eingeordnet. Die native Sammelreferenz bleibt
als solche sichtbar. Die Angabe gilt für den Stand beim Einlesen:
keine neue unabhängige Messstelle, Berechnung, Graphkante, Freigabe
oder Änderung der Referenz, ihrer Gruppe oder ihrer Werte. Keine
zusätzliche HA- oder Historienabfrage.

**Konkurrenzprüfung für alle Lichtregel-Einstiege.** Das native
Ziel und die belegte Gruppen-Zielmenge werden auch ohne vom Browser
mitgelieferte Einzellichtliste gleich geprüft. Aktive gleich- oder
gegenläufige native Lichtbefehle mit möglicher gleicher wörtlicher
Zustandsflanke und überlappender Zielmenge sperren neue oder
geänderte Steuerungen; prüfe den vorhandenen Regelpfad zur
Wiederverwendung. Wörtliche State-Trigger und bedingte Zweige
(einschließlich Wiederholungssequenzen) und belegte Gruppenroster
werden begrenzt verglichen. Relevante opake Ziele, Pfade oder
erschöpfte Grenzen bleiben offen und sperren die Übernahme.
Definitiv andere Flanken/Ziele und ausgeschaltete Fremdregeln
werden nicht pauschal blockiert. Ein receipt-gebundener eigener
logischer Zielplatz bleibt nach reinem Zielwechsel auch unter alter
UID belegt; niemals automatisch eine zweite UID erzeugen.
Ein früherer Besitzbeleg, der nach unbestätigter Bearbeitung nicht
mehr zur aktuellen nativen Definition dieser logischen Kombination
passt, reicht nicht zur Neuanlage oder Übernahme, auch wenn dieser
Pfad inzwischen deaktiviert ist. Eine fremd geänderte Beschreibung
oder Bedingung allein widerlegt einen weiterhin möglichen
überlappenden Lichtpfad nicht. Aus einer bloßen fremden UID-Form
wird kein Eigentum abgeleitet. Preview,
Bestätigung und Readback vor/nach Label binden denselben Zielroster
und prüfen bekannte Konkurrenz erneut. Eine nicht bestätigte
native Speicherung kann schon aktiv sein: Originalregel prüfen,
nicht erneut anlegen. Keine laufenden Aktionen werden abgebrochen,
keine alten Regeln automatisch deaktiviert oder zurückgerollt. Bei
Ausführungsunsicherheit bleibt Ersatz ein Vergleich, keine Freigabe.
Aktive Läufe sind für einen zukünftigen Übernahme-/Ersatzweg ein
gesondertes Pflichtkriterium. Kein neuer Gerätebefehl, kein
vollständiger Kausalitätsbeleg oder atomarer nativer Schreibvertrag.

**Ein aktueller Gruppenpfad darf seinen beobachteten Roster
nicht über eine Änderung hinweg als denselben Wirkungsbeleg
fortführen.** Geänderte oder widersprüchliche native Mitglieder-/
Registry-Identitäten bzw. gemeldete Gruppenart entwerten alte
Layout-/Wirkungsbindungen; gleiche Zahl allein genügt nicht.
Bloße Reihenfolge ist kein Mitgliederwechsel.
Meldet ein zuvor direkt belegtes Gruppenmitglied jetzt selbst
Gruppenmerkmale, entwertet das ebenfalls die frühere Bindung, auch
wenn die Elternliste gleich bleibt. Alte Meldungszeitpunkte werden
nicht als neuere Änderung übernommen. Bei unvollständigem
oder uneinheitlichem beobachtetem Bestand bleibt die neue
Gruppen-Wirkungsbindung offen; erst ein kohärenter zugelassener
Abruf kann eine erneute Bindung eröffnen. Ein alter Ereignisstand
oder ein inzwischen gerissener Abruf wird nicht erneut als aktuell
ausgegeben. Keine Rekonstruktion einer nicht gemeldeten
Gruppenoption, keine neuen öffentlichen Roster-Rohdaten, kein
zusätzlicher Abruf oder Schreibweg.

**Begrenzter Teilbereichsschutz.** Bei nachweislich mehreren
physischen Nutzräumen desselben Zonenkontexts oder klarer
Querzuordnung von direktem Ziel und Luxmessstelle wird keine neue
zonenweite Lichtregel und keine neue Ziel- oder Luxbindung
freigegeben. Eine unveränderte bereits vorhandene Verknüpfung
bleibt im bisherigen Bestandsweg; manuelle Einzelbedienung und
Anzeige vorhandener Regeln werden nicht verändert. Die
Auto-Vorschau lässt bekannten Mehrraum- oder Querbezug aus; eine
noch nicht gemeldete Registry-Entität kann einen zweiten belegten
Raum nachweisen, weshalb der Server erneut prüft. Explizit nativ
als Diagnose/Konfiguration markierte unbeteiligte Umweltmessungen
zählen nicht als physischer Nutzraum; ausgewählte fremde
Luxquellen und beteiligte Präsenz-/Lichtpfade bleiben in der
Ortsprüfung. Nur das bekannte Enum als sichtbarer nativer Hinweis,
keine neue automatische Quellwahl oder Freigabe. Ein fehlender
Treffer ist gerade **kein** Nachweis zulässiger örtlicher
Zuordnung; unklare alte Orts-, Rollen- und Quellenbezüge bleiben
offen. Diese negative Wache allein begründet keine
Teilbereichszugehörigkeit, Raum-Freigabe, zusätzliche Zonenregel
oder Schreibberechtigung.

**Lesender Raum-Pilot.** Ein Eigentümer kann bewusst genau eine
zugelassene Zone als lesenden Pilot öffnen. Dazu wird das vorhandene
Habituszonen-Dashboard über den bestehenden nativen Leseweg einmal
abgerufen; bekannte Registry-/Zonen-/Entitätsbindungen und aktuelle
Auswahl werden vor und nach dem Abruf geprüft. Die bereits vorhandene Owner-Inventur bindet verwendete native
Identitäten/Rollen flüchtig an denselben Reader; Messwerte/Zeitpunkte
werden nicht als Identität verwendet. Keine neuen Registry-Abfragen
durch die Snapshot-Projektion. Nur minimierte
Raumreferenzen und Reihenfolge der erklärten Raumkarten, keine
Rohkonfiguration, keine fremden Dashboardabrufe, keine Ausführung
von Vorlagen. Eine eindeutige native Bereichszuordnung bleibt ohne
zweite Raumrollenbestätigung erhalten, unklare Zuordnung und
unvollständige Verbraucherlogik bleiben ausdrücklich offen.
Gesamt-Anwesenheit ist ausschließlich die native Sammelmeldung. Belegt
unterschiedliche native Zonen- und Raummeldungen werden nur
als Hinweis mit offener Ursache kenntlich, nicht als zweiter
berechneter Präsenzsensor oder als „alle Räume frei“.
Keine Zonen-Nachlauf-, Timer-, Sensorwahl- oder Versatzkonfiguration
im Pilot. Teilräume haben jeweils ihren lokalen lesenden Ausschnitt;
lokale Meldungen, belegte Bestandsregeln und fehlende Abdeckung
bleiben getrennt. Nur weiterhin passend gebundene native
Bereichs-Messreferenzen liefern den Raumwert; bei Identitäts- oder
Zugehörigkeitsdrift wird er nicht in ein Gesamtmaß umgerechnet.
Eine fehlende Gruppenquellenbindung bleibt als offene Abdeckung
kenntlich, nicht als neue unabhängige Messstelle.
Ein Zonen-Ø ist nur bei vollständiger, belegter Raumabdeckung
sichtbar. Er nutzt letzte gemeldete HA-Raumwerte mit möglicherweise
unterschiedlichen Messzeitpunkten; kein zeitgleicher Verlauf oder
Frischenachweis. Bei Teilwerten werden ausschließlich belegte Räume
und ihre Herkunft genannt, kein scheinbarer Gesamt-Ø. Keine neue
Abfrage. „Letzte HA-Werte · Messzeiten können abweichen“ kennzeichnet
diesen Stand.
Signalisiert der bestehende Ereignisabgleich eine nicht vollständig
übertragene Änderung oder einen neuen Stream-Gap, bleibt die alte
Raumstruktur lesend erreichbar, aber die bisherige Messwertabdeckung
ist nicht mehr verifiziert. Kein früherer Gesamt-Ø oder 2/2-Wert.
Individuelle zuletzt gemeldete Werte sind ausdrücklich nicht neu
verifiziert; es wird kein konkreter Ausfall oder neue Messung
geraten. Erst die ohnehin vorhandene frische Snapshot-/bewusste
Dashboardbindung kann wieder korrekte Abdeckung bestätigen.
Keine zusätzliche Abfrage oder neue Poll-Strecke. Brain und Raumansicht verwenden denselben aktuellen
Scope, keine künstliche Entität oder neue Wirkungsbeziehung.

Der Start des Piloten setzt vor der nativen Dashboardlesung eine
flüchtige Verweigerung für den selben Eigentümer und nativen
Zonenanker. Auch bestehende Auswahlfenster dürfen damit keine
bisherigen Zonenregelschreibwege, Helferanlagen oder gebundene
Helfer-/Klima-Referenzänderungen bestätigen. Zugehörige alte
Bestätigungstickets verfallen; ein erfolgloser Abruf, Struktur- oder
Autorisierungswechsel aktiviert sie nicht wieder. Nur ausdrücklich
bestätigtes Beenden mit aktuellem Owner-Reader löst die Verweigerung.
Eine neue Konfiguration setzt danach eine neue Auswahl/Vorschau
und die unveränderten bisherigen Schutzprüfungen voraus. Bei
einem nicht mehr zugelassenen, zuvor lokal genau bekannten
Pilotanker ist bewusstes Beenden aus der Hausübersicht möglich;
nur mit aktuellem Owner-Reader, keine Offenlegung entzogener
Kennungen. Andere Zonen und Nutzer sowie manuelle native Originalsteuerung bleiben
unberührt. Kein Timerstart, keine neue/zusätzliche Raum- oder
Zonenregel, keine Übernahme oder Deaktivierung vorhandener Regeln,
keine Behauptung über komplette tatsächliche Verbraucherlisten.
Die hier beschriebenen Quellfunktionen werden mit fiktiven
Room-/Dashboard-/Registry-Daten geprüft, nicht am produktiven Haus.

## Alpha 205: passive Gesundheit, Matter-Originalnavigation und Klima-Alternativentwurf

Dieser Abschnitt beschreibt die App-Fassung Alpha 205 auf Grundlage
von Alpha 204, nicht den Nachweis einer konkreten Installation oder
einer separaten nativen Veröffentlichung.

Die System-/Zonengesundheit stellt die schon zugelassenen
HA-Zustandsmeldungen aus einem verifizierten Owner-Abruf dar.
Gemeldet bedeutet nicht zuverlässig oder gesund, nicht verfügbar
bedeutet nicht automatisch Geräteausfall. Fehlende, wiederhergestellte,
vermutete oder widersprüchliche Meldungen bleiben offen; das letzte
gemeldete Update ist kein Geräteheartbeat. Nicht zugelassene Quellen
und physische Netztopologie sind nicht abgedeckt. Ein belegter nativer
Referenz- oder konfigurierter Regelpfadbezug macht eine Meldung
prüfenswert, beweist keine Ausführung, Ursache oder ausgefallene
Funktion. Inventurhinweise ohne solchen belegten Bezug sind optional
zu prüfen. Hausübersicht, Zone und Brain nutzen denselben
Meldungshinweis und die vorhandenen exakten Rückwege. Geteilte
Quellen zählen hausweit nur einmal; der Bezug in den einzelnen
Zonen kann verschieden sein. Vollzählung gilt nur für die zugelassene
Inventur; ein begrenztes repräsentatives Detailfenster priorisiert
jede betroffene Zone. Der Exaktbezug und die lokale Detailkürzung
bleiben sichtbar. Wenn neuere Meldungen oder eine Struktur-/
Streamlücke den Abruf entwerten, wird kein alter Hinweis als neuer
aktueller Vorfall ausgegeben. Kein neuer Poller, keine Netzmessung,
keine Gruppen-/Geräte-/Regeländerung; die bisherigen Brain-Linien
bezeichnen weiterhin nur deren eigenen Belegstand.

Die passive Matter-Inventur verwendet denselben zugelassenen Owner-
Abruf und keine zusätzliche Netzmessung. Nur der exakt geprüfte
Core-Welcome-Wert 2026.12.3 mit belegtem Registry-Gerät und gültigem
Stream erlaubt bewusstes Öffnen der nativen HA-Matter-Karte in einem
neuen Tab (Rückkehr durch Tabwechsel/Schließen). Der Scope und die
geprüfte Version sind an den Abruf gebunden; beobachtete Core-
Abweichung oder Berechtigungsverlust entwerten alte Angebote.
PilotSuite startet weder Topologie-Abfragen, Scans noch Refresh;
beim Öffnen kann HA selbst Daten abrufen. Eine veraltete oder leere
native Karte oder fehlende Verbindungslinie (z. B. Ethernet-Matter)
ist kein Gerätefehlerbeleg. Topologie und Matter-Server-Unterstützung
bleiben ungeprüft. Keine neue Rolle, kein Gerätedienst oder Schreibweg.

Bei bereits exakt belegter nativer Temperatur-/Feuchte-Referenz
kann ein lesender Alternativentwurf in der Klimazone zeigen, welche
zugelassene lokale Einzelmessstelle derselben Klasse und Einheit
als hypothetische andere Anzeigebasis dienen könnte. Die tatsächliche
Referenz und ihr Quellenverlauf bleiben unverändert. Auswahl und
Zurücksetzen betreffen nur diesen Entwurf. Die aktuelle Messung und
Zeitangaben bleiben getrennt, kein Nachweis einer tatsächlichen
Änderung von Kachel, Historie, Heizlogik oder Luftaussage. Nicht
vollständig belegte Verbraucher einer Referenz werden nicht
übernommen. Kein Gruppenmitglieds-/Referenzwechsel, kein
Speicherauftrag und kein zusätzlicher Recorder-Abruf.
Die Originalmessstelle kann auf dem bereits zugelassenen
native-HA-Kartenweg bewusst geöffnet werden.

Im direkten App-Bestand bleibt die bewusste Sidebar-Navigation
„PilotSuite & Verbindung“
während der bereits laufenden passiven Zonen-Auswahl erhalten: erst
der erfolgreiche Abschluss derselben Lesegrundlage lässt genau den
noch aktuellen Einstellungsaufruf einmal wirksam werden. Ein Fehler,
Kontextwechsel oder eine weitere Bedienabsicht entwerten die
vorgemerkte Navigation. Die vorhandene Schutzgrenze für ungespeicherte
Entwürfe oder laufende Schreibvorgänge bleibt bestehen. Kein neues
Polling, kein zusätzlicher HA-Read und keine neue Schreibbefugnis.

## Alpha 204: Lichtzielwechsel, native Musikvorauswahl und Haushalt

Die folgende Ergänzung beschreibt die App-Fassung Alpha 204 auf Grundlage
von Alpha 203. Bedienung hängt von der tatsächlich geladenen Version und
den belegten nativen Quellen ab; die Beschreibung allein belegt keine
konkrete Installation oder separate native Veröffentlichung. Der neue
Weg **Nur Ziel ersetzen** gilt ausschließlich für exakt qualifizierte
eigene V1-Lichtregeln, siehe **Ein bestimmtes Licht prüfen**. Keine
neuen Gruppenoptions-, Klima-Referenzwechsel-, Heizprofil-, Farbregel-
oder Musik-Schreibwege.

Im vorhandenen Musikmodul werden die exakte native Startregel, ihr
erneut geprüfter Controller und der vorhandene Katalog/Saver verglichen.
Eine eindeutig wörtlich belegte Controller-Raumkennung und genau
passender nativer Saver-Trigger-Key nach begrenztem lokalem Abgleich
ohne bekannte widersprüchliche Zuordnung kennzeichnen einen **Raum-Helfer-Kandidaten**, keine
ausgeführte oder dauerhaft nachgewiesene Controller-Verknüpfung.
Der native Original-Select bleibt gezielt über die bestehende
Originalkarte im angemeldeten HA-Benutzerkontext erreichbar.
Anschließend können Auswahl, Erboption und getrennt gemeldeter
Speicherwert bewusst erneut gelesen werden. Die App speichert
keinen eigenen Favoriten und startet keine Wiedergabe. Die
tatsächliche dynamische Vorlagen-/Controller-Nutzung bleibt offen.
Der Speicherreview benennt den fehlenden Bindungsbeleg: die
tatsächlich geladene native Skript- oder Vorlagenlogik, die genau
den gespeicherten Schlüssel für diese Regel liest. Ein passender
Raumschlüssel, übereinstimmende Werte beim Abruf oder ein
gemeldeter Startplan ersetzen den Leseweg nicht. Das ist keine
zusätzliche Ausführungsprüfung und kein neuer Schreibpfad.

**Sonos-Haushaltsbindung:** Gleicher Config-Entry, gleicher Titel,
gleiche Favoriten-ID und auch ein einziger sichtbarer Katalog
beweisen keine Zugehörigkeit eines Players zum Katalog-Haushalt.
Die lokal vorhandenen und gegebenenfalls in mehreren Zonen
verwendeten Player sowie ihre Zustände werden getrennt von
der nur lesenden Katalogvorschau betrachtet. Eine nicht belegte
Katalog-/Player-Beziehung bleibt offen; sie wird nicht durch
Gruppen-, Rollen- oder Namensannahmen bestätigt.

## Alpha 203: Meldepausen, Nachlauf und native Regelpfade

Die folgende Ergänzung beschreibt die App-Fassung Alpha 203 auf Grundlage
von Alpha 202. Bedienung hängt von der tatsächlich geladenen Version und
den belegten nativen Quellen ab; die Beschreibung allein belegt keine
konkrete Installation oder separate native Veröffentlichung.

**Anwesenheit / Licht → Meldepausen & Nachlauf · Varianten vergleichen:** Ein
nachgewiesener direkter Einzelmelder und passende native Anwesenheits-
/Licht-Nachlaufregeln führen aus beiden Modulen zur identischen Zeitkette.
Wähle sie ausdrücklich. Erst der Vergleich liest ein gemeinsames
15-Minuten-Recorderfenster der genau zugeordneten Entitäten. Die gemeldeten
geschlossenen Bewegungspausen werden mit den aktuell belegten Helferwerten
verglichen. Die tatsächliche Anwesenheit oder Regelwirkung ist damit nicht
bewiesen. Rohmelder aus Gruppen oder abgeleiteten Entitäten und historische
Gruppenmarker sind keine unabhängigen Rohmeldungen.

Die feste Präsenz-Haltezeit belegt zuerst einen Teil derselben Pause; der
zusätzliche Lichtnachlauf beginnt erst danach. Die Summe zählt dieselbe
Zeit dadurch nicht doppelt. Frühere Ausschaltungen, unklare Daten,
Ausgang bereits aus und unvollständige Randfenster werden gesondert
genannt statt als sichere Modellbelege verrechnet.

Wenn ein gültiger Hauszeitentwurf vorliegt, wähle den Tagesphasenvergleich
zusätzlich. Die heute verifizierten Grenzen samt gewählter Zeitverschiebung
werden hypothetisch auf die Abgangszeit derselben Fenster angewandt.
Das ist kein nachgewiesener historischer Tageszeitplan. Lücken,
Überlappungen oder mehrdeutige Zeitumstellung werden nicht automatisch
zugeordnet. Vergleiche dieselbe Teilmenge mit den heutigen festen und den
hypothetischen Phasenwerten. Die reale HA-Frist wird hierbei nicht
geändert oder beim nächsten Phasenwechsel verkürzt.

**Gültigkeit:** Die Ansicht setzt einen aktuellen exakt passenden
eindeutigen lokalen Regelbestand voraus. Neu auftretende oder aktivierte
Konkurrenz, unlesbare lokale Regeldefinitionen, entwertete Helfer oder
Quellen verhindern einen alten Modellvergleich. Undurchsichtige oder
fremde Verbraucher sind dadurch nicht als vollständig geprüft belegt.
Auch ein Neustart oder Neuladen einer HA-Regel kann die laufende native Frist unterbrechen, ohne dass der Recorder einen Wechsel meldet. Adaptive Regeln, Sonderabschlüsse und tatsächliche
Energieeinsparung werden nicht aus diesem Modell abgeleitet. Alle
Varianten bleiben lesend.

### Native Timerbefehle und adaptive Beispielwerte

Über den ausdrücklich gewählten belegten direkten Regel-Laufausschnitt
kann zusätzlich die Timer-Befehlsinformation gelesen werden. Sie setzt
die zu genau dieser Regelrevision passend belegte native Timeridentität
voraus. Der alte Laufausschnitt ohne diese Zusatzabfrage bleibt unverändert.
Eine aufgezeichnete Startdauer und ein vorzeichenbehafteter
Änderungsparameter sind zwei Befehlswerte. Fehlende oder nicht eindeutig
aufgelöste Werte bleiben sichtbar offen. Diese Werte werden nicht zu einer
Laufzeit addiert. Das aktuell von HA gemeldete Timerende oder eine Pause
ist unabhängig davon und beweist nicht, dass derselbe Lauf noch wirkt.
Auch eine belegte Konfigurationsrolle für Basis oder Maximum ist keine
tatsächlich ausgewertete adaptive Makroformel.

Optional **Adaptive Beispielrechnung** im Meldepausenvergleich: Verwende
dieselben geschlossenen Freifenster des belegten Rohmelders und ausschließlich
die gemeldeten Aus→Ein-Wechsel einer kontinuierlich beobachteten gemeinsamen
fünfminütigen Vorgeschichte. Fehlt diese, zählt das nicht als null Wechsel,
sondern bleibt offen. Wähle frei eine Gruppengröße, den Bonus je
vollständiger Gruppe und ein Beispielmaximum. Die feste Basis oder
aktuell gewählte hypothetische Entwurfsphase bildet die Ausgangszahl;
der Bonus ist nur eine frei gewählte Beispielrechnung, **nicht das
bestehende HA-Makro**. Der Vergleich benutzt dieselbe belegte Teilmenge
für feste, gegebenenfalls phasenbezogene und adaptive Modellwerte und
verrechnet den zusätzlichen Lichtnachlauf ohne doppelte Zeit. Ändere
Beispielparameter ohne weitere Historienabfrage und ohne Regel- oder
Timeränderung.

Recorder-Ereignisse können fehlen. Tatsächlich abgelaufene native
adaptive Fristen, Pausen, Abbruch, Restore und kumulierte Dauer sind
durch Befehlsparameter und Beispielrechnung nicht belegt; daraus folgt
keine automatische Optimierung oder Änderung des HA-Bestands.

### Nativer Festtimer-Teilpfad und Rückkehrvorschau

Wenn das Anwesenheitsmodul eine eindeutig belegte lokale native Regel
mit zwei passenden Zustandsauslösern, einem gerätegebundenen Binäreingang
und demselben nativen Timer erkennt, kann es exakt diesen
konfigurierten Ein→Timer-abbrechen-/Aus→Timer-starten-Pfad öffnen.
Dabei wird nur ein positives eindeutiges natives Dauerfeld bei
aktuell ruhendem Timer als gemeldeter Grundzeitwert dargestellt.
Die Regel-, Binäreingang- und Timerkarten bleiben gezielt erreichbar.
Der ausdrückliche erneute Abgleich prüft Regelrevision, Identitäten
und lokalen gegebenenfalls konkurrierenden Regelbestand. Ein nicht
erneut belegter Teilpfad verlangt einen frischen Zonenstand.
Eine aktive oder pausierte Timeranzeige ist kein Nachweis der festen
Grunddauer. Der Teilpfad steht unabhängig vom historischen
Startargument, dem aktuellen Ablaufende und dem Anwesenheitsmodell.
Er zeigt keine vollständige Zonenankerkette, keine alleinige
Steuerung durch die erkannte Regel und keine tatsächliche Laufdauer.
Es wird nichts konfiguriert, gestartet, geändert oder gespeichert.

Die Modellzahlen des Meldepausenvergleichs sind eine hypothetische
**Rückkehrvorschau** für geschlossen beobachtete Pausen. Ein
rechts offenes Fenster ohne aufgezeichnete Rückkehr und eine
unterbrochene Beobachtung bleiben unbekannt. Auch eine erst nach
der betrachteten Modellfrist aufgezeichnete Rückkehr ist eine
beobachtete spätere Rückkehr, kein Beleg, dass niemand zurückkam.
Fehlende native Neustart-/Reload-Ereignisse oder tatsächliche
Fristunterbrechungen bleiben nicht beobachtbar. Eine allgemeine
Ausbleibens-, Optimierungs- oder Wirkungsquote folgt daraus nicht.

### Bedingte gemeinsame Endregel

Der vorhandene native Regelpfad kann eine partielle gemeinsame Endregel
verständlich erklären, wenn der konkrete lokale Timer-Ereignisauslöser,
weitere native Auslöser und der lokale Boolean-Ausschaltbefehl eindeutig
in demselben revisionsgebundenen Regelpfad belegt sind. Zeitmuster und
HA-Lebenszyklus können weitere konfigurierte **Alternativen** sein;
es werden keine Sequenz tatsächlich eingetretener Auslöser, kein
HA-Start ohne entsprechenden Beleg und keine Rangfolge behauptet.
Unvollständig typisierte Ereignisse erhalten keinen Timer-Ende-Beleg.

Bedingungen, Zweigwahl, Templateauswertung, Skriptwirkung, Wartephase und
Wiederholungsablauf werden nur für jeweils tatsächlich projizierte
Kategorien als nicht ausgewertet gekennzeichnet. Ein
konfigurierter Boolean-Ausschaltbefehl ist keine protokollierte
Ausführung und kein Beweis einer beobachteten Zustandsänderung oder
des Endes der Anwesenheit. Die eigentliche native Zustandsanzeige
bleibt separat; das Ziel bleibt der belegte lokale Boolean-Helfer,
nicht eine neu zugewiesene Anwesenheitsrolle. Dieselben Regel-/Entitätskarten führen zu
den bestehenden Originalinformationen. Es entsteht keine zweite
Regel oder Graphengine, kein zusätzlicher Trace-/Historienabruf,
keine neue Zonenregel und keine Schreibberechtigung.

## Alpha 202: Zonenmodule gezielt verknüpfen

Die folgende Ergänzung beschreibt Alpha 202 auf Grundlage von Alpha 201.
Bedienung und Freigabe hängen von der tatsächlich geladenen Version und
den aktuellen HA-Rechten ab.

### Haus: Bestand gezielt prüfen

**Hauseinstellungen → Makro-Verträge**: Wähle zuerst **Bestandsdeklarationen
prüfen**. Nur in aktuellen zugelassenen HA-Regeln beobachtete, wörtliche
Importkandidaten und eine mögliche Dauer-Variable erscheinen; nicht allein nach
Namen zugeordnet. Mit **Ausgewählte Makro-Rollen vergleichen** entsteht eine
flüchtige Kopie der Regelstruktur. Der Vergleich benutzt die vorhandenen
strengen öffentlichen Deklarationsmatcher und zeigt nur zusätzliche
strukturelle Treffer. Eine erfolgreiche Strukturprüfung ist kein Nachweis
des geladenen Makrokörpers, seiner Semantik oder Wirkung. Die App speichert
diese Auswahl nicht, liest keine Datei anhand eines Aliasnamens, führt kein
Makro aus und erweitert keine Helferberechtigung. Bei unklarer Zuordnung,
geänderter Regelstruktur oder fehlender Owner-Autorisierung neu prüfen oder
das Original ansehen; eigene native Makros nicht für die Anzeige umbenennen.
[Technischer Vertrag](../docs/MACRO_ROLE_REVIEW.md).

Ein offener Präsenzhinweis in **Alle Zonen** führt zur richtigen Zonenansicht
**Präsenzmeldung & Quellen**. Dort stehen der native Anker, seine bekannten
Einzelquellen und die belegten lokalen Regelbezüge nebeneinander. Eine
AUS-Meldung des Ankers bei widersprüchlichen und nicht vollständig
gemeldeten Eingängen ist keine bestätigte Entwarnung. **Zurück zum Präsenzhinweis
im Haus** erhält den Rückweg. Dieser Schritt ändert weder Anker, Timer,
Melder noch Automationen und ergänzt keine Brain-Wirkungslinie.

Unter **Auswirkungen am bestehenden Anker prüfen** erscheinen im
Bestands- und Auswahlvergleich bei belegten gemeinsamen Meldern weitere
native Zonenzuordnungen aus dem zugelassenen aktuellen Inventar.
**Mehreren Zonen zugeordnet** heißt nicht, dass der Sensor andere
Anwesenheitsregeln tatsächlich auslöst oder dort gerade verwendet wird.
Eine lokal sichtbare Quelle ist auch nicht zwingend exklusiv. Wenn
weitere Bezüge nicht eindeutig auflösbar sind, bleiben sie als
Prüfhinweis offen. Die ursprüngliche Regel und Gruppenzusammensetzung
werden nicht geändert; kein zusätzlicher Brain-Wirkungsbeleg.

### Licht und seine Zeit-/Messbedingungen

Öffne in der Zone unter Licht **Einrichtung · Bestand prüfen → Lichtziele EIN
und AUS getrennt prüfen**. Präsenzbeginn und -ende haben unabhängige
Einzellicht-Auswahlen. Eine vorhandene native Gruppe erscheint nur, wenn die
belegte Mitgliedsmenge genau passt. Geteilte, virtuelle, unklare oder nicht
aktuell gemeldete Einzelziele sind kein neuer automatisch qualifizierter
Pfad. Aus der Auswahl kannst du einen dafür geeigneten eigenen Regelentwurf
prüfen; beim Bestätigen werden Zielmenge, native Identitäten und bekannte
Regelverknüpfungen erneut kontrolliert. Gleichzeitige konfigurierte
Gegenbefehle auf dieselben Ziele und denselben Anwesenheitswechsel werden
soweit wörtlich belegbar erkannt, bei Mehrfachtriggern und direkten
verschachtelten Sequenzen, choose/default, if/then/else und parallelen
Aktionsfolgen ebenfalls. Die Zielauswahl nennt qualifizierte mögliche
Gegenbefehle und ihre Regeln direkt am betroffenen Ziel. Ein bedingter
Gegenbefehl beweist noch keine tatsächliche Ausführung; die Bedingungen
werden nicht geraten. Bei ausgeschöpftem Tiefen- oder Aktionsbudget bleibt
die Prüfung ausdrücklich unvollständig. Nicht lesbare fremde Templates,
Blueprints, Szenen und Sonderregeln bleiben offen. Keine Gruppe wird
automatisch angelegt, ersetzt oder erweitert. Der Entwurf darf bestehende
Helfer-, Musik- oder Zeitbezüge nicht unbemerkt entfernen.

Unter **Zeitbezug** einer geeigneten eigenen einfachen Licht-Einschaltregel
kann ein bereits verifiziertes Paar Zeithelfer einer unveränderten Hausphase
bewusst referenziert werden. **Versatz dieser Lichtregel (Minuten)** verschiebt
beide Ortszeitgrenzen gleichmäßig, −720 bis +720 ganze Minuten; nur diese
Regel wird ergänzt. Ein Modulversatz aus dem Hausentwurf kann hierfür
ausdrücklich übernommen werden. HA bleibt Zeitquelle, die originalen
Helferwerte ändern sich nicht. Mitternacht und die örtliche Uhrzeit bleiben
sichtbar. Bei einem bereits verschobenen Paar erst bewusst 0 Minuten
speichern, bevor die festen Zeiten ausdrücklich übernommen und damit
die direkte Bindung beendet werden.

Für ein eindeutig identifiziertes geeignetes Einzellicht kann dieses eigene
Rezept mit der bereits nachgewiesenen festen Kelvin-Vorgabe oder der
Kelvin-Tageskurve kombiniert werden. Nur bei passenden nativen Kelvin-
Grenzen, freiem manuellem Farbschutz und exakt belegter eigener Regel.
Das feste absolute Zeitfenster der Farbregel bleibt neben dem dynamisch
gebundenen/verschobenen Zeithelferpaar als eigene UND-Bedingung erhalten,
zusätzlich zum nativen Farbschutz. Der Farbwert gehört in dieselbe
Licht-Einschaltaktion, nicht in eine zweite Automation. Vorschau und
Rücklesen bewahren die anderen belegten Regelbestandteile; Änderungen an
Farbgrenzen, Identität, Licht-/Helferzustand oder Schutzsperre können eine
frühere Vorschau ungültig machen. Ein unklarer Rücklesestand ist kein
Erfolg und darf nicht erneut geschrieben werden. Rückkehr zu 0 Minuten
verschiebt nur dieses Paar zurück; das absolute Zeitfenster und die
Farbkurve bleiben erhalten. Anders als bei der einfachen Regel wird die
Übernahme reiner fester Zeiten in diesem kombinierten Farbpfad nicht
angeboten. Keine Übernahme von Kelvin
für Gruppen allein aus einer behaupteten Fähigkeit, keine gleichzeitige
Musikkombination, keine allgemeine Zeitplan-Migration oder automatische
Änderung fester Sonnen- und Schutzregeln. Die native Template-Ausführung
ist separat auf der Ziel-Core-Version zu prüfen.

Im Lichtkontext zeigt PilotSuite den aktuellen Vergleich mit der belegten
Schaltschwelle in der richtigen Richtung. **Gleich** ist kein neuer
Schwelldurchgang. Native Schätzung, gemessene Innenhelligkeit, Raumreferenz,
Zieldeckung, Soll-/Istprozente und der Dimmwert einer AUS-Leuchte haben
unterschiedliche Bedeutung. Fehlende Tageslichtschätzung, manuelle
Sperren, Nebenleuchten und andere Bedingungen können eine Pause erklären.
Die Ansicht begründet keine neue Messung oder behauptete
Reglerausführung. Bei unklarer aktueller Wirkung bitte Originalbedingung
und Laufbeleg separat prüfen.

### Klima: vorhandene Bereichsreferenz gezielt ergänzen

Im Klimamodul zeigt **Freie HA-Referenz erstmalig zuordnen** nur eine
bislang leere native Temperatur- oder Feuchterolle im ausdrücklich
zugeordneten HA-Ankerbereich. Wähle eine passende einzelne vorhandene
Messstelle oder eine vollständig belegte native Sammelentität. Als Herkunft einer Messstelle zählt ein direktes natives
Zonenlabel oder ein eindeutig belegtes Label ihres tatsächlichen,
registrierten physischen Geräts, wenn kein direktes Zonenlabel vorliegt
und die Gerätezuordnungen einschließlich ihrer Entitäten exklusiv in
dieselbe Zone fallen. Der Anker selbst braucht weiterhin seine bestätigte
Zuordnung. Gleichnamige, nur am gleichen Ort registrierte oder gemeinsam
genutzte/mehrdeutige Geräte sind kein Ersatzbeleg. Keine Labels werden
aus der Anzeige ergänzt oder geändert. Für eine
zulässige Gruppe werden Originalwert und aktuelle belegte Einzelquellen
(separat, jeweils höchstens drei Stunden alt) angezeigt. Unklare
Gruppenabdeckung sperrt die Prüfung; keine neue Mittelwertformel oder
Quellengruppenänderung.

**Erstzuordnung in HA prüfen** zeigt exakt die gewählte freie Rolle und
Quelle sowie den Hinweis auf nicht vollständig auflösbare Verbraucher.
**Genau diese freie HA-Referenz zuordnen** ist eine einzelne bewusst
bestätigte Änderung des nativen Bereichsregisters. Erst eine eindeutige
Quittung und ein frisches Rücklesen derselben Rolle, Entity-Identität und
Area bestätigen die Zuordnung. Kein Austausch vorhandener Referenzen,
keine Änderung von Thermostaten, Gruppenzusammensetzung oder
Automationen; die geänderte Referenz kann von anderen nativen Verbrauchern
genutzt werden. Die Prüfschritte sind keine garantierte atomare
Vergleichsoperation. Bei unklarer Rückmeldung neu einlesen und das
HA-Original prüfen, niemals automatisch erneut zuordnen.

**Luftvergleich · Feuchte innen und außen** bleibt die native Meldung.
Zusätzlich wird die tatsächlich gemeldete Zeitspanne der vier
Modelleingänge (ältester bis jüngster), getrennt vom Alter beim Abruf
und der nativen Aussage, gezeigt. Unterschiedliche Zeitpunkte lassen
sich nicht als gleichzeitige Messung ausgeben. Keine neue Schwelle,
Schimmelentwarnung oder Lüftungssteuerung aus einer fehlenden oder
veralteten Quelle.

Im Abschnitt **Zonentemperatur/Zonenluftfeuchte · Messstellenentwurf** ist
für eine bereits konfigurierte native HA-Zonenreferenz ein eigener
**Quellenverlauf** verfügbar, sofern die heutige registrierte group- oder
min_max-Entität 2 bis 8 eindeutig belegte Einzelmessstellen desselben
Typs und derselben nativen Einheit im Ankerbereich umfasst. Der freie
Messstellenentwurf darüber ist unabhängig und bestimmt diese Graphik nicht.
Der Abruf läuft erst auf ausdrückliche Auswahl; die Referenz und die
aktuelle Quellenidentität müssen auch nach dem Abruf noch passen.

Der Vergleich zeigt die letzten zwei Stunden in Fünf-Minuten-Fenstern.
Je Quelle gilt deren letzte tatsächliche Meldung im Fenster; Mittelwert
(gleich gewichtet) und Min–Max-Band nur bei allen Quellen, höchstens zwei
Minuten Messzeitabstand und ohne gemeldete Lücke im Fenster. Einzelpunkte
und fehlende Meldungen bleiben sichtbar; kein Fortschreiben veralteter
Werte, keine aufgefüllten Lücken und keine Umrechnung gemischter Einheiten.
Die separate originale HA-Recorder-Aufzeichnung der Sammelentität ist
nicht dieser berechnete Quellenvergleich. Es ist kein Zeitmittel, keine
Behauptung der damaligen Gruppenmitgliedschaft und keine neue Heiz- oder
Lüftungsentscheidung. Die min_max-Variante ist hier rein lesend; sie
erweitert nicht die bestehende Referenz-Erstzuordnung.

### Klima: tägliches Sollwertprofil prüfen

Im Klimamodul unter der Zeitvorschau **Solltemperatur · Einzelthermostat
und Tagesprofil** ausdrücklich ein aktuell im Heizmodus gemeldetes
qualifiziertes Einzelgerät auswählen. Die Entwurfsprüfung ist an den
Owner, den aktuellen Zonenbezug und genau dieses native Gerät gebunden.
Sie vergleicht den gemeldeten eigenen Geräte-Sollwert sowie die nativen
Grenzen, Einheit und Schrittgröße. Soweit nur die HA-Bedienkonvention
für das Raster verfügbar ist, ist das keine Hardwarepräzisionszusage.
Eine Raum-Temperaturreferenz wird nicht zum Istwert des gewählten
Thermostats umgedeutet. **Thermostat und bisherigen Verlauf öffnen**
zeigt den nativen Geräteverlauf unabhängig vom Profil.

Trage für die Hausphasen, die du im Modul tatsächlich verwenden möchtest,
hypothetische Sollwerte ein. Die Phasen können wie im Haus übernommen
oder für dieses Modul verschoben werden. Ohne gewählte Hausphase bleibt
nur der Bestands-/Grenzenvergleich. Leere Felder bedeuten kein Sollwert;
bei sich überlappenden Phasen wird keine Priorität geraten, nicht
abgedeckte Phasen bleiben offen. Optional kannst du ein hypothetisches
Handbeispiel mit absolutem Anfang und Ende sowie einen absoluten
Schutzzeitraum angeben. Der Schutzraum untersagt in der Vorschau die
Profilaktion, auch wenn eine verschobene Phase sonst passen würde. Das
Handbeispiel ist kein Nachweis echter manueller Bedienung, kein
automatischer Rücklauf und kein neuer Regler.

Die Vorschau beschreibt einen nominalen Tag in HA-Ortszeit, keinen
realen Temperaturverlauf. Sie zeigt Teilintervalle mit Profilwert,
Handbeispiel, Schutz oder offenem Entwurfswert getrennt; beim gewählten
Beispieldatum sind mehrdeutige/nicht vorhandene Grenzen an der
Zeitumstellung zu beachten. Die getrennte Gerätekarte zeigt tatsächliche
HA-Meldungen. Eine neu gemeldete Geräteidentität oder ein geänderter
Sollwert macht eine alte Vorschau überholt.

**Bestandsabgleich · nur zuletzt geprüfte native Regeln** kann wörtliche
Sollwertaktionen und enge einfache Zeitbefehle der ausgewählten
Originalregel mit deklarierter Regelbedingung erkennen. Der native
Regelparameter ist nicht automatisch ein nachgewiesener Sollwert in der
aktuellen Thermostateinheit. Weitere wörtliche oder nicht eindeutig
adressierte Aktionen werden als mögliche Konflikte erklärt. Die
Prüfung ist nicht vollständig und liest diese Originale in der Vorschau
nicht erneut: Skripte, Geräteprogramme, indirekte Ziele, Wochenpläne
und unbekannte Bedingungen bleiben offen. **Originalregel prüfen** öffnet
den belegten nativen Kontext; keine zweite Regel, kein Löschvorschlag.
Es gibt keinen dauerhaften Speicher-, Zeithelfer- oder Thermostat-
Schreibweg in diesem Profil; keine tatsächliche Heizplanung, keine
behauptete manuelle Übernahme oder zukünftige Sollwertausführung.

## Alpha 201: ein Modulplan pro Zone

Diese Anleitung beschreibt Alpha 201. Prüfe vor dem Update die angezeigte App-Version und erstelle eine Sicherung der vorhandenen App. Bei Problemen kannst du die zuvor gesicherte App über Home Assistant wiederherstellen. Änderungen an nativen Regeln, Labels oder Helfern gehören nicht zur App-Sicherung und müssen getrennt in HA zurückgenommen werden. Bedienung und Pflege bleiben bei deiner tatsächlich geladenen PilotSuite-Version und deinen HA-Rechten. Bestand zuerst: PilotSuite führt keine zweite Uhren-, Geräte-, Label- oder Automationsverwaltung.

### 1 · Hauseinstellungen

In **Alle Zonen** führt **Hauseinstellungen** zu **Zeit & Sonne** und **Wetter & Außenwerte**. Prüfe, welche nativen Zeitphasen, Sonnenmeldungen, Helligkeits- und Wetterquellen wirklich vorhanden sind. Wert, Herkunft, Gültigkeit und Quellenidentität sind getrennt. Nicht verfügbare, mehrdeutige oder veraltete Quellen bleiben offen.

Bei **Außenhelligkeit · Referenz und Messstellen** unterscheide:
- die bestehende HA-Referenz und ihre beim Abruf belegten einzelnen Quellen;
- einen vorhandenen zeitlich geglätteten Sensor;
- **Vorschlag A**, eine vorhandene Referenz zur Prüfung zu wählen;
- **Vorschlag B**, mögliche Einzelmessorte anzukreuzen.

Ein Entwurf ändert keine native Gruppenmitgliedschaft, erstellt keinen Helfer und beschriftet keine Entität. Öffne bei passender Berechtigung das Original. Prüfe die verwendenden Regeln, bevor du Quellen änderst. Eine Entität kann richtige Messwerte melden, während ihre Rolle oder Quellenliste unklar bleibt.

Nur wenn die native Haus-Lux-Rolle noch frei, das bestehende Hausrollenlabel vorhanden und genau eine konkrete, aktuell belegte einzelne Wetter-Lux-Messstelle ausdrücklich gewählt ist, kann **Erstzuordnung in HA prüfen** erscheinen. Prüfe den Zielbezug und die Warnung über möglicherweise weitere Verbraucher in Skripten und Vorlagen. **Genau dieses Hauslabel hinzufügen** ist eine separate bestätigte native Labelaktion, keine Neuanlage oder Sammelgruppenbearbeitung. Eine bestehende Rolle wird nicht ersetzt. Erfolg verlangt das Rücklesen derselben nativen Identität als eindeutige nutzbare Hausquelle. Bei unklarer Rückmeldung neu einlesen und das Original prüfen, keinen automatischen Wiederholungsversuch auslösen.

Unter **Tageszeiten · Hausvorgabe** bearbeitest du die Vorschau. Die Module können denselben Hausstandard als Ausgangspunkt nutzen, aber etwa Licht früher und Musik später verschieben. Wähle Vergleich und Zielmodul; prüfe die wirksamen Fenster und ihre Herkunft. Eine Lücke bedeutet keine Schaltfreigabe. Ein fest konfigurierter Sonnenuntergangsversatz wird durch diese Entwurfsverschiebung nicht nochmals verschoben. HA-Ortszeit, Mitternacht und Sommerzeit-Grenzen werden getrennt behandelt. Diese Vorschau verändert weder native Phasen noch Regeln, auch kein Ruhezeitfenster.

Begrenzte native Übernahme im Regeleditor: Für eine unterstützte eigene einfache Licht-Einschaltregel kann `Zeithelfer aus dem Hausentwurf anzeigen` eine Phase zur Auswahl anbieten, wenn sie auf zwei verschiedenen nachgewiesenen, zeit-only HA-Uhrzeithelfern beruht, ihr Entwurf unverändert ist und Licht davon ohne eigenen Versatz erbt. Die Regel referenziert dann diese beiden Originalhelfer, nicht zwei kopierte Uhrzeiten. Deren spätere Änderung wirkt erst bei der nächsten nativen Bedingungsprüfung; keine rückwirkende Schaltung oder Helferänderung. Keine gleichzeitige Farb-/Musikoption in dieser begrenzten Variante. Feste Uhrzeiten und bestehende Sonnen-/TOD-Bezüge bleiben getrennt.

Aus einem gebundenen Uhrzeithelferpaar kannst du über die eigene Vorschau wieder zu festen Uhrzeiten wechseln. PilotSuite übernimmt nur die zwei aktuellen, erneut geprüften Zeiten in dieselbe unterstützte Lichtregel. Die Helfer werden nicht geändert. Die Regel folgt späteren Änderungen der Helfer dann nicht mehr.

#### Wann PilotSuite eine Verbindung anzeigen kann

Eine vorhandene Automation funktioniert in Home Assistant auch dann weiter, wenn PilotSuite ihren Aufbau nicht kennt. **Eigene Bestandsmakros ohne passenden öffentlichen Vertrag werden nicht vollständig erkannt.** Öffne in diesem Fall die Originalregel. Ändere weder deren Namen noch ihre Imports allein für die Anzeige.

- Ein konfigurierter Lichtauftrag wird nur bei einem einzelnen direkt mit der nativen Label-ID `pilotsuite_light_request_v1` gekennzeichneten Skript erkannt. Der Aufruf muss direkt auf dieses Skript verweisen, ohne Zielumleitung, mit den beiden wörtlichen Datenfeldern `typ: start` und `zone` (Label-ID der Regelzone). Die Zuordnung wird vor und nach dem Lesen geprüft. Ein Auftrag ist kein Beleg dafür, dass eine bestimmte Lampe eingeschaltet wurde.
- Die Version 1 der Makroerkennung erkennt nur die engen Deklarationsformen aus `pilotsuite_presence_v1.jinja` (Nachlauf), `pilotsuite_light_request_v1.jinja` (Frist oder Auftragsphase) und `pilotsuite_daylight_v1.jinja` (Tageslichtplan). Ein passender Dateiname allein reicht nicht. Die App führt keine Vorlage aus, installiert keine Datei und vergibt dieses Label nicht. Diese Deklarationen sind kein Nachweis der internen Berechnung oder der realen Wirkung.

### 2 · In der Zone einrichten

Wähle die Zone. Die vier Hauptbereiche sind **Anwesenheit**, **Licht**, **Musik** und **Klima**. Die Kacheln zeigen kurze Bestandsinformationen; die Geräte bleiben direkt bedienbar. Unter **Einrichtung · Bestand prüfen** findest du Vorschläge und **Module verbinden**. Öffne das Original am betreffenden Pfad oder Helfer. Bedingungen, eigentliche Aktionen, gemeldete Zustände und belegte Wirkung sind vier verschiedene Dinge.

| Modul | Prüfen und konfigurieren | Grenze |
| --- | --- | --- |
| Anwesenheit | Melder einzeln wählen, nativen Zonenanker und tatsächlich gebundene Regeln ansehen. Bei einem vorhandenen adaptiven Nachlauf Basis, Maximum und native Timer-Meldung getrennt prüfen. Ein passender bestehender Schalthelfer gehört vor einer Neuanlage geprüft. | Quellenauswahl ist zunächst ein Entwurf. Die ausdrücklich bestätigte Anlage eines zulässigen Schalthelfers ist noch keine Sensorverknüpfung oder Abwesenheitsmessung. Mit **Auswirkungen am bestehenden Anker prüfen** kannst du mehrere Melder im Entwurf dem belegten Gruppenbestand gegenüberstellen und bei vollständigen Meldungen UND-/ODER-Beispiele lesen. Diese Berechnung belegt weder die tatsächliche Gruppeneinstellung noch eine Nachlaufwirkung. Timer, Schalthelfer und Vorlagen mit unvollständiger nativer Quellenliste am Original prüfen. Zeitabhängige Präsenzdauer und neue adaptive Regel sind nicht allgemein speicherbar. |
| Licht | Lichtziel, Schaltschwellen für Ein/Aus, Nachlauf, Dimmvorgabe und Raumausleuchtung am belegten Pfad prüfen. Unter **Lichtfarbe & Stimmung · Vorschau** bestehende Farb- und Wetterbezüge ansehen. Der begrenzte Entwurf eigener Regeln erlaubt bei qualifizierten Lichtzielen feste Kelvin-Vorgabe oder Tagesverlauf mit HA-Ortszeit, nach Vorschau und Bestätigung. | Luxschwelle, Prozent-Ausleuchtung, Dimmerwert und Kelvin sind verschieden. Ohne passenden Sensor keine adaptive Helligkeitsmessung. Eine Farbkurve ist keine zweite automatisch schaltende Regel. Beliebige Alt-, Blueprint-, Szenen- oder dynamische Lichtregeln nicht automatisch umschreiben. |
| Musik | Native Start-/Abgangsregel, Musikfreigabe und Nachlauf lesen; einen Player oder bestehenden Plan prüfen und gleichnamige Favoriten getrennt auswählen. **Dauerhafte Vorauswahl in HA prüfen** öffnet nach nativer Speicherpfad-Prüfung die bewusst ausgewählte HA-Originalentität. Lies anschließend aktuelle Auswahl und Speicherwert getrennt zurück. | Eine nicht belegte native Raum- oder Makrobindung bleibt offen. Zentrale Vorauswahl kann mehrere Zonen betreffen. Nur im HA-Original bewusst ändern; die App startet dabei keine Musik und garantiert nicht, dass die nächste Wiedergabe die Auswahl nutzt. |
| Klima | Thermostat und Messort einzeln wählen; Sollwert, tatsächliche Meldung, Feuchte und Geräteverlauf prüfen. Bei qualifiziertem Einzelthermostat öffnet die bestätigbare Sollwertaktion in nativer Einheit und Schrittweite. **Luftvergleich · Feuchte innen und außen** zeigt nur belegte frische Quellen und den Vergleich bei gleicher Raumtemperatur. | Messortwahl ändert keine Regeltemperatur im Gerät. Mehrere Sollwerte nicht zu einem Raumwert zusammenfassen. Kein automatischer Lüftungs- oder Heizbefehl aus diesem Vergleich; keine pauschale Schimmelentwarnung. |

Erkennst du eine fehlende Funktion, öffne zuerst die vorgeschlagene vorhandene Entität und ihre native Verwendung. Ein fehlendes Label allein beweist weder das Fehlen eines Helfers noch die Notwendigkeit einer neuen Regel. Bestehende unmarkierte Blueprint-Regelhinweise findest du sowohl in der Zonen-Einrichtung als auch unter **Bestehende Regelhinweise** im Brain. Öffne dieselbe native Labelprüfung; die bloße Anzeige begründet keine neue Brain-Verbindung. **Bewusst belassen** kennzeichnet den Hinweis für die aktuelle Ansicht, **Erneut prüfen** hält den Zugang offen. Das ist keine dauerhafte Änderung oder Freigabe. Gruppenziele, gemeinsame Helfer und Szenen können andere Zonen betreffen. Zeigt die App einen Ausschnitt oder ein unlesbares Skript, prüfe die Originalregel; ändere nichts allein aufgrund eines unvollständigen Vorschlags.

### 3 · Vergleich und Rücklesen

Die Graphen für qualifizierte Quellen vergleichen die aktuell ausgewählte Messstellenliste, nicht eine historisch bewiesene Gruppenmitgliedschaft. Pro fünf Minuten zählt je Quelle die letzte tatsächliche Meldung. Mittelwert und Min–Max-Band erscheinen nur, wenn alle ausgewählten Messstellen in derselben Einheit ohne gemeldete Lücke und mit maximal zwei Minuten Messzeitabstand vergleichbar sind. Einzelpunkte ohne vollständigen Vergleich bleiben sichtbar. Wähle mit dem Regler oder per Berührung ein Fenster, um seine Werte und Quellen zu lesen. Der separat aufgezeichnete native HA-Sammelwert ist kein nachträglich berechneter Mittelwert.

Das Brain unterscheidet den Startimpuls (Gold), einen laut HA laufenden/gegebenenfalls wartenden Regellauf (blauer Punkt/Ring ohne Wirkungsbeleg), mögliche Pfade (hellblau gestrichelt), aktives Gerät (Grün, auch manuell) und kräftig blau durchgezogene, belegte Wirkung. Nach manueller Übernahme oder Ereignislücke gilt der alte Wirkungsbeleg nicht fort. Gerät betätigen, vorhandene Regel ansehen und Wirkungsverlauf prüfen sind getrennte Schritte.

Für die gezielte Einzelplayer-Bedienung im Brain und Gerätekontext gilt: **Vorheriger Titel** beziehungsweise **Nächster Titel** nur, wenn das tatsächlich gewählte unterstützte Einzelgerät, seine gemeldete Track-Fähigkeit und sein Zustand passen. Bestehende bestätigte Sonos-Gruppenaktionen bleiben getrennt am Koordinator; Alexa ist keine Sonos-Kopie. **Gemeldete Playlist** und **Gemeldete Quellen (nur ansehen)** sind zwei verschiedene Angaben, keine automatische Wiedergabeauswahl.

Änderung nur nach bewusster Vorschau oder eindeutig gewählter erlaubter Einzelaktion. Der Entwurf muss zur aktuellen Regel, Entität und Zuordnung passen. Prüfe die Rückmeldung und das Original; bei unklarer Rückmeldung nicht erneut auslösen. Native Regelwirkung im Haus und Wiederanlauf nach einem HA-Neustart bleiben separat abzunehmen.

### Beim erneuten Öffnen

Dein Browser kann Programmdateien, Stile und das 3D-Modell nach einem Abgleich mit der App erneut verwenden. Das spart Übertragungsvolumen, wenn der HA-Zugang diesen Abgleich unterstützt. Die Startseite, aktuelle Gerätewerte und Berechtigungen werden weiterhin neu geprüft. Bei einem Versionswechsel liefert PilotSuite die Dateien erneut aus.

## Was ist gerade los?

Grün markierte **Habituszonen** melden Anwesenheit. Die Markierung bleibt auf der Übersicht und im **Brain** sichtbar, solange der Zonenmelder „Belegt“ meldet. Bei fehlender Meldung bleibt die Präsenz offen. Der kurze goldene Impuls zeigt separat einen gemeldeten Automationsstart.

**Haus · Warnungen und Konflikte** erscheint bei entsprechenden Meldungen direkt in der Übersicht und der Zone. Ein Klick öffnet die hausweite Liste vom letzten Abruf. Bei **Schließen** kehrst du zur Auswahl zurück. Unter **Hausmeldungen** findest du dieselben Einträge. Öffne **Unklar** für fehlende oder unvollständige Meldungen. In langen Gruppen kannst du nach Name, Zone, Wert oder Entitäts-ID suchen. Klappe eine Zeile auf, um die genaue Herkunft und die Zuordnung zu sehen. Bei gemeinsam genutzten Geräten wählst du dort die passende Zone aus. **Zur Gerätekarte** öffnet die Bedienung in PilotSuite. **Original in HA** öffnet die Entität in Home Assistant.

Die Hausmeldungen und **Moduldetails** zeigen den Stand beim Abruf. Für den aktuellen Zonenstatus nutze die Zonenkarte. Die Präsenz in der offenen Styx-Vorschau folgt derselben bestätigten Meldung. Eine zurückgezogene Meldung lässt die Präsenz offen. Im **Brain** erreichst du die **Zonensteuerung** direkt im geöffneten Segment. Die Gerätesuche öffnet die passende Gruppe im Zoneninventar.

### Licht und Schalter in großen Zonen

Ab neun Einträgen bündelt **Licht & Schalter** die vorhandenen Leuchten, Schalter und Schalthelfer. Die erste Gruppe ist offen. Die Karten der übrigen Gruppen werden beim ersten Aufklappen aufgebaut. Die Zähler im Kopf folgen auch in einer geschlossenen Gruppe den gemeldeten Zuständen. Mit **Schalter** springst du zu ihren Bedienelementen. Der Gruppenkopf zählt offene Meldungen separat. Ein Schalter mit unbekanntem Zustand zählt weiterhin zur Gruppe.

Klicke auf den Namen für die Gerätekarte oder auf **Original in HA**. Das Sternchen bleibt direkt neben dem Namen. Unter **Details** siehst du die Entität und ihre Verbindungen. **Zugehörige Automationen** vor den Gruppen zeigt die Regelpfade und die darin gebundenen Helfer. Aufklappen und Wechseln zwischen den Gruppen löst keinen Schaltbefehl aus. Nach dem Schließen der Originalkarte kehrst du zum sichtbaren Öffner zurück, solange Auswahl und Ansicht noch passen. Eine eigene Scrollbewegung oder ein neuer Fokus hat Vorrang.

### Direkt an der Auswahl bleiben

Klicke auf den Gerätenamen oder wähle eine Karte aus der Suche. Die Gerätekarte öffnet sich über der Ansicht, wenn dein Browser das unterstützt. **Zurück zur Auswahl** führt zum Auslöser. In älteren Browsern öffnet sich die Karte im Zoneninventar. Erst der zugehörige Bedienknopf löst eine Geräteaktion aus.

Im **Brain** kannst du bei einer Regel über **Zum Helfer** direkt einen eindeutig verknüpften Helfer öffnen. Das ist derselbe Editor wie unter **Verbindungen**. Der Stern und ein lokaler Entwurf ändern keine HA-Regel. Bei einer neuen Meldung zum bearbeiteten Wert prüfst du den Entwurf erneut oder verwirfst ihn. **Zurück zum Brain** führt zum Regelpfad.

### Ein Gerät vollständig sehen

Mit **Ganzes Gerät** holst du die Mitte und die zugehörigen Entitäten wieder ins Bild. Auswahl und Blickrichtung bleiben erhalten. Der erste Zoomschritt zeigt den Stern noch vollständig. Zoomst du weiter, rückt die Auswahl näher. Liegt ein anderer Punkt außerhalb des Bilds, erreichst du ihn auch über die Liste.

### Punkte filtern und beschriften

Mit **Licht**, **Medien** oder **Automationen** grenzt du die Punkte ein. Unter **Mehr** kannst du den Typ mit einem HA-Label und einem Namen kombinieren. **Regelbezüge** zeigt verknüpfte Punkte, **Automationen** die Automationsentitäten. **Alle** löscht die Filter. Die Trefferzahlen beziehen sich auf die verfügbaren Punkte der Zone. Im Gesamt-Brain siehst du bei aktivem Filter auch Treffer ohne Regel. Die Punkte bleiben sichtbar, wenn du die Regelpfade ausblendest. Grün zeigt einen gemeldeten aktiven Zustand wie eingeschaltetes Licht oder Wiedergabe. Ein Tipp auf einen Punkt in der Übersicht führt in die zugehörige Zone. Mit **Alle** kehrt die Präsenzfarbe zurück.

Unter **Einblenden** wählst du Namen, Messwerte, HA-Labels, Regelpfade und Schnellsteuerung einzeln. Bei wenig Platz bleiben die Angaben zum ausgewählten Punkt als Text lesbar. Die Schnellsteuerung steht dann direkt unter dem Bild. Du kannst sie ganz ausblenden. Ein Tipp auf den Entitätspunkt öffnet weiterhin die HA-Karte.

**Ohne direktes Zonenlabel** zeigt nur Entitäten, deren eigene Labels bekannt sind. Eine Zuordnung über das Gerät kann beabsichtigt sein. Bei der Auswahl siehst du getrennt, welche Labels an Entität und Gerät stehen. **Verbunden über** nennt ein eindeutig zugeordnetes Gerät in der Zone. Daraus folgt keine gemeinsame Raumzuordnung. Bei Vorschlägen zur Labelprüfung gilt **Bewusst so lassen** jeweils für die aktuelle Ansicht. Mit **Erneut prüfen** holst du den Vorschlag zurück. Beides lässt den HA-Bestand unverändert.

Prüfe vor einer Labeländerung den Abschnitt **Zonenlabel als Aktionsziel**. Er zeigt einen Ausschnitt der eingelesenen Zonenregeln, die dieses Label in einer Aktion ausdrücklich als Ziel verwenden. Du kannst die jeweilige Regel direkt öffnen. Welche Geräte ein Lauf tatsächlich angesprochen hat, bleibt dabei offen. Dynamische Ziele und Skriptinhalte können weitere Bezüge enthalten. Auch ohne angezeigten Treffer kann eine Labeländerung Auswirkungen haben.

### Im Brain orientieren

Das Brain öffnet schräg von vorn. Zoome in eine Region, um deren Geräte zu sehen. Beim nächsten Zoom verbinden feine Linien die Entitäten mit dem Mittelpunkt ihres Geräts. Wähle den kleinen Ring, um zum Gerät zu wechseln. Die Anordnung hängt von der Zone, der Geräteidentität und dem Thema ab. Neue Zustände verschieben keine Punkte.

**Direkt am Punkt** öffnest du im letzten Zoom die Originalkarte dieser Entität in Home Assistant. Das gilt für das Brain und für das Segment in der Zone. Schließe die HA-Karte, um mit demselben Zoom weiterzumachen. Drehen und Zoomen öffnen keine Karte. Mit der Auswahlliste kannst du einen Punkt gezielt auswählen, ohne die Originalkarte aufzurufen.

Eine eigene Taste am ausgewählten Punkt zeigt die verfügbare Aktion. Bei wenig Platz findest du sie bei den übrigen Bedienelementen. Dort bleiben auch die passenden Regler für Helligkeit oder Lautstärke und der Zugang zur PilotSuite-Gerätekarte. Bei Kameras entscheidest du in der Gerätekarte zwischen Standbild und Livebild.

**★** markiert deine angehefteten Favoriten. Sie erhalten bei genügend Platz die größten Symbole. Licht, Medienplayer und zugeordnete Aktionsziele erscheinen ebenfalls größer. Die Häufigkeit eingehender Sensormeldungen beeinflusst die Größe nicht.

Bei Geräten mit vielen Entitäten öffnet sich ein engerer Ausschnitt. Über die Namensliste erreichst du auch dicht beieinanderliegende Punkte. Prüfe bei gemischten Zuständen die Leuchte selbst. Wenn HA einen Wert als geschätzt oder wiederhergestellt kennzeichnet, bleibt der Lichtzustand bis zur nächsten verlässlichen Meldung offen.

## Vom Sensor zur Wirkung

Bei einer Leuchte zeigt **Warum?** für den jeweiligen Regelpfad die vorhandenen Präsenzquellen und die zugehörigen Helfer. Der aktuelle Timerstatus, eine gemeldete Dauer im Ruhezustand und der maximale Nachlauf sind verschiedene Angaben. Beim Start wechselt die Anzeige zur gemeldeten Endzeit, beim Pausieren zur gemeldeten Restdauer. Fehlen diese Angaben, bleibt nur der Status. Die Varianten für ±1 oder ±2 Minuten erscheinen erst wieder mit einer passenden Ruhedauer. Die Konfiguration allein verrät nicht, welcher Schritt zuletzt ausgeführt wurde. Ein bereits bekannter Helfer ohne direktes Zonenlabel erscheint unter der zugehörigen Regel als Prüfhinweis. Nach der Zuordnung und einem neuen Abruf zeigt ein eindeutig gebundener Helfer seinen Messwert. Bei „Blueprint-Eingang“ bleibt offen, in welchem Zweig die Regel ihn verwendet.

Beim Blueprint „Licht am Durchgang“ können zusätzlich zwei vorhandene interne Helfer in der Zuordnungsprüfung erscheinen. **Automatikbesitz** bezeichnet die eigenen Lichtziele der Regel. Das **Impulsbuch** gehört zum gestuften Nachlauf. PilotSuite zeigt die Referenzen ohne die Textinhalte. Ein Besitzmerker einer zweiten Lichtfunktion bleibt davon getrennt. Die Hinweise ändern weder die Zuordnung noch die Steuerung.

Die Zuordnungsprüfung unterscheidet ein nachweislich fehlendes Zonenlabel von einer unbekannten Herkunft. Bei mehr als 256 belegten Labelzielen im Haus haben die eigenen Zonenlabels der Regeln Vorrang. Die Auswahl bleibt ein Ausschnitt. Vor einer Änderung solltest du auch Zielverweise in Skripten und Vorlagen prüfen.

Bei gemeinsam genutzten Mediaplayern folgt die Quellenanzeige in allen zugeordneten Zonen der aktuellen HA-Meldung. Eine laufende Quelle allein belegt keine automatische Teilnahme an SoundCloud. Öffne die zugeordneten Einträge einer Regel. Am direkten Playerziel stehen „SoundCloud vorgesehen“ und die aktuelle HA-Meldung nebeneinander. Eine andere Quelle wie TV kann gerade aktiv sein.

Prüfe unter **Modulplan ansehen** zuerst die vorgeschlagenen Zuordnungen. Eine unmarkierte Lichtregel kann bereits den passenden Melder und das zugehörige Licht verwenden. Prüfe den Nachlauftimer und die Luxgrenze getrennt. **Bestehende Regeln angleichen** zeigt geeignete Lichtregeln mit festen Werten und bereits zugeordneten Helfern. Öffne die Regel, um die Konfiguration zu prüfen. Das Ansehen ändert keine Zuordnung und startet keine Automation.

**Modulplan ansehen** zeigt, wie die Regeln deiner Zone zusammenhängen. Beispiel: Ein Bewegungsmelder setzt einen Anwesenheitshelfer. Dessen Wechsel kann Licht und Musik in getrennten Regeln auslösen. Luxgrenze und Tageszeit gehören zum jeweiligen Zweig. Ein Medienplayer als Bedingung ist kein Wiedergabeziel.

- **Zuerst den Bestand prüfen:** Öffne die verknüpfte Regel. Bestehende, deaktivierte und abweichende Regeln bleiben erhalten. Hinweise zu Zonenlabels sind Vorschläge, keine automatischen Änderungen. Öffne das Original, prüfe die Zuordnung und lies die Zone danach neu ein.
- **Helfer:** Freigabe und Sperre haben gegensätzliche Bedeutungen. Ein maximaler Nachlauf ist nicht die tatsächliche Einschaltdauer. Vergleiche ±1 oder ±2 Minuten nur bei passender Einheit und zulässigem Schritt. Eine Simulation verändert weder die Regel noch einen laufenden Timer.
- **Entwürfe:** Bei unvollständig lesbaren Hausregeln ist eine manuelle Planung kein Nachweis einer Lücke. Eine Lichtszene wird als Vorlage vorbereitet und im HA-Szeneneditor gespeichert. Ein neues Skript nicht zusätzlich auswählen, wenn bereits eine zentrale Musiksteuerung greift.
- **Geräte:** Die Bedienung richtet sich nach den gemeldeten HA-Fähigkeiten. Ein Klimapunkt kann die Solltemperaturaktion öffnen. Messsensoren bleiben reine Anzeigen.

Öffne unter **Module verbinden** den Eintrag der Lichtregel. Ab sechs Einträgen kannst du direkt nach einer Regel, einem Gerät oder einem Helfer suchen. Der Filter gilt nur für diese Liste. Ein Sprung auf eine ausgeblendete Folgeregel hebt den Filter auf. Bei mehreren Leuchten nutzt der vorhandene Pfad das Lichtziel dieser Regel. Eine Helligkeitsbedingung ist dafür optional. Für einen neuen Entwurf wählt PilotSuite Licht und Helligkeit nur bei eindeutiger Zuordnung vor. **Bestehende Regel anpassen** öffnet die aktive, eindeutig zugeordnete PilotSuite-Regel mit ihren aktuellen Einstellungen. Ein anderes Ziel, eine abweichende Präsenzquelle oder eine deaktivierte Regel brauchen eine eigene Prüfung. Das Öffnen ändert nichts.

### Vom Haus zur Regel

**Alle Zonen** zeigt den Überblick. Tippe auf die gewünschte Kachel oder wähle die Zone direkt im Menü. Unter den Kernwerten der Zone stehen das zugehörige Brain-Segment und die normale Steuerung. **Licht & Schalter ↓** führt vom Zonenkopf zur ersten bedienbaren Licht- oder Schalterkarte. Dabei bleibt der Schaltzustand unverändert. **Alle Habituszonen** führt zum Überblick zurück.

**Lichtgruppe ausschalten …** auf der Hauskachel zeigt vorhandene Gruppen, deren belegte Mitglieder beim Einlesen sämtliche sichtbaren Einzellichter der Zone umfassen. Das ist keine bestätigte Gesamtrolle. Gleichwertige Gruppen bleiben getrennt. Wähle **Ausschalten prüfen**, kontrolliere die Zielmenge und bestätige erst dann bewusst die beabsichtigte Aktion. Bei geänderten Mitgliedern, Zuordnungen oder der Zielidentität muss die Zone neu eingelesen werden. Sind Zielmenge oder Vollständigkeit offen, prüfe die Gruppe in HA. Andere Zonen können mitbetroffen sein; Regeln können ein Licht erneut einschalten. **Gruppe in HA öffnen** öffnet nur die jeweilige Originalkarte.

Ein ausdrücklich zugeordnetes bestehendes Abschluss-Skript kann als separate Aktion geprüft werden. Der Abschluss ist nicht mit der Abschaltung einer ausgewählten Lichtgruppe gleichzusetzen. Die Skriptwirkung bleibt der nativen HA-Konfiguration überlassen.

Die Lichtzählung verwendet eindeutige gemeldete Einzellicht-Entitäten. Native Gruppen werden getrennt angezeigt, nicht als zusätzliche Einzellichter gezählt. Nicht gemeldete oder widersprüchliche Einzellichtzustände bleiben offen. Unter dem Zonenkopf führen **HA-Sammelwerte** zu den vorhandenen Sammelsensoren und zeigen die beim Abruf belegte Quellenabdeckung. Die gemeldeten HA-Werte folgen dem vorhandenen Live-Datenweg; ein neuer Wert allein bestätigt keine neue Quellenabdeckung.

Wähle eine Regellinie im Segment oder im großen Brain. Bei überlagerten Verbindungen wählst du den passenden Eintrag. Die Liste führt zur gleichen Regelkarte. Dort findest du die verfügbaren Helfer und Vergleiche. Mit **Zurück zum Brain** kommst du zur Auswahl zurück. Beim Öffnen wird keine Regel ausgeführt.

Beim kurzen Wechsel aus der App kann der Browser bis zu 90 Sekunden einen Positionshinweis für die sichtbare Gerätekarte behalten. Dafür prüft PilotSuite den neu geladenen Bestand. Der Hinweis enthält weder Gerätewerte noch Befehle oder Entwürfe.

### Ein bestimmtes Licht prüfen

**Warum?** zeigt zur gewählten Leuchte den aktuellen Zustand, bei Bedarf die gemeldete Dimmung und je Regel die verfügbaren Bindungen. Ein Dimmwert in Prozent, eine Luxgrenze und die aktuell gemessene Helligkeit beschreiben unterschiedliche Dinge. Aktuelle Werte erklären keinen früheren Abbruch. Ein gemeldeter Start allein sagt dir weder, welcher Zweig lief, noch wer das Licht geschaltet hat.

Fehlt einer bestehenden Regel das Zonenlabel, öffne unter **Warum?** den Hinweis **Zonenlabel prüfen**. Die Quellen gehören zum Regelvorschlag. Sie liefern weder bestätigte Istwerte noch den Nachweis, dass ein bestimmter Zweig gelaufen ist. **Zur Zuordnung** und **Zurück zum Lichtziel** wechseln zwischen Hinweis und Lampe. Dabei wird nichts in HA geändert.

**Einzellichter abgleichen** findest du unter **Module verbinden → Lichtziele prüfen**, wenn mindestens eine vollständig erkannte Gruppe zwei oder mehr Lichtziele in der Zone hat. Wähle die Lichter, die du gemeinsam einschalten möchtest. Die Liste zeigt nur Gruppen, die beim Einlesen genau diese Lichter enthielten. Mit **Prüfen** siehst du die eigene Zuordnung der Gruppe. **Zurück zur Lichtauswahl** bringt dich zum selben Treffer. Die Auswahl ist ein lokaler Vergleich. Sie schaltet kein Licht und ändert weder die Präsenzregel noch die Abschaltwahl. Bei einem fehlenden Treffer können ungeklärte Gruppen bestehen.

Bei einer Lichtgruppe zeigt **Gleiche Zielmenge** weitere Gruppen dieser Zone mit denselben beim Einlesen erkannten Lichtzielen. **Prüfen** wechselt nur die Auswahl. Ob die Gruppe zum Einschalten, zum Sammel-Aus oder für einen Sonderabschluss gedacht ist, ergibt sich aus der jeweiligen Regel. Die Anzeige zählt eindeutige Ziel-IDs und kann von der Anzahl physischer Leuchten abweichen. Sind die Mitglieder nicht vollständig in der Zone prüfbar, bleibt die Zielmenge offen.

Mit **Letzten Lauf prüfen** siehst du unter **Warum?**, ob der geladene Ausschnitt einen Lichtbefehl für die gewählte Leuchte enthält. An der Regel selbst siehst du auch andere Ziele. Die Anzeige umfasst höchstens sechs eindeutig zugeordnete Befehle. Fehlt ein Befehl im Ausschnitt, bleibt offen, ob er ausgeführt wurde. Ob das Licht reagiert hat, prüfst du am Gerät.

Bei zwei aktiven direkten Regeln weist **Möglicher Gegenbefehl** auf entgegengesetzte Befehle für denselben Präsenzwechsel, dieselbe Wartevorgabe und überlappende HA-Ortszeiten hin. Das berücksichtigt einfache Zeitfenster auch über Mitternacht. Weitere Bedingungen, Skripte und Sonderabschlüsse prüfst du an der Originalregel. Ein fehlender direkter Ausschaltweg im Ausschnitt kann durch einen Zonenabschluss ergänzt sein.

Öffne in **Automationen** den Modulplan und wähle bei mehreren Leuchten **Lichtziele prüfen**. Gleiche Namen kannst du an der Entitäts-ID unterscheiden. **Zum Eintrag** öffnet die zugehörige Regel. **Zurück zum Lichtziel** führt zur gewählten Leuchte. Eine Regel kann ein Licht auch als Bedingung oder über eine Szene verwenden. Der Plan zeigt die Schaltrichtung nur bei einem eindeutigen direkten Pfad vom Zonenanker zur Leuchte.

Falls **Labelprüfung im Haus offen** erscheint, kannst du über **Labelprüfung vertiefen** gezielt nach weiteren Bezügen suchen. Auch eine Regel ohne direktes Zonenlabel kann zum Anker und zum Licht der Zone passen. Prüfe die angezeigte Regel vor einer Zuordnung. Die Prüfung allein ändert keine Labels.

**Präsenzlicht für dieses Ziel vergleichen** öffnet bei geeignetem Ziel und einer eindeutigen Helligkeitsquelle einen lokalen Entwurf. Wähle die Luxgrenze selbst. Bei bekanntem Regel- oder Szenenbezug, offenen Labelhinweisen zum Licht, gemeinsamen Geräten oder unvollständiger Prüfung entfällt die Vorwahl. Weitere indirekte Verbindungen sind möglich.

**Nur Ziel ersetzen** ist ein separater Weg unter **Lichtziele prüfen**,
wenn eine bestehende aktive, eigene V1-Lichtregel und ein anderes
vollständig belegtes Ziel derselben Zone gewählt werden können.
Wähle die vorhandene Leuchte oder exakt passende native Gruppe,
deren Blattmenge vom bisherigen Ziel disjunkt ist; der Wechsel ist
für EIN und AUS getrennt. Prüfe alte und neue Lichtmenge, Regel und
alle unveränderten Optionen in der Vorschau; erst deine Bestätigung
speichert dieselbe native Regel mit einem anderen Zielverweis.
Der Name, Auslöser, Helfer, Zeitfenster oder Zeithelferpaar/Versatz
und eine bereits passende Musikoption bleiben bytegetreu erhalten.
Bekannte direkte Konkurrenz am neuen Ziel, fehlende Belege oder
erkannte Bestandsänderungen sperren die Umstellung. Bei unklarer
nativer Rücklesung nach einem Speicherauftrag aktualisiere den
Bestand und prüfe die Originalregel; es wird nicht automatisch
wiederholt oder rückgängig gemacht. Keine neue Gruppe,
keine fremde Regel, kein anderer Zonenanker, keine Farbregel,
keine Aussage über alle indirekten Aktionen, kein atomarer
HA-Vergleich und keine sofortige Geräteschaltung.

### Nachlauf richtig lesen

Für ein ausgewähltes Licht kann **Letzte beobachtete Folge** vier aufeinanderfolgende Meldungen zeigen. Erst meldet sich die Zone frei, dann geht das Licht aus, danach meldet die Zone erneut Präsenz und das Licht geht wieder an. Zwischen Freimeldung und Präsenz können etwa 5 Minuten 30 Sekunden liegen, während das Licht nur 40 Sekunden aus war. Bei einer Lücke oder gleichzeitigen Wechseln verbindet PilotSuite die betreffenden Meldungen nicht. Die Folge allein sagt nichts über den Auslöser oder eine passende Nachlaufzeit aus.

Der Vergleich zählt nur Rückkehrmeldungen vor der jeweiligen Zeitgrenze. Liegt eine Rückkehr genau auf der Grenze, bleibt die Reihenfolge von Ablauf und Rückkehr offen. Diese Fälle siehst du separat. Ein Beispiel mit fünf Minuten Nachlauf ergibt 299 Sekunden davor, 300 Sekunden an der Grenze und 301 Sekunden danach.

Bei einer verzögerten Ausschaltregel kann das Licht nach erneutem Einschalten trotzdem ausgehen, solange die Zone frei bleibt und die Bedingungen erfüllt sind. Die Vorschau weist auf diesen Fall hin. Eine geänderte Lichtmeldung allein verrät nicht, wer das Licht eingeschaltet hat.

## Sammelsensoren und Zahlenhelfer vorbereiten

Öffne in der Zone **Anwesenheit**, **Helligkeit** oder **Raumklima**. Wähle unter **Sammelsensor vorbereiten** die passende Messgröße und Einheit. Prüfe die markierten Quellen und bei Messwerten die Berechnungsmethode. Eine Raumreferenz zählt nicht zusätzlich. PilotSuite wählt abgeleitete Werte wie Vorlagensensoren nicht automatisch mit aus. Wenn du sie unter **Sammelsensoren & Helfer** einzeln auswählst, prüfe zuerst, ob sie eine bereits gewählte Messung verwenden. Vorhandene Raumreferenzen bleiben erhalten. Bei veränderten Quellen öffne den Vorschlag erneut.

Im Regelpfad kannst du einen Helfer für einen festen Wert vorbereiten. Bei mehreren Angaben wählst du den Anfangswert selbst. **Zurück zum Regelpfad** verlässt die Vorbereitung ohne Anlage. Erst nach Vorschau und ausdrücklicher Bestätigung wird ein Helfer angelegt. Eine vorhandene Automation bleibt dabei unverändert.

## Eine Zone steuern

Der Ein- und Ausschaltzustand eines Ventilators folgt der aktuellen HA-Meldung. Unter **Wiedergabe und Klang** findest du die gemeldeten Klangoptionen. Bei Sonos steuern die Wiedergabetasten am bestätigten Koordinator die Gruppe. Meldet HA nur den Zustand, entfallen ältere Angaben zu Lautstärke, Stummschaltung und Klangmodus. Über **Zonen aktualisieren** kannst du die vollständigen Gerätedaten erneut einlesen.

Wähle unter **Habituszonen** eine Karte oder direkt den Namen auf dem Gehirn. Unter **Zonensteuerung** öffnest du Licht und Schalter, Geräte, Automationen oder die Verwaltung. **Schalthelfer** erscheint bei zugeordneten Ein/Aus-Helfern. Jeder Schalter bedient nur das angegebene Ziel.

Das 3D-Segment zeigt die Geräte der Zone auch ohne ausgewählte Automation. Wähle den Gerätenamen und dann eine Entität. **Alle Geräte** bringt dich zurück. Die Automationen stehen separat. **Im Brain öffnen** übernimmt die gewählte Gerätefamilie oder Entität bei eindeutiger Zuordnung. Beim Ansichtswechsel siehst du die Auswahl zuerst mit 100 % Zoom. Der Menüpunkt **Brain** öffnet die Gesamtansicht. Über **Regelbezüge** kannst du die Auswahl eingrenzen. Bei dicht belegten Stellen helfen die Namensliste und der Zoom.

## Regelpfade in großen Zonen

Im 3D-Segment findest du neben den Geräten **Einzelne Entitäten & Helfer**, wenn die Zone auch Einträge ohne eigene Gerätegruppe hat. Klappe die Liste auf und wähle einen Eintrag. Du brauchst dafür keine Automation auszuwählen.

**Zonenabschluss ansehen** öffnet nur die Karte des Abschlussskripts. PilotSuite erkennt auch Zonen mit Teilbereichen. Dafür müssen das direkte Zonenlabel und `habitus_bedienung`, der Bereich des Präsenzankers, der vollständige Name „Zonenname · Zone beenden“ und die Entitäts-ID `script.habitus_shutdown_<zonenlabel>` oder `script.shutdown_<zonenlabel>` zusammenpassen. Bei einem einzigen Bereich bleibt die explizite Kennzeichnung über `pilotsuite_zone_end` und `pilotsuite_control` möglich. Bei unklarer Zuordnung findest du die verfügbaren Zonenskripte unter **Skripte**. Bei eindeutiger Zuordnung bleiben **Weitere Skripte** erreichbar. Das Öffnen führt kein Skript aus.

Unter **Verbindungen** öffnet **Regelpfad ansehen** direkt die gewählte Regel mit ihren Schritten und Beziehungen. **Zurück zur Regel** bringt dich zum Eintrag in der Zone. Vom Brain aus führt der Rückweg wieder zum Brain.

Bei umfangreichen Regellisten bleiben Name und Kennung jeder Regel sichtbar. Über die Zeile mit der Zahl der Schritte und Verbindungen klappst du einen oder mehrere Pfade zum Vergleichen auf. PilotSuite nutzt dafür die bereits geladenen Daten. Das Öffnen löst keine Automation aus.

## Schnellzugriff und Konfiguration

Öffne eine Habituszone und wähle **Schnellbedienung**. Die Leiste holt geeignete Licht- und Medienkarten aus den Modulen nach oben. Schließen oder Escape bringt sie zurück. Ein Gerät behält seine Zuordnung und seinen gemeldeten Zustand.

- Unter **HomeKit** filterst du **Kandidaten** nach Name oder Entitäts-ID. **Mit Zonendetail** öffnet die zugehörige Gerätekarte. Unter **Weitere Kandidaten** stehen Einträge ohne direkten Bezug zu einer Gerätekarte dieser Zone. Die aktuelle Auswahl prüfst du über **Auswahl öffnen** in Home Assistant, wenn die Zielkarte vorliegt. Bei „Nur Anzeige“ kannst du die Auswahl einsehen. Weicht die für diese Auswahl geprüfte Home-Assistant-Version ab, nennt PilotSuite den Grund. Fehlt eine eindeutige Versionsangabe für diesen Eintrag und seine Kandidaten, bleibt die Prüfung offen. Erst die Zielkarte in Home Assistant entscheidet über das Speichern. **Kopplung öffnen** erscheint unabhängig davon, wenn die zugehörige Ansicht eingerichtet ist. Die Kandidatenliste allein sagt nichts über eine Freigabe aus. Bei unklarer Zuordnung öffnest du die allgemeine Brückenverwaltung.
- Unter **Nachrichten & Sprache** findest du die Spracheinstellungen der Zone und das gemeinsame Profil mit Ziel, Lautstärke und Ruhezeiten, soweit in HA eingerichtet. **Ruhe ab** und **Ruhe bis** unterscheiden Beginn und Ende. Fehlen Angaben zu Kanälen oder Sprechern, weist das Modul darauf hin. Das Nachrichtenstudio übernimmt Kanalauswahl, Vorschau und Versand. Rückmeldungen und Journal bleiben dort beim ursprünglichen Auftrag. Eine technische Annahme bestätigt weder das Lesen noch das Hören.
- **Weitere HA-Ansichten** öffnet die vorhandenen Bereiche für Multimedia, Haushalt, Haushaltsgeräte, System und Konfiguration. Die Links öffnen Home Assistant in einem neuen Tab. PilotSuite behält die Zone. Diese Zusatzansichten werden erst beim Öffnen gelesen.

Unter **Zonenlabel prüfen** führt dich das Modul direkt zum Vorschlag für die bestehende Regel, den Nachlauftimer, einen Helligkeitssensor oder die Luxgrenze. Eine Regel für Präsenz und Licht kann in beiden Modulen stehen. Es bleibt dieselbe Automation. Mit **Zurück zu …** gelangst du wieder zur Ausgangsstelle. Die Ansicht ändert keine Labels.

Unter **Verbindungen** siehst du die Regelpfade der Zone. **Tageszeit** zeigt ausdrücklich konfigurierte Zeitfenster. Hat ein Zeitfenster genau einen benannten eingehenden Zweig, siehst du auch dessen Namen. Vergleiche bei einem gebundenen Nachlaufhelfer die Varianten um eine oder zwei Minuten mit dem gemeldeten Wert. Das ändert keine Einstellung. Fest eingetragene Werte einer passenden Bestandsregel kannst du getrennt von Helfern prüfen.

**Während du einen Helfer bearbeitest**, bleiben neue Meldungen zu Licht, Binärsensoren, Schaltern, Playern und Zahlenhelfern in der offenen Ansicht sichtbar, sofern die Verbindung und die Zuordnung in HA gültig bleiben. Änderst du beispielsweise einen Nachlauf von 5 auf 15 Minuten und meldet HA inzwischen 7 Minuten, bleibt dein Entwurf von 15 Minuten stehen. Prüfe ihn neu oder wähle **Entwurf verwerfen**, um die 7 Minuten zu übernehmen. Dabei sendet PilotSuite keinen Befehl. Ein fester Wert und ein früherer Lauf bleiben unverändert.

Wenn im Zonenkopf **Labelprüfung im Haus offen** steht, kannst du direkt zum Prüfbericht springen. Er betrifft das gesamte Haus. Auch wenn in der aktuellen Zone keine Regel direkt zugeordnet ist, kann es passende vorhandene Regeln geben. Der Sprung allein startet keinen Abruf.

**Zuordnung prüfen** zeigt die Zahl unterschiedlicher Entitäten mit einem Hinweis für diese Zone. Öffne den Modulplan, wähle etwa den Nachlauftimer und kehre mit **Zurück zum Modulplan** zum selben Eintrag zurück. Bei der vertieften Prüfung bleiben angeheftete Geräte innerhalb der Sitzung erhalten, wenn Nutzer, Zonenbezug und Geräteidentität übereinstimmen.

Beim erneuten Öffnen innerhalb von 90 Sekunden kann PilotSuite auch Schalthelfer, HomeKit, Nachrichten, Lernen und weitere HA-Ansichten nach einem frischen Abgleich wieder anzeigen. Dienstansichten rufen erst auf deine Auswahl weitere Daten ab. Fehlt der letzte Schalthelfer, öffnet sich ein verfügbares Modul.

**Hausweite Labelprüfung unvollständig** erscheint unter **Verwalten** und **Verbindungen**, wenn ein Teil der Daten fehlt. Der Hinweis nennt die erreichte Abruf- oder Zeitgrenze und weist getrennt auf nicht auswertbare Daten hin. Jeder Abruf einer Regelkonfiguration und jeder zusätzliche Abruf einer gespeicherten Definition zählt einzeln. Die Grenze von 256 gilt für alle diese Abrufe im Haus zusammen. Eine Regel kann zwei Abrufe benötigen. PilotSuite überspringt das Nachlesen der gespeicherten Vorlage, wenn die Zonenbezüge einen Treffer bereits ausschließen. Bei noch nicht zugeordneten Regeln kann das passende Licht erst in der Vorlage stehen.

Klappe **Nicht auswertbar** auf, um die betroffenen Regel-IDs und den jeweiligen Grund zu sehen. Diese Liste gilt für das ganze Haus. Ein Timeout beim Lesen einer einzelnen gespeicherten Definition betrifft diesen Abruf. Bei einer unlesbaren Antwort bleibt der zugehörige Vorlagenbezug offen. **Nicht geprüft** zählt separat die wegen der Abruf- oder Zeitgrenze offenen Regeln. Ein Hinweis auf eine ungeklärte Regel bleibt von bestätigten Vorschlägen für die Zone getrennt.

Wenn die gesamte Prüfung oder das Lesen einer einzelnen gespeicherten Definition zu lange dauert und noch Abrufe frei sind, kannst du **Labelprüfung vertiefen** wählen. PilotSuite liest die Zonen neu ein. Die vertiefte Prüfung erhält einmal bis zu 25 Sekunden und pro gespeicherter Definition höchstens 5 Sekunden. Beim normalen Einstieg gelten insgesamt 7 Sekunden und meist 2 Sekunden pro Definition. Wenn mehrere Definitionen anstehen, kann eine bisher nicht zugeordnete Regel mit Melder und Licht aus derselben Zone sowie Helferbezug bis zu 4 Sekunden dieser Gesamtzeit nutzen. Das Laden des Inventars kann zusätzliche Zeit beanspruchen. Die vertiefte Prüfung ersetzt den vorherigen Stand. Eine verbleibende Grenze oder nicht auswertbare Meldung wird angezeigt. Labels, Helfer und Regeln bleiben unverändert.

Bei der Prüfung gespeicherter Definitionen haben Regeln ohne Zonenzuordnung Vorrang. Unter ihnen kommen zuerst solche mit direkten Bezügen zu Melder, Licht und Helfern. Nur bestätigte Zuordnungsbelege führen zu Vorschlägen. Eine Zone kann deshalb gleichzeitig **0 Regeln** und **Zuordnung prüfen** anzeigen. Prüfe die vorhandene Automation und ihre Helfer in HA, bevor du etwas neu anlegst.

Unter **Verwalten** führt **Label in HA prüfen** zur betroffenen Regel oder Entität. Prüfe dort die Zuordnung, bevor du ein Label setzt. Danach in PilotSuite die Zonen aktualisieren. Für Szenen kannst du eine vorbereitete Vorlage kopieren und über **Neue Szene in HA öffnen** im HA-Editor prüfen und selbst speichern.

## Öffnen

Aktualisiere den vorhandenen Eintrag **PilotSuite** im App-Store deines Home Assistant. Die Fassung verlangt bewusst die App-Berechtigung für die Core-API. Prüfe die Änderung vor dem Update und sichere die App. Nach dem Start öffnest du **PilotSuite** im HA-Menü mit deinem Administratorkonto. Eine HTTPS-Adresse, ein API-Schlüssel und eine zweite Anmeldung in PilotSuite entfallen.

Der vorherige Eintrag für die Adresse bleibt beim Update zulässig und wird ignoriert. Alte persönliche Freigaben kannst du in deinem HA-Profil widerrufen. Die App verbindet sich über ihren eigenen von HA vergebenen Zugang mit Core. Dieser bleibt im App-Prozess. Die bisherige Zusatzintegration ist für diesen Einstieg nicht erforderlich. Der alte persönliche Verbindungsordner wird weder importiert noch gelöscht.

Öffne den Eintrag mit dem **Gehirnsymbol**. Falls eine ältere Zusatzintegration auch ein Haussymbol zeigt, blende nur diesen alten Eintrag in der Seitenleiste aus. Ein bereits geöffnetes Fenster nach dem Update einmal neu laden. Eine Versionsanzeige bestätigt zunächst nur die Oberfläche. Erst wenn die ausgewählte Zone und ihre aktuellen Werte erscheinen, ist der Datenweg für diese Ansicht belegt.

### Vom Haus zum Gerät

**Habituszonen** öffnet die Hausübersicht mit allen Zonen. Wähle eine Kachel oder eine Zone im Dropdown unter dem Menüpunkt. Im Reiter **Brain** kannst du auch direkt in die gewünschte Region zoomen. Alle drei Wege führen zur selben Zone mit ihren Modulen und ihrem steuerbaren Brain-Segment. Falls die 3D-Ansicht fehlt, bleiben Dropdown und Kacheln verfügbar. Mit dem Pfeil daneben öffnest du die bereits ausgewählte Zone. Auf schmalen Bildschirmen steht die Auswahl neben **Menü**. **Alle Habituszonen** führt zurück zur selben Kachel. Im Menü markiert ein seitlicher Strich den aktuellen Bereich. Über **Zum Inhalt** erreichst du mit der Tastatur die zugehörige Überschrift. Unter **Verwalten** bestimmst du das Startmodul für die aktuelle Sitzung. HA bleibt für die Zonenlabels zuständig. Ein mehrfach zugeordnetes Gerät ist in jeder seiner Zonen sichtbar.

**Einschalten**, **Ausschalten**, **Pause** und **Fortsetzen** senden für ein unterstütztes Einzelgerät sofort den angezeigten Befehl. Auf der Gerätekarte bedienst du Licht, Schalter, Ventilatoren und Ein/Aus-Helfer direkt. Unterstützte Mediaplayer zeigen dort auch Pause oder Fortsetzen und einen Lautstärkeregler, sofern HA diese Funktionen meldet. Unter **Technische Details** findest du Kennungen, Herkunft und Aliasse. Die Entitäts-ID und die aktuelle Meldung bleiben sichtbar. Für eingeschaltete, dimmbare Lichter zeigt der Regler beim Ziehen den Zielwert. Loslassen übernimmt ihn direkt in der Zone, der Gerätekarte und im Brain. Pfeiltasten ändern die Helligkeit in Einerschritten. Escape bricht eine laufende Eingabe ab. Zum Ausschalten dient der eigene Schalter. Für die Lautstärke wählst du **Lautstärke einstellen**. Das Öffnen eines Geräts schaltet nichts. Bei einer Szene unter **Stimmung** prüfst du die Vorschau und bestätigst gesondert. Eine HA-Rückmeldung kann der tatsächlichen Gerätewirkung vorausgehen. Die persönliche Stimmungsauswahl startet keine Szene und keine Musik.

**Verbindungen** zeigt auch deaktivierte Automationen. In der Brain-Übersicht siehst du die eingerichteten Regelbezüge. Im Segment stehen grau gestrichelte Linien für konfigurierte Verbindungen und helle Striche für historische Zuordnungen. Gold kennzeichnet einen gemeldeten Regelstart für höchstens 20 Sekunden. Ein Start belegt weder den ausgeführten Zweig noch die Gerätewirkung. Wähle **Verwalten** und **Weitere Gerätezuordnungen prüfen**, um Vorschläge anhand desselben Geräts oder eines markierten HA-Bereichs zu sehen. Wenn eine bestehende Blueprint-Regel die Zone, ihren Melder und ihr Licht nennt, kann PilotSuite ein fehlendes Zonenlabel vorschlagen. Der Hinweis bestätigt keine Gerätezuordnung. Prüfe das Label in HA. Die App ändert dabei keine Tags und legt keine Automation an. Die Suche ist begrenzt. Ausbleibende Vorschläge belegen keine Lücke.

### Von der Präsenz zur passenden Aktion

1. Öffne **Habituszonen**, wähle deine Zone und dann **Verbindungen**. Unter **Zuordnung prüfen** siehst du die erkannten Lücken. Nennt eine Blueprint-Regel dieselbe Zone, deren Melder und Licht, kann PilotSuite auch auf einen bereits vorhandenen Nachlauftimer, eine Luxgrenze oder einen Helligkeitssensor ohne Zonenlabel hinweisen. Prüfe die genannten Entitäten in HA, ergänze dort bei Bedarf das Label und wähle **Zonen aktualisieren**.
2. Klappe den Regelpfad auf. Vergleiche die vorhandenen Bezüge und Helfer, auch bei deaktivierten Regeln. Bei einem direkt gebundenen Minutenhelfer kannst du eine oder zwei Minuten mehr oder weniger ausprobieren. Das ändert zuerst nur den Entwurf. Eine Änderung am gemeinsamen Helfer kann weitere Regeln betreffen. Ein separater Timer hat seinen eigenen gemeldeten Zustand.
3. Fehlen Quellen für die gewünschte Regel, öffne **Verwalten**. Wähle die passenden Sensoren der Teilbereiche und prüfe die vorgeschlagene Gruppe. Eine neue Präsenzgruppe ändert den Zonenanker nicht. Nach dem Anlegen kannst du die Gruppe bei vollständig gemeldeten Quellen in einer neuen Regel auswählen.
4. Öffne **Regel entwerfen & simulieren**. Wähle Präsenzbeginn oder -ende, eine Wartezeit, das Ziel und bei Bedarf den Luxsensor mit Grenze. Das optionale Zeitfenster gilt bei Prüfung der Bedingungen nach der Wartezeit in HA-Ortszeit. Von 22:00 bis 06:00 gilt ab 22:00 und endet um 06:00. Lass für den ganzen Tag beide Felder leer.
5. Bei Präsenzbeginn und **Licht an** kannst du zusätzlich ein vorhandenes Zonenskript auswählen, etwa für SoundCloud. Prüfe, was dieses Skript tut. HA fordert beide Zweige parallel an. Ob Musik spielt und das Licht an ist, erkennst du erst an den jeweiligen Meldungen.
6. Spiele das Beispiel durch, prüfe die Zusammenfassung und bestätige erst dann die gewünschte eigene HA-Regel. Nach dem Neuladen zeigen die zugehörigen Module und das Brain denselben konfigurierten Pfad. Ein Puls zeigt einen gemeldeten Regelstart. Welcher Zweig gelaufen ist, bleibt ohne eigenen Beleg offen.

Öffne am Licht **Szenenbezüge**, um zu den zugehörigen Szenen und ihren verknüpften Regeln zu springen. Auf der Szene führt **Szenenmitglieder** wieder zu den Geräten in dieser Zone. Ein Verweis öffnet die jeweilige Karte, ohne die Szene zu starten. **Zurück zur Auswahl** bringt dich zum Ausgangspunkt.

Unter **Stimmung & Musik → Lichtszene vorbereiten** kannst du ein bis 32 Lampen auswählen. Die Vorlage enthält den gemeldeten Schaltzustand und gegebenenfalls die native Helligkeit. Prüfe die Werte im HA-Szeneneditor und speichere dort als neue Szene. Füge bei Bedarf das Zonenlabel hinzu und aktualisiere die Zone. Farbe und Effekte sind nicht Bestandteil dieser Vorlage.

### Geräte, Sammelsensoren und Helfer in einer Zone

Beim Ausschalten mit Nachlauf nennen Simulation und Vorschau die tatsächlich gewählte Präsenzquelle. Auch wenn der Zonenanker schon wieder Präsenz meldet, kann eine andere, weiterhin freie Sammelpräsenz das Ausschalten auslösen. Ein erneutes Einschalten des Lichts allein stoppt die Wartezeit nicht.

Einen eindeutig zugeordneten **Zonenabschluss** erkennst du in der Skriptwahl. Wählst du ihn parallel zum Licht, weist die Vorschau auf ein mögliches erneutes Ausschalten hin. Prüfe vor der Übernahme, welche Geräte das Skript betrifft.

Wählst du im Regelentwurf ein Licht und ein paralleles Skript, siehst du vorhandene Regelbezüge zu beiden Zielen. Eine Regel, die beide nennt, erscheint einmal. Entfernst du das Skript aus dem Entwurf, bleibt der Vergleich für das Licht. Prüfe dabei deaktivierte Regeln und offene Zuordnungen. Eine Erwähnung im Regelpfad kann auch eine Bedingung sein. Ohne Treffer bleibt offen, ob weitere Automationen das Gerät steuern.

Bei einem eingebundenen Timer im Ruhezustand zeigt **Verbindungen** die gemeldete Dauer in ganzen Minuten und mögliche Abweichungen um eine oder zwei Minuten. Das sind Rechenbeispiele. Wie lange der Timer beim nächsten Start tatsächlich läuft, kann die Automation vorgeben.

Öffne **Geräte** oder wähle im Brain erst die Zone, dann ein Gerät und anschließend eine Entität. Klappe **Entitätsdetails** für weitere Angaben auf. Das gemeinsame HA-Gerät bestimmt die Gruppe. Einzelne Helfer und Sensoren ohne Gerät bleiben separat erreichbar. Klappe bei längeren Listen die passende Gruppe auf, etwa **Timer** oder **Zahlenhelfer · lx**. In der Automation findest du die zugehörigen Helfer direkt am Regelpfad. Beim Wechsel in eine andere Zone siehst du nur die dort zugeordneten Entitäten.

Öffne **Verwalten** und dort **Sammelsensoren & Helfer**. Wenn passende Einzelquellen vorliegen, kannst du einen Vorschlag prüfen und die Quellen aus den Teilbereichen anpassen. Für Präsenz genügt ein aktiver Melder. Für Helligkeit, Temperatur und Luftfeuchte wählst du bei gleicher Einheit Minimum, Maximum, Mittelwert oder Median. Prüfe die Auswahl mit **Vorschau prüfen** und bestätige erst dann **In HA anlegen**. Unter **HA-Sammelwerte** zeigt beispielsweise *2/3 Quellen*, dass bei einer Quelle die verwertbare Meldung fehlt. Ein Sammelwert ersetzt weder den Zonenanker noch eine vorhandene Raumreferenz.

Bei der Automation zeigt der Regelpfad, wo ein Wert verwendet wird. Du kannst einen Nachlauf in Minuten, eine Lichtschwelle in Lux, eine Lichtstärke in Prozent oder einen Timer anlegen. Neue Zahlenhelfer starten nach HA-Neustart mit ihrem Startwert. Prüfe vor dem Ändern eines Helfers, welche Regeln ihn noch verwenden. Wähle die passenden Zahlenhelfer beim Bearbeiten einer eigenen Präsenz- und Lichtregel aus. Erst mit dem Speichern der Regel gilt die Bindung. Das Anlegen eines Helfers allein verändert keine bestehende Automation.

Unter **Stimmung** kannst du für die aktuelle Zonenansicht einen Player und einen Wunsch auswählen. Die Auswahl endet bei der nächsten Aktualisierung. Ein SoundCloud-Hinweis in einem konfigurierten Schritt sagt nur aus, was dort vorgesehen ist. Den gemeldeten Wiedergabestatus siehst du am Player.

### Geräte unter weiteren Namen finden

Öffne **Gerät finden** in der ausgewählten Zone. Suche mit Name, HA-Alias oder Entitäts-ID. Gleichnamige Treffer unterscheiden sich an ihrer ID. **Mehrere Zonen** kennzeichnet gemeinsam genutzte Geräte. **Zurück zur Auswahl** führt von der Karte und nach dem Laden eines Messverlaufs wieder zum Treffer. Wenn dein bisheriger Treffer nach einer Eingabe wegfällt, führt **Zurück zur Auswahl** ins Suchfeld. Beim Zonenwechsel wird das Suchfeld geleert.

Die App liest zusätzliche Namen für bereits zugeordnete Entitäten in einer gemeinsamen Anfrage beim Laden der Zonen. Sie zeigt bis zu 16 Aliasse mit jeweils bis zu 180 Zeichen pro Entität. Fehlen die Angaben oder umfasst die Auswahl mehr als 1.024 geeignete Einträge, bleibt die Suche nach Name und ID verfügbar.

### Regelpfade und Meldungen lesen

Unter **Verbindungen** siehst du die Werte der in der Zone verknüpften Zahlenhelfer und den separat gemeldeten Timerzustand. Auch 0 Minuten sind ein gültiger Helferwert. Die konfigurierte Regeldauer kann davon abweichen. Steht beim Timer „nicht verfügbar“, bleibt sein Ende offen.

Im **Brain** kannst du direkt über einer Region hineinzoomen. Wähle eine Entität, um ihre verfügbaren Bedienelemente zu sehen. **Original in HA** öffnet die zugehörige Entitätskarte. Mit dem Mausrad oder **Minus** geht es schrittweise zurück. In der Zone kannst du das Segment drehen und die Ansicht über einem Gerät vergrößern. Ab 120 % in der Zonenansicht siehst du auch die untergeordneten Entitäten. Die feinen violettgrauen Linien verbinden Entitäten desselben Geräts. Gestrichelte Linien zeigen Regelbezüge. Die Schaltflächen erlauben die Bedienung ohne Ziehen. Die Kamera im großen Brain bleibt unabhängig. Unter **Verbindungen** und beim Regelpfad im Brain führen eindeutig zugeordnete Ziele direkt zur Auswahl. Die Auswahl allein schaltet kein Gerät. Nach einem direkten Schaltbefehl bleibt die Zone während des Datenabrufs sichtbar. Bei unveränderter Zuordnung kehrst du zur selben Stelle und zum bisherigen Blickwinkel zurück.

Das Brain verteilt die sichtbaren Regionen auf die zugeordneten Habituszonen. Jede Region behält ihre eigene Farbe. Die dazwischenliegenden Flächen übernehmen die Farbe der angrenzenden Regionen. Bei einem neuen HA-Start hellt die Region kurz auf. Der goldene Rand am Namen bleibt auch bei reduzierter Bewegung sichtbar.

Blau markiert eine Automation, für die Home Assistant gerade mindestens einen laufenden Durchlauf meldet. Der Hinweis kann schon beim Öffnen sichtbar sein. Fehlt diese Meldung, bleibt offen, ob die Automation noch läuft. Wenn der Tab verborgen ist, pausiert die Ansicht. Bei einer Rückkehr innerhalb von 90 Sekunden prüft PilotSuite zunächst den bisherigen Datenstand und lädt ihn bei Bedarf neu.

Im **Brain** zeigen türkise Regelpunkte eine aktivierte Regel. **Laufend laut HA** zeigt die von Home Assistant gemeldete Anzahl. Bei Regeln mit Warteschlange zählen wartende Läufe mit. Ein blauer Ring zeigt den gemeldeten Lauf am Regelpunkt oder am Skript selbst. Bei genau einem gemeldeten Lauf und einem eindeutigen linearen Pfad siehst du dessen Konfiguration hellblau gestrichelt. Endet die Laufmeldung, fällt diese Hervorhebung weg. Der Skriptstatus allein verrät weder die aufrufende Regel noch eine manuelle Übernahme. Welcher Zweig tatsächlich ausgeführt wurde, bleibt ohne gesonderte Meldung offen. Ein eingeschaltetes Licht trägt das Symbol und den Text **Ein**. **Schaltbar** weist auf eine verfügbare Bedienung hin. Helle gestrichelte Linien zeigen historische Bezüge. Türkis gepunktete Linien kennzeichnen eine aktuell belegte Beziehung. Gold am Regelpfad markiert einen gemeldeten HA-Start. Die tatsächliche Gerätewirkung bleibt offen, bis eine entsprechende Meldung vorliegt.

Violett kennzeichnet die Simulation. Bei deckungsgleichen Pfeilen bleibt der Regelpfad sichtbar und du liest die Vorschau als Text. Der Text bleibt auch beim Filtern der Modellpunkte erhalten. Zeitbedingungen und Wartezeiten ohne eigenen Ort stehen im Text des Regelpfads.

Unter **Lernen & Styx** zeigt der Vergleich von Licht und Präsenz, ab wann beide Meldereihen gemeinsam vorlagen. Die Rückkehrabstände beziehen sich auf die Zonenpräsenz. Nach einer freiwilligen Einschätzung kannst du denselben Vergleich erneut aufrufen. Überlappende Zeitfenster zählen nicht als unabhängige Beobachtungen. Bei fehlender gemeinsamer Ausgangsmeldung oder unklaren Verlaufsdaten kann „Spätere Beobachtung nicht bewertbar“ erscheinen. Die Einschätzung gilt nur in der offenen Ansicht und entfällt beim Schließen, Wechsel der Auswahl oder Aktualisieren der Zonen.

Auf dem iPhone kannst du PilotSuite auch über die lokale HA-Adresse im vertrauten WLAN öffnen. Wähle im HA-Menü **PilotSuite** und tippe auf **Zonen aktualisieren**. Kontrolliere, ob die Zonenauswahl und aktuelle Werte erscheinen. Du musst keine Adresse in PilotSuite eintragen. Verwende außerhalb deines Heimnetzes die sichere HA-Verbindung. HTTPS bleibt auch zuhause empfehlenswert, da lokales HTTP den Datenverkehr nicht verschlüsselt.

Bei verzögertem Start bleibt eine Statusmeldung sichtbar. **Erneut laden** öffnet die Oberfläche neu. Wenn „Beim Start fehlte die HA-App-Verbindung“ erscheint, kontrolliere die Version und die Zeile „HA app environment“ im App-Protokoll. „missing“ bedeutet, dass die App beim Start keine Verbindungsvorgabe erhielt. „present“ bestätigt die Übergabe. Die Antwort von Home Assistant wird gesondert geprüft. Bitte keine Schlüssel, Zugangsdaten oder vollständigen Protokolle veröffentlichen.

Laufende Automationen und unterstützte Zustandsmeldungen aktualisieren sich in der offenen Ansicht. Bei weiteren Änderungen liest PilotSuite die Zonen in einer ruhenden Ansicht höchstens einmal pro Minute automatisch neu ein. Du kannst jederzeit **Zonen aktualisieren** wählen. Schließe vorher einen offenen Entwurf ab.

Wenn die Zuordnung kurz nacheinander zweimal abläuft, blendet PilotSuite die veralteten Bedienelemente aus. Im offenen Tab versucht die App nach Ablauf der einminütigen Lesefrist einmal, die Ansicht neu zu laden. **Zonen aktualisieren** startet die Prüfung sofort. Nur bei passender Zuordnung kehrst du in dieselbe Zone zurück. Die App wiederholt dabei keine Befehle. Bei erneutem Abbruch aktualisiere manuell.

Schließt du die HA-Originalkarte, kehrt der Fokus zum auslösenden Knopf zurück, sofern du noch dieselbe Entität in derselben Ansicht geöffnet hast. Hast du inzwischen ein anderes Bedienelement gewählt, bleibt der Fokus dort.

Kehrst du nach einem kurzen Tabwechsel zurück, prüft PilotSuite zuerst die Meldungen. Hat HA bekannte Werte zusammen mit neuen Ereignissen erneut geliefert, kann die Ansicht sie direkt abgleichen. Bei widersprüchlichen Meldungen, Änderungen außerhalb des Live-Abgleichs oder einem abgelaufenen Datenstand liest PilotSuite den Hausstand neu ein.

Wenn der Ereignisabgleich unterbrochen wurde oder sich die Struktur der Hausdaten geändert hat, wähle **Zonen aktualisieren**. So lädt PilotSuite die aktuell gemeldeten Zuordnungen neu.

## Eine Zone auswählen

Wähle die **Habituszone**. Das gemeinsame Kennzeichen ist standardmäßig `habitus_zone`. Der jeweilige sichtbare binäre Anwesenheitssensor trägt es und sein Zonenlabel und meldet die Geräteklasse `occupancy` oder `presence`. Wenn HA Bereichslabels meldet, muss genau ein passendes Label des Sensors zu seinem eindeutigen Bereich gehören. Dasselbe Zonenlabel darf an mehreren HA-Bereichen stehen. Ein sichtbares Gerät erscheint in jeder Zone, deren Label an der Entität oder am zugehörigen Gerät steht. Dasselbe Label an Gerät und Entität ergibt nur einen Eintrag. Der Bereich allein ordnet kein Gerät zu. Automationen, Szenen und Skripte benötigen ihr eigenes Label. Ein geteilter Lautsprecher behält in allen Zonen seine HA-Identität. Temperatur und Feuchte richten sich nach den Sensorreferenzen des jeweiligen HA-Bereichs, der Geräteklasse und der Einheit. **Zonen aktualisieren** holt einen neuen Stand.

**Automationen**, **Szenen** und **Skripte** zeigen direkte Zuordnungen. Öffne den Regelpfad oder folge einem verknüpften Gerät. Pro Regel kann die Ansicht bis zu 192 Schritte darstellen. **Ausschnitt** bedeutet, dass PilotSuite nur einen Teil der Konfiguration oder der Beziehungen darstellen kann. **Auf 192 Schritte gekürzt** erscheint erst, wenn tatsächlich ein zusätzlicher Schritt an der Grenze entfällt. **Verzweigungen separat** zeigt Alternativen, ohne einen ausgeführten Zweig zu unterstellen. Nach einem vollständig erfassten Parallelblock siehst du die Verbindungen beider Zweige zum Folgeschritt auch dann, wenn davor eine Auswahl steht. Fehlt ein Teil dieses Blocks, bleibt die Zusammenführung offen. Die Bedingung **Auslöser prüfen** nennt die möglichen Schritte im selben Regelpfad. Mehrere Auslöser können dieselbe Kennung haben. MQTT-Nachrichten und HA-Ereignisse ohne eigene Entität erscheinen im Brain als Text. Wer sie ausgelöst hat, bleibt dabei offen. Fehlt im Ausschnitt ein früherer Auslöser, steht die abweichende Position in der HA-Liste am jeweiligen Schritt. Bei **Skript aufrufen und warten** wartet der aufrufende Zweig auf die Rückkehr aus dem Skript. Bei **Skript im Hintergrund starten** kann er schon vorher fortfahren. Beides beschreibt die Konfiguration. Ob das Skript tatsächlich gestartet wurde oder erfolgreich war, bleibt ohne Laufbeleg offen. Eine als Parameter übergebene Entität ist kein bestätigtes Schaltziel. Der Graph zeigt auslesbare Konfiguration. Dynamische Ziele und fehlende Definitionen bleiben offen. Aktiviert bedeutet, dass HA die Automation eingeschaltet meldet. Ob sie lief und ob eine Wirkung eintrat, sind getrennte Fragen.

**Helfer im Entwurf** bleiben mit ihrer HA-Entität verknüpft. Ändert sich der gewählte Wert, bleiben deine Eingaben erhalten. Wiederhole das Beispiel und prüfe die Regel vor dem Speichern erneut. Fehlt die Meldung, zeigt PilotSuite den Wert als offen.

**Letzten Lauf prüfen** liest auf Wunsch die jüngste von HA aufbewahrte Laufspur der Automation. Die Schaltfläche steht in der Regelkarte und bei eindeutig zugeordneten Prüfhinweisen. Du kannst die Karte auch über eine Linie im Brain öffnen. Das Öffnen allein startet keine Abfrage der Laufspur.

Prüfe zuerst Datum und Uhrzeit. Die Auslösernummer entspricht der Reihenfolge in dieser Regel. Bei einem Abbruch kann die letzte geprüfte Bedingung zum Beispiel „Bewegung · Ein gemeldet, Aus erwartet“ zeigen. Ein zuvor protokollierter Timerstart kann trotzdem im selben Lauf stehen. Der Ausschnitt zeigt bis zu sechs eindeutige Befehle für einzelne lokale Lichter, Schalter oder Timer. Ob das Gerät reagiert hat, prüfst du separat an der aktuellen Meldung und am Verlauf.

Wenn der jüngste Lauf noch aktiv ist, eine frühere Regelfassung verwendet oder keine passende Spur vorliegt, bleibt das Ergebnis offen. Für eine damalige Lichtschwelle lässt sich aus dem heutigen Helligkeitswert kein Grund ableiten. **Lauf schließen** entfernt den Ausschnitt. Für einen neuen Stand wählst du die Prüfung erneut.

Die Hausübersicht zählt Zonen mit bestätigter Meldung und macht fehlende Abdeckung sichtbar. Temperatur, Sollwerte, Medienquelle, Lautstärke und Stummschaltung stammen vom jeweiligen Gerät. Ein aktiver HA-Timer nennt seine geplante Endzeit, ein pausierter seine gemeldete Restdauer, soweit verfügbar. Die Regelwartezeit und der Timerstatus sind getrennte Angaben. Der Helligkeitsregler erscheint bei eingeschaltetem Licht mit gemeldeter Helligkeit. Er sendet den gewählten Wert von 1 bis 100 Prozent. Die Gerätemeldung zeigt anschließend den von Home Assistant zurückgegebenen Stand.

Am Diagramm steht bei Platz für eine kurze Beschriftung der letzte belegte Messwert mit Einheit und Messzeit. Die Uhrzeit ist in UTC angegeben. Eine spätere Messlücke lässt die Zusatzbeschriftung entfallen. Der letzte Messpunkt kann älter als der angezeigte aktuelle Zustand sein.

Im Regelpfad kennzeichnen **Wenn**, **Dann**, **Sonst** und nummerierte Varianten die konfigurierten Zweige. Welcher Zweig tatsächlich lief, lässt sich daraus allein nicht ablesen.

### Das Brain erkunden

In der Brain-Übersicht treten bei vielen Regeln die konfigurierten Verbindungen in den Hintergrund. Gold markiert einen gemeldeten Start, Blau eine laufende Automation. Beides allein sagt nichts über die Wirkung an einem Gerät aus.

Wähle im Menü **Brain**, tippe eine Region und dann einen Gerätepunkt an. Direkt am gewählten Punkt findest du je nach Gerät beispielsweise **Einschalten** oder **Ausschalten**. Der beschriftete Geräteknopf schaltet direkt. **Original in HA** öffnet die native Ansicht. Über **Zur Habituszone** erreichst du die klassische Steuerung. Eine bearbeitbare eigene Regel öffnest du dort mit **Anpassen und simulieren**. Eine deaktivierte Bestandsregel bleibt sichtbar.

1. Beim Öffnen erhalten eindeutig zugeordnete Habituszonen automatisch eine freie Region für dein Konto. Für weitere Zonen teilt PilotSuite die Grundformen im selben Gehirn auf. Jede zugeordnete Zone hat genau eine Region und eine eigene Farbe. Auch bei gleichzeitigen Starts bleibt die Grundfarbe im Puls sichtbar. Freie Flächen gehen an benachbarte Regionen. Vorhandene Zuordnungen bleiben erhalten, die Grenzen können sich verschieben. Mit **Brain anordnen** kannst du jede Position ändern. Mit **Ohne Form** entfernst du eine bisher belegte Zone aus dem Modell. Die Zone selbst und ihre Geräte bleiben in HA erhalten.
2. **Brain** öffnet die räumliche Ansicht. In der Gesamtansicht siehst du die Namen der zugeordneten Zonen und ihre konfigurierten Regelbezüge. Die Richtung der einzelnen Schritte erkennst du im Segment. Ziehen oder Pfeiltasten drehen das Modell. Zoome mit dem Mausrad über der gewünschten Region oder ziehe zwei Finger auseinander. Kleine Bewegungen vergrößern die Übersicht stufenlos. Sobald sich die Zone öffnet, verschwinden die Regionsnamen. Mit Plus und Minus lässt sich der Zoom auch per Tastatur verändern. Auch ohne WebGL bleibt die Zonenliste verfügbar.
3. Im Reiter **Brain** navigierst du vom Gesamtmodell zur Zone. In der Habituszone selbst erscheint nur das passende Teilsegment. Zuerst siehst du wichtige Geräte und Helfer. Ab 120 % werden die zugeordneten Entitäten einzeln sichtbar, abhängig vom Filter. Auch bei dicht benachbarten Punkten bleibt die Liste verfügbar. Bei mehreren möglichen Zielen wähle zuerst die gewünschte Entität. Eine Auswahl schaltet noch nichts.

4. Bei mehr als 24 Punkten zeigt die App zunächst die erkannten **Regelbezüge**, sofern vorhanden. **Alle** zeigt die ganze Zone. Du kannst nach Gerätetyp, Namen, Alias oder Entität filtern. Der Filter gilt für Punkte und Liste. Die Zugehörigkeit zu HA bleibt unverändert.
5. **Regel öffnen** führt zum Regelpfad. Gold steht für einen frischen HA-Start, Blau für eine laufende Automation und Grün für einen gemeldeten aktiven Zustand. Bei einem neu gemeldeten Start leuchten die zugehörige Region und der Regelpunkt kurz auf. Mit reduzierter Bewegung bleibt die Anzeige statisch. Der Ton kann weiterspielen, wenn die Automation beendet ist. Ein punktierter Übergang am gemeinsamen Helfer ist eine konfigurierte Beziehung, kein Beweis der Ursache. Ein Start kann auch manuell erfolgt sein. Nur tatsächlich gemeldete Zustände als Wirkung lesen, nie die ganze Kette aus einer einzelnen Meldung ableiten.

**Verlauf · 2 Stunden** lädt die gespeicherten Messpunkte in die geöffnete Gerätekarte. Die Kurve endet beim letzten aufgezeichneten Punkt. Neue Messwerte für Temperatur, Luftfeuchtigkeit und Helligkeit erscheinen bei eindeutiger Zuordnung direkt in der aktuellen Anzeige. Wenn sich Quelle oder Einheit ändern, muss die Zone neu eingelesen werden. Null ist ein Messwert. Lücken, mehrdeutige Zeitpunkte und geänderte Einheiten ergeben keine erfundenen Messungen. Der Zeitraum kann unvollständig sein. **Original in HA** und **In Home Assistant öffnen** rufen im eingebetteten Webfenster direkt die Karte dieser Entität auf. Schließe den Dialog, um bei der bisherigen Auswahl zu bleiben. Wenn das umgebende Fenster den direkten Dialog nicht unterstützt, öffnet sich die HA-Verknüpfung in einem eigenen Tab.

**Nach dem Wechsel des Reiters** prüft PilotSuite die aktuelle Zuordnung. Bei kurzen Pausen im selben Dokument bleiben Auswahl und Zoom bis zu 90 Sekunden erhalten. Wenn sich nur vollständig zuordenbare Live-Werte oder Laufzähler geändert haben, genügt der Abgleich der Meldungen. Bei weiteren Änderungen oder Lücken liest PilotSuite den Hausstand neu ein. Erzeugt HA die App-Ansicht neu, liest PilotSuite die Meldungen frisch ein. Für die Rückkehr zu einer Zone kann der Reiter bis zu 90 Sekunden lang eine an den aktuellen HA-Kontext gebundene Kennung und die Ansichtsart verwenden. Im Reiterspeicher stehen keine Messwerte, Namen, Zugangsdaten oder auszuführenden Befehle. Ist die Zuordnung inzwischen unklar, öffnet sich die Übersicht.

## Eigene Regeln

1. Öffne **Eigene Regeln** in der passenden Zone. Der bisherige Bestand bleibt erhalten. Prüfe die vorhandenen Automationen auf Überschneidungen.
2. Wähle Beginn oder Ende der Präsenz, die Mindestdauer in Minuten und eine Szene, ein Licht oder ein Skript. Null Minuten bedeutet sofort beim nächsten passenden Wechsel. Bei einem zugeordneten Helligkeitssensor ist eine Luxgrenze möglich.
3. **Regel prüfen** zeigt Auslöser, Dauer, Bedingung, Aktion und Zonenlabel. Der Entwurf hat keine Wirkung. Erst das Häkchen und **In HA anlegen und aktivieren** übergeben die neue Automation an HA. Sie kann danach ohne offenen Browser laufen. Wartezeiten können bei Neustart oder Neuladen verloren gehen.
4. Prüfe die neue Regel unter **Eigene Regeln** und in den HA-Automationen. Die App prüft die gespeicherte Definition und die Zonenbindung. Bei unklarer Rückmeldung prüfe zuerst in HA, ob die Automation schon gespeichert oder aktiv ist. Eine fehlende Zuordnung kann in HA durch das Zonenlabel ergänzt werden.

### Vom Gerät oder Brain zur Regel

- Bei einem Licht, Skript oder einer Szene führt **Regel für dieses Ziel entwerfen** zur gleichen Eingabe wie **Eigene Regeln**. Pro Zone, Präsenzwechsel und Ziel ist eine Regel vorgesehen. Das HA-Original und Sonderregeln bleiben erhalten.
- Öffne eine eigene Regel über **Anpassen und simulieren**. Du kannst Wartezeit, Luxbedingung und bei Licht auch die Richtung der Aktion ändern. Zone, Präsenzwechsel und Ziel bleiben gebunden. Extern veränderte, unvollständige oder mehrdeutige Regeln bleiben zur Ansicht im HA-Bestand.
- **Messwert fehlt** bedeutet, dass HA den zugeordneten Helligkeitssensor und die Einheit lx bestätigt, aber keinen aktuellen Wert meldet. Zum Simulieren kannst du selbst einen Beispielwert eingeben. Ein leeres Feld bleibt offen. Fehlt auch die eindeutige Zuordnung, zeigt der Regelpfad einen Hinweis. Prüfe den Sensor in HA und aktualisiere die Zone.
- **Beispiel durchspielen** zeigt lokal, wie weit das Beispiel durch Präsenz, Wartezeit, Helligkeit und Ziel kommt. Bei „unter 30 lx“ blockieren 30 lx bereits. 0 lx ist ein gültiger Messwert. Violett kennzeichnet bei der geöffneten eigenen Regel das Beispiel im Brain. Das Beispiel prüft weder laufende Ausführungen noch die Aktivierung in HA und schaltet nichts.
- Erst nach der Vorschau, dem Vergleich von bisheriger und neuer Definition und deiner Bestätigung versendet **Änderung in HA speichern** die Änderung. Bearbeite die Regel dabei nicht gleichzeitig in HA. Die App liest die bestätigte Fassung unmittelbar vor dem Speichern und prüft das Ergebnis erneut. HA bietet für diesen Vorgang keine atomare Versionssperre. Bei unklarer Rückmeldung zuerst die tatsächlich gespeicherte Regel in HA prüfen. Ein Neuladen kann laufende Wartezeiten beenden. Bei manueller YAML-Verwaltung kann die Funktion fehlen.

## Meine Zone und Beobachtungen

Mit dem **Stern** auf einer Gerätekarte oder am ausgewählten Punkt im Brain sammelst du Favoriten in **Meine Zone**. Ein ausgefüllter Stern markiert die Auswahl. Erneut drücken löst sie. Beim direkten Schalten bleibt der Stern erhalten, wenn Home Assistant dieselbe Ansicht, Zone und Entität bestätigt. Eine manuelle Aktualisierung oder neue Sitzung setzt die Auswahl zurück. Die persönliche Atmosphäre gilt bis zur nächsten Aktualisierung. Bei geteilten Playern siehst du die bestätigten Zonen. Lautstärke und Klangmodus lassen sich bei passender Gerätemeldung zur Prüfung auswählen. Ein Medienwunsch startet weder eine Szene noch eine Wiedergabe. Die Leistung in W ist eine Momentaufnahme. Ein Zählerstand in kWh allein sagt nichts über den Verbrauch in einer bestimmten Stunde aus.

**Wegkarte** vergleicht auf deine Auswahl hin bis zu sechs Stunden der HA-Historie geeigneter, eindeutig zugeordneter Bewegungsmelder. Zeitlich aufeinanderfolgende Impulse innerhalb von 45 Sekunden zeigen eine Richtung. Sie belegen weder eine Person noch deren Weg. Mehrfach zugeordnete Bewegungsmelder bleiben in den Gerätekarten sichtbar und sind für diesen Vergleich ausgeschlossen.

**Habitus** vergleicht auf Wunsch die letzten 15 Minuten von Zonenpräsenz und einem ausgewählten Licht. Zeitliche Nähe belegt keine Ursache und keine manuelle Bedienung. Lücken, Rückmeldungen und Was-wäre-wenn-Vergleiche ändern keine Regeln. Die Beobachtung kann als Kontext für eine ausdrücklich gestellte Frage an Styx dienen. Zeitraum und bekannte Lücken stehen bei der Auswertung. Deine Rückmeldung zur Prüffrage gilt nur für die aktuelle Ansicht.

**Vom Helfer zum Verlauf**. Bei einer eindeutig zugeordneten Ausschaltregel mit Minutenhelfer öffnet **Mit Präsenzverlauf vergleichen** die bestehende Lichtauswahl. Das gilt auch, wenn du den Helfer im Brain geöffnet hast. Das Licht ist bereits ausgewählt. Der Sprung ändert weder den Helfer noch die Regel. Erst **Präsenz und Licht vergleichen** lädt den Verlauf. Der gemeldete Istwert bildet die Vergleichsbasis. **Zurück zum Nachlaufhelfer** bringt dich mit deinem unveränderten Entwurf zurück. Bei einem geteilten Licht, uneindeutigen Zielen oder fehlendem Istwert entfällt die Vorwahl.

Bei **Sammelpräsenz** reagiert die Regel auf die ausgewiesene Präsenzgruppe. Eine andere Gruppe in derselben Zone kann dasselbe Licht unabhängig steuern. **Gemeinsames Aus** nennt die Leuchten, die derselbe eindeutige Lichtschritt zusammen ausschaltet. Ob zugleich die ganze Zone endet, hängt von der übrigen Regel ab. Beim Vergleich des Nachlaufs zählt nur die tatsächlich zugehörige Präsenzquelle.

**Nachlauf vergleichen** zeigt bei einer eindeutigen Ausschaltregel mit Minutenhelfer den Wert beim Öffnen des Vergleichs und die erlaubten Varianten um eine oder zwei Minuten. Ändert sich der Helfer inzwischen, bleibt dieser Ausgangswert erhalten. Öffne den Vergleich erneut, um mit dem neuen Wert zu rechnen. Bei einer Einschaltregel oder einer unklaren Zuordnung kannst du die Präsenzabstände mit einem eigenen Wert vergleichen. Die Vorschau in **Styx** übernimmt dieselben Zahlen aus dem geöffneten Vergleich. „6 min 1/2“ bedeutet, dass eine von zwei beobachteten Rückkehrzeiten unter sechs Minuten lag. Eine Rückkehr genau beim Ablauf zählt separat. Das Zeitmodell summiert pro vollständigem Abstand die Zeit bis zur Rückkehr oder bis zum Ablauf, je nachdem, was zuerst eintritt. Es vergleicht zwei Einstellungen an denselben Meldungen und zeigt die Differenz in Sekunden. Ob das Licht dabei angeblieben wäre, bleibt offen. Freie Vergleichswerte und deine Einschätzung bleiben lokal.

Bei einem Medienplayer können Titel und Interpret angezeigt werden. Bei Sonos erscheint der Gruppenkoordinator nur bei übereinstimmenden Meldungen der beteiligten Lautsprecher. **Gruppe offen** bedeutet, dass die Zusammensetzung ungeklärt ist. Die Zuordnung eines Players zu mehreren Habituszonen sagt nichts über seine Lautsprechergruppe aus.

In der Zone, der Gerätekarte und im Brain findest du bei Sonos dieselben Tasten. **Gruppe pausieren** und **Gruppe fortsetzen** wirken auf alle angezeigten Gruppenmitglieder. Du findest diese Tasten beim Gruppenkoordinator. Ob ein Titelwechsel möglich ist, hängt von der Quelle ab. Ändert sich die Zusammensetzung vor dem Senden, prüfe die Auswahl erneut. PilotSuite liest die Gruppe vor dem Befehl noch einmal ein. Eine Änderung in Sonos während der Ausführung bleibt möglich.

Der Regler für **Lautstärke** gilt nur für den gewählten Lautsprecher. Du kannst auch bei offener Gruppe seine Lautstärke ändern, wenn der Lautsprecher dafür einen gültigen Wert meldet. Wähle den gewünschten Wert und bestätige ihn am Regler.

Über **Standbild & Livebild** kommst du zur zugeordneten Kamera. **Standbild laden** ruft ein einzelnes Bild ab. **Standbild vergrößern** zeigt dieselbe Aufnahme mit bis zu 400 %. Verschiebe den Bildausschnitt durch Scrollen. Escape führt zum Standbild zurück. **Livebild öffnen** fordert erst im Detail Video an. Livevideo setzt eine passende HA-Kamera und HLS-Unterstützung im Browser voraus. Beim Schließen gibt die App den lokalen Player frei.

## Aktionen und Verlauf

Über **Home Assistant · Alle Entitäten, Verlauf und Aktionen** findest du auch Entitäten ohne Zonenlabel. Der Katalog stammt aus dem aktuellen HA-Bestand. Der Verlauf zeigt bis zu 500 Meldungen der letzten zwei Stunden. Die App abonniert die verfügbaren Core-Ereignisse über WebSocket, solange sie läuft. Sie hält Anzahl, Verbindungsstatus und letzten Ereignistyp im Arbeitsspeicher. **Bestand und Ereignisstand aktualisieren** zeigt den aktuellen Stand. Eine Unterbrechung kann Ereignisse kosten. Solange PilotSuite sichtbar ist, lösen bestätigte Automationsstarts bei zugeordneten Regeln direkt eine Meldung an die Ansicht aus. Die betroffene Region pulsiert kurz. Bei reduzierter Bewegung bleibt die Markierung statisch. Beim Verlassen der Seite pausiert die Anzeige. Nach dem Öffnen wird der Stand neu gelesen. Während du liest oder etwas bearbeitest, kannst du neue Daten über **Zonen aktualisieren** übernehmen. Speichere oder verwirf Entwürfe vorher.

Nur das aktive HA-Eigentümerkonto kann Aktionen bestätigen. Prüfe die konkrete HA-Aktion, das Ziel und die Daten vor jedem Ausführen. Nach der Auswahl einer Entität setzt **Als Aktionsziel übernehmen** das Ziel. Bei einer Szene ist die passende Aktion `scene.turn_on`. Für Aktionen ohne separates Ziel bleibt im Zielfeld `{}`. Manche Aktionen betreffen dann viele oder alle Geräte. Die App zeigt die von HA gemeldeten Felder an. HA entscheidet, welche Daten die Aktion akzeptiert.

Im allgemeinen HA-Aktionsformular führt **Vorschau prüfen** noch nichts aus. Erst **Jetzt in Home Assistant ausführen** sendet die angezeigte Aktion einmal an HA. Die Bestätigung gilt 60 Sekunden. HA führt die Aktion unter dem App-Konto aus. Eine HA-Antwort allein belegt keine physische Wirkung. Bei unklarer Antwort zuerst den Zustand in HA prüfen. Die App wiederholt den Befehl nicht automatisch.

## Styx

Öffne **Styx** in der ausgewählten Zone. Prüfe den sichtbaren Kontext. Ein ausdrücklich geöffneter Messverlauf ergänzt den aktuellen Wert um den letzten aufgezeichneten Messpunkt. Die beiden Zeitangaben beziehen sich jeweils auf die zugehörige Meldung. Bei einem Habitus-Vergleich siehst du die gemeinsame Ausgangsbasis, soweit bekannt, und bis zu drei gemeldete Lücken mit Uhrzeit. Der Hinweis auf ausgeblendete ältere Meldungen bezieht sich auf den Umfang des Ausschnitts. Bei „Auswahl gekürzt“ wurden ganze Belegzeilen ausgelassen. Erst **Styx fragen** sendet die gezeigte Auswahl und deine Frage. Antworten sind Einschätzungen. Bei einem Zonenwechsel wird der bisherige Kontext verworfen.

### Anbieter in der HA-App-Konfiguration wählen

1. Öffne in Home Assistant **Einstellungen → Apps → PilotSuite → Konfiguration**. Mit `bundled` und `none` läuft Styx weiter mit dem mitgelieferten Modell ohne externen Dienst. Das Zonenkennzeichen bleibt unverändert.
2. Wähle bei Bedarf einen anderen Anbieter. Trage Schlüssel ausschließlich in die dazugehörigen Passwortfelder der App ein. Speichere und starte die App neu. Veraltete Angaben aus früheren Verbindungen werden nicht automatisch als Zugang für einen anderen Dienst übernommen.
3. Öffne **Lernen & Styx** in deiner Zone. Prüfe Empfänger, mögliches Ausweichziel und sichtbare Hausdaten vor jeder Frage. Ändert sich die Auswahl oder der Fragetext, gilt die Bestätigung nicht mehr. Die Antwort nennt den tatsächlich verwendeten Dienst.

| Anbieter | Was du dafür brauchst |
|---|---|
| `hermes` | Beim vorhandenen [Hermes-Add-on](https://github.com/WolframRavenwolf/hermes-ha-addon/blob/v1.3.19/README.md) muss die API aktiv sein. Nutze das API-Passwort des Add-ons, das den Zugriff auf `https://homeassistant.local:8443` erlaubt. Der API-Aufruf benötigt keinen Benutzernamen. Die Modell-ID ist standardmäßig `hermes-agent`. Bei eigener Zertifizierungsstelle gehört das öffentliche CA-Zertifikat ins CA-Feld. Die Zertifikatsprüfung bleibt aktiv. |
| `ollama_local` | Serveradresse im privaten Netz, z. B. `http://ollama.local:11434`, und ein dort installiertes lokales Modell mit genauem Namen. Bei einem API-Schlüssel ist HTTPS erforderlich. Prüfe am Server selbst, dass das Modell lokal läuft. |
| `ollama_cloud` | Modellname und eigener Cloud-Schlüssel für [Ollama Cloud](https://docs.ollama.com/cloud). Die bestätigte Frage und der sichtbare Kontext können das Haus verlassen. |

Vor der Frage an Hermes prüft Styx, ob das gewählte Modell angeboten wird. Eine leere Liste bedeutet, dass das Modell fehlt. Enthält die Antwort doppelte JSON-Felder, ist die Liste nicht eindeutig. In beiden Fällen bleibt die Frage in PilotSuite.

**Hermes kann eigene Werkzeuge ausführen.** Prüfe die Konfiguration deines Agenten vor dem Verbinden. PilotSuite fordert eine Erklärung an und behandelt die Antwort als Text. Bei unbestätigter Verarbeitung durch den Agenten prüfe dessen Verlauf, bevor du erneut fragst. PilotSuite wiederholt eine solche Anfrage nicht automatisch. Wenn der Modellabruf scheitert, zeigt Styx je nach Befund einen Hinweis zur Zertifikatsprüfung, zum Zugriff, zur Modellliste oder zur Modellwahl. „Keine Frage an Hermes gesendet“ bezieht sich nur auf Hermes. Ein bestätigtes Ausweichziel kann die Frage erhalten. Bei einer unklaren Antwort nach Chatversand bleibt der Ausgang offen.

Als Ausweichziel kannst du das mitgelieferte Modell oder einen anderen eingerichteten Ollama-Dienst wählen. Verwende je Dienst eigene Schlüssel. Ohne Ausweichziel bleibt es bei dem gewählten Anbieter. Eine Konfiguration allein bestätigt noch keine Verbindung.

### Regeln, Module und Ereignisse

**Module verbinden** führt vom Modul zu den zugehörigen Regeln. Achte auf den Unterschied zwischen einer in der Regel fest eingetragenen Dauer, dem gemeldeten Zahlenhelfer und dem Timerzustand. Bei eindeutiger Zuordnung zeigt der Nachlaufvergleich unter **Habitus** die zulässigen Varianten um eine und zwei Minuten. Sie sind hypothetisch. Bei einer unklaren Grundlage bleibt die Wertung offen.

**Vom festen Wert zum Helfer** · Öffne in **Verbindungen** den Regelpfad und wähle beispielsweise **Dauer als Helfer vorbereiten**. Prüfe die Vorschau und bestätige die Anlage. Wenn Home Assistant die unveränderte Regel und den neuen Zahlenhelfer in derselben Zone bestätigt, stehen unter **Verwalten** beide Kennungen und der bisherige feste Wert. **Zum angelegten Helfer** öffnet die Karte. **Zur bestehenden Regel** zeigt die HA-Regel. Prüfe und ändere ihre Bindung bei Bedarf in Home Assistant. Bei einer bearbeitbaren eigenen Regel führt **Regel prüfen und anpassen** in den Editor. Die Anlage allein ersetzt keinen Wert und aktiviert keine Regel.

Möchtest du beim Entwerfen einer Regel einen fehlenden Zahlenhelfer ergänzen, prüfe und bestätige seine Anlage einzeln. Mit **Entwurf fortsetzen** kannst du danach im selben Fenster zur passenden Zone zurückkehren. Wähle den neuen Helfer ausdrücklich aus. Eine neue Regel braucht weiterhin die eigene Bestätigung. Die bloße Rückkehr schaltet kein Gerät.

In der Gesamtansicht leuchten bei einem frischen, bestätigten Start alle zugehörigen Regionen kurz golden auf. Blau steht für aktuell gemeldete Ausführungen. Bei einer Unterbrechung zählt eine frühere Meldung nicht als neuer Start. Ist die bisherige Ansicht abgelaufen, liest PilotSuite die Zuordnung einmal neu ein. Bei wiederholtem Abbruch nutze **Zonen aktualisieren**. Keine Aktion wird erneut ausgelöst.

### Interne REST-Schnittstelle

Unter **Weitere HA-Ansichten** erhältst du über **PilotSuite · API-Referenz (JSON)** die OpenAPI-Beschreibung der im App-Fenster verwendeten Schnittstelle. Sie läuft über den bestehenden HA-Ingress. Es gibt keinen zusätzlichen offenen Port und keinen eigenen allgemeinen PilotSuite-Schlüssel für externe Clients. Die Anbieterschlüssel für Styx dienen nur dem jeweiligen Modelldienst.
