# Changelog

Neueste Version zuerst. Zu jeder Version gehört ein Eintrag hier (und in `io-package.json` unter `news`).

## 0.6.1 – 2026-12-30
- Behoben: Ein leerer Wert (null, z. B. nach dem Wiederverbinden mit der S7) galt als false und konnte einen falschen Feueralarm auslösen. Leere Werte zählen jetzt als
  „unverändert", egal aus welchem Adapter sie kommen; es gilt der letzte gültige Wert. Ein gültiges „nicht OK" löst weiter sofort aus.
- Behoben: Telegram-Nachrichten gingen verloren, wenn die Telegram-Instanz gerade nicht lief. Der Adapter wartet jetzt auf ihre Bestätigung und wiederholt bis zu 24 Stunden lang
  (alle 15 s bis 5 min, auch über einen Neustart hinweg). Verspätete Nachrichten nennen die Zeit, zu der die Meldung kam. Im seltenen Fall, dass nur die Bestätigung
  verloren geht, kommt eine Nachricht doppelt.
- Behoben: Ein Alarm bei stehender Verbindung wurde zurückgehalten, wenn die Verbindung innerhalb von 3 s danach abbrach. Er wird jetzt gesendet.
- Geändert: Meldungen auf `<Instanz>.info.*` warten nicht auf die Verbindung dieser Instanz, sie beschreiben sie ja selbst.
- Geändert: Datenpunkte und Historie-Datei werden nur noch bei Änderungen geschrieben, nicht mehr bei jedem Wechsel des Toggle-Bits (vorher etwa 13 Datenpunkte pro Sekunde).
- Behoben: Bei schneller Folge von Änderungen wurde das Speichern der Historie immer weiter aufgeschoben.
- Vorhandene Einstellungen und die Historie bleiben unverändert.

## 0.6.0 – 2026-12-30
- Neu: Reiter „Telegram bei Verbindung". Meldungen der dort eingetragenen Instanzen (z. B. `opcua.0.info.connection`) gehen nur per Telegram raus, wenn die Verbindung steht.
  Nach dem Wiederverbinden wartet der Adapter (Standard 60 s) und sendet nur, was dann noch ansteht. Die Visu zeigt Meldungen weiter sofort. „Verbindung (Toggle-Bit)" meldet immer.
- Neu: Feld „Nur wenn" je Datenpunkt (Zahnrad und Admin-Seite „Störmeldungen", aufklappen), z. B. EN eines Rauchmelders. Solche Meldungen kommen frühestens nach 3 s,
  weil Freigabe und Meldebit nicht gleichzeitig ankommen. Hat der Datenpunkt keinen Wert, wird gemeldet.
- Geändert: Geänderte Einstellungen eines überwachten Datenpunkts gelten sofort, nicht erst beim nächsten Wertwechsel.
- Vorhandene Einstellungen und die Historie bleiben unverändert; ohne Eintrag verhält sich Telegram wie bisher.

## 0.5.1 – 2026-12-30
- Behoben: Beim Update von 0.4.0 fehlte die Klasse „Feuer". ioBroker ergänzt neue Einstellungen beim Update mit ihrem Standardwert, dadurch galt die einmalige Ergänzung
  schon als erledigt. Sie wird jetzt beim nächsten Start nachgeholt.

## 0.5.0 – 2026-12-30
- Neu: Klasse „Feuer" (ID `feuer`). In bestehenden Installationen wird sie beim ersten Start einmalig ergänzt, vorhandene Klassen bleiben unverändert.
- Neu: Haken „Blinkt" je Klasse (Standard: nur Feuer). In `alarms.active` steht dazu je Meldung `blink`.
- Neu: Reiter „Quittieren" mit den Datenpunkten, die beim Quittieren auf true gesetzt werden (Quittierbits der S7), wahlweise mit automatischem Zurücksetzen.
- Neu: `alarms.recent` mit den letzten 100 gegangenen Meldungen für den Verlauf in der Visu.
- Geändert: Der Adapter hält Meldungen nicht mehr selbst bis zum Quittieren fest. Ist ein Fehler weg, steht er nur noch in der Historie; ob er gespeichert wird,
  entscheidet die S7. Aktive Meldungen lassen sich nicht wegquittieren. Der Haken „Quittierpflicht" entfällt, `alarms.ack` wirkt wie `alarms.ackAll`.
- Behoben: Eine Meldung blieb aktiv, wenn ihr Datenpunkt nicht mehr überwacht oder gelöscht wurde.
- Admin-Texte der Instanz-Einstellungen zusätzlich auf Englisch. Tests mit @iobroker/testing (`npm test`).

