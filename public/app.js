"use strict";

const grid = document.querySelector("#serviceGrid");
const template = document.querySelector("#serviceTemplate");
const emptyState = document.querySelector("#emptyState");
const emptyText = document.querySelector("#emptyText");
const refreshButton = document.querySelector("#refreshButton");
const searchInput = document.querySelector("#searchInput");
const summary = document.querySelector("#summary");
const filterButtons = [...document.querySelectorAll("[data-filter]")];

let services = [];
let filter = "all";
let token = "";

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

function statusClass(service) {
  return `is-${String(service.state.status || "unknown").toLowerCase()}`;
}

function portLabel(port) {
  return `${port.hostPort}:${port.containerPort}/${port.protocol}`;
}

function visibleServices() {
  const query = searchInput.value.trim().toLowerCase();

  return services.filter((service) => {
    if (filter === "running" && !service.state.running) {
      return false;
    }

    if (filter === "stopped" && service.state.running) {
      return false;
    }

    if (!query) {
      return true;
    }

    return [service.name, service.group, service.description, service.image, service.url]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}

function setSummary() {
  const running = services.filter((service) => service.state.running).length;
  summary.textContent = `${services.length} Services, ${running} aktiv`;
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

function render() {
  grid.replaceChildren();
  setSummary();

  const rows = visibleServices();

  if (rows.length === 0) {
    const message = services.length === 0
      ? "Docker liefert gerade keine Hauptservices zurück."
      : "Für den aktuellen Filter gibt es keine Treffer.";
    setEmpty(message);
    return;
  }

  clearEmpty();

  for (const service of rows) {
    const node = template.content.firstElementChild.cloneNode(true);
    const title = node.querySelector(".service-name");
    const openAction = node.querySelector(".open-action");
    const startAction = node.querySelector(".start-action");
    const dot = node.querySelector(".state-dot");
    const onlineText = service.state.running ? "Online" : "Offline";

    node.classList.add(statusClass(service));
    node.classList.toggle("is-running", service.state.running);
    title.textContent = service.name;
    title.title = service.name;
    dot.title = `${onlineText}: ${service.state.statusText}`;
    dot.setAttribute("aria-label", onlineText);

    if (service.url) {
      openAction.href = service.url;
    } else {
      openAction.removeAttribute("href");
      openAction.classList.add("is-disabled");
      openAction.setAttribute("aria-disabled", "true");
    }

    startAction.disabled = service.state.running;
    startAction.title = service.state.running ? "Läuft bereits" : "Starten";
    startAction.setAttribute("aria-label", service.state.running ? "Läuft bereits" : "Starten");
    startAction.addEventListener("click", () => startService(service, startAction));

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
    render();
  } catch (error) {
    services = [];
    setSummary();
    setEmpty(error.message);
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

refreshButton.addEventListener("click", loadServices);
searchInput.addEventListener("input", render);

for (const button of filterButtons) {
  button.addEventListener("click", () => {
    filter = button.dataset.filter;

    for (const item of filterButtons) {
      item.classList.toggle("is-active", item === button);
    }

    render();
  });
}

loadSession()
  .then(loadServices)
  .catch((error) => {
    setSummary();
    setEmpty(error.message);
  });
