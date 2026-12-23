# PilotSuite-Speicherpunkte in der nativen Wartung

Die App bleibt Eigentümerin ihrer lokalen Konfigurations-Speicherpunkte. Ihre
bestehende Ingress-Route `GET /api/v1/maintenance/savepoint-summary`
liefert nur Anzahl, Anzahl nicht lesbarer Einträge und den letzten geprüften
Zeitpunkt. Sie gibt keine Konfiguration, Schlüssel, Dateipfade oder IDs aus.
Die Route ist keine Schnittstelle für Home-Assistant-Sicherungen, Profile oder
Wiederherstellung.

## Integration in das Haus-Panel

- Platz: **Einstellungen → Wartung**, eigener Container vor dem Link zur
  App-Verwaltung. **Version und Sicherungen** bleibt getrennt.
- Die Oberfläche liest erst auf Klick. Bei fehlender Verbindung gibt es keinen
  Aufruf und keine scheinbar bestätigte Null. Bei Ansichts- oder Benutzerwechsel
  muss eine laufende Antwort verworfen werden.
- Ein Adapter darf ausschließlich den bekannten PilotSuite-App-Eintrag und die
  obige feste Route verwenden. Die App muss laufen. Verwende nur Home Assistants
  regulären, für den aktuellen Nutzer autorisierten Ingress-Weg. Keine neuen
  Dauer-Zugangsdaten, keine direkte Container-Adresse, kein freier Proxy und
  kein zweiter Login. Keine Sitzung oder App-Adresse auf der Oberfläche ausgeben.
- Ohne eine nachgewiesene Ingress-Unterstützung bleibt der Adapter aus. Die
  Wartungsseite oder das Vorhandensein des Supervisor beweisen allein weder
  Zugriff noch einen verfügbaren Speicherpunkt.
- Ein Test mit isoliertem Supervisor und App muss Zugriff, fehlerhaften oder
  fehlenden App-Eintrag, verweigerten Nutzer, Ansichtswechsel und fehlende
  Schreibzugriffe nachweisen. Erst dann an das Haus-Panel anschließen.

Wiederherstellen und Anlegen bleiben eigenständige Funktionen. Dieser
Lesepfad führt keines davon aus. Alte gespeicherte Testläufe oder eine Übernahme
der App-Daten sind keine Voraussetzung für die native Vorschau.

## Prüfnachweis und offene Grenze

Isoliert geprüft: App-Antwort ohne Inhaltsdaten und Schreibmethode; feste
Leseadresse ohne automatischen Abruf; WebKit bei 320 Pixeln für den gemeinsamen
Anzeige- und Lesetest, samt nicht verfügbarer Route, entfallender Anzahl und
erhaltenem Tastaturfokus. Die Rollenwechseltests verwenden bewusst Simulation.
Kein echter Supervisor ist damit nachgewiesen; der Adapter wird nicht als
native Standardfunktion aktiviert.

## Gemeinsamer Nachweis für rein lesende App-Karten

Der Ingress-Code von Core 2026.12.2 prüft beim Lesen der App-Information und
beim Anlegen einer Ingress-Sitzung den zugelassenen Nutzer. Das zeigt, wie
Home Assistant sein eigenes App-Panel öffnet, aber noch nicht, dass eine
native Haus-Karte denselben unterstützten Weg ohne zweite Oberfläche nutzen
kann. Eine App-Adresse allein ist keine autorisierte Sitzung.

Vor Aktivierung der Speicherpunkt- oder Profilkarte ist mit einem isolierten
Supervisor zu prüfen, dass der Abruf als derselbe Nutzer funktioniert, eine
abweichende oder fehlende App abgelehnt wird und eine erneute Anmeldung
weder heimlich ausgelöst noch vorgetäuscht wird. Beim Lesefehler bleiben die
nativen Zoneneinstellungen benutzbar. Keine private Login- oder
Browser-Sitzung lesen, speichern oder kopieren. Fehlt der Nachweis, bleibt
die jeweilige Karte unverbunden; der vorhandene App-Einstieg bleibt verfügbar.

## Exakter Sitzungsnachweis und nächste Abnahme

