"use strict";

const grid = document.querySelector("#serviceGrid");
const template = document.querySelector("#serviceTemplate");
const emptyState = document.querySelector("#emptyState");
const emptyText = document.querySelector("#emptyText");
const refreshButton = document.querySelector("#refreshButton");
const addButton = document.querySelector("#addButton");
const addDialog = document.querySelector("#addDialog");
const addForm = document.querySelector("#addForm");
const closeAddDialogButton = document.querySelector("#closeAddDialog");
const cancelAddDialogButton = document.querySelector("#cancelAddDialog");
const manualNameInput = document.querySelector("#manualName");
const manualUrlInput = document.querySelector("#manualUrl");
const formError = document.querySelector("#formError");
const searchInput = document.querySelector("#searchInput");
const summary = document.querySelector("#summary");
const filterButtons = [...document.querySelectorAll("[data-filter]")];
const sizeButtons = [...document.querySelectorAll("[data-tile-size]")];

const STORAGE_KEYS = {
  manualTiles: "localhub.manualTiles",
  tileOrder: "localhub.tileOrder",
  tileSize: "localhub.tileSize"
};
const TILE_SIZES = ["large", "medium", "small"];
const INTERACTIVE_SELECTOR = "a, button, input, textarea, select, .drag-handle";
const SEARCH_URL = "https://www.google.com/search?q=";
const SITE_SHORTCUTS = new Map(Object.entries({
  chatgpt: { host: "chatgpt.com", name: "ChatGPT" },
  drive: { host: "drive.google.com", name: "Google Drive" },
  figma: { host: "www.figma.com", name: "Figma" },
  github: { host: "github.com", name: "GitHub" },
  gmail: { host: "mail.google.com", name: "Gmail" },
  google: { host: "www.google.com", name: "Google" },
  maps: { host: "www.google.com/maps", name: "Google Maps" },
  netflix: { host: "www.netflix.com", name: "Netflix" },
  notion: { host: "www.notion.so", name: "Notion" },
  outlook: { host: "outlook.office.com", name: "Outlook" },
  reddit: { host: "www.reddit.com", name: "Reddit" },
  spotify: { host: "open.spotify.com", name: "Spotify" },
  strava: { host: "www.strava.com", name: "Strava" },
  teams: { host: "teams.microsoft.com", name: "Teams" },
  twitch: { host: "www.twitch.tv", name: "Twitch" },
  x: { host: "x.com", name: "X" },
  youtube: { host: "www.youtube.com", name: "YouTube" },
  yt: { host: "www.youtube.com", name: "YouTube" }
}));

let services = [];
let manualTiles = loadManualTiles();
let tileOrder = loadTileOrder();
let tileSize = loadTileSize();
let filter = "all";
let token = "";
let loadError = "";
let draggingKey = "";
let lastDragAt = 0;

function readJsonArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // LocalHub still works without persisted browser storage.
  }
}

function initials(name) {
  return String(name || "LH")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 3);
}

function humanizeName(value) {
  return String(value || "")
    .trim()
    .replace(/^www\./i, "")
    .replace(/\.[a-z]{2,}$/i, "")
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

function shortcutKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9]+/g, "");
}

function hasUrlScheme(value) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value);
}

function looksLikeDomain(value) {
  const raw = String(value || "").trim();

  return (
    /^localhost(?::\d+)?(\/|$)/i.test(raw) ||
    /^\[?::1\]?(?::\d+)?(\/|$)/i.test(raw) ||
    /^(127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)(?::\d+)?(\/|$)/.test(raw) ||
    /^[^/\s]+\.[^/\s]{2,}(\/.*)?$/i.test(raw)
  );
}

