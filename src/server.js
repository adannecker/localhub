"use strict";

const crypto = require("node:crypto");
const dns = require("node:dns/promises");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

const PORT = Number.parseInt(process.env.PORT || "8080", 10);
const HOST = process.env.HOST || "127.0.0.1";
const DOCKER_BIN = process.env.DOCKER_BIN || "docker";
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const SESSION_TOKEN = crypto.randomBytes(32).toString("hex");
const MAIN_SERVICE_LABELS = ["localhub.main", "localhub.primary"];
const WEB_SERVICE_LABELS = ["localhub.web", "localhub.http"];
const SEARCH_DOMAIN_TLDS = ["com", "de", "ch", "eu", "ai"];
const DOMAIN_LOOKUP_TIMEOUT = 1200;
const SERVICE_CARDS = [
  {
    icon: "CAS",
    name: "CAS Zulassungsprotokoll",
    project: "caszulassungsprotokoll",
    services: new Set(["web"])
  },
  {
    icon: "VF",
    name: "Video Forge",
    project: "videoforge",
    services: new Set(["web"])
  },
  {
    icon: "YT",
    name: "YT Publisher",
    project: "yt-publisher",
    services: new Set(["yt-publisher"])
  },
  {
    icon: "TM",
    name: "Trainmind",
    project: "trainmind",
    services: new Set(["hub-web"])
  },
  {
    icon: "S4L",
    name: "Sim4Learning",
    project: "sim4learning",
    services: new Set(["hub"])
  },
  {
    icon: "OA",
    name: "Orga Abschlusspräsentation",
    project: "abschlusspraesenationsorga",
    services: new Set(["web"])
  },
  {
    icon: "BR",
    name: "Bavarian Robotaste",
    project: "bavarianrobotaste",
    services: new Set(["app"])
  }
].map((card, order) => ({ ...card, order }));
const SERVICE_CARD_BY_PROJECT = new Map(
  SERVICE_CARDS.map((card) => [card.project, card])
);
const MAIN_SERVICE_NAMES = new Set([
  "app",
  "client",
  "dashboard",
  "front",
  "frontend",
  "portal",
  "ui",
  "web",
  "www"
]);

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8"
};

function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(body);
}

function sendText(response, statusCode, text) {
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(text),
    "Content-Type": "text/plain; charset=utf-8",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(text);
}

function validDomainLabel(value) {
  const label = String(value || "").toLowerCase();

  return (
    label.length > 0 &&
    label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)
  );
}

function domainCandidatesForSearch(value) {
  let raw = String(value || "").trim().toLowerCase();

  if (!raw || raw.length > 160 || /\s/.test(raw)) {
    return [];
  }

  raw = raw
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/, 1)[0]
    .replace(/\.$/, "");

  if (!raw || raw.length > 253 || /[:\s]/.test(raw)) {
    return [];
  }

  const labels = raw.split(".");

  if (labels.length === 1) {
    if (!validDomainLabel(labels[0])) {
      return [];
    }

    return SEARCH_DOMAIN_TLDS.map((tld) => `${labels[0]}.${tld}`);
  }

  if (!SEARCH_DOMAIN_TLDS.includes(labels.at(-1)) || !labels.every(validDomainLabel)) {
    return [];
  }

  return [raw];
}

function withTimeout(promise, timeout) {
  let timer;

  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), timeout);
    timer.unref?.();
  });

  return Promise.race([
    promise.then(() => true).catch(() => false),
    timeoutPromise
  ]).finally(() => clearTimeout(timer));
}

async function domainExists(domain) {
  return withTimeout(dns.lookup(domain), DOMAIN_LOOKUP_TIMEOUT);
}

async function findSearchDomain(value) {
  const candidates = domainCandidatesForSearch(value);

  if (candidates.length === 0) {
    return { candidates, domain: "" };
  }

  const checks = await Promise.all(candidates.map(async (domain) => ({
    domain,
    exists: await domainExists(domain)
  })));
  const match = checks.find((item) => item.exists);

  return {
    candidates,
    domain: match?.domain || ""
  };
}

function getPublicPath(pathname) {
  const cleanPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, cleanPath));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    return null;
  }

  return filePath;
}

async function serveStatic(request, response, pathname) {
  const filePath = getPublicPath(pathname);

  if (!filePath) {
    sendText(response, 403, "Forbidden");
    return;
  }

  try {
    const body = await fs.readFile(filePath);
    const contentType = MIME_TYPES[path.extname(filePath)] || "application/octet-stream";

    response.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Length": body.byteLength,
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff"
    });
    response.end(body);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      sendText(response, 404, "Not found");
      return;
    }

    console.error(error);
    sendText(response, 500, "Internal server error");
  }
}

