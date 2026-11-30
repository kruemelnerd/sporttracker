# M9.6 – Aktivitätsstatistiken und Detailseite

## Absicht

Die Aktivitätsdetailseite soll gleichzeitig eine schnelle Übersicht und einen vollständigen Trainingsrückblick bieten. Die vorhandenen FIT-/Garmin-Werte, Diagramme, Workout-Intervalle, Runden und Exportmöglichkeiten bleiben erhalten; fehlende Werte werden nur angezeigt, wenn sie aus vorhandenen Quellen belastbar verfügbar sind.

## Ziele und Nicht-Ziele

- In der Kopfzeile nur Distanz, Gesamtzeit, Durchschnittspace, durchschnittliche Herzfrequenz und Höhenanstieg als Kennzahlen anzeigen.
- Darunter die Reihenfolge Trainingsanalyse, Laufstrecke, Trainingsdiagramme, Workout-Intervalle (falls vorhanden), Runden, eingeklappte „Alle Statistiken“ und eingeklappter Export.
- Statistiken responsiv und kompakt nach den zehn angefragten Themen gruppieren; leere Gruppen nicht rendern.
- Bestehende Kartenposition, FIT-Import, Diagramminteraktionen, Workout-Ziele/-Intervalle, Runden, Exportformat und lokale Datenspeicherung unverändert erhalten.
- Keine neue Garmin-Cloud-Integration, keine Geräte-/Schuh-/Trainingsplanverwaltung, keine Garmin-Connect-Nachbildung und keine Dependency-Upgrades.

## Befund und Datenregeln

- `origin/main` enthält bereits M9.5: FIT-Records persistieren Schrittlänge, vertikale Bewegung, vertikales Verhältnis, Bodenkontaktzeit/-balance, Temperatur und Leistung; Workout-Intervalle und Pausen werden ebenfalls gespeichert und über die Aktivitäts-API geliefert.
- Aktivitätswerte enthalten bereits Gesamt-/Bewegungszeit, Distanz, Pace-/Geschwindigkeitsquelle, Herzfrequenz, Kadenz, Höhenanstieg und Gesamtkalorien. Garmin-JSON-Enrichment liefert aktuell Aktivitätsnamen, Durchschnittsgeschwindigkeit, Training Effect und Load.
- Laufdynamik- und Temperaturwerte sind im aktuellen Adapter nur als optionale FIT-Records bestätigt, nicht als Aktivitätsdurchschnitte. Minima/Maxima kommen direkt aus vorhandenen gültigen Records. Ein berechneter Durchschnitt ist ein zeitgewichteter Mittelwert aus benachbarten Records mit gültiger Messung und ansteigender Zeit; Messlücken (fehlende Messung oder Zeit) werden nicht überbrückt, lange Zeitabstände über dem Doppelten des Median-Recordabstands ausgeschlossen. Mindestens zwei gültige Intervalle müssen verbleiben, sonst wird kein Durchschnitt angezeigt. Diese Aggregation wird als „aus Records“ gekennzeichnet und nicht als Garmin-Originalwert ausgegeben.
- Originale Aktivitäts-/FIT-/Garmin-Summen und -Durchschnitte haben Vorrang, wenn sie dieselbe Kennzahl liefern. FIT-Kadenz wird entsprechend der vorhandenen Konvention von Schritten pro Schrittzyklus in Schritte/min umgerechnet; Einheiten werden bei Record-Aggregationen vor der Anzeige normalisiert.
- Geplante Gruppen und Kennzahlen:

  | Gruppe | Kennzahlen / Einheit | Quelle und Regel |
  |---|---|---|
  | Zeit und Distanz | Distanz (km), Gesamtzeit, Bewegungszeit, Timer-Pausen (hh:mm:ss) | Aktivität/FIT; Pausen aus vorhandenen FIT-Events. Lauf- und Inaktivitätszeit nicht aus Bewegungszeit oder Pausen ableiten. |
  | Pace und Geschwindigkeit | Durchschnittspace, Bewegungspace, beste Pace (min/km), Durchschnitts-/Bewegungs-/Maximalgeschwindigkeit (km/h) | Garmin-/FIT-Aktivitätswert bevorzugt; Bewegungspace aus Distanz ÷ Bewegungszeit; Höchstwert aus Records. |
  | Herzfrequenz | Durchschnitt/maximal (bpm), Erholung (bpm) | FIT-Aktivität/Records; Erholung nur mit explizitem Quellwert. |
  | Training Effect | Aerob, anaerob, Trainingsbelastung, Haupttrainingsnutzen | Aktuelles Garmin-JSON/FIT nur, wenn genaues Feld bestätigt ist; vorhandene Aerobic-/Anaerobic-Effekte und Load anzeigen. |
  | Laufeffizienz | Kadenz Ø/max. (spm), Schrittlänge (m), vertikale Bewegung (cm), vertikales Verhältnis (%), Bodenkontaktzeit (ms), Bodenkontaktbalance (L/R, %) | FIT-Aktivitätswert für Kadenz bevorzugt; die übrigen Durchschnitte aus FIT-Records aggregiert; Balance bleibt gemessener FIT-Prozentwert. |
  | Höhe | Anstieg/Abstieg, minimale/maximale Höhe (m) | FIT-Aktivität/Laps bevorzugt; bestehende Record-Logik für fehlende Summen/Extrema. |
  | Kalorien und Flüssigkeit | Gesamtkalorien, Ruhe-/Aktivitätskalorien (kcal), geschätzter Schweißverlust (ml) | FIT-/Garmin-Originalwerte; nicht aus Gesamtenergie oder Wetter schätzen. |
  | Temperatur | Durchschnitt/minimal/maximal (°C) | Records; zeitgewichteter Mittelwert und gemessene Extrema. |
  | Intensitätsminuten | Minuten | Nur explizites Quellfeld. |
  | Selbsteinschätzung | Befinden, empfundene Anstrengung | Nur explizite Quellfelder. |

