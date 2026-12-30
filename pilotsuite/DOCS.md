# PilotSuite für Home Assistant

> Dokumentation für PilotSuite 0.1.0-alpha.146. Prüfkandidat für den bisherigen App-Eintrag. Installation, Upgrade und Rückkehr in einer isolierten HA-Umgebung stehen aus.

- Release: `0.1.0-alpha.146`

## Was diese Fassung zeigt

Die App liest den aktuellen Stand deiner Habituszonen über dein eigenes Home-Assistant-Konto. Die Ansicht umfasst die Zonen, die zugeordneten Geräte, die vorhandenen Raumreferenzen und die symbolische Brain-Ansicht. Sie zeigt den Zeitpunkt des letzten Abrufs. Mit **Aktualisieren** holst du einen neuen Stand. Die App schaltet keine Geräte und bearbeitet weder Szenen noch Automationen.

Dieser Stand ist für eine separate Prüfung bestimmt. Bitte Alpha 144 damit noch nicht ersetzen. Dieser Versionswechsel ist im Paket für eine bewusste Entscheidung bei der Aktualisierung markiert. Das AMD64-Image enthält ausschließlich das bisher bevorzugte lokale Styx-Modell Qwen3 4B Instruct. Die Modelldateien belegen rund 2,5 GB vor Komprimierung. Der Modelldienst läuft nur innerhalb des Containers. Die neue Ansicht bietet bislang keinen Styx-Chat, keine vollständige Regel- und Szenenbedienung und keine aktive Lernoberfläche. Alte Optionsnamen bleiben für die Prüfung des Upgrades bekannt. Die neue Oberfläche wertet nur die beiden unten genannten Einstellungen aus. Das Verhalten bestehender Daten bei Upgrade und Rückkehr ist noch offen.

## Einmalig verbinden

1. Voraussetzung für den Test ist ein regulär installierter Kandidat auf Home Assistant mit Supervisor, AMD64 und Core ab 2026.12.0. Der Eintrag ist für Administratoren sichtbar. Browser und App brauchen dieselbe erreichbare HTTPS-Adresse mit gültigem Zertifikat.
2. Unter **PilotSuite → Konfiguration** trägst du bei **Home Assistant · HTTPS-Adresse** die Adresse ohne Unterpfad ein, beispielsweise `https://ha.example.org`. Ein vorhandener Port gehört dazu. Bei **Kennzeichen für Habituszonen** steht die ID des gemeinsamen Labels für Anwesenheitssensoren. Die Voreinstellung ist `habitus_zone`.
3. Speichere die Einstellungen, starte die App und öffne ihre Oberfläche in Home Assistant. Wähle **Mit Home Assistant verbinden**. Bestätige die Freigabe mit demselben Konto im Home-Assistant-Tab. Home Assistant kann dafür eine Anmeldung verlangen.
4. Kehre zu PilotSuite zurück und wähle bei Bedarf **Aktualisieren**. Mit gültiger Freigabe soll das nächste Öffnen direkt deine Übersicht zeigen. Dieser Ablauf wurde bislang mit fiktiven Daten geprüft.

## Eine Zone auswählen

Ein sichtbarer binärer Anwesenheitssensor der Klasse `occupancy` oder `presence` kennzeichnet jede Zone. Er trägt das gemeinsame Kennzeichen und ein eindeutiges Zonenlabel. Wenn HA die Bereichslabels meldet, muss genau ein passendes Label des Sensors zu seinem eindeutigen Bereich gehören. Mitglieder tragen dieses Zonenlabel direkt. Ein gemeinsamer Lautsprecher kann in mehreren Zonen erscheinen. Temperatur und Feuchte richten sich nach den passenden Sensorreferenzen des jeweiligen HA-Bereichs, der Geräteklasse und der Einheit.

Wähle die **Habituszone**. Unter **Brain anordnen** kannst du ihr eine der 13 Formen geben oder **Freie Formen vorschlagen** wählen. Erst **Zuordnung speichern** merkt sich die Auswahl für dein Konto. Ein unklarer Bereich bleibt frei. Die Formen stehen für Zonen und stellen keinen Grundriss dar.

Unter einem Messwert öffnet **Verlauf · 2 Stunden** die gespeicherten Werte des ausgewählten Sensors. Null ist ein Messwert. Lücken, uneindeutige Zeitpunkte und anders lautende Einheiten ergeben keine erfundenen Messungen. Der Zeitraum kann unvollständig sein. Über **In Home Assistant öffnen** soll die Originalansicht der gewählten Entität in einem eigenen Tab erscheinen. Den Tab schließen, um zu PilotSuite zurückzukehren.

## Trennen und erneut verbinden

**Verbindung trennen** widerruft die Freigabe bei Home Assistant und entfernt die lokale Verbindung samt Brain-Anordnung. Bei einer fehlgeschlagenen Trennung prüfe den Widerruf in deinem HA-Profil. Der dauerhafte Freigabebeleg liegt benutzerbezogen im privaten App-Datenbereich, der von der App-Sicherung ausgenommen ist. Nach Widerruf oder Wiederherstellung ist die Erstfreigabe erneut erforderlich.