Die gepinnten Core-Quellen `homeassistant/components/hassio/websocket_api.py`
und `ingress.py` sind für 2026.12.2 und 2026.12.3 byte-identisch. Der normale
Home-Assistant-Frontend-Vertrag verwendet `supervisor/ingress/info` für den
konkreten Slug, mit Rückgabe von Slug, Laufstatus und `ingress_url` (nach der
Core-Zugriffsprüfung). `supervisor/ingress/session` erzeugt eine neue Sitzung
für `connection.user.id`. Der offizielle Frontend-Helfer ist Teil seines
internen Bundle-Moduls; er schreibt die zurückgegebene Sitzungskennung als
Cookie für den gemeinsamen Pfad `/api/hassio_ingress/`, SameSite Strict und
bei HTTPS Secure. Eine zugelassene App-Adresse oder ein eingeloggter
Core-WebSocket ist für sich genommen keine Ingress-Sitzung. Ein Custom Panel
erhält keinen dokumentierten öffentlichen Aufruf dieses internen
Frontend-Helfers.

Supervisor 2026.12.4 `supervisor/api/ingress.py` prüft das Ingress-Cookie,
löst den App-Token lokal auf und prüft das Panel-Admin-Recht. Die Ingress-
Benutzerzuordnung kann aber aus dem Supervisor-Cache kommen; das Cookie ist
nicht an die aktuell angezeigte native Oberfläche oder genau einen App-Pfad
gebunden. Ein gleich-originiger Abruf, der ein vorhandenes Cookie automatisch
mitsendet, darf deshalb nicht ohne weitere Prüfung als die aktuelle native
Person gelten. Die App muss den tatsächlich vom Supervisor bestätigten
menschlichen Nutzer mit dem erwarteten aktuellen nativen Nutzer abgleichen
und dessen aktuelle Admin-Berechtigung unabhängig vor und nach dem Lesen
prüfen. Die jetzige native Karte ist nicht aktiv. Kein Auslesen, Kopieren,
Setzen oder Erneuern eines Cookies oder manueller Sitzungsschlüssel; kein
Aufruf einer allgemeinen Supervisor- oder App-Proxy-Schnittstelle.

Eine isolierte, vollständig laufende Supervisor-Installation ist in der
aktuellen lokalen Entwicklungsumgebung nicht nachgewiesen (kein Docker-/
Podman-Executor; offizielle Supervisor-Tests benötigten nicht vorhandenen
DBus-Zugang). Deshalb bleibt reale Ingress-Autorisierung und die native
Freischaltung offen. Die kleinste nächste Abnahme ist der bestehende exakte
GET mit einer bereits regulär autorisierten Ingress-Sitzung und unabhängig
bestätigter identischer nativer Person, einschließlich Fall ohne Cookie,
fremder vorheriger Sitzung und aktueller Rollenentziehung. Kein zweiter
Login und kein Fenster. Falls dieser Weg nur über eigenes Setzen oder
Übernehmen von Sitzungsdaten erreichbar ist, bleibt er aus: der bereits
geplante fest gebundene Discovery-/TLS-Datenkanal kann einen dedizierten
nur lesenden, authentifizierten Metadatenvertrag tragen. Der derzeitige
öffentliche, rein statische Presentation-Publisher darf dafür nicht einfach
um private App-Speicherpunkte erweitert werden; auch die Gegenstelle muss
positiv autorisiert und die aktuelle native Person an den engen Lesevorgang
gebunden sein.

Die getrennte, nicht im App-Router registrierte Kandidatenfunktion
`savepoint_native_bridge.actor_bound_summary` und der weiterhin nicht im
nativen Panel angeschlossene Reader prüfen diesen Vertrag testbar:
Der Reader sendet nur die erwartete aktuelle Ingress-Person als
Korrelationsheader `X-PilotSuite-Expected-Actor`. Die Funktion vertraut dem
Header nicht als Autorisierung: Sie verlangt den vom bestehenden,
festen Supervisor-Peer bestätigten gleichen menschlichen Nutzer und den
bereits geprüften Core-Admin-Nachweis vor und nach dem Lesen. Nur dann
liefert sie die begrenzte Zusammenfassung und `actor_bound: true`, ohne
Personen-ID. Das normale vorhandene App-GET bleibt unverändert; eine
ungebundene Antwort wird vom Kandidaten-Reader nicht als native Evidenz
angezeigt. Der Kandidat setzt, liest oder erneuert keine Sitzung. Die
Integration in den App-Router und das native Panel bleiben bis zum
isolierten tatsächlichen Supervisor-End-to-End-Nachweis aus.

## Getrennter mTLS-Kandidat für denselben nativen Bedienweg