function resolveSiteInput(value) {
  const raw = String(value || "").trim();

  if (!raw) {
    throw new Error("Bitte eine Adresse oder einen Namen eingeben.");
  }

  const key = shortcutKey(raw);
  const shortcut = !hasUrlScheme(raw) && !looksLikeDomain(raw) ? SITE_SHORTCUTS.get(key) : null;
  let candidate = raw;

  if (shortcut) {
    candidate = `https://${shortcut.host}`;
  } else if (!hasUrlScheme(candidate)) {
    if (/^localhost|^\[?::1\]?|^(127\.0\.0\.1|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/i.test(candidate)) {
      candidate = `http://${candidate}`;
    } else if (looksLikeDomain(candidate)) {
      candidate = `https://${candidate}`;
    } else if (/^[a-z0-9][a-z0-9\s_-]*$/i.test(candidate) && key) {
      candidate = `https://www.${key}.com`;
    } else {
      candidate = `https://${candidate}`;
    }
  }

  const url = new URL(candidate);

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Bitte eine HTTP- oder HTTPS-Adresse eingeben.");
  }

  return {
    shortcut,
    url: url.href
  };
}

function isShortcut(value) {
  return SITE_SHORTCUTS.has(shortcutKey(value));
}

function resolveSearchInput(value) {
  const raw = String(value || "").trim();

  if (!raw) {
    return "";
  }

  if (hasUrlScheme(raw) || looksLikeDomain(raw) || isShortcut(raw)) {
    try {
      return resolveSiteInput(raw).url;
    } catch {
      // Invalid address-like input falls back to web search, like a browser bar.
    }
  }

  return `${SEARCH_URL}${encodeURIComponent(raw)}`;
}

function normalizeUrl(value) {
  return resolveSiteInput(value).url;
}

function defaultNameForUrl(url) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  const firstLabel = host.split(".")[0];

  return humanizeName(firstLabel || host) || url;
}

function defaultNameForSite(input, url, shortcut) {
  const raw = String(input || "").trim();

  if (shortcut?.name) {
    return shortcut.name;
  }

  if (raw && !hasUrlScheme(raw) && !looksLikeDomain(raw)) {
    return humanizeName(raw) || defaultNameForUrl(url);
  }

  return defaultNameForUrl(url);
}

function hostnameForUrl(url) {
  return new URL(url).hostname.replace(/^www\./, "");
}

function logoUrlForUrl(url) {
  const host = hostnameForUrl(url);

  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
}

function manualKey(tile) {
  return `manual:${tile.id}`;
}

function normalizeManualTile(tile) {
  try {
    const url = normalizeUrl(tile.url);
    const name = String(tile.name || defaultNameForUrl(url)).trim();
    const id = String(tile.id || globalThis.crypto?.randomUUID?.() || Date.now()).trim();
    const logoUrl = tile.logoUrl || logoUrlForUrl(url);

    if (!name || !id) {
      return null;
    }

    return {
      createdAt: tile.createdAt || new Date().toISOString(),
      icon: initials(name),
      id,
      key: `manual:${id}`,
      logoUrl,
      name: name.slice(0, 80),
      subtitle: hostnameForUrl(url),
      type: "manual",
      url
    };
  } catch {
    return null;
  }
}

function loadManualTiles() {
  return readJsonArray(STORAGE_KEYS.manualTiles)
    .map(normalizeManualTile)
    .filter(Boolean);
}

function saveManualTiles() {
  writeJson(
    STORAGE_KEYS.manualTiles,
    manualTiles.map((tile) => ({
      createdAt: tile.createdAt,
      id: tile.id,
      logoUrl: tile.logoUrl,
      name: tile.name,
      url: tile.url
    }))
  );
}

function loadTileOrder() {
  return readJsonArray(STORAGE_KEYS.tileOrder).filter((key) => typeof key === "string");
}

function saveTileOrder(keys) {
  tileOrder = [...new Set(keys)].filter(Boolean);
  writeJson(STORAGE_KEYS.tileOrder, tileOrder);
}

function loadTileSize() {
  const saved = localStorage.getItem(STORAGE_KEYS.tileSize);
  return TILE_SIZES.includes(saved) ? saved : "large";
}

function saveTileSize(size) {
  tileSize = TILE_SIZES.includes(size) ? size : "large";
  grid.dataset.size = tileSize;

  for (const button of sizeButtons) {
    const isActive = button.dataset.tileSize === tileSize;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  }

  try {
    localStorage.setItem(STORAGE_KEYS.tileSize, tileSize);
  } catch {
    // Keeping the current session state is enough if storage is unavailable.
  }
}