async function docker(args, options = {}) {
  const { stdout } = await execFileAsync(DOCKER_BIN, args, {
    maxBuffer: 16 * 1024 * 1024,
    timeout: options.timeout || 15_000,
    windowsHide: true
  });

  return stdout;
}

function label(container, key) {
  return container.Config?.Labels?.[key] || "";
}

function labels(container) {
  return container.Config?.Labels || {};
}

function hasLabel(container, key) {
  return Object.prototype.hasOwnProperty.call(labels(container), key);
}

function booleanLabel(container, keys) {
  for (const key of keys) {
    if (hasLabel(container, key)) {
      return truthy(label(container, key));
    }
  }

  return null;
}

function truthy(value) {
  return /^(1|true|yes|on)$/i.test(String(value || ""));
}

function cleanName(container) {
  return String(container.Name || "").replace(/^\//, "");
}

function hostForUrl(hostIp) {
  if (!hostIp || hostIp === "0.0.0.0" || hostIp === "::" || hostIp === "[::]") {
    return "localhost";
  }

  return hostIp;
}

function collectPorts(container) {
  const result = [];
  const seen = new Set();

  function addBindings(containerPort, bindings) {
    const [privatePort, protocol = "tcp"] = containerPort.split("/");

    if (!Array.isArray(bindings)) {
      return;
    }

    for (const binding of bindings) {
      if (!binding.HostPort) {
        continue;
      }

      const item = {
        containerPort: Number.parseInt(privatePort, 10),
        host: hostForUrl(binding.HostIp),
        hostIp: binding.HostIp || "",
        hostPort: Number.parseInt(binding.HostPort, 10),
        protocol
      };
      const key = `${item.host}:${item.hostPort}:${item.containerPort}:${item.protocol}`;

      if (!seen.has(key)) {
        seen.add(key);
        result.push(item);
      }
    }
  }

  const networkPorts = container.NetworkSettings?.Ports || {};
  const configuredPorts = container.HostConfig?.PortBindings || {};

  for (const [containerPort, bindings] of Object.entries(networkPorts)) {
    addBindings(containerPort, bindings);
  }

  for (const [containerPort, bindings] of Object.entries(configuredPorts)) {
    addBindings(containerPort, bindings);
  }

  return result.sort((a, b) => a.hostPort - b.hostPort || a.containerPort - b.containerPort);
}

function isLikelyWebPort(port) {
  const nonWebPorts = new Set([1883, 3306, 5432, 5433, 5672, 6379, 9092, 11211, 27017]);
  const commonWebPorts = new Set([80, 443, 3000, 3001, 4000, 4001, 4200, 5000, 5173, 5174, 8080, 8081, 8443, 9000, 9001]);

  if (nonWebPorts.has(port.containerPort) || nonWebPorts.has(port.hostPort)) {
    return false;
  }

  return (
    commonWebPorts.has(port.containerPort) ||
    commonWebPorts.has(port.hostPort) ||
    (port.containerPort >= 8000 && port.containerPort <= 8999) ||
    (port.hostPort >= 8000 && port.hostPort <= 8999)
  );
}

function inferScheme(container, port) {
  const configuredScheme = label(container, "localhub.scheme");

  if (configuredScheme) {
    return configuredScheme.replace(/:$/, "");
  }

  if (port.containerPort === 443 || port.hostPort === 443) {
    return "https";
  }

  return "http";
}

function hostHasPort(host) {
  if (String(host || "").startsWith("[")) {
    return /\]:\d+$/.test(host);
  }

  return /:\d+$/.test(String(host || ""));
}

function isLocalHostName(host) {
  const value = String(host || "").toLowerCase();

  return /(^|\.)localhost$/.test(value) || value === "127.0.0.1" || value === "::1" || value === "[::1]";
}

function defaultPortForScheme(scheme) {
  return scheme === "https" ? 443 : 80;
}

function hostWithPort(host, scheme, port) {
  if (!port || hostHasPort(host) || port.hostPort === defaultPortForScheme(scheme)) {
    return host;
  }

  return `${host}:${port.hostPort}`;
}