## 0.4.0 – 2026-12-23
- Neu: Auf der Admin-Seite „Störmeldungen" öffnet „Auswählen …" ein Fenster mit aufklappbarem Ordnerbaum und Suche nach ID oder Name. Mehrere Datenpunkte lassen sich
  anhaken und zusammen hinzufügen, schon überwachte sind markiert. Dasselbe Fenster gibt es bei den Zusatzwerten {1} und {2} („…"). Das Textfeld bleibt.
- Neu: Telegram-Empfänger je Klasse (Tabelle „Meldeklassen"): Personen und Gruppen aus den bekannten Chats der Telegram-Instanz (`communicate.chats`, `communicate.users`),
  mehrere möglich; ohne Auswahl geht die Nachricht wie bisher an alle. Bestehende Klassen bleiben unverändert (= alle).

## 0.3.3 – 2026-12-23
- Geändert: Die Admin-Seite „Störmeldungen" übernimmt das Design des Admins (dunkel oder hell, aus dem Parameter `react`; ohne Parameter das Farbschema des Browsers).
- Geändert: Spalten schmaler (feste Spaltenbreiten, Eingabefelder füllen die Zelle), die Tabelle passt jetzt in die Breite.

## 0.3.2 – 2026-12-23
- Behoben: Admin-Seite „Störmeldungen" meldete bei Bestandsinstallationen weiter 404 (alter Link `tab.html` im Instanzobjekt).
  `adminTab.link` ist jetzt ausdrücklich `adapter/stoermeldung/tab.html`, und der Adapter korrigiert beim Start einen falschen Link im eigenen Instanzobjekt selbst.

## 0.3.1 – 2026-12-23
- Behoben: Die Admin-Seite „Störmeldungen" meldete 404 (Datei /tab.html nicht gefunden). Admin nimmt `adminTab.link` wörtlich als Pfad ab Admin-Wurzel;
  `link` entfällt jetzt, damit gilt der Standardpfad `adapter/stoermeldung/tab.html`.

## 0.3.0 – 2026-12-23
- Neu: eigene Admin-Seite „Störmeldungen" (Menüpunkt links) mit allen überwachten Datenpunkten in einer Tabelle:
  Suche, Filter nach Klasse und Raum, mehrere Zeilen gemeinsam ändern oder entfernen, Datenpunkte hinzufügen, Zusatzwerte zum Aufklappen, ein Speichern-Knopf.
- Geändert: der Reiter „Datenpunkte (Übersicht)" aus 0.2.0 entfällt, die neue Seite ersetzt ihn.

## 0.2.0 – 2026-12-23
- Neu: zwei Zusatzwerte `{1}` und `{2}` im Meldetext (Datenpunkt, Einheit, Nachkommastellen), beim Auslösen festgehalten; Texte aus `common.states`.
- Neu: Wert beim Gehen in der Historie (Spalte „Werte").
- Neu: Hysterese „Geht bei" für Bedingungen > und <.
- Neu: Bedingung „Verbindung (Toggle-Bit)" mit einstellbarer Zeit (Standard 10 s).
- Neu: Telegram-Nachricht beim Kommen, Haken je Klasse, je Datenpunkt „Wie Klasse" / „Immer" / „Nie", Instanz einstellbar.
- Neu: Historienfilter nach Klasse, Raum und Zeitraum.

## 0.1.9 – 2026-12-23
- Neu: Platzhalter `{datenpunkt.id}` im Meldetext (Wert wird beim Auslösen festgehalten).

## 0.1.8 – 2026-12-22
- Geändert: Popup als eigene VIS-View (Dialog) statt Widget mit Sichtbarkeitsbedingung; Anleitung `ANLEITUNG-VIS1.md`.

## 0.1.7 – 2026-12-21
- Neu: Kompaktansicht (neueste Meldungen, Anzahl einstellbar) und Popup mit voller Liste.

## 0.1.6 – 2026-12-20
- Neu: leerer Meldetext = Name des Datenpunkts; Spalten Raum und Funktion aus den Aufzählungen.
- Geändert: Historie behält die Klassenfarben.

## 0.1.5 – 2026-12-20
- Behoben: fehlendes Adapter-Icon.

## 0.1.4 – 2026-12-20
- Neu: Umschalter Aktuell/Historie (Datenpunkte `alarms.view`, `alarms.viewButton`, `alarms.showHistory`).

## 0.1.3 – 2026-12-20
- Behoben: Historien-Datei konnte nicht gespeichert werden (meta-Objekt `data` fehlte).

## 0.1.2 – 2026-12-20
- Behoben: ungültige jsonConfig (`i18n` fehlte); Repo-Name auf `ioBroker.stoermeldung` angepasst.

## 0.1.1 – 2026-12-20
- Neu: Historie als Datei mit Formatversion, Sicherungskopie und Migration.

## 0.1.0 – 2026-12-20
- Erste Version: Meldungen mit Kommend/Gegangen/Quittiert, frei konfigurierbare Klassen, Konfiguration pro Datenpunkt im Zahnrad,
  Bedingungen (true/false, >, <, =, ≠) mit Verzögerung, Historie, VIS-1-Meldeliste.
