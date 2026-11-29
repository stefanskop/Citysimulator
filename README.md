# Little Metropolis

Eine isometrische Städtebausimulation im Stil der klassischen Aufbauspiele.
Das Spiel ist komplett auf Englisch und läuft im Browser.

## Zwei Versionen: 2D und 3D

- **Klassisch (2D):** `index.html` – die gewohnte isometrische Pixelgrafik.
- **Little Metropolis 3D:** `3d/index.html` – dieselbe Stadt als echte 3D-Welt (WebGL).
- Beide Versionen benutzen **dieselben Spieler, PINs und Städte**. Eine Stadt kann abwechselnd in 2D und 3D
  gespielt werden. Auf GitHub Pages: `https://stefanskop.github.io/Citysimulator/` und `…/Citysimulator/3d/`.
- 3D-Steuerung: mittlere Maustaste oder Alt + Ziehen dreht und kippt die Ansicht, `V` oder 🎥 wechselt zur
  Perspektive, `Bild↑` / `Bild↓` kippt, `Z` / `X` dreht um 90°. Alles andere funktioniert wie in 2D.
- Die 3D-Version braucht einen Computer mit Grafikchip. Auf älteren Geräten hilft im ⚙️-Menü die Detailstufe „Low“.

## Starten

- **Lokal:** `index.html` doppelklicken. Es funktioniert ohne Server.
- **Auf deinem Server:** den ganzen Ordner `little-metropolis` hochladen, z. B. per FTP, und
  `https://deine-domain/little-metropolis/` aufrufen. Ein normaler Webspace genügt,
  PHP oder eine Datenbank braucht es nicht.

## Spielstände

- Spieler und Städte werden im **Browser** gespeichert (localStorage).
- Jeder Spieler hat eine **4-stellige PIN**. Sie wird gebraucht, um Städte oder den Spieler zu löschen.
  Mit der **Admin-PIN 1156** lässt sich immer alles löschen. Spieler aus älteren Versionen wählen ihre PIN beim nächsten Start.
- **Menu → Export city to a file** speichert eine Stadt als Datei,
  **Import a city from a file** lädt sie wieder.
- Zu jedem Jahreswechsel speichert das Spiel automatisch.
- Spielstände aus allen früheren Versionen lassen sich weiter laden. Große Gebäude kommen dabei
  automatisch in die Zonen mit hoher Dichte.

## Was drin ist

**Landschaft**
- Flaches Land, Hügel oder Berge, dazu Seen, Flüsse und Wälder.
- **Gelände formen:** Land anheben, absenken oder einebnen und Bäume pflanzen.
  Wenn du Land ganz unten weiter absenkst, kommt Wasser zum Vorschein. So entstehen neue Seen und Kanäle.
- Die Ansicht lässt sich in 90°-Schritten drehen (`Z` / `X`).

**Zonen** (jeweils hell = niedrige Dichte, dunkel = hohe Dichte)

| Zone | Niedrige Dichte | Hohe Dichte |
|---|---|---|
| Wohnen | Einfamilienhäuser, kleine Wohnblöcke | große Wohnblöcke, Wohntürme |
| Gewerbe | Läden, Cafés, Bäckerei, Markt | Bürogebäude, Wolkenkratzer |
| Industrie | Werkstätten, kleine Fabriken (wenig Abgase) | Schwerindustrie (viele Jobs, viel Schmutz) |

Hohe Dichte braucht Wasser und einen guten Bodenwert. Pro Zone und Ausbaustufe gibt es 20 Gebäudeformen in je 4 Farbvarianten.

**Seehafen und Flughafen** werden wie Zonen ausgewiesen und wachsen schrittweise:
- **Seehafen** (ab 2.000 Einwohnern, am Wasser): Kais, Lagerhallen, Containerkräne.
  Frachtschiffe fahren auf Flüssen und Seen. Er bringt Arbeitsplätze, Handelseinnahmen
  und Nachfrage für die Industrie.
- **Flughafen** (ab 5.000 Einwohnern, Fläche mindestens 3 × 6): Start- und Landebahn, Rollweg,
  Vorfeld mit Flugzeugen, Terminals, Hangars und Tower. Flugzeuge starten und landen,
  Hubschrauber fliegen. Er bringt Tourismus und Nachfrage für das Gewerbe, ist aber laut.

**Verkehr**
- Straße, Schnellstraße (4 Spuren) und **Autobahn** (6 Spuren, Lärmschutzwände).
  Eine Autobahn bis zum Kartenrand verbindet die Stadt mit dem ganzen Land und bringt Zuzug und Firmen.
- Brücken mit Rampe und Pfeilern, je nach Länge:
  - bis 2 Felder: Balkenbrücke
  - bis 6 Felder: Fachwerkbrücke
  - bis 11 Felder: Schrägseilbrücke
  - ab 12 Feldern: Hängebrücke

