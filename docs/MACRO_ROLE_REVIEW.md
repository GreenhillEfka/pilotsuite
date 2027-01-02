# Alpha 202 · Makro-Vertragsvergleich

Die standardisierten Makronamen sind öffentliche Konfigurationserkennung, kein
Beweis ihrer geladenen Implementierung. Eigene vorhandene HA-Regeln sollen weder
umbenannt noch zur Anzeige umgeschrieben werden. Der neue separate Hausdialog
**Hauseinstellungen → Makro-Verträge** ermöglicht zunächst genau einen
eigentümergebundenen, neutralen Prüfschritt.

1. **Bestandsdeklarationen prüfen** liest die bekannten, aktuell noch
   zugeordneten Regeldefinitionen mit denselben nativen Identitäten und
   Revisionen. Wörtliche, sichere Dateibasen und Exportrollen (Anwesenheit /
   Nachlauf, Lichtauftrag / Frist, dynamischer Tageslichtplan) sowie eine
   mögliche Dauer-Variable werden als *Kandidaten* angezeigt. Keine Dateiquelle,
   fremder unzugeordneter Regeltext oder Helferinhalt wird übernommen.
2. **Ausgewählte Makro-Rollen vergleichen** setzt die ausdrücklich gewählten
   Kandidaten ausschließlich in einer abgetrennten, flüchtigen Kopie der
   Definitionsstruktur auf den neutralen öffentlichen Vertrag um. Nur
   zusätzliche Übereinstimmungen mit den vorhandenen strikten
   Deklarationsmatchern werden angezeigt; Titel, Kommentare, dynamische
   Dateipfade, Zugriff auf externe Makrodateien und willkürlich ausgewählte
   Dateinamen begründen keine Verknüpfung. Bei mehrdeutiger Dauer-Variable,
   verändertem Scope, geänderter Regelrevision oder fehlender Owner-Rechte wird
   die Prüfung verworfen. Ein bestätigter Kandidat hat exakt passende
   Konfigurationsstruktur, aber nicht bewiesene Makro-Semantik oder Wirkung.
3. Der Entwurf speichert nichts, ändert keine native Datei oder Helferbindung
   und erweitert keine Aktionsberechtigung. Native Quellen und ein
   tatsächlich geladener Makrokörper sind nicht über diesen App-Leseweg
   belegt. Deshalb folgen aus dem Vergleich weder Schreibfreigabe noch
   beobachtete Wirkungslinie, noch eine Aussage über sämtliche Verbraucher.
   Ohne Nachweis bleibt der Originalregelzugang maßgeblich; die Auswahl dient
   der Bestandsprüfung.

Der neue `zone-services`-Modus `macro-roles` benutzt die aktuelle Layout-Referenz,
Zone und Label. Discovery (`selection:null,review:null`) liefert einen
revisionsgebundenen Prüfbeleg; ein neuer Vergleich benötigt diesen Beleg und
eine tatsächliche zuvor beobachtete Auswahl. Der Server liest aktuelle native
Regeldefinitionen erneut, schützt Rolle/Scope und vergleicht wiederholt die
passenden Regeln. Keine HA-Serviceaktion, kein Dateizugriff anhand eines
Aliasnamens, keine Jinja-Ausführung und keine persistente Interpretation.
Die Antwort markiert `all_consumers_proven`, `template_semantics_proven`,
`persistent` und `write_supported` ausdrücklich als false.

Ein zukünftiger dauerhafter Bestandsvertrag benötigt separat überprüfbare
native Quellen-/Semantikbindung und eine ausdrücklich autorisierte
Konfiguration. Bis dahin bleiben die normalen Modulmatcher und alle
Schreibwege unverändert streng.
