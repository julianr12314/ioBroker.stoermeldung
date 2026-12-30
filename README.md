# ioBroker.stoermeldung

Störmeldungsliste im Stil der Meldeanzeige eines Siemens KTP-Panels.

## Installation
ioBroker Admin → Adapter → „Aus eigener URL installieren" (Katze/GitHub-Symbol) →
`https://github.com/julianr12314/ioBroker.stoermeldung` (Repo muss öffentlich sein). Danach eine Instanz anlegen.

## Einrichtung
1. **Instanz-Einstellungen → Allgemein:** Historienlänge (Standard 1000), Zeilen der Kompaktansicht (Standard 4), Telegram-Instanz (`telegram.0`).
2. **Meldeklassen:** Name, Farbe, Haken „Blinkt" und „Telegram" je Klasse. Die ID bleibt beim Umbenennen gleich.
3. **Pro Datenpunkt** (Objekte → Zahnrad bei „stoermeldung.0") **oder gesammelt in der Tabelle** „Datenpunkte (Übersicht)":
   Meldetext (leer = Name des Datenpunkts), Klasse, Bedingung, Grenzwert, „Geht bei", Verzögerung, Telegram, Zusatzwerte.

### Bedingungen
true / false / > / < / = / ≠ Grenzwert mit optionaler Verzögerung. **Geht bei** (nur > und <): Hysterese – die Meldung geht erst, wenn der
Wert die Schwelle erreicht (leer = geht sofort bei Rückkehr). **Verbindung (Toggle-Bit):** Der Datenpunkt muss regelmäßig wechseln
(z. B. 1 Hz). Wechselt er länger als „Störung nach … Sekunden" (Standard 10) nicht, kommt die Störung. Sie geht, sobald das Bit wieder wechselt.

### Zusatzwerte im Meldetext
Im Zahnrad bzw. der Tabelle bis zu zwei Datenpunkte wählen (mit Einheit und Nachkommastellen; Einheit leer = aus dem Datenpunkt) und im Text mit
`{1}` und `{2}` einsetzen, z. B. `Störung Füllstand {1}`. Die Werte werden beim Auslösen **festgehalten**. Texte kommen aus der Werteliste
(`common.states`) des Datenpunkts, sonst der Rohwert; nicht lesbar = „?". In der Historie steht zusätzlich der Wert beim Gehen („Werte": kommend → gegangen).
(Die Schreibweise `{datenpunkt.id}` aus 0.1.9 funktioniert weiter.)

### Telegram
Nachricht nur beim **Kommen**, rund um die Uhr. Pro Klasse Haken „Telegram" und optional **Empfänger** (Personen und Gruppen aus den bekannten Chats deiner Telegram-Instanz, mehrere möglich; leer = alle). Eine Gruppe erscheint dort, sobald der Bot in der Gruppe eine Nachricht erhalten hat (Bot einladen, in der Gruppe mit `/` etwas schreiben). Je Datenpunkt „Wie Klasse" (Standard), „Immer" oder „Nie".

Der Adapter wartet auf die Bestätigung der Telegram-Instanz. Läuft sie nicht oder antwortet sie nicht, wiederholt er die Nachricht bis zu 24 Stunden lang, auch nach einem Neustart.

### Leere Werte
Hat ein Datenpunkt gerade keinen Wert (null), gilt der letzte gültige Wert weiter. Ein leerer Wert löst nie eine Meldung aus und beendet auch keine.

### Historie filtern
Im Popup über der Historie: Klasse, Raum und Zeitraum (Alle, Heute, 7 Tage, 30 Tage). Auch als Datenpunkte `alarms.filterClass`, `alarms.filterRoom`, `alarms.filterPeriod`.

### Admin-Seite „Störmeldungen"
Eigener Menüpunkt im Admin (links): alle überwachten Datenpunkte in einer Tabelle, mit Name, Raum und Funktion. Direkt änderbar: Aktiv, Meldetext, Klasse,
Bedingung, Grenzwert, „Geht bei", Zeit (Verzögerung bzw. Toggle-Timeout), Telegram; die Zusatzwerte {1}/{2} mit Einheit und Stellen klappen mit ▸ auf.
Oben Suche und Filter nach Klasse und Raum. **Mehrere Zeilen** markieren und gemeinsam Klasse, Telegram, Aktiv oder Verzögerung setzen oder entfernen.
**Datenpunkt hinzufügen** über die ID oder mit „Auswählen …" (Ordnerbaum mit Suche, mehrere anhaken); der Baum steht auch bei den Zusatzwerten zur Verfügung. **Speichern** übernimmt alle Änderungen auf einmal in die Zahnrad-Einstellungen der Datenpunkte (gelb = geändert, rot = wird entfernt).
Zahnrad und Admin-Seite zeigen immer dasselbe, es gibt nur eine Konfiguration.

## Status
Aktiv → Gegangen (nur noch in der Historie). Ob ein Fehler bis zum Quittieren ansteht, entscheidet die Steuerung.
Quittieren setzt die Datenpunkte aus dem Reiter „Quittieren" auf true; aktive Meldungen bleiben stehen, bis die Steuerung sie zurücknimmt.

Telegram nur bei Verbindung: Im gleichnamigen Reiter eingetragene Instanzen (z. B. `opcua.0.info.connection`) senden erst, wenn die Verbindung seit der Wartezeit steht.
„Nur wenn" je Datenpunkt: Meldung nur, wenn ein zweiter Datenpunkt (z. B. EN) true ist.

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

## Changelog
Siehe [CHANGELOG.md](CHANGELOG.md).
