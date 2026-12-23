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

**Werte im Meldetext:** Mit `{datenpunkt.id}` fügst du den Wert eines anderen Datenpunkts ein, z. B.
`Störung Füllstand {0_userdata.0.Fuellstand} %` wird zu „Störung Füllstand 50 %". `{id:1}` rundet auf 1 Nachkommastelle.
Der Wert wird beim Auslösen der Meldung **festgehalten** und steht so auch in der Historie.

## Status
Kommend → Kommend, quittiert → Gegangen → (Gegangen, quittiert = nur noch in der Historie).
Klassen ohne Quittierpflicht gelten sofort als quittiert.

## Datenpunkte (`stoermeldung.0.alarms.*`)
`html` (aktive Liste), `htmlHistory`, `active`/`history` (JSON), `count`, `unackCount`, `anyActive`, `anyUnacked`,
`ack` (Meldungs-ID schreiben), `ackAll` (Button), `clearHistory` (Button).

## VIS 1
Schritt-für-Schritt-Anleitung (Import, View-Namen, Einstellungen, Update von 0.1.7): siehe [ANLEITUNG-VIS1.md](ANLEITUNG-VIS1.md).

## Updates / Datensicherheit
Instanz-Einstellungen und Datenpunkt-Konfiguration bleiben bei Updates erhalten. Die Historie wird als Datei
(`history.json`, mit Formatversion und Sicherungskopie `history.bak.json`) im Adapter-Dateispeicher gesichert und
zusätzlich im Datenpunkt `alarms.history`. Beim Start wird in dieser Reihenfolge gelesen: Datei → Sicherung → Datenpunkt.
Ältere Formate werden automatisch migriert.
