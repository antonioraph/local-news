const DEFAULT_SAVED = [
  "Shadyside, OH",
  "Bethesda, OH",
  "St. Clairsville, OH",
  "Belmont County, OH"
];
const STORAGE_KEY_LIST = "localNews_savedList_v1";
const STORAGE_KEY_SELECTED = "localNews_selected_v1";
const STORAGE_KEY_AUTOREFRESH = "localNews_autoRefresh_v1";
const REFRESH_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

const safeStorage = {
  get(key, fallback) {
    try {
      const val = localStorage.getItem(key);
      return val !== null ? val : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore storage errors silently
    }
  }
};

const savedSelect = document.getElementById("savedSelect");
const refreshBtn = document.getElementById("refreshBtn");
const removeBtn = document.getElementById("removeBtn");
const searchForm = document.getElementById("searchForm");
const locationInput = document.getElementById("locationInput");
const autoRefreshToggle = document.getElementById("autoRefreshToggle");
const lastUpdatedEl = document.getElementById("lastUpdated");
const statusEl = document.getElementById("status");
const feedEl = document.getElementById("feed");

let savedList = loadSavedList();
let autoRefreshTimer = null;

function loadSavedList() {
  const raw = safeStorage.get(STORAGE_KEY_LIST, null);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // Fall back to defaults
    }
  }
  return [...DEFAULT_SAVED];
}

function persistSavedList() {
  safeStorage.set(STORAGE_KEY_LIST, JSON.stringify(savedList));
}

function renderDropdown(selectValue) {
  savedSelect.innerHTML = "";
  savedList.forEach((item) => {
    const opt = document.createElement("option");
    opt.value = item;
    opt.textContent = item;
    savedSelect.appendChild(opt);
  });

  const target =
    selectValue && savedList.includes(selectValue)
      ? selectValue
      : savedList[0];

  savedSelect.value = target;
  safeStorage.set(STORAGE_KEY_SELECTED, target);
  removeBtn.disabled = savedList.length <= 1;
}

function parseTitleAndSource(rawTitle) {
  const parts = (rawTitle || "").split(" - ");
  if (parts.length > 1) {
    const source = parts.pop();
    return { title: parts.join(" - "), source };
  }
  return { title: rawTitle || "Untitled", source: "Local News" };
}

function formatDate(dateString) {
  const date = new Date(dateString);
  if (isNaN(date)) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function updateTimestamp() {
  const now = new Date().toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit"
  });
  lastUpdatedEl.textContent = `Last updated: ${now}`;
}

// Parse raw RSS XML into article objects
function parseRssXml(xmlText) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "text/xml");
  const itemNodes = Array.from(doc.querySelectorAll("item"));
  return itemNodes.map((node) => ({
    title: node.querySelector("title")?.textContent || "",
    link: node.querySelector("link")?.textContent || "#",
    pubDate: node.querySelector("pubDate")?.textContent || "",
    source: node.querySelector("source")?.textContent || ""
  }));
}

// Try multiple free proxies so if one is down or rate-limited, another takes over
async function fetchNewsItems(rssUrl) {
  // Attempt 1: AllOrigins (raw XML)
  try {
    const res = await fetch(
      `[https://api.allorigins.win/raw?url=$](https://api.allorigins.win/raw?url=$){encodeURIComponent(rssUrl)}`
    );
    if (res.ok) {
      const xml = await res.text();
      const items = parseRssXml(xml);
      if (items.length > 0) return items;
    }
  } catch (e) {
    console.warn("AllOrigins failed, trying backup...", e);
  }

  // Attempt 2: corsproxy.io (raw XML)
  try {
    const res = await fetch(
      `[https://corsproxy.io/?$](https://corsproxy.io/?$){encodeURIComponent(rssUrl)}`
    );
    if (res.ok) {
      const xml = await res.text();
      const items = parseRssXml(xml);
      if (items.length > 0) return items;
    }
  } catch (e) {
    console.warn("corsproxy.io failed, trying backup...", e);
  }

  // Attempt 3: rss2json (JSON fallback)
  const res = await fetch(
    `[https://api.rss2json.com/v1/api.json?rss_url=$](https://api.rss2json.com/v1/api.json?rss_url=$){encodeURIComponent(rssUrl)}`
  );
  if (!res.ok) throw new Error("All news proxies failed.");
  const data = await res.json();
  if (data.status === "ok" && Array.isArray(data.items)) {
    return data.items;
  }
  throw new Error(data.message || "Could not parse feed.");
}

