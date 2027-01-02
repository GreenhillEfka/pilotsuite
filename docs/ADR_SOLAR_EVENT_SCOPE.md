# ADR Ergänzung — Nativer Sonnenbezug ist keine Tagesprofil-Verschiebung

Der direkte Hauszeitversatz gilt ausschließlich für die tatsächlich in diesem
Profil ausgewählten Wandzeitgrenzen. Native Sonnenbedingungen/-trigger mit
eigenem Ereignisversatz behalten ihr tatsächliches Bezugsereignis, z. B.
Sonnenuntergang −30 Minuten. Ein Modulshift Licht −30 Minuten darf daraus
nicht ohne ausdrückliche gesonderte native Änderung Sonnenuntergang −60
Minuten machen.

Die bestehende native Graphgrammatik `_sun_bounds` liefert die wörtliche,
qualifizierte Ereignisreferenz und optionale signierte Offsetzeit. Die
gemeinsame Zeitansicht ergänzt denselben Beleg für den konkreten Originalpfad.
Unbelegte oder templatisierte Offsets bleiben Ausschnitt/unklar. Keine
Umrechnung eines Sonnenereignisses in feste Uhrzeit, kein Browserzeitwert,
keine Berechnung von Sonnenhöhe oder Wetter aus der Tageszeit. Der tatsächliche
Sonnenzustand/kommende Ereignisse, Sonnenhöhe, Außenmessungen mit Frische und
Niederschlag sind getrennte native Kontextdaten, keine automatische
Schalt- oder Farbfreigabe. Der Hauskontext-Entwurf verantwortet diese
Beobachtungsquellen, nicht der reine Zeitprofilresolver.

Nur ein explizit bestätigter eigener nativer Sonnenpfad dürfte künftig
einen eigenen Ereignisversatz ändern; weder Haus- noch Moduloffset werden
dort stillschweigend mitgerechnet. Originale Sonnen-/Ruhe-/Schutzbedingungen
und bereits bestehende Licht-, Musik- oder Klimaauslöser bleiben unverändert.
