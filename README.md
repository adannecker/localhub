# LocalHub

LocalHub ist ein kleines lokales Dashboard fuer Docker-Container. Es zeigt Kacheln fuer erkannte Hauptservices, verlinkt deren Webservice-URL und kann gestoppte Container direkt starten.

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

Optional kannst du Container mit Labels fuer die Anzeige anpassen:

```yaml
labels:
  localhub.name: "Meine App"
  localhub.group: "Dev"
  localhub.description: "Lokale Testumgebung"
  localhub.main: "true"
  localhub.web: "true"
  localhub.url: "http://localhost:3000"
  localhub.scheme: "https"
  localhub.icon: "MA"
  localhub.hidden: "true"
```

LocalHub zeigt nur noch Hauptservices. Explizit sichtbar sind Container mit `localhub.main: "true"`, `localhub.web: "true"` oder `localhub.url`. Zusaetzlich sind die lokalen Hauptdienste `trainmind`, `videoforge`, `abschlusspraesenationsorga`, `sim4learning`, `caszulassungsprotokoll`, `bavarianrobotaste` und `yt-publisher` fest hinterlegt. Ohne Label werden nur typische Webservice-Namen wie `web`, `app`, `frontend`, `ui` oder `dashboard` mit plausiblen Web-Ports oder Traefik-Regeln gezeigt.

Fuer Links gilt: `localhub.url` gewinnt, danach Traefik-Regeln wie `Host(...)` und `PathPrefix(...)`. Ein gemappter Port wird nur noch fuer explizite Haupt-/Webservices, hinterlegte lokale Hauptdienste oder typische Webservice-Namen als Web-Link geraten. Gestoppte Dienste bleiben sichtbar und bekommen einen roten Statuspunkt. Mit `localhub.main: "false"` oder `localhub.hidden: "true"` blendest du einen Container aus.
