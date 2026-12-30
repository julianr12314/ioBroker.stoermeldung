# Installation und Test (ab Version 0.6.1)

## Installieren / aktualisieren
1. ioBroker Admin → Adapter → „Aus eigener URL installieren" → `https://github.com/julianr12314/ioBroker.stoermeldung` (Repo öffentlich).
2. Instanz `stoermeldung.0` neu starten, Admin-Seite mit Strg+F5 neu laden. Prüfe im Log, dass 0.6.1 läuft.
3. Deine bisherigen Einstellungen, Zahnrad-Konfigurationen und die Historie bleiben erhalten. Neue Felder haben Standardwerte.
   Die Klasse „Feuer" kommt beim ersten Start dazu.
4. Instanz-Einstellungen → Reiter „Quittieren": Quittierbit der S7 als Datenpunkt eintragen. Setzt die S7 es selbst zurück, bleibt „Nach ms auf false" auf 0.
   Für Telegram musst du bei den Klassen den Haken „Telegram" selbst setzen.

## Testplan (mit einem Test-Datenpunkt, z. B. `0_userdata.0.Test_Stoerung`)
| # | Einstellung am Datenpunkt | Aktion | Erwartung |
|---|---|---|---|
| 1 | aktiv, Meldetext leer, Klasse Störung, Bedingung true | Wert auf true | Meldung „kommend" mit dem Namen des Datenpunkts; Raum/Funktion in den Spalten |
| 2 | wie 1 | Wert auf false | Meldung verschwindet aus der aktiven Liste und steht mit Beginn und Ende in der Historie |
| 3 | Reiter „Quittieren" mit Quittierbit | bei anstehender Meldung „Quittieren" | das Bit wird true, die Meldung bleibt stehen, solange ihr Datenpunkt ansteht |
| 4 | Zusatzwert {1} = Füllstand-Datenpunkt, Meldetext `Störung Füllstand {1}` | Füllstand 50, Störung auslösen, Füllstand 20, Störung beenden | Text „Störung Füllstand 50 %"; Historie „Werte: 50 % → 20 %" |
| 5 | Zusatzwert mit Werteliste (z. B. Betriebsart) | auslösen | Text statt Zahl (aus `common.states`); ohne Liste der Rohwert; nicht lesbar „?" |
| 6 | Bedingung > 80, „Geht bei" 70 | Wert 85 → 75 → 69 | kommt bei 85, bleibt bei 75, geht bei 69 |
| 7 | Bedingung „Verbindung (Toggle-Bit)", Zeit 10 s | Bit zyklisch wechseln lassen, dann stoppen | nach 10 s ohne Wechsel Störung; wechselt das Bit wieder, geht sie |
| 8 | Klasse mit Haken Telegram, Datenpunkt „Wie Klasse" | auslösen | Telegram-Nachricht nur beim Kommen, nicht beim Gehen |
| 9 | Datenpunkt „Nie" / bei Klasse ohne Haken „Immer" | auslösen | keine bzw. doch eine Nachricht |
| 10 | Popup → Historie | Klasse/Raum/Zeitraum wählen | Liste filtert, Klassenfarben bleiben |
| 11 | Menüpunkt „Störmeldungen" im Admin (links) | Seite öffnen, Text einer Zeile ändern, Speichern | Zeile erscheint gelb, nach Speichern steht der Text im Zahnrad des Datenpunkts |
| 11b | gleiche Seite | mehrere Zeilen markieren, Klasse setzen, „Auf Auswahl anwenden", Speichern; Filter Klasse/Raum und Suche; Datenpunkt per ID hinzufügen; Zeile entfernen | alle Änderungen kommen an, entfernte Datenpunkte werden nicht mehr überwacht |
| 12a | Admin-Seite „Störmeldungen" → „Auswählen …" | Ordner aufklappen, suchen, mehrere anhaken, Übernehmen; bei den Zusatzwerten „…" | Zeilen erscheinen gelb, schon überwachte sind grau markiert; Wert landet im Feld |
| 12b | Instanz-Einstellungen → Meldeklassen → Telegram-Empfänger | eine Person und eine Gruppe wählen, Störung auslösen | Nachricht kommt nur bei den Gewählten an; ohne Auswahl bei allen |
| 13 | Reiter „Telegram bei Verbindung": `opcua.0.info.connection`, 60 s | Verbindung trennen, Meldung während der ersten 60 s nach dem Verbinden auslösen | Visu zeigt sie sofort; Telegram kommt erst nach 60 s und nur, wenn sie noch ansteht |
| 14 | „Nur wenn" = EN des Melders | EN auf false, Melder meldet nicht OK | keine Meldung; bei EN = true kommt sie nach 3 s |
| 15 | Klasse mit Telegram | Instanz `telegram.0` anhalten, Meldung auslösen, Instanz wieder starten | Nachricht kommt nach spätestens 5 min einmal, mit „Verspätet gesendet, gekommen …", wenn sie über 1 min alt ist |
| 16 | Bedingung false | Datenpunkt leer (null) setzen, danach auf false | bei null passiert nichts, bei false kommt die Meldung |
| 12 | Adapter neu starten / aktualisieren | – | offene Meldungen und Historie sind noch da |

Fehlt Telegram: im Log nach „Telegram konnte nicht gesendet werden" suchen und die Telegram-Instanz in den Einstellungen prüfen.

Lädt die Seite „Störmeldungen" nicht (Meldung „Keine Antwort vom Adapter" oder Socket-Fehler): prüfen, ob die Instanz `stoermeldung.0` läuft und Admin-Seite mit Strg+F5 neu laden. Bis dahin lassen sich alle Einstellungen weiter im Zahnrad pflegen.
