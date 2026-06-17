# LocalHub

LocalHub ist ein kleines lokales Dashboard fuer Docker-Container. Es zeigt feste Kacheln fuer ausgewaehlte lokale Services, verlinkt deren Webservice-URL und kann gestoppte Container direkt starten.

## Projektstruktur

```text
public/          Statisches Frontend
src/server.js    Node-Server und Docker-API-Anbindung
Dockerfile       Container-Image fuer LocalHub
docker-compose.yml Lokaler Compose-Start
```

## Entwicklung

Voraussetzungen: Node.js 20+ und die Docker-CLI im `PATH`.

```powershell
npm install
npm run check
npm start
```

Falls PowerShell die `npm.ps1`-Datei blockiert, kannst du dieselben Befehle mit `npm.cmd` ausfuehren, zum Beispiel `npm.cmd install`.

Das Dashboard laeuft danach unter <http://127.0.0.1:8080>.

## Start mit Docker Compose

```powershell
docker compose up -d --build
```

Danach ist das Dashboard unter <http://127.0.0.1:8080> erreichbar.

## Start direkt mit Node

```powershell
npm start
```

## NPM-Scripts

- `npm start`: startet LocalHub lokal
- `npm run dev`: startet LocalHub lokal fuer Entwicklung
- `npm run check`: prueft die JavaScript-Dateien syntaktisch
- `npm test`: fuehrt die Projektchecks aus
- `npm run docker:build`: baut das Docker-Image
- `npm run docker:up`: startet LocalHub per Docker Compose

## Labels

Optional kannst du Container mit Labels fuer Links und Sichtbarkeit anpassen:

```yaml
labels:
  localhub.url: "http://localhost:3000"
  localhub.scheme: "https"
  localhub.hidden: "true"
```

LocalHub zeigt nur die fest hinterlegten Service-Kacheln `caszulassungsprotokoll`, `videoforge`, `yt-publisher`, `sim4learning`, `abschlusspraesenationsorga` und `bavarianrobotaste` in dieser Reihenfolge.

Fuer Links gilt: `localhub.url` gewinnt, danach Traefik-Regeln wie `Host(...)` und `PathPrefix(...)`. Wenn keine Regel vorhanden ist, wird ein plausibler gemappter Web-Port als Link geraten. Gestoppte Dienste bleiben sichtbar und bekommen einen roten Statuspunkt. Mit `localhub.hidden: "true"` blendest du einen Container aus.