Der isolierte Kandidat `stable_private_maintenance` prüft einen alternativen
eng begrenzten Gerätekanal, ohne Home-Assistant-Ingress-Cookie und ohne neue
Oberfläche. Der vorhandene unveränderte öffentliche Publisher liefert
weiterhin nur seine statischen versionierten Deskriptoren. Ausschließlich
die ausdrücklich im Test gestartete Kandidaten-Factory ergänzt dessen TLS-
Kontext um eine separat vertraute Client-CA (`CERT_OPTIONAL`): ohne Client-
Zertifikat bleiben die öffentlichen Lesewege verfügbar, der neue feste
private Pfad `/private/v1/maintenance/savepoint-summary` verweigert hingegen
jeden Zugriff ohne das exakt unabhängig eingeschriebene Client-Leaf-Zertifikat.
Ein fremdes Zertifikat derselben CA reicht nicht. Eine nicht vertraute CA
scheitert bereits beim TLS-Handshake. Der private Pfad ist nur GET, ohne
Cookie, Authorization, Actor-Header, Datenkörper, Query, generischen Proxy
oder Wiederherstellung; App-Instanz, Installationskennung, Server- und Client-
Fingerprint sowie Client-CA bilden eine exakte Enrollment-Revision. Der
aktuelle Enrollment-Stand muss vor und nach der App-Abfrage unverändert sein.
Die Antwort enthält nur die zugehörige Instanz/Revision und die begrenzten
Speicherpunkt-Metadaten; die native WS-Projektion gibt nur die Metadaten aus.

Der native Kandidat prüft die bereits unabhängig bestätigte Server-CA und den
kanonischen Hostnamen sowie den exakten Server-Leaf-Fingerprint nach dem
TLS-Verbindungsaufbau und vor dem einzigen GET. Er akzeptiert ausschließlich
sein lokal bereitgestelltes Client-Zertifikat und den zugehörigen Schlüssel
in einem eigenen privaten 0700-Verzeichnis mit 0600-Dateien, ohne Symlinks,
Fremdeigentümer oder automatische Erneuerung. Der aktuelle authentifizierte
menschliche Core-Admin, die konkrete native Verbindung, Workspace-Freigabe,
aktuelle Maschinenbindung und private Enrollment-Revision werden vor und nach
jedem expliziten Abruf überprüft. Die App erhält weder die Actor-ID noch einen
Home-Assistant-Token oder Browser-Cookie. Keine Wiederholung oder Umschaltung.
Eine abgegebene TLS-Anfrage kann nachträglich nicht ungesendet werden; ein
nach Rollenwechsel oder Enrollment-Änderung zurückkommendes Ergebnis wird
verworfen. Eine explizite Rotation verwirft die alten Freigaben; sie wird
nicht aus einem Discovery-Payload, einer App-Antwort oder einem Zeitablauf
abgeleitet.

`check_core_private_maintenance_mtls.py` verbindet einen realen isolierten
Core-Mensch-/Admin-WebSocket mit dem tatsächlich gestarteten App-Publisher
und echten lokalen TLS-Zertifikaten. Maschinen-Enrollment und internes DNS
sind dabei bewusst simuliert; keine Produktionsschlüssel, kein realer
Supervisor und kein tatsächlich installierter App-Updateweg. Der Test prüft
auch alte/fremde Client-Zertifikate, fehlende Client-Zertifikate, falschen
Server-Pin, fremde App-Identität, aktuelle Rollenentziehung während der TLS-
Antwort und die gezielte Rotation bei unveränderter Core-Sitzung. Der
öffentliche Deskriptorpfad bleibt ohne Client-Zertifikat gültig. Dies belegt
die eng begrenzte transportseitige Sicherheitsgrenze, **nicht** das sichere
Enrollment oder die Installation auf dem Zielsystem. Die Kandidatenmodule
haben keine Produktionsregistrierung oder Startup-Hooks; es gibt keine
native UI-Freischaltung. Ein einmaliger, separat autorisierter Enrollment-
und Schlüsselverwaltungsweg mit wechselseitiger Installationserkennung,
Widerruf/Verlust und Wiederherstellung muss noch konkret am echten Supervisor
und einem tatsächlich geladenen nativen Host nachgewiesen werden.

## Einmalige öffentliche Enrollment-Vorbereitung (weiterhin Kandidat)

Der nächste, bewusst nicht angeschlossene Vertrag löst die manuelle
Metadaten-Zuordnung testbar, ohne ein zweites PilotSuite-Panel zu erzeugen.
`stable_private_enrollment.prepare_offer` leitet aus einer bereits vorhandenen
lokalen nativen Client-CA und dem zugehörigen, tatsächlich passenden privaten
Client-Zertifikat/Schlüssel eine **einzige öffentliche** JSON-Zeile ab. Sie
enthält Protokoll, Installations- und App-Instanzkennung, den separat
bestätigten Server-Leaf-Fingerprint, öffentliche Client-CA und Fingerprints
sowie die exakte Enrollment-Revision. Kein privater Schlüssel, Schlüsselpfad,
HA-Token, Cookie oder Benutzerbezug ist Bestandteil der Zeile. Die vorhandene
native Maschinenbindung und die Client-Zertifikatskette/EKU/Gültigkeit werden
geprüft. Der Kandidat erzeugt keinen Schlüssel und vertraut keinen aus dem
Browser oder App-Discovery übergebenen Dateipfaden.

