# Brain: räumliche Zonen im nativen Panel

## Vergleich im ersten Release-Kandidaten

- Vorher: Die Position der Zonenstützpunkte wurde räumlich projiziert, die graugrünen Umrisse selbst wurden aber aus dem Abstand der Bildschirmmarker konstruiert. Bei Nähe schrumpften sie oder verschwanden.
- Neuer lokaler Zwischenstand: Ein kleines Modell pro Zone wird mit derselben Kamera wie seine Marker projiziert; daraus entsteht ein gerundeter Umriss in sichtbarer Tiefenreihenfolge. Farbe und Name hängen an der Zonenidentität, nicht an Status, Drehwinkel oder Bedeutung. Die Umrisse sind symbolisch und nicht klickbar; Marker und Namensliste behalten die Navigation. Keine Bewegung, Verbindung oder Regelwirkung wird aus der Geometrie abgeleitet.
- Kein GPU-Renderer in diesem Schritt. Eine SVG-Hülle mit Tiefensortierung pro Objekt ist noch kein fein abgestufter 3D-Tiefentest bei sich schneidenden Flächen. Sie liefert eine browserneutrale Referenz für einen späteren Vergleich; keine CDN-, Diagnose- oder Telemetrieabhängigkeit.

## Geprüft und offen

Die WebKit-Testseite nutzt den produktiven Brain-Baustein mit 13 künstlichen Zonen: Drehung ändert Form und Vorder-/Hinterreihenfolge, Farben bleiben stabil. Die Namensliste öffnet die richtige Zone; der Weg zum Gerät, zur Originalentität und zurück zur Übersicht bleibt getrennt von Gerätekommandos. Testbreiten: 1280 und 320 Pixel. Dies ist keine echte Safari-, Home-Assistant-Core- oder Live-Abnahme. Vergleichbare Framezeiten mit GPU-Variante und ein Layout-Nachweis auf echtem Safari stehen aus.

Desktop-Mausrad: Ein sichtbarer Zonen-, Regel- oder Gerätemarker lässt sich ohne vorherigen Fokus hineinzoomen. Leerer Kartenraum fängt das Scrollen erst nach bewusst gesetztem Fokus ab. Strg-/Cmd-Zoom und direkte Entitätsdetails bleiben davon getrennt. WebKit prüft Hineinzoomen, Herauszoomen mit wiederhergestelltem Blickwinkel und erneutes Öffnen; kein Gerätebefehl entsteht dabei.