function quotedRuleValues(rule, functionName) {
  const match = String(rule || "").match(new RegExp(`${functionName}\\s*\\(([^)]*)\\)`, "i"));

  if (!match) {
    return [];
  }

  const values = [];
  const quoted = /`([^`]+)`|"([^"]+)"|'([^']+)'/g;
  let valueMatch;

  while ((valueMatch = quoted.exec(match[1])) !== null) {
    values.push(valueMatch[1] || valueMatch[2] || valueMatch[3]);
  }

  return values;
}

function inferTraefikUrl(container, ports) {
  const containerLabels = labels(container);
  const candidates = [];
  const primaryPort = ports.find(isLikelyWebPort);

  for (const [key, rule] of Object.entries(containerLabels)) {
    const routerMatch = key.match(/^traefik\.http\.routers\.([^.]+)\.rule$/);

    if (!routerMatch || !rule) {
      continue;
    }

    const router = routerMatch[1];
    const host = [
      ...quotedRuleValues(rule, "Host"),
      ...quotedRuleValues(rule, "HostRegexp")
    ].find((value) => value && !/[{}]/.test(value));
    const pathPrefix = [
      ...quotedRuleValues(rule, "PathPrefix"),
      ...quotedRuleValues(rule, "Path")
    ].find((value) => value && value.startsWith("/"));
    const entrypoints = String(containerLabels[`traefik.http.routers.${router}.entrypoints`] || "").toLowerCase();
    const tls = containerLabels[`traefik.http.routers.${router}.tls`];
    const scheme = truthy(tls) || entrypoints.includes("websecure") || entrypoints.includes("https")
      ? "https"
      : "http";
    const path = pathPrefix && pathPrefix !== "/" ? pathPrefix : "";

    if (host) {
      const urlHost = isLocalHostName(host)
        ? hostWithPort(host, scheme, primaryPort)
        : host;

      candidates.push({
        path,
        router,
        url: `${scheme}://${urlHost}${path}`
      });
      continue;
    }

    if (pathPrefix) {
      const urlHost = hostWithPort("localhost", scheme, primaryPort);

      candidates.push({
        path: pathPrefix,
        router,
        url: `${scheme}://${urlHost}${pathPrefix}`
      });
    }
  }

  return candidates
    .sort((a, b) => routeScore(b) - routeScore(a))
    .at(0)?.url || "";
}

function routeScore(route) {
  let score = 100;

  if (route.path) {
    score -= 10;
  }

  if (/assets?|images?|static/i.test(`${route.router} ${route.path}`)) {
    score -= 20;
  }

  return score;
}

function hasTraefikRoute(container) {
  return Object.entries(labels(container)).some(([key, rule]) => (
    /^traefik\.http\.routers\.[^.]+\.rule$/.test(key) && Boolean(rule)
  ));
}