Für die vorhandene App-Konfiguration ist eine spätere kleine, optionale
Schema-Erweiterung denkbar (noch **nicht** in der Produktionsmanifestdatei):

```yaml
private_maintenance_public_binding: str?
private_maintenance_confirmed_revision: "match(^$|^[0-9a-f]{64}$)"
```

Beide Werte sind öffentlich, die zweite getrennte Eingabe muss die unabhängig
verglichene Revision bestätigen. Der Kandidaten-Parser akzeptiert nur die
exakt definierte öffentliche Zeile im kanonischen `options.json`, verwirft
fremde/zusätzliche/duplizierte Felder, falsche Fingerprints und fehlende
Bestätigung; andere vorhandene App-Optionen bleiben unberührt. Es gibt keinen
App-Endpunkt zum Ändern der Optionen, keine automatische Pairing-Anfrage und
keinen Supervisor-Admin-Token. Die bestehenden App-Optionen enthalten diese
Felder heute noch nicht und der normale App-Start registriert den privaten
Publisher weiterhin nicht.

**Wichtig: tatsächliche Supervisor-Semantik.** Im gepinnten Supervisor
2026.12.4 speichert `supervisor/api/apps.py:options` die validierten Nutzer-
Optionen über `app.save_persist()`. `supervisor/apps/app.py:write_options`
schreibt das App-`options.json`, und der konkrete Aufruf dafür liegt im
App-Startpfad. Das Speichern der Optionsseite allein ist also kein Beleg,
dass eine laufende App die geänderte Enrollment-Revision schon besitzt oder
widerrufen hat. Bei einer einmaligen Einrichtung oder Rotation ist ein App-
Stop/Start (kein Core-Neustart) zu bestätigen und die neue Option tatsächlich
zurückzulesen. Ein bewusst widerrufenes natives Enrollment sperrt den
nativen Leseweg unmittelbar; die App-seitige alte Maschinenfreigabe bleibt
bis zum tatsächlichen Empfang/Neustart bzw. Stilllegen des privaten Listeners
potenziell nutzbar. Es darf kein automatischer Neustart aus einer bloßen
Optionenprüfung ausgelöst werden. Ein absichtlicher Rückgriff auf alte App-
Optionen darf eine retired Maschinenfreigabe nicht wieder eröffnen. Die
folgende getrennte App-Retirement-Sperre prüft dies mit einem dauerhaften
lokalen Datensatz, aber noch ohne produktive Aktivierung.

Der native `EnrollmentStore` nutzt den regulären privaten, atomar
schreibenden Home-Assistant-Store und bindet eine einzige öffentliche
Enrollment-Aufzeichnung an die vorhandene Maschinenbindungsrevision. Eine
explizite aktuelle menschliche native Admin-Sitzung, die genaue vorherige
Revision (CAS) und die bestätigte Kandidatenrevision sind erforderlich.
Rotation und Widerruf halten einen begrenzten Satz retireder Revisionen
zurück, damit eine alte native Maschinenfreigabe nicht wiederholt oder
unbemerkt erneut eingeschrieben werden kann. Die Aufzeichnung enthält keine
privaten Schlüssel. Vor und nach Änderungen bleibt die aktuelle native
Workspace-/Maschinenautorität erforderlich. Der Kandidat hat keinen
Produktions-WebSocket, keinen zusätzlichen Config-Entry und keinen neuen
Seitenleisteneinstieg. Eine spätere Einmal-Einrichtung kann in der vorhandenen
nativen Wartung mit einer gezielten Admin-Aktion erfolgen; ein generischer
Config-Flow über Discovery allein belegt keine konkrete aktuelle Person.
Das echte Einrichten/Schützen der lokalen privaten Schlüssel, ein sicheres
Backup-/Verlustkonzept und deren kontrollierter Lebenszyklus bleiben offen.

