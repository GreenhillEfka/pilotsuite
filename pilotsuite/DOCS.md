# PilotSuite configuration

> Dokumentation für PilotSuite 0.1.0-alpha.145. Ob die App angeboten wird, installiert
> ist und läuft, prüfst du in Home Assistant. Ein GitHub-Tag ersetzt diesen Abgleich nicht.

## Installation aus dem offiziellen GitHub-App-Repository

- Voraussetzung: Home Assistant OS auf `x86_64` (`amd64`), Mindest-Core 2026.12.3. Für die direkte App-Anbindung ist vorläufig die Kombination **Home Assistant Core 2026.12.3 und Supervisor 2026.12.4** zugelassen. Die tatsächliche durchgängige HAOS-/Ingress-Abnahme ist noch offen; eine andere Patchversion kann bis zur Kompatibilitätsprüfung eine neutrale Ansicht ergeben. Die Mindestversion im Manifest ist keine Freigabe beliebiger neuerer Kombinationen. Supervisor baut die App aus Quellcode. Basisimage und gepinnte Python-Abhängigkeiten benötigen HTTPS-Zugriff auf die im Dockerfile und Lock benannten Herausgeber. ARM ist für diese Version nicht unterstützt.
- **Installieren:** Einstellungen → Apps → App installieren → Menü **Repositories** → `https://github.com/GreenhillEfka/pilotsuite` hinzufügen, falls nicht vorhanden. **PilotSuite** wählen und die angebotene Version mit dem zugehörigen GitHub-Release vergleichen. Auto-Update aus lassen; **Starten** manuell. Am iPhone in der Home-Assistant-App **Seitenleiste → PilotSuite** öffnen. Öffne die eine PilotSuite-App mit Brain-Symbol in der bereits vorhandenen Home-Assistant-Sitzung. Der direkte App-Weg braucht keine separate PilotSuite-Native-Integration und keine zweite Anmeldung. Wenn die bestehende HA-Sitzung, die aktuelle Zuordnung oder die zugelassene Host-Kombination nicht bestätigt werden kann, bleibt die Ansicht neutral und zeigt die aktuell zugelassene Kombination an. Keinen Atlas-Schlüssel eingeben.
- **Aktualisieren:** stabilen Repo-Endpunkt und Slug behalten. PilotSuite stellt nur geprüfte höhere Versionen bereit. Der Betriebsowner aktualisiert nach Sicherung ausschließlich diese App via HA, kontrolliert danach Version, Start und Ingress. Vor einem Home-Assistant-Update die unterstützte direkte App-Kombination prüfen; bei einer noch nicht zugelassenen Version bleibt die App bis zur gesonderten Bestätigung ohne Gerätezugriff. Die historische native Core-Integration ist keine Voraussetzung für die direkte App und wird durch ein Supervisor-App-Update weder installiert noch entfernt. Ein getrennt vorhandener Legacy-Stand und dessen Rückweg werden gesondert behandelt. Veröffentlichte alte Revisionen bleiben unverändert. Ein Rückweg mit altem Code braucht ein passendes App-only-Backup samt Daten; keine migrierte SQLite-Datei in einer älteren App öffnen.
- **Sicherheit:** Ingress intern `8099`, kein veröffentlichter Hostport. Admin-Panel, TCP-Peer-Schranke und AppArmor bleiben aktiv. `homeassistant_api` wird für die vorgesehenen HA-Datenzugriffe benötigt; technisch ist der Core-Proxytoken administrativ und kein Read-only-Token. Kein Supervisor-Verwaltungszugang aus der App. AppArmor schützt Betriebssystemressourcen, nicht einzelne HA-API-Aktionen. Der separat sichtbare HA-Sicherheitswert ist eine Konfigurationsbewertung; derzeit wird kein eigenes, ungeprüftes AppArmor-Profil ausgeliefert. Öffnen, Lesen und Vorschau lösen keine Geräteaktion aus. Nur ausdrücklich ausgelöste, aktuell berechtigte und bestätigte native Bedien-, Originaleditor- und Freigabepfade dürfen Änderungen durchführen. Die Übernahme eines vorhandenen Zonenende-Skripts ergänzt ausschließlich bereits registrierte, genau erforderliche Rollen und eine persönliche aktuelle Freigabe nach separater Bestätigung; sie startet kein Skript. Es gibt keine allgemeine Schreib- oder Ausführungsfreigabe. Die Schaltfläche für HA-Apps führt nicht zur alten Store-App.

### Kompatibilität der direkten App erweitern

