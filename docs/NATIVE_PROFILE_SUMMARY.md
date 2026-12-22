# Bestehendes PilotSuite-Profil in den Zoneneinstellungen

Zielort: **Einstellungen der gewählten Zone → PilotSuite-Profil**,
getrennt von Home-Assistant-Zuordnungen und der Lichtautomatik. Keine zweite
Profilliste und keine Profilanlage beim Öffnen.

- Ein ausdrücklich ausgelöster Lesevorgang darf nur das bereits eindeutig
  gebundene App-Profil zeigen. App bleibt Eigentümerin.
- Gezeigt werden Name und Status der Auswertung. Der Status schaltet weder
  die Zone noch ein Gerät und ist kein Nachweis einer Lernfreigabe.
- Eindeutig leer, Zuordnung unklar und Quelle nicht verfügbar sind getrennt.
  Keine Zuordnung anhand Anzeigename, kein Rückgriff auf das erste Profil.
- Bei Verbindungsverlust keine alten Ergebnisse fortschreiben. Nach
  Zonen- oder Nutzerwechsel werden verspätete Antworten verworfen.
- Der Lesepfad bietet keine Änderung oder Wiederherstellung an. Für
  Bearbeitung braucht es später dieselbe bestätigte Zuordnung plus eine
  überprüfte Profilrevision und den bestehenden App-Schreibweg.

Die Projektion und Browser-Karte sind isoliert getestet. Es gibt noch keinen
angeschlossenen App-Reader: erst mit einem nachgewiesenen, autorisierten
Home-Assistant-/Supervisor-Pfad am echten Hauseinstieg aktivieren.

Der Nachweis für die App-Anbindung ist unter
[rein lesende App-Karten](NATIVE_SAVEPOINT_MAINTENANCE.md#gemeinsamer-nachweis-für-rein-lesende-app-karten)
festgelegt. Ein Ausfall dieser Anbindung darf die nativen
Zoneneinstellungen nicht sperren.