`check_core_private_maintenance_enrollment.py` nutzt einen echten isolierten
Core-Mensch-/Admin-WebSocket samt realem atomarem Store, simulierte
Supervisor-gelieferte Optionsdatei und den realen mTLS-App-Kandidaten. Falsche
Rolle, Bestätigung, Revision, erneute/retired native Freigabe und ungültige
App-Option werden abgelehnt. Nach bestätigter beidseitiger Freigabe, Rotation
mit App-Listener-Neustart und Widerruf bleibt der bisherige öffentliche
no-cert Deskriptor erhältlich; nur die feste private Zusammenfassung wird
gezielt gelesen. Kein Core-Neustart im Test. Das Ergebnis belegt den engen
Vertrag, aber weder eine installierte App-Optionsschema-Erweiterung noch
einen realen Supervisor-Optionsauftrag, einen bereits vorhandenen Schlüssel
auf dem Zielsystem oder eine produktiv gekoppelte PilotSuite. Diese müssen
vor einer Freigabe mit dem einen unterstützten nativen Installationskanal
verifiziert werden.


### App-seitiger dauerhafter Retirement-Zaun (Kandidat)

`stable_private_retirement` speichert genau einen privaten, atomar
aktualisierten Metadatensatz im bestehenden App-Datenverzeichnis: aktuelle
öffentliche Revision und Client-Leaf-Fingerprint, Generation, gebundene
App-Instanz/Installation und bis zu 32 retirede Einträge. Keine zweite
Datenbank, keine Client-CA oder Schlüsselkopie. Der vorhandene Stil aus
privatem Dateien-Schreiben der App (exklusive temporäre 0600-Datei, fsync,
atomarer Austausch) wird genutzt und durch ein `flock` und Verzeichnis-fsync
abgesichert; das Verzeichnis ist 0700 und nur im App-Besitz. Kein automatischer
Ersatz eines fehlenden oder beschädigten Datensatzes im bestehenden
Retirement-Verzeichnis. Die ausdrücklich angeforderte erstmalige Anlage,
Rotation oder Sperre erfordert die genaue vorige Generation/Revision und
bestätigte aktuelle Optionsrevision. Die erstmalige Anlage ist eine
**eigene** Einrichtungsentscheidung, nicht eine automatische Folge fehlender
Dateien: ein vollständig verlorenes/veraltetes Gesamtbackup kann sonst nicht
von einer Erstinstallation unterschieden werden.

Die Optionsdatei allein kann weder freigeben noch eine Rotation bewirken.
Der private Listener liest nur, wenn aktuell gelieferte öffentliche Optionen,
der langlebige aktive Eintrag, exakte App-Instanz und Server-Leaf übereinstimmen.
Eine Rotation retiret sowohl Revision als auch Client-Leaf, sodass der alte
Client auch unter einer anderen behaupteten Revision nicht erneut bestätigt
werden kann. Eine Sperre ist unabhängig von der nativen Store-Freigabe wirksam,
sobald die App die ausdrücklich freigegebene Ledger-Änderung vorgenommen hat.
Der private Kandidat-Listener kann über diesen aktuellen Datensatz gesperrt
werden; der unveränderte öffentliche no-cert Deskriptor bleibt davon getrennt.
Auch ein Neustartversuch mit tatsächlich alten Optionsbytes kann den alten
Client nicht erneut zulassen. Fehlendes oder defektes Ledger führt nicht zur
automatischen Wiederherstellung. Ein vollständig zurückgespieltes App-Backup,
das **auch** den Retirement-Datensatz und TLS-Identität auf einen älteren
Stand zurücksetzt, kann innerhalb dieses Datensatzes allein nicht zuverlässig
erkannt werden; hierfür bleibt eine unabhängig aktuelle native Retirementsperre
und ein bewusst überprüfter Wiederherstellungs-/Neu-Enrollment-Prozess nötig.
Die Standard-Anforderung eines tatsächlichen Supervisor-/App-Optionsstarts,
aktueller Benutzerautorisierung für die App-seitige Freigabe und sichere
Schlüsselverwaltung bleibt unverändert offen. Es gibt keine Produktions-
Registrierung, kein automatisches Ledger-Setup und keine UI-Freischaltung.

Der isolierte Core/mTLS-Test `check_core_private_maintenance_enrollment.py`
prüft zusätzlich den wieder eingespielten alten Optionsstand bei einem
rotierten App-Ledger, verweigerte alte App-Factory, aktuelle App-Sperre trotz
noch gültiger nativer Freigabe, alte CAS-Werte, Verlust/Beschädigung innerhalb
des bestehenden privaten Verzeichnisses und exklusiven gleichzeitigen Zugriff.
Er nutzt echte lokale TLS-Zertifikate, echten isolierten nativen Core-Admin
und dessen bestehenden Store, aber simulierte Supervisor-Optionsdatei;
keine produktive Installation oder Freigabe wird dadurch bestätigt.
