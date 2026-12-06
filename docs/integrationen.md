# Integrationen

## Lokale Entwicklung

Für `./dev.sh` Garmin in der lokalen `.env` mit `GARMIN_PERSONAL_API_ENABLED=true` aktivieren. Den Key nicht in `.env` ablegen: `~/.config/sporttracker/garmin-poc.env` mit Modus `0600` erstellen und dort die Shell-Zuweisung `GARMIN_PERSONAL_API_KEY='…'` eintragen. Das Verzeichnis benötigt Modus `0700`. Ein bereits gesetzter Key hat Vorrang; `dev.sh` reicht ihn nur an das Backend weiter. Ohne Aktivierung ist keine Key-Datei nötig. Vor Live-Sync die lokale Entwicklungsdatenbank prüfen, nie die Produktionsdatenbank verwenden.

Für Intervals.icu `INTERVALS_ICU_ENABLED=true` und `INTERVALS_ICU_API_KEY` nur in der lokalen Backend-Umgebung setzen. Keine Schlüssel in Git oder Logs schreiben.

## Garmin Connect Personal API

Garmin ist die primäre, optionale FIT-Datenquelle. FIT bleibt Quelle für Distanz, Zeit, Herzfrequenz, GPS, Höhenmeter, Laps und Zeitreihen. Garmin-JSON ergänzt den Namen, `summaryDTO.averageSpeed` (m/s, getrennt von FIT-Geschwindigkeit), `trainingEffect` und `anaerobicTrainingEffect` (Garmin-Skala 0–5), `activityTrainingLoad` sowie die Selbsteinschätzung aus `summaryDTO.directWorkoutFeel` (0/25/50/75/100) und `summaryDTO.directWorkoutRpe` (10–100 in Zehnerschritten; 0 bedeutet nicht bewertet und wird nicht gespeichert). RPE wird intern als 1–10 gespeichert. Pace wird aus vorhandener Geschwindigkeit gebildet; Moving-Pace/-Geschwindigkeit aus FIT-Distanz und Timerzeit; Best-Pace/Maximalgeschwindigkeit aus vorhandenen FIT-Record-Geschwindigkeiten. FIT-Werte werden durch die JSON-Anreicherung nicht überschrieben. Fehlende optionale JSON-Werte bleiben `null`; bei einer erneuten Synchronisierung bleiben bereits gespeicherte Werte erhalten, wenn Garmin ein Feld nicht zurückliefert; neue oder geänderte Bewertungen werden übernommen.

1. Im Garmin Connect Personal API Bereich einen Personal API Key mit gewünschter Laufzeit erstellen.
2. Den Key lokal außerhalb des Repositorys sicher ablegen, z. B. in `~/.config/sporttracker/garmin-personal-api-key` mit Dateirechten `0600`. Nicht in Git, Compose-Umgebungsdateien, Shell-Historie oder Build-Argumente schreiben.
3. Für lokale Entwicklung den Key nur dem Backend-Prozess übergeben und Garmin aktivieren:

   ```bash
   cd backend
   GARMIN_PERSONAL_API_ENABLED=true GARMIN_PERSONAL_API_KEY="$(<~/.config/sporttracker/garmin-personal-api-key)" ./gradlew bootRun
   ```

   Ohne `GARMIN_PERSONAL_API_ENABLED=true` bleibt Garmin deaktiviert. Standardmäßig sucht der Sync höchstens 20 Seiten à 50 Aktivitäten; Fensterinitialisierung: 90 Tage, anschließend 14 Tage überlappend. Interval, Seiten-/Response-Limits und Timeouts sind über `GARMIN_PERSONAL_API_*` konfigurierbar.
4. Manuellen Lauf über **Import → Garmin Connect → Jetzt synchronisieren** starten oder `POST /api/imports/garmin/sync` aufrufen. `GET /api/imports/garmin/status` zeigt Konfiguration, bestätigte Verbindung, Laufstatus, letzte Ergebnisse und Rate-Limit-Sperre; weder API-Key noch Token werden zurückgegeben.
5. Automatische Synchronisierung läuft nach aktiviertem Start und danach standardmäßig alle 30 Minuten. Ein fehlgeschlagenes/unvollständiges Fenster wird nicht als erfolgreich fortgeschrieben und bei späterem Lauf erneut geprüft.