function serviceKey(service) {
  const labels = service.labels || {};
  const project = String(labels.composeProject || service.group || "").trim().toLowerCase();
  const composeService = String(labels.composeService || service.name || service.id).trim().toLowerCase();

  if (project || composeService) {
    return `service:${project}:${composeService}`;
  }

  return `service:${service.id}`;
}

function toServiceTile(service) {
  return {
    ...service,
    key: serviceKey(service),
    type: "service"
  };
}

function allTiles() {
  const baseTiles = [
    ...services.map(toServiceTile),
    ...manualTiles.map((tile) => ({
      ...tile,
      icon: tile.icon || initials(tile.name),
      key: manualKey(tile),
      type: "manual"
    }))
  ];
  const byKey = new Map(baseTiles.map((tile) => [tile.key, tile]));
  const ordered = [];

  for (const key of tileOrder) {
    const tile = byKey.get(key);

    if (tile) {
      ordered.push(tile);
      byKey.delete(key);
    }
  }

  return [...ordered, ...byKey.values()];
}

function statusClass(service) {
  return `is-${String(service.state.status || "unknown").toLowerCase()}`;
}

function visibleTiles() {
  const query = searchInput.value.trim().toLowerCase();

  return allTiles().filter((tile) => {
    if (filter === "running" && (tile.type !== "service" || !tile.state.running)) {
      return false;
    }

    if (filter === "stopped" && (tile.type !== "service" || tile.state.running)) {
      return false;
    }

    if (!query) {
      return true;
    }

    return [
      tile.name,
      tile.group,
      tile.description,
      tile.hostname,
      tile.image,
      tile.subtitle,
      tile.url,
      tile.type === "manual" ? "link" : "service"
    ]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}

function setSummary() {
  const running = services.filter((service) => service.state.running).length;
  const links = manualTiles.length ? `, ${manualTiles.length} Links` : "";
  summary.textContent = `${services.length} Services, ${running} aktiv${links}`;
}

function setEmpty(message) {
  emptyText.textContent = message;
  emptyState.classList.toggle("is-hidden", false);
  grid.classList.toggle("is-hidden", true);
}

function clearEmpty() {
  emptyState.classList.toggle("is-hidden", true);
  grid.classList.toggle("is-hidden", false);
}

function clearDragState() {
  draggingKey = "";

  for (const node of grid.querySelectorAll(".is-dragging, .is-drop-target")) {
    node.classList.remove("is-dragging", "is-drop-target");
  }
}

function swapTiles(sourceKey, targetKey) {
  const keys = allTiles().map((tile) => tile.key);
  const sourceIndex = keys.indexOf(sourceKey);
  const targetIndex = keys.indexOf(targetKey);

  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) {
    return;
  }

  keys[sourceIndex] = targetKey;
  keys[targetIndex] = sourceKey;
  saveTileOrder(keys);
  render();
}

function attachDragEvents(node, tile) {
  node.addEventListener("dragstart", (event) => {
    if (event.target.closest("a, button")) {
      event.preventDefault();
      return;
    }

    draggingKey = tile.key;
    node.classList.add("is-dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", tile.key);
  });

  node.addEventListener("dragend", () => {
    lastDragAt = Date.now();
    clearDragState();
  });

  node.addEventListener("dragover", (event) => {
    if (!draggingKey || draggingKey === tile.key) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    node.classList.add("is-drop-target");
  });

  node.addEventListener("dragleave", () => {
    node.classList.remove("is-drop-target");
  });

  node.addEventListener("drop", (event) => {
    const sourceKey = event.dataTransfer.getData("text/plain") || draggingKey;

    event.preventDefault();
    lastDragAt = Date.now();
    clearDragState();

    if (sourceKey && sourceKey !== tile.key) {
      swapTiles(sourceKey, tile.key);
    }
  });
}

function openTile(tile) {
  if (tile.url) {
    window.open(tile.url, "_blank", "noreferrer");
  }
}

function focusSearchInput() {
  requestAnimationFrame(() => searchInput.focus({ preventScroll: true }));
}

function openSearchInput() {
  const value = searchInput.value.trim();

  if (!value) {
    return;
  }

  const tile = visibleTiles().find((item) => item.url);
  const url = tile?.url || resolveSearchInput(value);

  if (url) {
    window.open(url, "_blank", "noreferrer");
  }
}

function attachOpenEvents(node, tile) {
  const isClickable = Boolean(tile.url);

  node.classList.toggle("is-clickable", isClickable);

  if (!isClickable) {
    return;
  }

  node.tabIndex = 0;
  node.setAttribute("role", "link");
  node.setAttribute("aria-label", `${tile.name} oeffnen`);

  node.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      Date.now() - lastDragAt < 180 ||
      event.target.closest(INTERACTIVE_SELECTOR)
    ) {
      return;
    }

    openTile(tile);
  });

  node.addEventListener("keydown", (event) => {
    if (event.target !== node || (event.key !== "Enter" && event.key !== " ")) {
      return;
    }

    event.preventDefault();
    openTile(tile);
  });
}

