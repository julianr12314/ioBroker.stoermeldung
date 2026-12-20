# ioBroker.stoermeldung

Störmeldungsliste im Stil der Meldeanzeige eines Siemens KTP-Panels.

## Installation
ioBroker Admin → Adapter → „Aus eigener URL installieren" (Katze/GitHub-Symbol) →
`https://github.com/julianr12314/ioBroker.stoermeldung` (Repo muss öffentlich sein). Danach eine Instanz anlegen.

## Einrichtung
1. **Instanz-Einstellungen:** Meldeklassen (Name, Farbe, Quittierpflicht) hinzufügen/ändern/umbenennen; max. Historienlänge (Standard 1000).
   Die ID einer Klasse bleibt beim Umbenennen gleich – Datenpunkte behalten ihre Zuordnung.
2. **Pro Datenpunkt:** Objekte → Zahnrad (Custom-Einstellungen) bei „stoermeldung.0":
   Meldetext (leer = Name des Datenpunkts; Raum und Funktion kommen automatisch aus den Aufzählungen), Klasse, Bedingung (true / false / > / < / = / ≠ Grenzwert), Verzögerung in Sekunden.

## Status
Kommend → Kommend, quittiert → Gegangen → (Gegangen, quittiert = nur noch in der Historie).
Klassen ohne Quittierpflicht gelten sofort als quittiert.

## Datenpunkte (`stoermeldung.0.alarms.*`)
`html` (aktive Liste), `htmlHistory`, `active`/`history` (JSON), `count`, `unackCount`, `anyActive`, `anyUnacked`,
`ack` (Meldungs-ID schreiben), `ackAll` (Button), `clearHistory` (Button).

## VIS 1
`vis1/meldeliste-widgets.json` in VIS 1 importieren (Widgets → Import): ein Listen-Widget (`{stoermeldung.0.alarms.view}`),
ein „Alle quittieren"-Button und ein Umschalt-Button Aktuell/Historie (`{stoermeldung.0.alarms.viewButton}`). Ein Klick auf eine
unquittierte Zeile quittiert diese Meldung. Es wird kein JavaScript im Widget benötigt.

## Updates / Datensicherheit
Instanz-Einstellungen und Datenpunkt-Konfiguration bleiben bei Updates erhalten. Die Historie wird als Datei
(`history.json`, mit Formatversion und Sicherungskopie `history.bak.json`) im Adapter-Dateispeicher gesichert und
zusätzlich im Datenpunkt `alarms.history`. Beim Start wird in dieser Reihenfolge gelesen: Datei → Sicherung → Datenpunkt.
Ältere Formate werden automatisch migriert.
