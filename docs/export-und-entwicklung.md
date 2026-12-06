# Export und Entwicklung

## Datenverwaltung in der Entwicklung

`DATA_DELETION_ENABLED=true` aktiviert die Datenverwaltung nur für eine bewusst gewählte lokale Entwicklungsdatenbank. Die API verlangt Same-Origin-JSON-POSTs, eine einmalige Vorschau und eine exakte Bestätigungsphrase; das ersetzt keine Anmeldung. In den Profilen `container`, `prod` und `production` bleiben Status- und Löschendpunkte unabhängig von Overrides gesperrt. Provider-Pausen bleiben nach Neustarts bestehen und werden nur über **Daten verwalten → ausdrücklich wieder freigeben** aufgehoben. Löschtests ausschließlich mit synthetischen Daten in isolierten Testdatenbanken durchführen.

## Trainingszusammenfassung kopieren

Auf einer Aktivitätsdetailseite erstellt **Trainingszusammenfassung** eine kompakte Vorschau, die per **Für ChatGPT kopieren** erst nach einem Klick in die lokale Zwischenablage kopiert wird. Es findet keine Verbindung zu ChatGPT oder einem anderen externen Dienst statt.

Wählbar sind JSON und YAML; beide enthalten dieselben Daten: Schema-Version, Sportart, lokales Kalenderdatum des Aktivitätsstarts, Distanz, Gesamt- und Bewegungszeit, Pace, Herzfrequenz, Kadenz, Anstieg sowie vorhandene Garmin Aerobic/Anaerobic Training Effects und Training Load. Die Pace verwendet wie die Aktivitätsdetailseite Gesamtzeit geteilt durch Gesamtdistanz. Kadenz wird einmal von FIT-Schritten pro Schrittzyklus in `steps/min` umgerechnet. Fehlende Werte werden weggelassen, gemessene Nullwerte bleiben erhalten.

Optional fügt **Runden/Splits hinzufügen** aufgezeichnete Runden mit ihrer tatsächlichen Distanz oder zuverlässig aus Messpunkten abgeleitete Kilometer-Splits hinzu. Abgeleitete Splits enthalten keine Herzfrequenz. Nicht zuverlässig verfügbare Splits werden ausgelassen. Exportiert werden keine GPS-Koordinaten oder Streckenverläufe, FIT-Rohdaten, Dateipfade, Zugangsdaten oder persönlichen Kontodaten.

Beispiel (gekürzt):

```json
{
  "schema_version": 1,
  "sport": "running",
  "date": "2026-11-10",
  "distance_km": 10.04,
  "elapsed_sec": 3630,
  "avg_pace_sec_per_km": 362,
  "heart_rate_bpm": { "avg": 149, "max": 172 },
  "garmin": { "aerobic_training_effect": 3.4, "training_load": 126 }
}
```

## PDF- und PNG-Export

In der Aktivitätsansicht erstellt der Server das PDF beim Download oder verwendet ein bereits zwischengespeichertes Standard-PDF. PNG wird im Browser erstellt; mehrseitige PNGs kommen als ZIP. Die Dateien heißen beispielsweise `training_2026-12-04_10km.pdf` oder `training_2026-12-04_10km.png`. Das Datum folgt der lokalen Zeitzone des Browsers, die Distanz wird auf ganze Kilometer abgerundet. Karte und GPS-Koordinaten fehlen in beiden Formaten.

Für den PDF-Export mit `./dev.sh` einmalig die Headless-Shell und ihre Systembibliotheken installieren. Nach Änderungen an der Berichtsansicht den Frontend-Build erneut erstellen:

```bash
cd frontend
npm ci
npx playwright install --with-deps --only-shell chromium
npm run build
cd ..
./dev.sh
```

Chromium muss unter einem Nicht-Root-Benutzer mit funktionierender Sandbox laufen. Auf Linux muss die lokale Sicherheitsrichtlinie den Browser-User-Namespace zulassen. Falls nötig, kann ein lokal zugelassener Chromium-Pfad über `PDF_CHROMIUM_EXECUTABLE` gesetzt werden. Details zu Containerbetrieb, Limits und Messungen stehen in [Containerbetrieb](containerization.md#pdf-export).

## Tests

Voraussetzungen für den vollständigen Lauf: Docker mit Compose und verfügbarem Daemon, Git, Java, Node.js/npm, jq, OpenSSL, Python 3 und `pdftotext` aus `poppler-utils`. Für den Playwright-Browser können Systembibliotheken nötig sein. Keine `TEST_*`- oder Datenbankverbindungsvariablen vorbelegen; der Runner verwaltet seine isolierte Umgebung selbst.

```bash
./scripts/test-all.sh
```

Das Skript führt Backend-, Frontend- und Playwright-Tests sequenziell gegen eine pro Lauf neu angelegte PostgreSQL-Datenbank, ein eigenes Compose-Projekt und dynamische Loopback-Ports aus. Es baut das Anwendungsimage für Playwright und benötigt `pdftotext` aus `poppler-utils` für die Inhaltsprüfung des PDFs. Eigene temporäre Ressourcen werden anschließend geprüft und entfernt. Mit `./scripts/test-all.sh --keep-on-failure` bleiben Datenbank und Testdaten eines fehlgeschlagenen Laufs zur Fehlersuche erhalten.

Der Playwright-Smoke kann separat innerhalb einer explizit bereitgestellten isolierten `TEST_*`-Umgebung über `frontend/scripts/phase1-smoke.sh` ausgeführt werden. Er startet keine Datenbank selbst. Vorab im Repository-Stamm `export TEST_PDF_IMAGE="sporttracker-pdf-test:$TEST_RUN_ID"` setzen und `docker build -t "$TEST_PDF_IMAGE" .` ausführen.

Die Tests decken unter anderem Import, Persistenz, Dashboard, Aktivitätsdetails und Export ab.