function setTileVisual(node, tile) {
  const logo = node.querySelector(".logo-image");
  const fallback = node.querySelector(".logo-fallback");
  const fallbackText = tile.icon || initials(tile.name);

  fallback.textContent = fallbackText;
  logo.hidden = true;
  fallback.hidden = false;

  if (!tile.logoUrl) {
    return;
  }

  logo.addEventListener("load", () => {
    logo.hidden = false;
    fallback.hidden = true;
  }, { once: true });

  logo.addEventListener("error", () => {
    logo.hidden = true;
    fallback.hidden = false;
  }, { once: true });

  logo.src = tile.logoUrl;
}

function renderServiceTile(node, service) {
  const title = node.querySelector(".service-name");
  const openAction = node.querySelector(".open-action");
  const startAction = node.querySelector(".start-action");
  const removeAction = node.querySelector(".remove-action");
  const dot = node.querySelector(".state-dot");
  const onlineText = service.state.running ? "Online" : "Offline";

  node.classList.add(statusClass(service));
  node.classList.toggle("is-running", service.state.running);
  setTileVisual(node, service);
  title.textContent = service.name;
  title.title = service.name;
  dot.hidden = false;
  dot.title = `${onlineText}: ${service.state.statusText}`;
  dot.setAttribute("aria-label", onlineText);
  removeAction.hidden = true;
  startAction.hidden = false;

  if (service.url) {
    openAction.href = service.url;
    openAction.classList.remove("is-disabled");
    openAction.removeAttribute("aria-disabled");
  } else {
    openAction.removeAttribute("href");
    openAction.classList.add("is-disabled");
    openAction.setAttribute("aria-disabled", "true");
  }

  startAction.disabled = service.state.running;
  startAction.title = service.state.running ? "Laeuft bereits" : "Starten";
  startAction.setAttribute("aria-label", service.state.running ? "Laeuft bereits" : "Starten");
  startAction.addEventListener("click", () => startService(service, startAction));
}

function renderManualTile(node, tile) {
  const title = node.querySelector(".service-name");
  const openAction = node.querySelector(".open-action");
  const startAction = node.querySelector(".start-action");
  const removeAction = node.querySelector(".remove-action");
  const dot = node.querySelector(".state-dot");

  node.classList.add("is-manual");
  setTileVisual(node, tile);
  title.textContent = tile.name;
  title.title = tile.url;
  dot.hidden = true;
  startAction.hidden = true;
  removeAction.hidden = false;
  openAction.href = tile.url;
  openAction.classList.remove("is-disabled");
  openAction.removeAttribute("aria-disabled");
  removeAction.addEventListener("click", () => removeManualTile(tile.id));
}

function render() {
  grid.replaceChildren();
  setSummary();
  saveTileSize(tileSize);

  const rows = visibleTiles();

  if (rows.length === 0) {
    const message = allTiles().length === 0
      ? loadError || "Docker liefert gerade keine Hauptservices zurueck. Mit Add kannst du eigene Links anlegen."
      : "Fuer den aktuellen Filter gibt es keine Treffer.";
    setEmpty(message);
    return;
  }

  clearEmpty();

  for (const tile of rows) {
    const node = template.content.firstElementChild.cloneNode(true);

    node.dataset.key = tile.key;

    if (tile.type === "manual") {
      renderManualTile(node, tile);
    } else {
      renderServiceTile(node, tile);
    }

    attachDragEvents(node, tile);
    attachOpenEvents(node, tile);
    grid.append(node);
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    cache: "no-store",
    ...options,
    headers: {
      ...(options.headers || {})
    }
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(payload.error || `HTTP ${response.status}`);
  }

  return payload;
}