- Mit den gegenwärtig bestätigten Daten bleiben Ruhe-/Aktivitätskalorien, Erholungsherzfrequenz, Lauf-/Inaktivitätszeit, Haupttrainingsnutzen, Intensitätsminuten, Schweißverlust und Selbsteinschätzung ohne konkretes FIT-/Garmin-JSON-Feld nicht verfügbar. Keine Garmin-Algorithmen oder externe Integration ergänzen.
- Keine Schemaänderung ist geplant, solange die gewünschten Records bereits persistiert sind; falls die Prüfung doch eine neue persistierte Rohquelle erfordert, muss sie additiv migriert und mit `database-safety` abgesichert werden.

## Verhalten und Darstellung

- Dauerwerte werden auf volle Sekunden gerundet (nicht abgeschnitten) und stets als `hh:mm:ss` mit mindestens zweistelligen Stunden angezeigt; FIT-Zeitstempel bleiben UTC-instants und werden bei der Anzeige gemäß konfigurierter Zeitzone behandelt.
- Bewegungs-Pace und Bewegungszeit müssen auf derselben Grundlage beruhen. Keine Korrekturfaktoren zur Annäherung an Garmin-Referenzwerte. Pace bleibt die reziproke Geschwindigkeit (`1000 / m/s`); Bewegungs-Pace wird aus Distanz und Bewegungszeit nur dann gebildet, wenn beide gültig sind.
- Diagramme behalten Zoom, verknüpfte Interaktionen, Tooltips, Zielbereiche und Workout-Intervalle. Wo ein gültiger Referenzwert vorliegt, zeigen Pace, Herzfrequenz, verfügbare Laufdynamik und Temperatur eine Durchschnittsreferenz; Bodenkontaktbalance zusätzlich 50/50. Tooltips/Legende benennen Messung und Referenz.
- Leistungszustand und Laufen/Gehen/Inaktiv werden nur dargestellt, wenn ihre konkrete Quelle und Semantik bestätigt sind; Auto-Pausen allein belegen keine Geh-/Inaktivitätsklassifikation.
- Vergleich von Höhenabstieg, Kadenz und Bewegungspace untersucht und dokumentiert jeweils Quelle, Einheit, Definition und Rundung im Code und in den Tests. Die vom Nutzer mitgeteilten externen Referenzwerte (Garmin/Sporttracker: Abstieg 65/60 m, Kadenz 175/174 und 187/186 spm, Bewegungspace 5:41/5:45 min/km, Bewegungszeit 1:14:26/gerundet etwa 1:15) werden gegen Formeln und Anzeige geprüft; sie sind keine im Repository vorhandene Fixture. Ohne Referenz-FIT/JSON können nicht belegte Abweichungen nicht als Fehler korrigiert werden.
- Timer-Pausen bleiben direkt nach dem optionalen Workout-Intervallabschnitt sichtbar, auch wenn keine Workout-Intervalle vorhanden sind.

## Umsetzung und Prüfung

Frontend-Arbeit bleibt in den vorhandenen Aktivitätsdetail-Utilities, der Vue-Detailseite und deren Vitest-Tests. Nur wenn die Quellenprüfung neue Daten durch die API reichen muss, werden die bestehenden FIT-Adapter-/Persistenz-/Controller-Tests und eine additive Migration ergänzt.

Tests decken eingeklappte Sektionen, Desktop-/Mobilansicht, Zeitformat, alle zehn Gruppen samt Kennzahlen und Einheiten, fehlende Werte, zeitgewichtete Aggregation inkl. Messlücken, Moving-Pace-Konsistenz, Durchschnitts-/Balance-Referenzlinien, Tooltips, erhaltene Zoom-/Intervalle-/Zielbereich-Interaktionen sowie Export/Kopieren ab. Backend-Tests und E2E verwenden ausschließlich isolierte Testdatenbanken mit geprüfter Identität (der aktuelle `scripts/test-all.sh` erzeugt ein eindeutiges `running_dashboard_test_<run-id>`-Ziel und prüft vor Reset Container, Volume und Datenbankmarker; nicht auf die Entwicklungsdatenbank zeigen). FIT-/GPS- und persönliche Daten bleiben lokal. Abschlussprüfungen: `./scripts/test-all.sh`, `cd backend && ./gradlew bootJar` und `git diff --check`; Branch `feat/m9-6-activity-statistics` committen und pushen, PR gegen `main` erstellen, nicht mergen oder deployen.