### Garmin in Produktion aktivieren

Die Basisinstallation bleibt ohne Garmin unverändert. Für eine bewusste dauerhafte Aktivierung auf `/opt/sporttracker` den Key außerhalb des Repositorys als Secret-Datei ablegen. Der Inhalt wird interaktiv eingegeben und erscheint dadurch weder in Shell-History noch in Prozessargumenten:

```bash
sudo install -d -o root -g root -m 700 /etc/sporttracker
sudo install -o 10001 -g 10001 -m 400 /dev/null /etc/sporttracker/garmin-personal-api-key
sudoedit /etc/sporttracker/garmin-personal-api-key
sudo chmod 400 /etc/sporttracker/garmin-personal-api-key
sudo chown 10001:10001 /etc/sporttracker/garmin-personal-api-key
sudoedit /etc/sporttracker/production.env
```

In `/etc/sporttracker/production.env` (Datei weiterhin nur für den Deployment-Benutzer zugänglich, Modus `0600`) ergänzen:

```dotenv
GARMIN_PRODUCTION_ENABLED=true
GARMIN_PERSONAL_API_KEY_FILE=/etc/sporttracker/garmin-personal-api-key
```

Die folgenden Befehle als Eigentümer der Env-Datei und des Backup-Verzeichnisses mit Docker-Zugriff ausführen. Sind beide wie im README-Beispiel `root` zugeordnet, dafür eine administrative Shell nutzen; keine Rechte lockern.

`GARMIN_PRODUCTION_ENABLED=true` ist der dauerhaft gespeicherte Betriebsmodus. Nur ein vorhandener Key aktiviert nichts. Der reguläre Update-Wrapper prüft den Modus und Key vor dem Backup/Deployment; bei aktivierter, fehlender oder unsicher lesbarer Datei bricht er vor Änderungen ab. Release-Verifikation, Backup, Healthcheck und Digest-Pinning bleiben unverändert. Der Garmin-Override wird automatisch beim Status-Check, Backup, Update und Deployment hinzugefügt; ein vergessenes optionales CLI-Argument kann Garmin nicht abschalten.

Die erstmalige Aktivierung wird auch dann über den regulären, verifizierten Prozess angewendet, wenn das aktuelle Image beibehalten werden soll. Der Wrapper erkennt Änderungen an der Compose-Servicekonfiguration, erstellt das Pflicht-Backup und verifiziert/deployed denselben gespeicherten Digest erneut:

```bash
cd /opt/sporttracker
current_digest=$(sed -n 's/^SPORTTRACKER_IMAGE_DIGEST=//p' /etc/sporttracker/production.env)
bash scripts/update-production.sh \
  --env-file /etc/sporttracker/production.env \
  --project sporttracker-prod \
  --backup-dir /var/backups/sporttracker \
  "ghcr.io/kruemelnerd/sporttracker@$current_digest"
```

Konfiguration gefahrlos validieren und den aktuellen Dienststand prüfen:

```bash
cd /opt/sporttracker
docker compose --env-file /etc/sporttracker/production.env -p sporttracker-prod \
  -f compose.production.yaml -f compose.production.garmin.yaml config --quiet
docker compose --env-file /etc/sporttracker/production.env -p sporttracker-prod \
  -f compose.production.yaml -f compose.production.garmin.yaml ps
```

