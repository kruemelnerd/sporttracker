# PACEBASE

Dein Lauftraining, lokal im Browser: FIT-Dateien importieren, Aktivitäten auswerten und Training planen. Garmin Connect und Intervals.icu lassen sich optional anbinden.

[![Lizenz: MIT](https://img.shields.io/badge/Lizenz-MIT-blue.svg)](LICENSE)

## Das kannst du damit machen

- FIT-Dateien importieren oder Aktivitäten über Garmin Connect Personal API bzw. Intervals.icu synchronisieren.
- Dashboard, Aktivitätsdetails, Karte, Diagramme, Runden und Statistiken ansehen.
- Training planen und Trainingseffekte, Belastung sowie verfügbare Garmin-Selbsteinschätzungen auswerten.
- Berichte als PDF oder PNG exportieren und eine kompakte Zusammenfassung als JSON/YAML kopieren.
- Daten lokal verwalten; die Löschfunktion ist nur für die lokale Entwicklung freischaltbar.

## Installation: Linux, Docker und Proxmox-LXC

### 1. Host vorbereiten

Du brauchst Ubuntu oder Debian auf einem Linux-Rechner, einer VM oder einem **unprivilegierten Proxmox-LXC**; das veröffentlichte Image unterstützt `linux/amd64`. Plane etwa 4 GiB RAM, 2–4 vCPU und 40 GB plus Platz für Daten und Backups ein. Im LXC können Nesting und Keyctl nötig sein. Nie auf dem Proxmox-VE-Host installieren oder Sicherheitsprofile pauschal deaktivieren. [Voraussetzungen und Ressourcen](docs/proxmox-first-install.md#ziel-und-regeln).

Das Setup installiert nach Bestätigung fehlende Docker-/Compose-Werkzeuge, GitHub CLI und Trivy und klont das Repository bei Bedarf nach `/opt/sporttracker`. **Es startet noch keine App und erstellt keine Produktionsdaten.**

```bash
wget -O sporttracker-setup.sh https://raw.githubusercontent.com/kruemelnerd/sporttracker/main/scripts/install-host-tools.sh
less sporttracker-setup.sh
sudo bash sporttracker-setup.sh
```

Vor Root-Ausführung Datei prüfen: `main` ist veränderlich. Nutze möglichst eine unabhängig geprüfte vollständige Commit-ID in der URL und vergleiche einen unabhängig erhaltenen SHA256-Wert. Ein Hash aus derselben Quelle belegt keine Echtheit. Der [Setup-Leitfaden](docs/proxmox-first-install.md#b-einzeldatei-herunterladen-prüfen-und-installieren) erklärt das Vorgehen. Ein bestehendes Repository wird nicht überschrieben oder aktualisiert.

### 2. Docker-Deployment vorbereiten

1. `cd /opt/sporttracker` und `sudo bash scripts/proxmox-preflight.sh` ausführen; vorhandene lokale Änderungen nicht überschreiben.
2. Einen erfolgreichen GitHub-Actions-Release auswählen und den **vollständigen** SHA256-Image-Digest notieren. Zugriff auf GHCR und ausreichend Speicher für Trivy sicherstellen. Keine Tags als Produktionsreferenz verwenden.
3. Vorhandene Volumes prüfen. Nur bei bestätigter leerer Erstinstallation die externen Volumes `sporttracker-prod-postgres` und `sporttracker-prod-fit` anlegen; vorhandene Daten niemals löschen oder ersetzen. Das PDF-Cache-Volume legen die Deployment-Skripte bei Bedarf an.
4. [Secrets und `production.env` vorbereiten](docs/proxmox-first-install.md#k-docker-volumes-und-secrets-vorbereiten): unabhängige Passwörter als Dateien außerhalb des Repositories, Modus `0400`, PostgreSQL-UID `999`, App-UID `10001`; Env-Datei Modus `0600`. Keine Passwörter in Env-Datei, History oder Logs. Die Pfade und Pflicht-Keys stehen [unten](#konfiguration).
5. Vor echten Daten ein geschütztes, verschlüsseltes externes Backupziel und einen [isolierten Restore-Test](docs/containerization.md#wiederherstellung) einplanen. [Alle Vorbereitungsschritte und Freigaben](docs/proxmox-first-install.md) beachten.

### 3. Erststart

Den Platzhalter durch die vollständige Referenz aus dem geprüften Release ersetzen. Das Skript verifiziert Digest, Provenance, signierte SBOM und Trivy-Scan auf dem Zielsystem; bei Fehlern stoppen, nie Prüfungen umgehen.

```bash
cd /opt/sporttracker
sudo bash scripts/deploy-verified.sh \
  --env-file /etc/sporttracker/production.env --project sporttracker-prod \
  'ghcr.io/kruemelnerd/sporttracker@sha256:<vollständiger-digest>'
sudo docker compose --env-file /etc/sporttracker/production.env -p sporttracker-prod -f compose.production.yaml ps
```

Sind App und Datenbank `healthy`, öffne auf dem Host **http://127.0.0.1:8080**. Die App bindet nur an Loopback, PostgreSQL hat keinen Host-Port. Für Zugriff aus dem LAN einen lokalen Reverse Proxy, Firewall und vertrauenswürdiges TLS bewusst einrichten; keine Router-Portweiterleitung. Die App bietet keine Anmeldung – nur für vertrauenswürdige Nutzer freigeben. [Netzwerk und Freigabe](docs/proxmox-first-install.md#l-netzwerk-und-reverse-proxy-vorbereiten).

## Konfiguration

Dev: optionale `.env` im Repository, nur lokale Testzugänge. Prod: `/etc/sporttracker/production.env` enthält Pfade und Deploy-Einstellungen, **keine Secrets**. Die Werte der Secret-Dateien selbst liegen außerhalb des Repositories. `—` bedeutet kein Standardwert. Einzelheiten und weitere Optionen: [Integrationen](docs/integrationen.md), [Containerbetrieb](docs/containerization.md).

| Key | Zweck | Standard | Pflicht? | Dev/Prod | Speicherort |
| --- | --- | --- | --- | --- | --- |
| `DATABASE_URL`, `DATABASE_USERNAME`, `DATABASE_PASSWORD` | Lokale DB-Verbindung | `jdbc:postgresql://localhost:5432/running_dashboard` / `running_dashboard` / `running_dashboard` | optional | Dev | `.env`; nur lokal |
| `POSTGRES_ADMIN_PASSWORD_FILE`, `POSTGRES_APP_PASSWORD_FILE` | DB-Passwortdateien | — | ja | Prod | `production.env`: absolute Pfade |
| `APP_DATABASE_URL_FILE`, `APP_DATABASE_USERNAME_FILE`, `APP_DATABASE_PASSWORD_FILE` | DB-Verbindung der App als Dateien; App-Passwörter müssen übereinstimmen | — | ja | Prod | `production.env`: absolute Pfade |
| `SPORTTRACKER_IMAGE` | Image-Repository | — | ja | Prod | `production.env` |
| `SPORTTRACKER_IMAGE_DIGEST` | Vollständiger geprüfter `sha256:`-Digest | — | ja | Prod | `production.env` |
| `GARMIN_PERSONAL_API_ENABLED` | Garmin aktivieren | `false` | optional | Dev | `.env` |
| `GARMIN_PERSONAL_API_KEY` | Garmin-Key | leer | bei Garmin | Dev | `~/.config/sporttracker/garmin-poc.env`, Modus `0600` |
| `GARMIN_PRODUCTION_ENABLED` | Dauerhafter Garmin-Betriebsmodus | aus | optional | Prod | `production.env` |
| `GARMIN_PERSONAL_API_KEY_FILE` | Pfad zur Garmin-Secret-Datei | — | bei Garmin | Prod | `production.env`; Secret UID `10001`, `0400` |
| `INTERVALS_ICU_ENABLED`, `INTERVALS_ICU_API_KEY` | Intervals.icu aktivieren und Key | `false`, leer | optional | Dev | Backend-Umgebung; Key nicht in Git |
| `INTERVALS_ICU_API_KEY_FILE` | Pfad zum Intervals-Key für separates Compose-Override | — | bei Override | Prod | `production.env`; Secret-Datei außerhalb Git |
| `DATA_DIRECTORY` | Ablage importierter Dateien | `./data`; Prod `/data` | optional | Dev/Prod | Dev `.env`; Prod Compose/Volume |
| `DATA_DELETION_ENABLED` | Datenverwaltung/Löschen | `false` | optional | Dev | `.env`; Prod-Endpunkte bleiben gesperrt |
| `DISPLAY_TIMEZONE` | Zeitzone für Anzeigen | `Europe/Berlin` | optional | Dev | `.env` / Backend-Umgebung |

Garmin kann nach Aktivierung bereits beim Start synchronisieren. Garmin hat Vorrang vor der automatischen Intervals-Synchronisierung; der manuelle Intervals-Sync bleibt verfügbar. Der produktive Garmin-Modus benötigt den [verifizierten Update-Ablauf](docs/integrationen.md#garmin-in-produktion-aktivieren). Intervals ist im Produktions-Basis-Compose deaktiviert; das separate Override wird von den verifizierten Deployment- und Update-Skripten derzeit nicht eingebunden.

## Erste Schritte

1. **Import** öffnen und eine eigene FIT-Datei hochladen oder eine [Integration einrichten](docs/integrationen.md).
2. Im Dashboard eine Aktivität öffnen: Strecke, Diagramme, Runden und vorhandene Messwerte ansehen.
3. Training planen oder in der Aktivitätsansicht PDF/PNG herunterladen bzw. eine Zusammenfassung kopieren. Der Kopiervorgang sendet selbst keine Daten an externe Dienste; prüfe Inhalte vor dem Weitergeben.

## Update, Backup und Neustart

Bei laufender Produktion immer den Update-Wrapper verwenden: Er erstellt und prüft zuerst ein Backup von Datenbank und FIT-Dateien und verifiziert danach das Release. Backupziel vorher geschützt anlegen; `<vollständiger-digest>` ersetzen. Lokale Änderungen vor `git pull` prüfen und erhalten.

```bash
cd /opt/sporttracker
git status --short
git pull --ff-only
sudo install -d -m 700 /var/backups/sporttracker
sudo bash scripts/update-production.sh --env-file /etc/sporttracker/production.env \
  --project sporttracker-prod --backup-dir /var/backups/sporttracker \
  'ghcr.io/kruemelnerd/sporttracker@sha256:<vollständiger-digest>'
```

Der ausführende Benutzer muss Env-Datei und Backupziel besitzen und Docker nutzen dürfen. Das Backup ist **nur lokal**; geschützte, verschlüsselte externe Kopien und regelmäßige Restore-Proben selbst organisieren. Bei Migrations- oder Startfehlern Zustand erhalten, nicht blind zurückrollen. [Backup und Wiederherstellung](docs/containerization.md#backups).

Für einen reinen Neustart ohne Image- oder Konfigurationswechsel:

```bash
sudo docker compose --env-file /etc/sporttracker/production.env -p sporttracker-prod -f compose.production.yaml restart app
```

Mit aktivem Garmin zusätzlich `-f compose.production.garmin.yaml` vor `restart` angeben. Niemals Produktionsvolumes löschen oder die Datenbank zurücksetzen.

## Entwicklung und mehr

Für lokale Entwicklung: Java 25, Node.js ab 22.12, npm und Docker Compose installieren; im geklonten Repository:

```bash
cd frontend && npm ci && cd ..
./dev.sh
```

Frontend: **http://localhost:5173**. `Ctrl-C` beendet Frontend und Backend; die lokale Entwicklungsdatenbank bleibt erhalten. Dev-Zugangsdaten und Datenbank nie für Produktion verwenden. Für PDF-Entwicklung sind zusätzliche Browser-Komponenten nötig.

- [Export, Entwicklung und Tests](docs/export-und-entwicklung.md) · [Integrationen](docs/integrationen.md)
- [Linux-/LXC-Erstinstallation](docs/proxmox-first-install.md) · [Betrieb und Restore](docs/containerization.md) · [Release-Verifikation](docs/security/release-verification.md)
- [Versionsprüfung, GHCR und Renovate](docs/versionen-und-abhaengigkeiten.md) · [MIT-Lizenz](LICENSE) · [Drittanbieter-Lizenz](.opencode/skills/ui-ux-pro-max/LICENSE)