Die aktuelle exakte Paarprüfung ist eine vorläufige konservative Grenze, kein langfristiges Ziel, jedes HA-Patchupdate zu sperren. Nutze die bestehenden reproduzierbaren Stock-Core-/Supervisor-/Ingress-Prüfungen auch für weitere konkrete Paare: übereinstimmende `/info`- und Core-WebSocket-Version, normaler `auth_required`/`auth_ok`-Handshake, aktuell aktiver menschlicher Administrator aus `config/auth/list`, tatsächlicher gleich-originiger HA-App-Frame und bestehende HA-Sitzung mit gleicher Actor-/Socket-Identität, exakt geladene App-Generation, `auth/current_user`, vier bestätigte Registry-Subscriptions vor den drei zugelassenen Bestandsabfragen, echte ausgewählte Geräte-/Originalpfade und Entzug bei Rechte-, Registry-, Frame- oder Sitzungsverlust. Auch Store-Update, Start und Wiederherstellung auf demselben App-Slug müssen real geprüft werden. Keine neue Testengine, kein zweiter Login, keine zusätzliche PilotSuite-Integration und keine lockere Wildcard-Versionsfreigabe. Erst nach solchen belastbaren Nachweisen kann die unterstützte Matrix bewusst erweitert beziehungsweise auf belegte Capability-/Protokollverträge statt unnötiger Patchkopplung gestützt werden.

## Konfiguration: Was gehört wohin?