Updates erfolgen weiterhin ausschließlich über den [Update-Prozess mit Pflicht-Backup](../README.md#update-backup-und-neustart). Für einen reinen Neustart ohne Image- oder Konfigurationsänderung:

```bash
docker compose --env-file /etc/sporttracker/production.env -p sporttracker-prod \
  -f compose.production.yaml -f compose.production.garmin.yaml restart app
```

Zum bewussten Deaktivieren `GARMIN_PRODUCTION_ENABLED=false` in der privaten Datei setzen und denselben verifizierten Updateablauf mit dem aktuellen Digest starten. So bleiben Pflicht-Backup, Releaseprüfung und Healthcheck auch bei einer reinen Konfigurationsänderung erhalten (kein Volume löschen):

```bash
cd /opt/sporttracker
current_digest=$(sed -n 's/^SPORTTRACKER_IMAGE_DIGEST=//p' /etc/sporttracker/production.env)
bash scripts/update-production.sh \
  --env-file /etc/sporttracker/production.env \
  --project sporttracker-prod \
  --backup-dir /var/backups/sporttracker \
  "ghcr.io/kruemelnerd/sporttracker@$current_digest"
```

Der Key bleibt außerhalb von Backups/Metadaten. Für die Wiederherstellung auf isolierte neue Ressourcen müssen Betriebsmodus und Secret separat bereitgestellt und – falls Garmin auch dort aktiv sein soll – der Override zur verwendeten Compose-Datei hinzugefügt werden. Automatische Syncs starten nach dem App-Start und danach standardmäßig alle 30 Minuten. In **Import → Garmin Connect** sind letzter Versuch, letzter Erfolg, letztes Ergebnis und Scheduler-Zustand getrennt sichtbar; `GET /api/imports/garmin/status` enthält keine Zugangsdaten. Bei Fehlern `ps`/Health und lokale App-Logs prüfen, Logs vor Weitergabe bereinigen und `retryAfterUntil` beachten. Mehr als 60 Minuten ohne automatischen Trigger wird nur bei aktivierter, vollständiger und nicht rate-limitierten Integration gewarnt.

### Fehlerbehandlung und Einschränkungen

Ungültige/abgelaufene Keys, Zugriffssperren, fehlende Dateien, fehlerhafte Antworten, Netzwerkfehler, zu große Antworten/ZIPs und beschädigte FITs werden mit bereinigten Fehlercodes angezeigt. HTTP 429 beachtet `Retry-After` (begrenzt) und pausiert weitere Anfragen. Garmin-Quoten, historische Verfügbarkeit und Änderungen/Löschungen sind nicht verlässlich dokumentiert. Mehrere FIT-Dateien im ZIP oder mehrdeutige lokale Duplikate werden nicht automatisch ausgewählt/verknüpft.

Kann die Detail-API nach erfolgreichem FIT-Import nicht gelesen werden, bleiben FIT-Datei und Garmin-Zuordnung erhalten. Der Sync zeigt einen Teilfehler (`GARMIN_ENRICHMENT_FAILED`) und markiert die Anreicherung unvollständig. Beim nächsten normalen Sync im überlappenden Aktivitätsfenster wird die Garmin-Anreicherung auch für bereits zugeordnete Aktivitäten erneut angefragt; FIT wird dabei weder erneut importiert noch verändert. Es gibt keinen historischen Backfill außerhalb des normalen Sync-Fensters. Fehlende optionale Kennzahlen bleiben `null`; auch echte Nullwerte bleiben erhalten.

Die Garmin-JSON-Anreicherung bildet keine vollständige Garmin-Struktur ab; insbesondere sind Garmin-HF-Zonen und JSON-Zeitreihen nicht belegt. Running Dynamics, Temperatur und Kalorien können unabhängig davon aus vorhandenen FIT-Daten stammen. Es gibt keinen speziellen historischen Backfill oder manuellen Enrichment-Button. Die Trainingszusammenfassung exportiert vorhandene Training-Effect-/Load-/Anstiegs-/Kadenzdaten.

## Intervals.icu

1. Intervals.icu öffnen und **Settings → Developer Settings** aufrufen.
2. Einen persönlichen API-Key erstellen.
3. Den Key als Backend-Environment-Variable setzen und den automatischen Import aktivieren:

   ```bash
   read -rs -p 'Intervals.icu API-Key: ' INTERVALS_ICU_API_KEY
   export INTERVALS_ICU_API_KEY
   export INTERVALS_ICU_ENABLED=true
   ```

4. Das Backend starten. Der API-Key bleibt ausschließlich im Backend; der Sync läuft einseitig von Intervals.icu in die lokale Anwendung. Wenn Garmin und Intervals.icu beide für Automatik aktiviert sind, bleibt Garmin primär und die Intervals.icu-Automatik wird sichtbar pausiert. Manueller Intervals.icu-Sync bleibt verfügbar.
