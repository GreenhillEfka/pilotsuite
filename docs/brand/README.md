# PilotSuite Store-Gestaltung

Der vorgeschlagene dritte Entwurf zeigt das vollständige dreidimensionale Gehirn in einer Dreiviertelansicht. Eine cyan-violette Material- und Lichtstimmung hebt die Hirnwindungen und das Kleinhirn hervor; sechs leuchtende Knoten und sieben Verbindungen sind eine frei entworfene, symbolische Illustration. Das dunkle kontrastreiche Bildzeichen bleibt bei 48 und 128 px erkennbar. Die ausgewählte Wortmarke und der Slogan lauten **PilotSuite** und **Beyond Smart Home** (ohne Schlusspunkte) Der Entwicklungsentwurf ist noch nicht veröffentlicht.

- `icon.svg`: editierbare Store-Icon-Komposition, 128 × 128 px.
- `logo.svg`: editierbare Store-Logo-Komposition, 250 × 100 px, endgültiger ausgewählter Slogan.
- `brain-mark.png`: offline gerendertes zentrales Bildzeichen (512 × 512 px), lokale Bildquelle für die SVG-Kompositionen.
- `render_brain_mark.py`: reproduzierbare Blender-Szene aus vorhandenen lokalen HRA-Geometriedaten, ohne externe Datenabfrage.
- `logo-option-einen-schritt-voraus.svg` und `logo-option-denkt-mit.svg`: frühere Slogan-Entwürfe, derzeit nicht ausgewählt.
- `first-variant/` und `neural-vector-variant/`: unveränderte editierbare SVG-Quellen der beiden früheren grafischen Varianten.
- Die fertig gerenderten PNG-Dateien liegen unter [`pilotsuite/icon.png`](../../pilotsuite/icon.png) und [`pilotsuite/logo.png`](../../pilotsuite/logo.png).

## Herkunft und Lizenz des Gehirnmodells

Die anatomische Oberflächenform basiert auf Human Reference Atlas (HuBMAP), Brain, Male, v1.3, Kristen Browne und Heidi Schlehlein (2023), abgeleitet vom Allen Human Reference Atlas, [DOI 10.48539/HBM929.XKCL.339](https://doi.org/10.48539/HBM929.XKCL.339), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Die bereits bereitgestellte [Quellen- und Änderungsdokumentation](../../custom_components/pilotsuite_single_action/brain-anatomy-attribution-v1.txt) enthält den genauen Quellstand und die geometrische Aufbereitung. Für dieses Bildzeichen wurde die vorhandene lokale Geometrie zusätzlich dreidimensional beleuchtet, eingefärbt und orthografisch gerendert; die dekorativen Netzwerkknoten und Verbindungen wurden neu hinzugefügt. Sie zeigen keine anatomisch belegten neuronalen Verknüpfungen, keine Habituszonen, Geräte oder Haushaltsevidenz. Das abgeleitete Gehirnbild steht unter CC BY 4.0; die separate ursprüngliche PilotSuite-Komposition bleibt unter der vorhandenen [Repository-Lizenz](../../LICENSE.md). Kein Home-Assistant-Logo oder offizielles Prüfsiegel.

Schrift im Logo: DejaVu Sans, beim Export gerastert; keine Schriftdatei wird mitgeliefert.

## Reproduktion

Aus dem Repository-Wurzelverzeichnis; vorhandene Zielbilder vor Änderungen sichern. Blender 4.3.2, CPU/Cycles, 64 Samples, ohne Denoising. Das Blender-Skript verweigert ein Überschreiben des zentralen Renderbildes.

```sh
blender -b -t 4 --python docs/brand/render_brain_mark.py
inkscape docs/brand/icon.svg --export-filename=pilotsuite/icon.png --export-width=128 --export-height=128
inkscape docs/brand/logo.svg --export-filename=pilotsuite/logo.png --export-width=250 --export-height=100
```