**Home Assistant → Einstellungen → Apps → PilotSuite → Konfiguration** ist die einzige Schreibstelle für die App-Optionen. `config.yaml` definiert Standardwerte und Schema; der Supervisor validiert die Eingaben und stellt sie beim App-Start in `/data/options.json` bereit. Nach dem Speichern die **PilotSuite-App** neu starten (nicht ganz Home Assistant). [Offizielle Anleitung zu App-Optionen](https://contributors.home-assistant.io/apps/guides/options/#read-the-options)

**Hermes (lokal):** In der App-Konfiguration steht die HTTPS-Adresse `https://homeassistant.local:8443` bereits unter **Hermes (lokal) · HTTPS-Adresse**. Das eigene Hermes Access Password in **Hermes (lokal) · API-Passwort** (`styx_hermes_catalog_key`) eingeben; leer bedeutet nicht eingerichtet. Ein bereits gespeichertes Passwort nicht ersetzen, wenn es unverändert bleiben soll. Nicht das getrennte Assist-Feld verwenden. Bei privater CA ausschließlich das öffentliche PEM-Zertifikat unter **Erweitert · Hermes (lokal): öffentliches CA-Zertifikat** eintragen; die Hostnamenprüfung bleibt verpflichtend. Nach Speichern und App-Neustart in der bestehenden PilotSuite-App unter **Einstellungen → PilotSuite & Verbindung → Styx → Online-Zugänge → Hermes Agent (lokal)** bewusst **Modellliste testen** wählen. Die Styx-Einstellungen öffnen in derselben App; **Zurück zu PilotSuite** führt zur vorherigen Einstellungsansicht. Die feste HTTPS-Adresse ist noch kein Beleg für Erreichbarkeit oder Zertifikat. Der Test prüft die Administratorberechtigung auf den unterstützten Supervisor-/Core-Versionen und nur den HTTPS-Modellkatalog, keine Chatantwort. Der manuelle Hermes-Chat bleibt bis zum bestätigten durchgängigen Sitzungsnachweis gesperrt. Keine automatische Hermes-Abfrage. Das Passwortschema maskiert, verschlüsselt die Supervisor-Option jedoch nicht; Sicherungen geschützt aufbewahren.

| Ebene / Einstellung | Maßgebliche Quelle und Standard | Änderung und Neustart |
|---|---|---|
| HA-Betrieb: App-Start, Ingress und Sicherung | Supervisor und App-Manifest: manueller Start als Paketstandard, Admin-Ingress intern auf `8099`, kein Hostport, kalte App-Sicherung. | Start/Stopp und native Sicherung ausschließlich in HA; keine zweite Betriebssteuerung in PilotSuite. |
| HA-Betrieb: `log_level` | Supervisor; `info`. Erlaubt: `trace`, `debug`, `info`, `warning`, `error`; für Diagnose kurzzeitig `debug`. | Änderung in HA, wirksam beim nächsten App-Start. |
| HA-Betrieb: `refresh_interval_seconds` | Supervisor; `30` s zwischen Vollabgleichen, erlaubt 10–3600 s. | Änderung in HA, wirksam beim nächsten App-Start. |
| HA-Betrieb: `audit_retention` | Supervisor; 5000 lokale Audit-Einträge, erlaubt 100–50000. Betrifft nicht den HA-Recorder. | Änderung in HA, Obergrenze ab nächstem App-Start; keine Zusage sofortiger Bereinigung. |
| HA-Ersteinrichtung: `golden_zone_area_ids` | Supervisor; `[]`, keine pauschale Zonenanlage. | Nur beim erstmaligen Einrichten relevant. Ändert vorhandene Zonen auch nach App-Neustart nicht. |
| HA-Quellenbetrieb: `product_atlas_manifest_sha256` | Supervisor; leer, also aus. Nur für die dafür freigegebene lokale Publikation `atlas-product/publication.json`; kein Passwort. | Separat geprüfte Option beim App-Start laden; weder ein externer Leser noch ein Zugriffsrecht wird eingerichtet. |
| HA-Quellenbetrieb: `product_run_catalog_sha256` und `product_run_instance_id` | Supervisor; beide leer, also aus. Pin für `reviewed-product-runs.json` plus erwartete Kennung; kein Instanznachweis. | Beim App-Start geladen. Selbst mit Pin bleibt der Laufabruf ohne autoritative Bindung an HA-Instanz und Registry gesperrt. |
| Nachlaufprüfung: `follow_on_review_sha256` | Standardmäßig leer. Bindet die lokal geprüfte Datei `reviewed-follow-on.json` an die aktuelle Regel, Zonenrevision und feste Dauer. | Liefert nur eine Empfehlung; kein Start, keine Änderung, kein automatisches Lernen. |
| PilotSuite global: Farbschema und Dichte | Browser-Einstellungen von PilotSuite; System / großzügig. | In PilotSuite ändern, sofort wirksam und im selben Browser gespeichert. Kein App-Neustart und keine Synchronisierung mit anderen Browsern. |
| PilotSuite global: fachliche Regeln, die für alle Zonen gelten würden | Kein entsprechender globaler Regler für Licht, Nachlauf, Audio oder Lernfreigabe in diesem Stand. | Keine neuen globalen Vorgaben oder pauschalen Freigaben. |
| Habitus-Zone: Mitglieder, Rollen, Funktionsbindungen und Lernfreigabe | PilotSuite-Zonenprofil im lokalen Datenspeicher; ohne bestätigte Bindung kein neuer Zugriff, Lernen aus ohne Freigabe. | Explizit in der jeweiligen Zone und nur im freigegebenen Pfad speichern; kein App-Neustart, kein nativer Befehl dadurch. |
| Habitus-Zone: nativer Lichtgrenzwert, Nachlauf und Sonos | Vorhandener HA-Helper bzw. native Regel; maßgeblich sind belegter aktueller Wert und tatsächliche Verbraucher, kein PilotSuite-Default. | In diesem Stand kein nativer Schreibpfad dafür. Folgearbeit W39 / `t_e588e917` klärt den ersten Lichtwert; kein Ersatzwert und keine zweite Automation. |

**Rücklesen:** In PilotSuite unter **Versionen · Speicherpunkte · Rescue → Wirksame App-Optionen** stehen die geladenen Werte für Protokollstufe, Vollabgleich und Audit-Obergrenze. **Status neu lesen** fragt nur den laufenden Prozess ab. Der Abschnitt zeigt weder unübernommene Änderungen aus Home Assistant noch Quell-Pins, Bereichslisten oder Zugangsdaten.

**Belege und Wissen:** In der Seitenleiste **PilotSuite** öffnen, dann **Laufinspektor, Styx und Wissensatlas**. Der Laufinspektor und Styx zeigen bei der Abfrage einer gespeicherten Zone in dieser Fassung eine Beleglücke: Der mitgelieferte Adapter kann den Laufkatalog nicht autoritativ an die laufende HA-Instanz und Registry binden. Es werden keine auswählbaren historischen Läufe, Recorder-Ersatzbelege oder Z07-Nachweise versprochen.

**Styx-Textchat:** Im selben PilotSuite-Panel **Mit Styx chatten** öffnen. Das App-Image enthält Ollama und drei CPU-Modelle: `qwen3:4b-instruct-2507-q4_K_M` (empfohlen für Offline-Assist) sowie die kleineren Modelle `qwen3:0.6b` und `qwen2.5:1.5b`. Styx erhält nur die aktuell eingegebene Frage, keine Hausdaten und keine Steuerwerkzeuge. Kein Konto, separater Dienst oder Cloud-Ersatz. Ist das gewählte Modell nicht erreichbar, meldet der Chat den Ausfall statt ein anderes Modell zu wählen.

**Wissensatlas:** **Geprüfte PilotSuite-Quellen öffnen** → **PilotSuite-Quellen lesen**. Die Ansicht zeigt nur bestätigte, ausdrücklich in der Publikation aufgeführte Originale. Bei Ausfall bleiben die Eingänge zu Hirnkarte und lokaler Hilfe nutzbar; kein alter Beleg bleibt stehen. Richtung nur **Atlas ← PilotSuite**. Der externe Atlas-Gegenpart braucht einen getrennt verifizierten privaten Lesekanal; dieser ist nicht standardmäßig angebunden. Nie einen Atlas-Key im Browser eingeben oder Quellen der Gegenrichtung freischalten. Die folgenden Funktionsbeschreibungen nennen auch vorgeprüfte Wege, deren Ausführung im kanonischen Profil gesperrt ist.

**Fehlerhilfe:** App fehlt → GitHub-Erreichbarkeit, exakte Repository-URL, Supervisor-Protokoll und Architektur prüfen. Build scheitert → App-Protokoll und Zugriff auf gepinnte Quellen prüfen, nicht den Schutzmodus abschalten. Kein Ingress → prüfen, dass die richtige App gestartet ist, mit HA-Admin öffnen und App-/Supervisor-Protokoll lesen. Fehlende Daten → „Quellen und Rechte“ prüfen; keine Beispieldaten einsetzen. Teile bei einer Fehlermeldung nur Release-Version, Commit, betroffenen Schritt und bereinigte Logs. Keine Haushaltsdaten oder Zugangsdaten veröffentlichen.

## Current product: Habitus zone structure

**Nativer Zonen-Editor:** Bei tatsächlich geladener, kompatibler nativer
Anbindung findest du den geprüften Bedienweg zum Hinzufügen vorhandener Entitäten
und zum Lesen der Original-HA-Labels in PilotSuite unter **Dokumentation → Zonen,
Geräte und Labels**. Er benötigt Administratorrechte, eine konkrete Vorschau und
bewusstes Speichern. Der folgende ältere App-Konfigurationsweg ist davon getrennt;
eine App-Aktualisierung allein bestätigt keine aktualisierte native Anbindung.

Open **Habituszonen**, then **Zone bearbeiten** to select areas and import a manual
zone label or plan a new one. Device labels bring their entities. Select members
and Habitus display roles; saving preserves existing runtime and analysis choices.
New members do not gain analysis or control authority.

Under **Vorhandene Licht- und Sound-Cloud**, link a zone to the already installed
HA light group, positive automation opt-in and shutdown script. Where a native
Sonos player is confirmed, also link the existing presence opt-in, zone switch,
favorite selector and optional daytime-volume setting. The editor stores stable
HA identities, not a second lighting or media engine. The zone documentation
shows each link and a fresh identity check. A missing or changed link needs
review; saving these references never switches lights, joins speakers or enables
automatic playback. For an existing tagged zone, **Aktuelle HA-Rollen statt
Vorschlägen übernehmen** replaces only untouched type suggestions with the roles
actually observed in HA; saved/manual choices stay as they were.

Under **Zonendokumentation**, use **Mit Home Assistant prüfen** for fresh readback.
Missing, renamed, extra or conflicting members stay visible. A successful dated
structure check does not attest physical presence or device control. Export the
documentation as JSON if needed. This release does not apply or roll back HA label
changes. Old module links now lead to the structural overview.
Existing module settings and runtime processes remain preserved in the background.

The following capability descriptions include retained backend features that are
currently hidden and are not part of this structural setup workflow.

## Habituszonen einrichten (Alpha.72)

In **Zone → Einrichtung** Name und physische Bereiche wählen. Vorhandene manuelle
Zonenlabels können samt Geräte-/Entitätsmitgliedern importiert werden; alternativ
ein neues Label zunächst planen. Rollen und relevante Analysequellen in derselben
Ansicht prüfen und einmal speichern. Mitgliedschaft allein aktiviert keine Analyse
und keine Steuerung. Physische Bereiche und fremde Labels bleiben erhalten.

Beim erneuten Öffnen zeigt der Mitgliederbestand umbenannte, deaktivierte oder
nicht eindeutig aufgelöste Identitäten. Eine Umbenennung zeigt die neue technische
ID, behält aber die gespeicherte Zuordnung. Solche Einträge zuerst prüfen; es wird
kein Ersatz angelegt und keine Bindung automatisch umgestellt. Die Angaben stammen
aus dem geladenen HA-Register und sagen nichts über aktuelle Anwesenheit aus.

**Zonenlabels abgleichen** zeigt den konkreten HA-Änderungsplan. Ein neues Label und
seine Mitglieder werden gemeinsam bestätigt. Erst bestätigte Anlage und Rücklesen
binden die tatsächliche HA-ID. Bei unklarem Ergebnis den gespeicherten Plan prüfen;
nicht durch einen zweiten Auftrag oder gleichnamigen Ersatz umgehen.

Die **Einrichtungsschritte** führen anschließend zu Präsenzquellen/Nachlauf und
zum bestehenden HA-Status. Eindeutige Quellen können in leere Bestandszuordnungen
vorbefüllt werden; erst Speichern übernimmt sie. Bestehende Automationen bleiben
zuständig. Fehlende eigene Ausgangshelfer samt passenden Labels lassen sich im
vorhandenen Paketplan prüfen. Anlage und Veröffentlichung sind getrennte Schritte.

**Lichtvergleich konfigurieren** verwendet dieselbe eigene Zonenpräsenz. Leuchten,
geeignete Außen-Luxquelle, gewünschte Stimmung, Grenzen und Bedienpause festlegen;
Feinparameter sind aufklappbar. Fehlende oder unklare Quellen ergeben keine
Abschaltfreigabe. Die Vorschläge schalten nichts; aktive Lichtsteuerung und die
Übernahme vorhandener Automationen sind noch nicht Bestandteil dieses Moduls.
Der ältere Schattenvergleich ist dafür nicht erforderlich.
Lichtgruppen und einzelne Mitglieder dürfen sich nicht überschneiden. Eine gewählte
Gruppe umfasst die Beobachtung ihrer bekannten Mitglieder, nicht zusätzliche
Präsenzquellen oder Schaltziele. Auch eine Änderung nur eines Mitglieds startet die
Bedienpause. Unklare Mitglieder verhindern Vorschläge; geänderte Mitgliedschaft oder
Identität erfordert erneute Prüfung. Unaufgelöste Gruppen werden begründet abgelehnt.

## Zoneninstanz: Präsenz, Daten & Ordnung

In Zonenmodule/Konfiguration/Verläufe erscheint die neue Zoneninstanz. Relevanz erlaubt
die neue Live- und historische Zustandsauswertung ohne weitere Datenfreigabe. Aktive
Zonen erhalten zunächst automatische24h-Pakete; ältere Intervalle bleiben frei auswählbar.
Der Konfigurator trennt Dauerpräsenz, Bewegungsimpuls und Nutzungsindiz. Innerhalb
einer Abdeckungsgruppe verhindern unbekannte erforderliche Quellen einen Frei-Status,
auch wenn eine andere Quelle frei meldet. Der HA-Ausgang
erfordert einen expliziten eigenen Helferplan; Erstellung allein veröffentlicht nichts.
Ein vorhandener kanonischer Anwesenheitssensor wird nicht dupliziert oder übernommen.
Anzeigenamen und Habitus-Rollenlabels lassen sich mit Plan und Rücknahme vereinheitlichen.
Technische Entity-ID-Migration ist noch gesperrt. Alte Lernfelder sind Kompatibilitätsdaten,
keine Berechtigungsbedingung dieses neuen Zonenpfads.


## Lichtvorschau nach einer Unterbrechung (Alpha.65)

Unter **Zone → Diagnose → Beleuchtung** zeigt die bestehende Lichtvorschau feste
Testszenarien, keine Haussteuerung. „Helligkeitsquelle fällt aus und kehrt zurück“
verdeutlicht: Nach fehlenden Daten, manueller Sperre oder unklarer/freier Präsenz
muss sich das Helligkeitsband erneut stabilisieren. Die Unterbrechung zählt nicht
als Beobachtungszeit; der Mindestabstand zum letzten Vorschlag bleibt bestehen.
Die Vorschau liest keine Haushaltswerte, speichert nichts und schaltet keine Leuchte.

## Vorhandene Automationen weiterverwenden (Alpha.66)

Unter **Bestehende Anwesenheitssteuerung → Übernahme vorhandener Automationen prüfen**
zeigt dieselbe Bestandsprüfung direkte Bezüge, bestehende Steuerung, Verbraucher und
gemischte Logik. Die anschließende Übersicht nennt unveränderte Verantwortung und
offene Verhaltens-/Rückwegprüfungen. Bestehende Schreiber sind kein Grund, bewährte
Automationen neu zu bauen. Eine leere Suche oder passende Struktur belegt aber keine
Übernahmebereitschaft. Noch keine ausführbare Automationsänderung oder Steuerungsübergabe;
keine automatische Deaktivierung und kein zusätzlich angelegter Controller.

The workspace adds no Home Assistant execution capability or permission. Existing
bounded helper/presence APIs are separate from this UX release; a structural diagram
or ready source card is not execution approval or proof of correct runtime behavior.
The workspace does not activate presence control or take over an automation.

## Vorhandene Anwesenheitssteuerung verbinden (Alpha.61)

In der Zonenansicht **Vorhandenen Bestand verbinden** öffnen, dann **Bestand &
Zuordnungen laden**. Raumstatus/Boolean, Nachlauftimer und öffentlichen Binärsensor
(`occupancy`/`presence`) auswählen; bestehende Automationen bei Bedarf ergänzen.
Speichern ändert nur die Zuordnung. Bestehende Automationen steuern unverändert weiter.
Zurück in der Zonenansicht stehen deren Zustände, gemeldete Timerfrist und Vergleich
mit PilotSuites unabhängiger Bewertung. Fehlende Teile bleiben ausdrücklich offen.

**Übernahme vorhandener Automationen prüfen** unterscheidet Status-/Timer-Schreiber,
Status-Verbraucher und gemischte Logik. Die datierte Strukturprüfung ist keine
laufende Überwachung und keine vollständige Verbrauchersuche. Weder ein Timer in
`idle` noch unbekannte Daten bedeuten frei. PilotSuite schreibt keine bestehenden
Helfer/Automationen; die Zeiten im Präsenzkonfigurator ändern keinen Bestandsnachlauf.

## Bestand & Ordnung (seit Alpha.32)

Unter **Werkzeuge → Bestand & Ordnung → Bestand & Zuordnungen laden** wird der
aktuelle globale Register-/Zustandsbestand angezeigt, auch Helfer ohne HA-Bereich.
Vorhandene Automationen auswählen und analysieren: direkte Referenzen, Timer-Events,
statische Template-Referenzen und for-Nachläufe werden mit Fundstellen gezeigt.
Automatische Hinweise können manuell übernommen oder ersetzt werden. Speichern ändert
nur das Funktionsprofil im bestehenden ContextStore; keine Lernfreigabe oder Steuerung.

**Einheitliche Namen** erstellt einen dauerhaften Plan für ausgewählte gebundene Helfer.
Erst die ausdrückliche Planbestätigung ändert deren Anzeigenamen. Entity-IDs, Labels,
Bereiche, Werte und Automationskonfigurationen werden nicht verändert. Geteilte Helfer,
Identitätswechsel und geänderte Ausgangsnamen blockieren eine einseitige Bereinigung.
Vorherige Anzeigenamen stehen im Plan. Eine Rücknahme erfordert eine neue Vorschau
und Bestätigung; spätere fremde Änderungen werden nicht überschrieben. Unklare
Antworten werden nicht blind wiederholt. Ein Plan ist keine atomare HA/SQLite-Transaktion.

Reparaturstellen und technische Ziel-IDs können geprüft werden. Automationsreparatur
und technische ID-Migration sind in diesem Paket **nicht ausführbar**: ausgewählte
Automationen liefern keine vollständige Abdeckung aller Verbraucher. Anzeigenamen-
basierte Vorlagen und Sprachassistenten können auch bei reiner Namensbereinigung
betroffen sein. Prüfe die Vorschau vor der Freigabe.

Die ältere Präsenz-Aktivierungs-API ist bis zur gesonderten Abnahme der Timer-Ereignisse
und Zuständigkeitsübergabe gesperrt. Eine Funktionszuordnung aktiviert sie nicht.
Details: `docs/ORGANIZATION_AND_MIGRATION.md`.

Ab Alpha.37 zeigt dieselbe ausdrückliche Bestandsanalyse zusätzlich konservative
Prüfhinweise für Präsenzabläufe. Sie markiert, wenn ein geschlossenes Zugangselement
einen strukturell erkannten Raumstatus ausschalten kann oder ein Nachlauftimer nur
beim Zustandswechsel zu aktiver Bewegung erneuert wird. Das sind fachliche Fragen,
keine Laufzeit-, Fehler- oder Sicherheitsbeweise. Dynamische oder nicht eindeutig
zugeordnete Zweige bleiben offen. Die Ansicht ändert keine HA-Automation.

## Workspace navigation

Alpha.31 opens the Cockpit. Use Zonenmodule for source diagrams, Konfiguration for
existing zone/role forms with filters and a change preview, Verläufe for the existing
explicit history queries, Werkbank for evidence/drafts/reviews and System for display
preferences. On phones the same navigation appears at the bottom. A full-page view
remains available via `#ps-all`; it does not bypass permissions.

Appearance settings are stored only in this browser (theme, density, ID visibility,
last workspace); no household states, entity IDs or draft content go into this cache.
Navigating away from an open edit is blocked until it is saved or cancelled. Searches
and filters do not uncheck hidden sources. Diagrams do not imply control activation.
Alpha.62 removes the obsolete navigation warning after the presence editor finishes
saving/reloading or is discarded. Pending requests, failed saves and other drafts
keep the guard; unrelated notices are not cleared. No automatic navigation follows.

## First start

After starting, open the Web UI and confirm:

- Home Assistant connector: connected
- World snapshot: areas, entities, and states present
- No Habitus zone is created automatically when the start area list is empty.
- Runtime mode: `presence_adoption_review`; workspace navigation grants no authority
- Release: `0.1.0-alpha.145`

In **Habituszonen** erscheinen bestätigte native Zuordnungen ohne Anlage eines zweiten Profils. Eine eindeutig gebundene gespeicherte Zone kann **Lernstatus öffnen**; dieser Einstieg zeigt nur den gespeicherten Zustand, er erteilt keine Einwilligung. Eine bestätigte Lux-Quelle kann auch **0 lx** anzeigen; daraus entstehen weder Ausleuchtungs-Prozent noch eine Lichtzahl. Ohne autoritative Laufquelle zeigen **Styx** und **Laufinspektor** eine Beleglücke statt Beispieldaten.

## Habitus zones and entity selection

Each Habitus zone has a visible tab. Select a tab to see only that zone's entity
choices, evaluation, suggestions and observations. Use **Name / Bereiche bearbeiten**
to rename it or tick HA-area sources (e.g. Bad and Toilette).

For a new zone: **+ Neue Zone** → name and area checkboxes → **Zone speichern** →
select relevant entities → **Auswahl speichern** → **Auswertung starten**.
The same button pauses an active zone without losing its choices. Save or discard
pending entity edits before switching tabs or starting/pausing. Only confirmed relevant entities are evaluated. There is no automatic selection bypass. An active zone with
no suitable selected observations is explicitly shown as having no observations.
Neutral zones report observation/data quality; they do not claim learned habits.

Existing `golden_zone_area_ids` are imported once into persistent zones. After that,
use the zone editor for source changes; changing bootstrap options does not replace
stored definitions. Missing sources and temporarily absent entities preserve saved
choices. Export provides a reviewable JSON copy; import is not implemented.

Before updating, create a PilotSuite-only backup. SQLite schema migrations back up
older databases automatically. For downgrade recovery restore the previous App and
its data from the pre-update backup; do not open a newer schema with older code.


## Roles and opt-in activity learning (alpha.7)

Open a zone tab. Candidate/relevant/unreviewed/ignored/evaluated counts are separate.
Entity choices and raw neurons are collapsible. Under **Rollen / Lernfreigabe
bearbeiten**, check one or more confirmed sensors per role (maximum 20): temperature,
humidity, presence/motion or reference temperature. Role membership is not HA topology.
Climate groups show a median with min/max; references never enter the primary median.
Missing sources stay visible. Without an explicit group, multiple climate sources are
ambiguous. A multi-room group is a zone summary, not an individual room temperature.

Learning defaults off. Select a presence group and explicitly grant consent to record
fresh off-to-on events. At most one event per zone per five minutes is counted, so
several sensors seeing the same activity do not inflate the count. Evidence expires
after 14 days; the database holds at most 5,000 events across all zones. Candidates
require five events on three UTC dates in one two-hour UTC bucket. These are activity
patterns to review, not occupancy probability, person identification or automation.

Feedback **Passt / Nicht hilfreich / Später prüfen** persists independently of counts.
Revoke by unchecking consent and saving; existing evidence expires. **Lerndaten
löschen** removes evidence and pattern feedback and revokes consent while preserving
entity choices. Changing the presence group also clears its old evidence/feedback.
Export provides a per-zone JSON report including evidence. Backups remain separate.
No learning history is reconstructed from HA snapshots or after disconnects.

## Prüfnotizen (alpha.22)

Im Routineentwurf **Bestehende Automationen prüfen**, einen Treffer im Detail prüfen
und **Bewertung festhalten** wählen. Bewertungen und Notizen werden zum konkreten
Entwurfs-/Quellen-/Automationsstand gespeichert. Bei Änderungen bleiben sie erhalten,
werden aber als veraltet angezeigt; nach dem Neuladen ist der Automationsstand
zunächst nicht erneut geprüft. Beim Speichern erfolgt eine neue lesende Prüfung.

Der Editor behält deinen Text bei Konflikten und beim Neuladen der Prüfgrundlage.
Eine Bewertung ist keine Ausführungsfreigabe; HA-Automationen bleiben unverändert.
Notizen bleiben beim Lernreset erhalten und lassen sich gezielt löschen/exportieren.
Schema 8 ergänzt die bestehende Datenbank nach einer automatischen SQLite-Sicherung.
Das ersetzt nicht die vollständige PilotSuite-App-/Datensicherung vor dem Update.

## Prüfkompass (alpha.23)

Unter **Routinen-Entwürfe** zeigt jeder vorhandene Entwurf einen nächsten Schritt
und **Fünf Prüfbereiche und ihre Belege**. Dort stehen Quellen, Beobachtungsgrundlage,
dein gewünschtes Ergebnis, vorhandene Automationen und eigene Bewertungen getrennt.
Mit **Nächster Arbeitsschritt** filterst du die Entwürfe; **Sortierung** ändert nur
die Ansicht. Filter, Neuladen und Aufklappen speichern nichts und starten keinen
Automationsvergleich. Eine fehlende Grundlage ist keine Freigabe oder Entwarnung.

Die Schaltfläche führt zur passenden bestehenden Funktion. Automationsbezüge und
Details werden erst durch deinen ausdrücklichen Prüfaufruf gelesen. Ein Lesestand
wird für die Navigation höchstens fünf Minuten verwendet; danach ist eine neue
Prüfung nötig. Ändert sich die Grundlage, bleibt dein Text erhalten. Die Rangfolge
ist eine Arbeitshilfe, keine Risiko- oder Sicherheitsbewertung. Apply bleibt gesperrt.


## Versionen, Speicherpunkte und Rescue (Alpha.27)

Unter **Installierte Version → Versionen · Speicherpunkte · Rescue** stehen die
letzten drei Paketversionen, der über HA gemeldete Updatezustand und der Zugang zur
nativen Installation. Die Installationsbestätigung erfolgt in Home Assistant; vor
einem Update ist weiter eine frische geprüfte PilotSuite-only-App-Sicherung nötig.

In **Einstellungen → Version und Update** und **Diagnose** unterscheiden wir die tatsächlich laufende App von der über den vorhandenen HA-Store-Eintrag gemeldeten installierten/angebotenen App-Version und von der separat bestätigten nativen Laufzeit/Protokollversion. Die native Anbindung wird nur aus der bestehenden authentifizierten Verbindungsprüfung bestätigt; bei Trennung oder älterer unvollständiger Antwort wird kein neuer nativer Stand behauptet. Ein App-Update allein aktualisiert keine native Core-Integration. Die Oberfläche bleibt in PilotSuite und nutzt den bestehenden Verbindungs-/Updateweg; hier wird nichts automatisch installiert.

**Speicherpunkt erstellen** sichert Zonen, Auswahl, Rollen und Lernparameter lokal.
Diese älteren Teil-Speicherpunkte enthalten Zonenlabel-Verbindung und die neueren
Präsenz-/Lichtmodule nicht vollständig. Sobald eine betroffene Zone solche Module
besitzt, wird ihre Teil-Wiederherstellung abgelehnt, damit Einstellungen und eigene
Ausgangsbindungen erhalten bleiben. Dafür die native PilotSuite-App-Sicherung
verwenden; sie umfasst App, Daten und Optionen.
**Wiederherstellung prüfen** zeigt den Umfang. Erst nach Bestätigung werden die
gespeicherten Zonen zurückgesetzt und pausiert; Lernfreigaben werden nicht
zurückgespielt. Vorher entsteht automatisch ein weiterer Speicherpunkt. Neuere
zusätzliche Zonen bleiben erhalten. Lernhistorie/Prüftexte, HA-Helfer/Automationen
und App-Versionen sind nicht Bestandteil dieser lokalen Konfigurationspunkte.

**Vorhandene Helfer prüfen** liest gezielt die Speicher-Konfiguration vorhandener
Input-Helfer und Timer einer Zone. Umbenennungen werden über stabile Kennungen
erkannt. Gruppen/Templates bleiben als separat zu prüfen sichtbar. Keine
Duplikate, Neuanlagen oder automatische Eigentums-/Lernfreigaben.

Bei erkannter beschädigter oder nicht kompatibler Datenbank bleibt eine begrenzte
Rescue-Seite erreichbar; sie überschreibt nichts. Für volle App-/Datenwiederherstellung
die native HA-Sicherung verwenden und ausschließlich PilotSuite auswählen.
Details: `docs/MAINTENANCE_AND_RECOVERY.md` im kanonischen Repository.

## Präsenz-Livevergleich und Lichtbedarf (Alpha.48)

Unter **Zonenmodule → Anwesenheit → Präsenz-Livevergleich & Lichtbedarf** den
Schattenvergleich konfigurieren. Jede bestätigte Rohquelle benötigt den Signaltyp
Dauerpräsenz oder Bewegungsimpuls. Wähle Nachlauf und maximales Meldealter passend
zum Sensor. Der vorhandene HA-Raumstatus ist nur Vergleich, kein eigener Beleg.

Die optionale Helligkeitsquelle muss ausdrücklich als unbeeinflusste Außenreferenz
bestätigt werden, bevor daraus Tageslichtvorschläge entstehen. Atmosphäre, Grenzen
und manuelle Sperren betreffen nur die Vorschau. Keine Leuchte wird geschaltet.

Ein bestätigter Start speichert nur Einstellungen und den letzten Zwischenstand;
er bleibt nach App-Neustart aktiv, solange Quellenidentität und Revision passen.
Stoppen entfernt nur diesen Betriebszustand. Quelländerungen setzen die Sitzung aus.
Lernfreigaben, Rollen, Automationen und historische Belege bleiben unverändert.

### Optionale native Laufaufzeichnung

Standardmäßig aus. `native_capture_sha256` muss die Prüfsumme der privaten
Datei `native-capture-bindings.json` aus dem App-Datenbereich sein. Der
Katalog enthält ausschließlich vorab geprüfte Bindungen; keine Browser- oder
Modellanfrage kann weitere hinzufügen. Schema: `pilotsuite-native-capture-v1`
mit Array `bindings`; je Bindung `zone_id`, `zone_revision`, `area_id`,
`signal`, `signal_platform`, `signal_unique_id`, `automation`, `config_id`,
`rule_revision`, `action_path`. Keine personenbezogenen Live-Daten oder
Hauskonfiguration im Repository speichern.

Die App übernimmt einen frischen nativen Zustandswechsel nur dann als
Aufzeichnung, wenn der konkrete HA-Trace denselben Auslöserkontext und
den erwarteten Regelzweig belegt und die Zonenbindung vor und nach dem
Trace-Abruf noch gilt. Bei fehlender Berechtigung, veralteter Bindung,
fehlender oder mehrdeutiger Spur verwirft sie den Vorgang. Die Aufzeichnung
ist kein Nachweis einer physischen Gerätewirkung und löst keine HA-Aktion aus.

### Optionale Beobachtung für neue Routinen

Standardmäßig aus. `routine_capture_sha256` pinnt die private Datei
`routine-capture-bindings.json` im App-Datenbereich. Schema
`pilotsuite-routine-capture-v1`; Einträge enthalten `anchor`, `scope`
(`zone_id`, `zone_revision`, `input_id`, `output_id`, `native_revision`),
`timezone`, `period`, `split_day` und `coverage: reviewed_uncovered`. Die
Abwesenheit einer vorhandenen Routine muss vorab geprüft sein. Änderungen
am Bestand machen die frühere Bindung ungültig.

Nach einem bestätigten Betreten startet ein kurzes Beobachtungsfenster,
wenn das Licht nachweislich aus ist. Ein manueller Start zählt nur bei
einer direkten Benutzeraktion mit passendem HA-Kontext und tatsächlich
gemeldetem Lichtwechsel; indirekte und unbekannte Fälle zählen nicht. Die
App speichert keine Benutzer- oder Ereigniskennung, nur Tagesdatum,
vorgegebene Tagesphase und begrenzte Ergebnisdaten. Kein Vorschlag startet
eine Automation. Ergebnisse stehen unter „Neue Routinen prüfen“.

### Native Home-Assistant-Aktion (neuer nativer Kandidat)

`pilotsuite_single_action.get_zone_context` liest für einen explizit gewählten Habitus-Zonenanker Anwesenheit und eindeutig zugeordnete Messwerte. Die Aktion erfordert das passende native PilotSuite-Paket und einen aktiven menschlichen Administrator; das App-Update allein aktiviert sie bei älterer nativer Installation nicht. Sie verändert keine Geräte oder Konfiguration. Details: [Native Aktion – Zonenkontext](https://github.com/GreenhillEfka/pilotsuite/blob/main/docs/NATIVE_ZONE_CONTEXT.md).