async function loadSession() {
  const payload = await requestJson("/api/session");
  token = payload.token;
}

async function loadServices() {
  refreshButton.disabled = true;

  try {
    const payload = await requestJson("/api/services");
    services = payload.services || [];
    loadError = "";
    render();
  } catch (error) {
    services = [];
    loadError = error.message;
    render();
  } finally {
    refreshButton.disabled = false;
  }
}

async function startService(service, button) {
  button.disabled = true;

  try {
    const payload = await requestJson(`/api/services/${encodeURIComponent(service.id)}/start`, {
      method: "POST",
      headers: {
        "x-localhub-token": token
      }
    });

    const updated = payload.service;
    services = services.map((item) => item.id === service.id ? updated : item);
    render();

    if (updated?.url) {
      window.open(updated.url, "_blank", "noreferrer");
    }
  } catch (error) {
    button.disabled = false;
    button.title = error.message;
    button.classList.add("is-error");
  }
}

function createManualTile(name, input) {
  const site = resolveSiteInput(input);
  const normalizedUrl = site.url;
  const cleanName = String(name || defaultNameForSite(input, normalizedUrl, site.shortcut)).trim() || normalizedUrl;
  const id = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

  return {
    createdAt: new Date().toISOString(),
    icon: initials(cleanName),
    id,
    key: `manual:${id}`,
    logoUrl: logoUrlForUrl(normalizedUrl),
    name: cleanName.slice(0, 80),
    subtitle: hostnameForUrl(normalizedUrl),
    type: "manual",
    url: normalizedUrl
  };
}

function openAddDialog() {
  formError.textContent = "";
  addForm.reset();
  addDialog.showModal();
  requestAnimationFrame(() => manualUrlInput.focus());
}

function closeAddDialog() {
  addDialog.close();
}

function removeManualTile(id) {
  const tile = manualTiles.find((item) => item.id === id);

  if (!tile || !window.confirm(`${tile.name} entfernen?`)) {
    return;
  }

  manualTiles = manualTiles.filter((item) => item.id !== id);
  saveManualTiles();
  saveTileOrder(tileOrder.filter((key) => key !== manualKey(tile)));
  render();
}

refreshButton.addEventListener("click", loadServices);
addButton.addEventListener("click", openAddDialog);
closeAddDialogButton.addEventListener("click", closeAddDialog);
cancelAddDialogButton.addEventListener("click", closeAddDialog);
searchInput.addEventListener("input", render);
searchInput.addEventListener("keydown", (event) => {
  if (event.key !== "Enter") {
    return;
  }

  event.preventDefault();
  openSearchInput();
});

addDialog.addEventListener("click", (event) => {
  if (event.target === addDialog) {
    closeAddDialog();
  }
});

addForm.addEventListener("submit", (event) => {
  event.preventDefault();
  formError.textContent = "";

  try {
    const tile = createManualTile(manualNameInput.value, manualUrlInput.value);
    manualTiles = [...manualTiles, tile];
    saveManualTiles();
    saveTileOrder(allTiles().map((item) => item.key));
    closeAddDialog();
    render();
  } catch (error) {
    formError.textContent = error.message;
    manualUrlInput.focus();
  }
});

for (const button of filterButtons) {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;

    for (const item of filterButtons) {
      item.classList.toggle("is-active", item === button);
    }

    render();
  });
}

for (const button of sizeButtons) {
  button.addEventListener("click", () => {
    saveTileSize(button.dataset.tileSize);
  });
}

saveTileSize(tileSize);
focusSearchInput();

loadSession()
  .then(loadServices)
  .catch((error) => {
    loadError = error.message;
    render();
  });