**Öffentlicher Nahverkehr** (Werkzeuggruppe „Public Transport“)
- **Bushaltestelle** neben einer Straße.
- **Eisenbahn** (Taste `T`) mit **Bahnhof** (ab 1.500 Einwohnern). Züge fahren auf dem Netz, an Bahnübergängen
  schließen die Schranken. Eine Bahnlinie bis zum Kartenrand mit Bahnhof bringt Zuzug und Firmen.
- **U-Bahn** (Taste `U`, ab 6.000 Einwohnern): Tunnel graben (sichtbar nur mit dem U-Bahn-Werkzeug oder der Ansicht
  „Public transport“) und **U-Bahnhöfe** darauf bauen. Mindestens zwei verbundene Stationen nötig.
- Nahverkehr entlastet die Straßen, hebt den Bodenwert und hilft den Läden.

**Tunnel**: Eine Straße, Schnellstraße, Autobahn oder Bahnlinie, die man **gerade durch einen Berg** zieht, wird dort
automatisch zum Tunnel, wo der Berg deutlich höher ist (in der Vorschau blau).

**Müllabfuhr** (in der Gruppe „Safety, Health & Garbage“)
- Ab 800 Einwohnern entsteht Müll. Ein **Müllhof** (1 × 1, Reichweite 22 Felder) holt ihn ab,
  braucht aber eine **Müllhalde**, ein **Recyclingzentrum** (ab 4.000 Einwohnern) oder eine **Müllverbrennung**
  (ab 9.000, erzeugt auch Strom).
- Ohne Müllabfuhr liegen Säcke an den Häusern, der Bodenwert sinkt und die Stadt wächst schlechter.

**Kraftwerke**: Kohle, Gas (ab 1.000 Einwohnern), Wind, Sonne, Wasserkraft (am Wasser, ab 2.500),
Atomkraft (ab 12.000) und Kernfusion (ab 60.000 und Universität).

**Gebäude**
- Bildung: Schule, **Bibliothek**, Universität.
- Parks in vielen Größen: kleiner Park, Spielplatz, Stadtplatz, Rosengarten, Stadtpark (3 × 3),
  Zentralpark (4 × 4), Jachthafen.
- Sport und Freizeit: **Tennisarena, Basketball-Arena (3 × 3), Einkaufszentrum (4 × 4), Fußballstadion (5 × 5)**.
  Sie bringen Eintrittsgelder und Kundschaft für die Läden.
- 32 kostenlose **Belohnungen** (Übersicht mit Fortschritt: Statistik oder Menü → „🏆 Rewards and goals“):

| Belohnung | Bedingung |
|---|---|
| Stadtbrunnen | 500 Einwohner |
| Uhrturm | 1.000 Einwohner |
| Rathaus | 2.000 Einwohner |
| Riesenrad | 5.000 Einwohner |
| Observatorium | 8.000 Einwohner und eine Universität |
| Bürgermeistervilla | 10.000 Einwohner |
| Zoo | 12.000 Einwohner |
| Opernhaus | 15.000 Einwohner |
| Fernsehturm | 20.000 Einwohner |
| Olympiastadion | 25.000 Einwohner |
| Kathedrale | 30.000 Einwohner |
| Großes Denkmal | 50.000 Einwohner |
| Raumfahrtzentrum | 75.000 Einwohner |
| Burg | 500.000 $ in der Kasse |
| Goldener Wolkenkratzer | 1.000.000 $ in der Kasse |
| Leuchtturm | 150 Arbeitsplätze im Seehafen |
| Musikpavillon | 250 Einwohner |
| Alte Windmühle | Stadt ist 3 Jahre alt |
| Triumphbogen | Stadt ist 10 Jahre alt |
| Wissenschaftsmuseum | 9.000 Einwohner und eine Bibliothek |
| Botanischer Garten | 12 Parks |
| Ballonwiese | 100 Arbeitsplätze am Flughafen |
| Aquarium | 18.000 Einwohner (am Wasser) |
| Rennstrecke | 20.000 Einwohner und Autobahnanschluss |
| Konzerthalle | 22.000 Einwohner und eine Universität |
| Hauptbahnhof | 3 Bahnhöfe |
| Öko-Turm | 15.000 Einwohner und ein Recyclingzentrum |
| Wasserpark | 35.000 Einwohner |
| Freizeitpark | 45.000 Einwohner |
| Königspalast | 250.000 $ in der Kasse |
| Glaspyramide | 2.000.000 $ in der Kasse |
| Sky Needle | 100.000 Einwohner |

## Grafik und Atmosphäre (Version 4)