function serviceNameTokens(container) {
  return [
    label(container, "com.docker.compose.service"),
    label(container, "localhub.name"),
    cleanName(container)
  ]
    .join(" ")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function hasMainServiceName(container) {
  return serviceNameTokens(container).some((token) => MAIN_SERVICE_NAMES.has(token));
}

function composeProject(container) {
  return label(container, "com.docker.compose.project").toLowerCase();
}

function composeService(container) {
  return label(container, "com.docker.compose.service").toLowerCase();
}

function serviceCard(container) {
  const card = SERVICE_CARD_BY_PROJECT.get(composeProject(container));

  if (!card || !card.services.has(composeService(container))) {
    return null;
  }

  return card;
}

function isVisibleProjectService(container) {
  return Boolean(serviceCard(container));
}

function shouldInferPortUrl(container) {
  const webFlag = booleanLabel(container, WEB_SERVICE_LABELS);

  if (webFlag !== null) {
    return webFlag;
  }

  const mainFlag = booleanLabel(container, MAIN_SERVICE_LABELS);

  if (mainFlag !== null) {
    return mainFlag;
  }

  if (isVisibleProjectService(container)) {
    return true;
  }

  return hasMainServiceName(container);
}

function inferUrl(container, ports) {
  const configuredUrl = label(container, "localhub.url");

  if (configuredUrl) {
    return configuredUrl;
  }

  const traefikUrl = inferTraefikUrl(container, ports);

  if (traefikUrl) {
    return traefikUrl;
  }

  if (!shouldInferPortUrl(container)) {
    return "";
  }

  const primaryPort = ports.find(isLikelyWebPort);

  if (!primaryPort) {
    return "";
  }

  return `${inferScheme(container, primaryPort)}://${primaryPort.host}:${primaryPort.hostPort}`;
}

function displayName(container) {
  return (
    label(container, "localhub.name") ||
    label(container, "com.docker.compose.service") ||
    cleanName(container) ||
    container.Id.slice(0, 12)
  );
}

function groupName(container) {
  return (
    label(container, "localhub.group") ||
    label(container, "com.docker.compose.project") ||
    "Standalone"
  );
}

function statusInfo(container) {
  const state = container.State || {};
  const health = state.Health?.Status || "";

  return {
    health,
    running: Boolean(state.Running),
    startedAt: state.StartedAt || "",
    status: state.Status || "unknown",
    statusText: health ? `${state.Status} / ${health}` : state.Status || "unknown"
  };
}

function toService(container) {
  const ports = collectPorts(container);
  const state = statusInfo(container);
  const card = serviceCard(container);

  return {
    command: container.Config?.Cmd || [],
    created: container.Created || "",
    description: label(container, "localhub.description") || container.Config?.Image || "",
    group: groupName(container),
    icon: card?.icon || label(container, "localhub.icon"),
    id: container.Id,
    image: container.Config?.Image || "",
    labels: {
      composeProject: label(container, "com.docker.compose.project"),
      composeService: label(container, "com.docker.compose.service")
    },
    name: card?.name || displayName(container),
    order: card?.order ?? Number.MAX_SAFE_INTEGER,
    ports,
    shortId: container.Id.slice(0, 12),
    state,
    url: inferUrl(container, ports)
  };
}

function isMainService(container, ports) {
  if (truthy(label(container, "localhub.hidden"))) {
    return false;
  }

  return Boolean(serviceCard(container));
}

function serviceSort(a, b) {
  if (a.order !== b.order) {
    return a.order - b.order;
  }

  return `${a.group}/${a.name}`.localeCompare(`${b.group}/${b.name}`);
}

async function getServices() {
  const ids = (await docker(["container", "ls", "-a", "--quiet"]))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (ids.length === 0) {
    return [];
  }

  const raw = await docker(["container", "inspect", ...ids], { timeout: 20_000 });
  const containers = JSON.parse(raw);

  return containers
    .map((container) => ({ container, ports: collectPorts(container) }))
    .filter(({ container, ports }) => isMainService(container, ports))
    .map(({ container }) => toService(container))
    .sort(serviceSort);
}

async function getService(id) {
  const raw = await docker(["container", "inspect", id], { timeout: 10_000 });
  const containers = JSON.parse(raw);
  const container = containers[0];

  if (!container) {
    return null;
  }

  const ports = collectPorts(container);

  if (!isMainService(container, ports)) {
    return null;
  }

  return toService(container);
}

function requireToken(request, response) {
  if (request.headers["x-localhub-token"] !== SESSION_TOKEN) {
    sendJson(response, 403, { error: "Invalid session token" });
    return false;
  }

  return true;
}

function dockerError(error) {
  const message = error.stderr || error.message || String(error);
  return message.trim();
}

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/session") {
    sendJson(response, 200, { token: SESSION_TOKEN });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/services") {
    try {
      sendJson(response, 200, { services: await getServices() });
    } catch (error) {
      console.error(error);
      sendJson(response, 503, { error: dockerError(error) });
    }

    return;
  }

  if (request.method === "GET" && url.pathname === "/api/search-domain") {
    try {
      const result = await findSearchDomain(url.searchParams.get("q"));

      sendJson(response, 200, {
        candidates: result.candidates,
        domain: result.domain,
        url: result.domain ? `https://${result.domain}` : ""
      });
    } catch (error) {
      console.error(error);
      sendJson(response, 500, { error: "Domain lookup failed" });
    }

    return;
  }

  const startMatch = url.pathname.match(/^\/api\/services\/([^/]+)\/start$/);

  if (request.method === "POST" && startMatch) {
    if (!requireToken(request, response)) {
      return;
    }

    const id = decodeURIComponent(startMatch[1]);

    try {
      await docker(["container", "start", id], { timeout: 30_000 });
      const service = await getService(id);

      if (!service) {
        sendJson(response, 404, { error: "Service is not visible in LocalHub" });
        return;
      }

      sendJson(response, 200, { service });
    } catch (error) {
      console.error(error);
      sendJson(response, 500, { error: dockerError(error) });
    }

    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || `${HOST}:${PORT}`}`);

  if (url.pathname.startsWith("/api/")) {
    await handleApi(request, response, url);
    return;
  }

  await serveStatic(request, response, url.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`LocalHub listening on http://${HOST}:${PORT}`);
});
