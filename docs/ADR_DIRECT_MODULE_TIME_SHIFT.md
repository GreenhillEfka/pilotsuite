# ADR Ergänzung — Direkte Hausvererbung und unabhängige Modulversätze

**Status:** prüfbarer lokaler Entwurf nach ADR_TIME_POLICY, keine aktive
Konfigurationsmigration und keine HA-Schritte.

Die zentrale Hauszeit ist das Original. Standardmäßig erbt jedes Modul jeder
Zone **direkt** diese Hausphasen. Ein expliziter optionaler Zonenentwurf bleibt
möglich (z. B. bereits vorhandene abweichende Grenzen oder besondere Regeln),
ist aber keine notwendige Zwischenstufe.

- `draft.zone` optional. Neue Aufrufe wählen explizit
  `module: {mode:"inherit",base:"house"}`. Ältere Entwürfe mit bewusst
  gewählter Zwischenebene ohne `base` behalten ihren bisherigen Vertrag.
- `module:{mode:"shift",base:"house",minutes:-720..720}` verschiebt sämtliche
  Hausphasengrenzen gleichmäßig; Quelle immer ursprünglich bestätigte oder
  ausdrücklich hypothetisch bearbeitete Hausgrenzen, nicht der vorige
  berechnete Zustand oder geerbte Zonenoffset. Beispiele Haus 06:00,
  Licht −30 → 05:30, Musik +45 → 06:45, Präsenz/Klima 0 → 06:00. Kein
  zweiter Scheduler, keine kumulative Drift bei erneutem Öffnen oder
  Hausänderung. Rücksetzen auf erben entfernt ausschließlich den
  **Entwurfsversatz**, nicht eine tatsächlich existierende native Regel.
- Eine getrennte `draft.house_bounds`-Vorschau verändert ausdrücklich
  gewählte Hausgrenzen rein hypothetisch, Originalquellen bleiben
  revisionsgebunden. `native_house` und `house` (mit proposed flag) erlauben
  Vorher/Nachher; gleiche direkte Offsets einmalig neu berechnen. Bei realer
  nativer Quellenänderung ist alter Snapshot ungültig und wird neu bestätigt.
  Keine versteckte Materialisierung der Grenzen in mehrere Regeln.
- Native einzelne Zonen-/Modulgrenzen, Sonnen-/Wochentagsbedingungen und
  Ruhe-/Sicherheitsfenster sind weiterhin separat auszuweisen. Eine optional
  engere, explizite `draft.exception` ist eine hypothetische Schnittmenge
  **nach** dem Modulshift. Sie verändert keine vorhandenen nativen
  Auto-Start-Ruhefenster, keinen Abschaltpfad und nicht die anderen Module.
  Leere/gleiche Fenster bleiben unzulässig oder ausdrücklich angezeigte
  leere Schnittmenge, keine automatische Ausweitung.
- Die weitere mögliche Phase `vormittag` ist ausschließlich explizit
  zuzuordnen. Kein vorhandenes Morgen-/Tag-/Mittagsprofil automatisch
  umbenennen; fehlende Grenze unbekannt. Alle Grenzen lokale HA-Wandzeit:
  Mitternachtsüberlauf und DST-Probedatum wie im bestehenden Vertrag,
  tatsächliche HA-Laufzeit und aktive Phase bleiben in HA.
- Vorhandene native Heiz-, Lichtfarben-, Musik- und Präsenzparameter dürfen
  nicht durch den Entwurf unbemerkt umgerechnet oder umgeschrieben werden.
  Für eine tatsächlich dynamisch geerbte und bearbeitbare Modulzeit ist eine
  später geprüfte native Bindung an die Hausquelle mit revisionsgebundener
  expliziter Bestätigung, Verbraucherprüfung und Rücknahme erforderlich.
  Native Zeitregeln und Sonderfälle werden aktuell weder geändert noch
  ersetzt. Bis dahin bleibt jeder Vergleich `write_supported=false` und
  `configured_inheritance=false`.

Der vorhandene `time-policy`-Reader und die expliziten Quellenbestätigungen
bleiben bestehen. Keine neue Uhr, kein neues gespeichertes Modell, kein
HA-Write. Separate Regelfelder, deren feste Uhrzeiten schon im Original
existieren, behalten ihre Originaldarstellung und ihr Originalverhalten.