- **Wasser:** Farbe nach Tiefe, animierter Uferschaum und Glitzern in der Sonne.
- **Übergänge:** Auffahrten mit Einfädelspur und Leitplanken-Lücke, wenn eine Straße auf eine Schnellstraße trifft.
  Fahrbahnverengung beim Übergang Schnellstraße → Straße und Autobahn → Schnellstraße.
  Kurven werden rund, Kreuzungen großer Straßen werden zu Kreisverkehren.
- **Gebäude:** 12 Formen pro Ausbaustufe. Dazu Dachziegel-Struktur, Fensterbänke, Vordächer sowie
  Klimageräte und Wassertanks auf Flachdächern.
- **Schatten:** Hohe Gebäude werfen lange Schatten auf Nachbarfelder.
- **Landschaft:** Die Farbe ändert sich mit der Höhe, mit Felsen und Schneekuppen auf Bergen.
  Dazu Blumenwiesen und fünf Baumarten (Laubbaum, Nadelbaum, Birke, Pappel, Obstbaum).
- **Straßenleben:** Laternen, Ampeln, geparkte Autos, Fußgänger, Busse, Müllwagen und Spaziergänger in Parks.
  Bei Bränden rückt die Feuerwehr mit Blaulicht und Wasserstrahl an. Dazu fliegende Vögel.
- **Tag und Nacht:** Ein Tag dauert bei normaler Geschwindigkeit 10 Minuten. Nachts leuchten Fenster,
  Laternen und Scheinwerfer. Mit der Taste `N` schaltest du das ein und aus.
- **Jahreszeiten:** Schnee im Winter, buntes Laub im Herbst, Blüten im Frühling.
- **Wetter:** Wolken mit Schatten, Regen, Schneefall und Morgennebel.
- **⚙️ Einstellungen:** Tag und Nacht, Jahreszeiten, Wetter und Detailstufe (niedrig / mittel / hoch) lassen sich
  einzeln abschalten bzw. wählen.

## Neu in Version 5

- PIN für Spieler, Müllabfuhr, Bus, Bahn, U-Bahn, Tunnel, vier neue Kraftwerke, 16 neue Belohnungen.
- 20 statt 12 Gebäudeformen je Zone und Ausbaustufe, größere und schönere Mall, Arena und Stadion.
- Grafik: Licht-Verläufe an Hauswänden, Spiegelungen in Fenstern, weiche Schatten am Boden, Grasbüschel,
  echte 3D-Fahrzeuge (Taxis, Lieferwagen, Polizei, Krankenwagen, Radfahrer), Baukräne an wachsenden Häusern,
  Boote auf Seen, Heißluftballons, Achterbahn, Rennautos, drehendes Riesenrad und Windmühle.
- Ein Spieltag dauert jetzt 10 Minuten.
- Straßen, die nur neben einer Schnellstraße entlanglaufen, bekommen keine Auffahrten mehr auf jedem Feld.

## Steuerung

| Eingabe | Funktion |
|---|---|
| Linke Maustaste | Werkzeug benutzen (Ziehen für Straßen, Zonen, Gelände) |
| Rechte Maustaste ziehen | Karte verschieben |
| Mausrad, `+` / `-` | Zoomen |
| Pfeiltasten / WASD | Karte scrollen |
| `Z` / `X` | Ansicht drehen |
| `N` | Tag und Nacht ein/aus |
| Leertaste | Pause |
| `R` `H` `M` `P` | Straße, Schnellstraße, Autobahn, Stromleitung |
| `T` / `U` | Eisenbahn / U-Bahn-Tunnel |
| `1` – `6` | Wohnen, Gewerbe und Industrie, jeweils niedrige und hohe Dichte |
| `7` / `8` | Seehafen-Zone / Flughafen-Zone |
| `Q` `B` | Inspect, Bulldozer |

## Dateien

| Datei | Inhalt |
|---|---|
| `js/data.js` | Alle Zahlen: Kosten, Gebäude, Werkzeuge, Freischaltungen |
| `js/sim.js` | Die Simulation: Wachstum, Strom, Nachfrage, Budget, Feuer, Belohnungen |
| `js/sprites.js` | Die Grafik. Gebäude sind kleine 3D-Szenen und lassen sich deshalb drehen. |
| `js/render.js` | Darstellung mit Höhen, Drehung, Brücken, Schiffen, Flugzeugen und Minikarte |
| `js/world.js` | Karte, Gelände, Höhen und Geländeformung |
| `js/game.js` | Bedienung, Werkzeuge und Fenster im Spiel |
| `js/main.js` | Startbildschirm, Spieler- und Städteverwaltung |
| `3d/render3d.js` | Die 3D-Darstellung: Gelände, Gebäude, Verkehr, Licht (nutzt die Gebäude-Beschreibungen aus `sprites.js`) |
| `3d/game3d.js` | Zusätzliche 3D-Kamerasteuerung |
| `3d/lib/three.min.js` | Die 3D-Bibliothek three.js (MIT-Lizenz) |
