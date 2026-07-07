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

const STORAGE_KEYS = {
  manualTiles: "localhub.manualTiles",
  tileOrder: "localhub.tileOrder",
  tilePositions: "localhub.tilePositions"
};
const GRID_COLUMNS = 12;
const GRID_ROWS = 9;
const GRID_CELL_COUNT = GRID_COLUMNS * GRID_ROWS;
const INTERACTIVE_SELECTOR = "a, button, input, textarea, select, .drag-handle";
const NO_DRAG_SELECTOR = "a, button, input, textarea, select";
const POINTER_DRAG_THRESHOLD = 6;
const SEARCH_URL = "https://www.google.com/search?q=";
const SEARCH_DOMAIN_TLDS = new Set(["com", "de", "ch", "eu", "ai"]);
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
let tilePositions = loadTilePositions();
let filter = "all";
let token = "";
let loadError = "";
let draggingKey = "";
let pointerDrag = null;
let lastDragAt = 0;

function readJsonArray(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function readJsonObject(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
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

function looksLikeLocalAddress(value) {
  const raw = String(value || "").trim();

  return (
    /^localhost(?::\d+)?(\/|$)/i.test(raw) ||
    /^\[?::1\]?(?::\d+)?(\/|$)/i.test(raw) ||
    /^(127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+)(?::\d+)?(\/|$)/.test(raw)
  );
}

function looksLikeDomain(value) {
  const raw = String(value || "").trim();

  return (
    looksLikeLocalAddress(raw) ||
    /^[^/\s]+\.[^/\s]{2,}(\/.*)?$/i.test(raw)
  );
}

function isValidSearchDomainLabel(value) {
  const label = String(value || "").toLowerCase();

  return (
    label.length > 0 &&
    label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)
  );
}

function searchDomainQuery(value) {
  let raw = String(value || "").trim().toLowerCase();

  if (!raw || hasUrlScheme(raw) || raw.length > 160 || /\s/.test(raw)) {
    return "";
  }

  raw = raw
    .replace(/^www\./, "")
    .split(/[/?#]/, 1)[0]
    .replace(/\.$/, "");

  if (!raw || raw.length > 253 || /[:\s]/.test(raw)) {
    return "";
  }

  const labels = raw.split(".");

  if (labels.length === 1) {
    return isValidSearchDomainLabel(labels[0]) ? labels[0] : "";
  }

  return SEARCH_DOMAIN_TLDS.has(labels.at(-1)) && labels.every(isValidSearchDomainLabel)
    ? raw
    : "";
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

async function resolveSearchDomainInput(value) {
  const query = searchDomainQuery(value);

  if (!query) {
    return "";
  }

  try {
    const payload = await requestJson(`/api/search-domain?q=${encodeURIComponent(query)}`);

    return payload.url || "";
  } catch {
    return "";
  }
}

async function resolveSearchInput(value) {
  const raw = String(value || "").trim();

  if (!raw) {
    return "";
  }

  if (hasUrlScheme(raw) || looksLikeLocalAddress(raw)) {
    try {
      return resolveSiteInput(raw).url;
    } catch {
      // Invalid address-like input falls back to web search, like a browser bar.
    }
  }

  const domainUrl = await resolveSearchDomainInput(raw);

  if (domainUrl) {
    return domainUrl;
  }

  if (isShortcut(raw)) {
    try {
      return resolveSiteInput(raw).url;
    } catch {
      // Invalid shortcut input falls back to web search.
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

  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=256`;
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

function normalizeSlot(value) {
  const slot = Number(value);

  return Number.isInteger(slot) && slot >= 0 && slot < GRID_CELL_COUNT ? slot : -1;
}

function loadTilePositions() {
  const saved = readJsonObject(STORAGE_KEYS.tilePositions);
  const positions = {};

  for (const [key, value] of Object.entries(saved)) {
    const slot = normalizeSlot(value);

    if (typeof key === "string" && key && slot !== -1) {
      positions[key] = slot;
    }
  }

  return positions;
}

function firstFreeSlot(occupied) {
  for (let slot = 0; slot < GRID_CELL_COUNT; slot += 1) {
    if (!occupied.has(slot)) {
      return slot;
    }
  }

  return -1;
}

function sameTilePositions(left, right) {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);

  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => right[key] === left[key])
  );
}

function sanitizeTilePositions(positions, keys) {
  const result = {};
  const occupied = new Set();
  const keySet = new Set(keys);
  const pending = [];

  for (const key of keys) {
    let slot = normalizeSlot(positions[key]);

    if (slot !== -1 && !occupied.has(slot)) {
      result[key] = slot;
      occupied.add(slot);
      continue;
    }

    pending.push(key);
  }

  for (const [key, value] of Object.entries(positions)) {
    const slot = normalizeSlot(value);

    if (!keySet.has(key) && slot !== -1 && !occupied.has(slot)) {
      result[key] = slot;
      occupied.add(slot);
    }
  }

  for (const key of pending) {
    const slot = firstFreeSlot(occupied);

    if (slot !== -1) {
      result[key] = slot;
      occupied.add(slot);
    }
  }

  return result;
}

function tileKeysByGridPosition(keys, positions) {
  const positioned = keys
    .filter((key) => normalizeSlot(positions[key]) !== -1)
    .sort((left, right) => positions[left] - positions[right]);
  const remaining = keys.filter((key) => normalizeSlot(positions[key]) === -1);

  return [...positioned, ...remaining];
}

function persistTilePositions(positions, keys = allTiles().map((tile) => tile.key)) {
  const nextPositions = sanitizeTilePositions(positions, keys);

  tilePositions = nextPositions;
  writeJson(STORAGE_KEYS.tilePositions, tilePositions);
  saveTileOrder(tileKeysByGridPosition(keys, tilePositions));
}

function ensureTilePositions(tiles = allTiles()) {
  const keys = tiles.map((tile) => tile.key);
  const nextPositions = sanitizeTilePositions(tilePositions, keys);

  if (!sameTilePositions(tilePositions, nextPositions)) {
    persistTilePositions(nextPositions, keys);
  }

  return tilePositions;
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
  const positionedKeys = Object.entries(tilePositions)
    .sort((left, right) => left[1] - right[1])
    .map(([key]) => key);
  const ordered = [];

  for (const key of [...positionedKeys, ...tileOrder]) {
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

function normalizedSearchValue(value) {
  return String(value || "").trim().toLowerCase();
}

function tileSearchFields(tile) {
  return [
    tile.name,
    tile.subtitle,
    tile.hostname,
    tile.group,
    tile.description,
    tile.image,
    tile.url,
    tile.type === "manual" ? "link" : "service"
  ]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
}

function fieldSearchScore(field, query, compactQuery) {
  const compactField = shortcutKey(field);

  if (field === query || (compactQuery && compactField === compactQuery)) {
    return 1000;
  }

  if (field.startsWith(query) || (compactQuery && compactField.startsWith(compactQuery))) {
    return 850;
  }

  if (
    field.split(/[^a-z0-9]+/).some((part) => part.startsWith(query)) ||
    (compactQuery && compactField.includes(compactQuery))
  ) {
    return 700;
  }

  if (field.includes(query)) {
    return 500;
  }

  return 0;
}

function tileSearchScore(tile, value) {
  const query = normalizedSearchValue(value);

  if (!query) {
    return 0;
  }

  const compactQuery = shortcutKey(query);

  return tileSearchFields(tile).reduce((score, field, index) => (
    Math.max(score, fieldSearchScore(field, query, compactQuery) - index)
  ), 0);
}

function rankedSearchTiles(tiles, value) {
  return tiles
    .map((tile, index) => ({
      index,
      slot: normalizeSlot(tilePositions[tile.key]),
      tile,
      score: tileSearchScore(tile, value)
    }))
    .filter((item) => item.score > 0 && item.tile.url)
    .sort((left, right) => (
      right.score - left.score ||
      (left.slot === -1 ? Number.MAX_SAFE_INTEGER : left.slot) -
        (right.slot === -1 ? Number.MAX_SAFE_INTEGER : right.slot) ||
      left.index - right.index
    ))
    .map((item) => item.tile);
}

function filterTiles(tiles) {
  const query = searchInput.value.trim().toLowerCase();

  return tiles.filter((tile) => {
    if (filter === "running" && (tile.type !== "service" || !tile.state.running)) {
      return false;
    }

    if (filter === "stopped" && (tile.type !== "service" || tile.state.running)) {
      return false;
    }

    if (!query) {
      return true;
    }

    return tileSearchScore(tile, query) > 0;
  });
}

function visibleTiles() {
  return filterTiles(allTiles());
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

  grid.classList.remove("is-pointer-dragging");

  for (const node of grid.querySelectorAll(".is-dragging, .is-drop-target")) {
    node.classList.remove("is-dragging", "is-drop-target");
  }
}

function cellForSlot(slot) {
  const normalizedSlot = normalizeSlot(slot);

  if (normalizedSlot === -1) {
    return null;
  }

  return grid.querySelector(`.grid-cell[data-slot="${normalizedSlot}"]`);
}

function tileKeyAtSlot(slot, positions = tilePositions) {
  const normalizedSlot = normalizeSlot(slot);

  if (normalizedSlot === -1) {
    return "";
  }

  for (const [key, value] of Object.entries(positions)) {
    if (value === normalizedSlot) {
      return key;
    }
  }

  return "";
}

function moveTileToSlot(sourceKey, targetSlot) {
  const slot = normalizeSlot(targetSlot);

  if (!sourceKey || slot === -1) {
    return;
  }

  const tiles = allTiles();
  const keys = tiles.map((tile) => tile.key);

  ensureTilePositions(tiles);

  const sourceSlot = normalizeSlot(tilePositions[sourceKey]);
  const targetKey = tileKeyAtSlot(slot);

  if (sourceSlot === -1 || sourceSlot === slot) {
    return;
  }

  const nextPositions = {
    ...tilePositions,
    [sourceKey]: slot
  };

  if (targetKey && targetKey !== sourceKey) {
    nextPositions[targetKey] = sourceSlot;
  }

  persistTilePositions(nextPositions, keys);
  render();
}

function slotFromPoint(clientX, clientY) {
  const element = document.elementFromPoint(clientX, clientY);
  const cell = element?.closest?.(".grid-cell");

  if (!cell || !grid.contains(cell)) {
    return -1;
  }

  return normalizeSlot(cell.dataset.slot);
}

function setPointerDropTarget(slot) {
  const normalizedSlot = normalizeSlot(slot);

  for (const node of grid.querySelectorAll(".grid-cell.is-drop-target")) {
    node.classList.remove("is-drop-target");
  }

  if (!pointerDrag || normalizedSlot === -1 || normalizedSlot === pointerDrag.sourceSlot) {
    if (pointerDrag) {
      pointerDrag.overSlot = -1;
    }
    return;
  }

  const targetKey = tileKeyAtSlot(normalizedSlot);

  if (targetKey === pointerDrag.key) {
    pointerDrag.overSlot = -1;
    return;
  }

  pointerDrag.overSlot = normalizedSlot;
  cellForSlot(normalizedSlot)?.classList.add("is-drop-target");
}

function positionPointerDragNode(event) {
  if (!pointerDrag?.active) {
    return;
  }

  const { node, offsetX, offsetY, rect } = pointerDrag;

  node.style.position = "fixed";
  node.style.width = `${rect.width}px`;
  node.style.height = `${rect.height}px`;
  node.style.left = `${event.clientX - offsetX}px`;
  node.style.top = `${event.clientY - offsetY}px`;
  node.style.pointerEvents = "none";
}

function resetPointerDragNode(node) {
  node.style.position = "";
  node.style.width = "";
  node.style.height = "";
  node.style.left = "";
  node.style.top = "";
  node.style.pointerEvents = "";
}

function startPointerDrag(event, node, tile) {
  if (
    (event.pointerType === "mouse" && event.button !== 0) ||
    event.target.closest(NO_DRAG_SELECTOR)
  ) {
    return;
  }

  const rect = node.getBoundingClientRect();

  pointerDrag = {
    active: false,
    key: tile.key,
    node,
    offsetX: event.clientX - rect.left,
    offsetY: event.clientY - rect.top,
    overSlot: -1,
    pointerId: event.pointerId,
    rect,
    sourceSlot: normalizeSlot(node.dataset.slot),
    startX: event.clientX,
    startY: event.clientY
  };

  node.setPointerCapture?.(event.pointerId);
}

function updatePointerDrag(event) {
  if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) {
    return;
  }

  const deltaX = event.clientX - pointerDrag.startX;
  const deltaY = event.clientY - pointerDrag.startY;
  const distance = Math.hypot(deltaX, deltaY);

  if (!pointerDrag.active && distance < POINTER_DRAG_THRESHOLD) {
    return;
  }

  if (!pointerDrag.active) {
    pointerDrag.active = true;
    draggingKey = pointerDrag.key;
    grid.classList.add("is-pointer-dragging");
    pointerDrag.node.classList.add("is-dragging");
  }

  event.preventDefault();
  positionPointerDragNode(event);
  setPointerDropTarget(slotFromPoint(event.clientX, event.clientY));
}

function finishPointerDrag(event, shouldCommit) {
  if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) {
    return;
  }

  const drag = pointerDrag;
  const didDrag = drag.active;

  if (didDrag) {
    positionPointerDragNode(event);
    setPointerDropTarget(slotFromPoint(event.clientX, event.clientY));
  }

  const targetSlot = drag.overSlot;

  pointerDrag = null;
  drag.node.releasePointerCapture?.(event.pointerId);
  resetPointerDragNode(drag.node);

  if (didDrag) {
    event.preventDefault();
    lastDragAt = Date.now();
  }

  clearDragState();

  if (shouldCommit && didDrag && targetSlot !== -1) {
    moveTileToSlot(drag.key, targetSlot);
  }
}

function attachDragEvents(node, tile) {
  node.draggable = false;

  node.addEventListener("pointerdown", (event) => startPointerDrag(event, node, tile));
  node.addEventListener("pointermove", updatePointerDrag);
  node.addEventListener("pointerup", (event) => finishPointerDrag(event, true));
  node.addEventListener("pointercancel", (event) => finishPointerDrag(event, false));

  node.addEventListener("dragstart", (event) => {
    event.preventDefault();
  });

  node.addEventListener("dragend", () => {
    lastDragAt = Date.now();
    clearDragState();
  });
}

function attachCellDragEvents(cell) {
  cell.addEventListener("dragover", (event) => {
    if (!draggingKey) {
      return;
    }

    const targetKey = tileKeyAtSlot(cell.dataset.slot);

    if (targetKey === draggingKey) {
      return;
    }

    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    cell.classList.add("is-drop-target");
  });

  cell.addEventListener("dragleave", () => {
    cell.classList.remove("is-drop-target");
  });

  cell.addEventListener("drop", (event) => {
    const sourceKey = event.dataTransfer.getData("text/plain") || draggingKey;

    event.preventDefault();
    lastDragAt = Date.now();
    clearDragState();
    moveTileToSlot(sourceKey, cell.dataset.slot);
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

async function openSearchInput() {
  const value = searchInput.value.trim();

  if (!value) {
    return;
  }

  const tiles = allTiles();

  ensureTilePositions(tiles);

  const tile = rankedSearchTiles(filterTiles(tiles), value).at(0);

  if (tile) {
    openTile(tile);
    return;
  }

  const url = await resolveSearchInput(value);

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
  const background = node.querySelector(".logo-background");
  const logo = node.querySelector(".logo-image");
  const fallback = node.querySelector(".logo-fallback");
  const fallbackText = tile.icon || initials(tile.name);

  node.classList.remove("has-logo-background");
  background.hidden = true;
  background.removeAttribute("src");
  fallback.textContent = fallbackText;
  logo.hidden = true;
  logo.removeAttribute("src");
  fallback.hidden = false;

  if (!tile.logoUrl) {
    return;
  }

  logo.addEventListener("load", () => {
    logo.hidden = false;
    fallback.hidden = true;
    background.hidden = false;
    node.classList.add("has-logo-background");
  }, { once: true });

  logo.addEventListener("error", () => {
    node.classList.remove("has-logo-background");
    background.hidden = true;
    logo.hidden = true;
    fallback.hidden = false;
  }, { once: true });

  background.src = tile.logoUrl;
  logo.src = tile.logoUrl;
}

function renderServiceTile(node, service) {
  const title = node.querySelector(".service-name");
  const meta = node.querySelector(".service-meta");
  const openAction = node.querySelector(".open-action");
  const startAction = node.querySelector(".start-action");
  const removeAction = node.querySelector(".remove-action");
  const dot = node.querySelector(".state-dot");
  const onlineText = service.state.running ? "Online" : "Offline";
  const metaText = service.hostname || service.group || service.image || "Service";

  node.classList.add(statusClass(service));
  node.classList.toggle("is-running", service.state.running);
  setTileVisual(node, service);
  title.textContent = service.name;
  title.title = service.name;
  meta.textContent = metaText;
  meta.title = metaText;
  dot.hidden = false;
  dot.textContent = service.state.running ? "Aktiv" : "Aus";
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
  const meta = node.querySelector(".service-meta");
  const openAction = node.querySelector(".open-action");
  const startAction = node.querySelector(".start-action");
  const removeAction = node.querySelector(".remove-action");
  const dot = node.querySelector(".state-dot");

  node.classList.add("is-manual");
  setTileVisual(node, tile);
  title.textContent = tile.name;
  title.title = tile.url;
  meta.textContent = tile.subtitle || "Link";
  meta.title = tile.url;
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

  const tiles = allTiles();
  const positions = ensureTilePositions(tiles);
  const rows = filterTiles(tiles);

  if (rows.length === 0) {
    const message = tiles.length === 0
      ? loadError || "Docker liefert gerade keine Hauptservices zurueck. Mit Add kannst du eigene Links anlegen."
      : "Fuer den aktuellen Filter gibt es keine Treffer.";
    setEmpty(message);
    return;
  }

  clearEmpty();

  const visibleBySlot = new Map();
  const currentKeys = new Set(tiles.map((tile) => tile.key));
  const visibleKeys = new Set(rows.map((tile) => tile.key));

  for (const tile of rows) {
    const slot = normalizeSlot(positions[tile.key]);

    if (slot !== -1) {
      visibleBySlot.set(slot, tile);
    }
  }

  for (let slot = 0; slot < GRID_CELL_COUNT; slot += 1) {
    const cell = document.createElement("div");
    const tile = visibleBySlot.get(slot);
    const occupantKey = tileKeyAtSlot(slot, positions);

    cell.className = "grid-cell";
    cell.dataset.slot = String(slot);
    cell.setAttribute("aria-label", `Rasterplatz ${slot + 1}`);

    if (occupantKey && currentKeys.has(occupantKey)) {
      cell.classList.add(visibleKeys.has(occupantKey) ? "is-occupied" : "is-filtered-out");
    }

    attachCellDragEvents(cell);

    if (!tile) {
      grid.append(cell);
      continue;
    }

    const node = template.content.firstElementChild.cloneNode(true);

    node.dataset.key = tile.key;
    node.dataset.slot = String(slot);

    if (tile.type === "manual") {
      renderManualTile(node, tile);
    } else {
      renderServiceTile(node, tile);
    }

    attachDragEvents(node, tile);
    attachOpenEvents(node, tile);
    cell.append(node);
    grid.append(cell);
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
  delete tilePositions[manualKey(tile)];
  persistTilePositions(tilePositions);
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
    ensureTilePositions(allTiles());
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

focusSearchInput();

loadSession()
  .then(loadServices)
  .catch((error) => {
    loadError = error.message;
    render();
  });