async function loadLocalNews(query) {
  if (!query) return;
  statusEl.textContent = `Loading local news for "${query}"...`;
  feedEl.innerHTML = "";

  try {
    const rssUrl = `[https://news.google.com/rss/search?q=$](https://news.google.com/rss/search?q=$){encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
    const items = await fetchNewsItems(rssUrl);

    if (!items || items.length === 0) {
      statusEl.textContent = `No recent articles found for "${query}".`;
      updateTimestamp();
      return;
    }

    statusEl.textContent = `Showing ${items.length} stories for "${query}"`;

    items.forEach((item) => {
      const parsed = parseTitleAndSource(item.title);
      const source = item.source || parsed.source;
      const title = parsed.title;

      const card = document.createElement("article");
      card.className = "card";

      const sourceEl = document.createElement("div");
      sourceEl.className = "card-source";
      sourceEl.textContent = source;

      const linkEl = document.createElement("a");
      linkEl.className = "card-title";
      linkEl.href = item.link;
      linkEl.target = "_blank";
      linkEl.rel = "noopener noreferrer";
      linkEl.textContent = title;

      const metaEl = document.createElement("div");
      metaEl.className = "card-meta";
      metaEl.textContent = formatDate(item.pubDate);

      card.appendChild(sourceEl);
      card.appendChild(linkEl);
      card.appendChild(metaEl);
      feedEl.appendChild(card);
    });

    updateTimestamp();
  } catch (err) {
    console.error(err);
    statusEl.textContent = `Error: ${err.message || "Could not load news right now."}`;
  }
}

function applyAutoRefresh(enabled) {
  if (autoRefreshTimer) {
    clearInterval(autoRefreshTimer);
    autoRefreshTimer = null;
  }
  safeStorage.set(STORAGE_KEY_AUTOREFRESH, enabled ? "true" : "false");

  if (enabled) {
    autoRefreshTimer = setInterval(() => {
      loadLocalNews(savedSelect.value);
    }, REFRESH_INTERVAL_MS);
  }
}

// Event Listeners
savedSelect.addEventListener("change", () => {
  const selected = savedSelect.value;
  safeStorage.set(STORAGE_KEY_SELECTED, selected);
  loadLocalNews(selected);
});

refreshBtn.addEventListener("click", () => {
  loadLocalNews(savedSelect.value);
});

removeBtn.addEventListener("click", () => {
  if (savedList.length <= 1) return;
  const current = savedSelect.value;
  savedList = savedList.filter((item) => item !== current);
  persistSavedList();
  renderDropdown(savedList[0]);
  loadLocalNews(savedSelect.value);
});

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const query = locationInput.value.trim();
  if (!query) return;

  const existing = savedList.find(
    (item) => item.toLowerCase() === query.toLowerCase()
  );
  if (!existing) {
    savedList.push(query);
    persistSavedList();
    renderDropdown(query);
  } else {
    renderDropdown(existing);
  }

  locationInput.value = "";
  loadLocalNews(savedSelect.value);
});

autoRefreshToggle.addEventListener("change", (e) => {
  applyAutoRefresh(e.target.checked);
});

// Initialize
const initialSelected = safeStorage.get(STORAGE_KEY_SELECTED, savedList[0]);
renderDropdown(initialSelected);

const savedAutoRefresh = safeStorage.get(STORAGE_KEY_AUTOREFRESH, "false") === "true";
autoRefreshToggle.checked = savedAutoRefresh;
applyAutoRefresh(savedAutoRefresh);

loadLocalNews(savedSelect.value);
