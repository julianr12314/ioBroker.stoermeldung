# VIS 1: Meldeliste einrichten (Kompaktansicht + Popup)

Ergebnis: Auf deiner Hauptseite steht eine kleine Liste mit den neuesten Meldungen (Standard 4) und ein Button
„Alle anzeigen". Der Button öffnet die volle Liste als Dialog (Popup) mit „Quittieren" und dem Umschalter
Aktuell/Historie. Das Popup bleibt beim Quittieren offen.

Voraussetzung: Adapter ab **0.1.8** installiert, Instanz läuft (`stoermeldung.0`), und das VIS-1-Widgetset **jqui** ist
vorhanden (gehört normalerweise zu VIS dazu).

## Wenn du 0.1.7 schon eingerichtet hattest
Lösche in der Hauptview die beiden Widgets aus 0.1.7 (Kompaktliste mit eingebautem Button und das große Popup-Widget).
Danach weiter mit Schritt 1.

## 1. Popup-View anlegen
1. VIS-Editor → oben **Ansicht** (View) → **Neue Ansicht hinzufügen**.
2. Name **genau** `Stoermeldung_Popup` (Groß-/Kleinschreibung beachten).
3. In dieser View: **Widgets → Importieren**, Inhalt von `vis1/popup-view-widgets.json` einfügen, bestätigen.
   Es erscheint ein weißes Widget mit der vollen Liste (`{stoermeldung.0.alarms.popup}`), Position 0/0, Größe 960×600.
4.
   nötig – nur das Binding im HTML-Feld anpassen.

## 2. Kompaktliste und Button auf der Hauptseite
1. Wechsle in die View, auf der die Meldungen stehen sollen.
2. **Widgets → Importieren**, Inhalt von `vis1/meldeliste-widgets.json` einfügen.
   Es entstehen zwei Widgets: die **Kompaktliste** (`{stoermeldung.0.alarms.viewCompact}`) und darunter der Button
   **„Alle anzeigen"** (Widget „jqui – Dialog – Icon" bzw. `tplContainerIconDialog`).
3. Button-Widget markieren und prüfen (Reiter „Allgemein"):
   - **View** (`contains_view`) = `Stoermeldung_Popup`
   - Dialogbreite/-höhe = 1000 × 650 (an dein Display anpassen)
   - **Modal** an, **Autoclose** 0 (sonst schließt der Dialog nach X Sekunden von selbst)
   - Dialogtitel setzt du dort ebenfalls, z. B. „Störmeldungen".
4. Passt der Button optisch nicht (nur Icon, kein Text): im Widget-Reiter „CSS Schrift & Text" bzw. „Allgemein"
   den Text setzen. Falls der Import das Widget nicht anzeigt, lege es selbst an:
   **Widget hinzufügen → jqui – Dialog – Icon**, dort `View = Stoermeldung_Popup` eintragen.

## 3. Einstellungen im Adapter
- Anzahl Zeilen der Kompaktansicht: Instanz-Einstellungen → **Zeilen in der Kompaktansicht** (Standard 4).
- Klassen, Farben, Historienlänge: ebenfalls dort (siehe README).

## 4. Bedienung
- Die Liste zeigt nur aktive Meldungen; gegangene stehen in der Historie.
- Im Popup: **Quittieren** (schickt die Quittierbits an die Steuerung), **Historie anzeigen / Aktuelle Meldungen anzeigen**; Schließen mit dem X des Dialogs.
- Unter der Kompaktliste steht „+ n weitere", wenn mehr aktive Meldungen da sind.

## Fehlersuche
- Liste leer / Text `{stoermeldung.0...}` sichtbar: Instanzname prüfen, Instanz läuft? Datenpunkte unter
  `stoermeldung.0.alarms.*` vorhanden?
- Button öffnet nichts: View-Name `Stoermeldung_Popup` exakt prüfen, Widget-Einstellung `View` kontrollieren.
- Dialog zu klein/groß: Dialogbreite/-höhe am Button-Widget und die Widget-Größe in der Popup-View anpassen.
- Nach einem Adapter-Update im VIS-Editor Strg+F5.
