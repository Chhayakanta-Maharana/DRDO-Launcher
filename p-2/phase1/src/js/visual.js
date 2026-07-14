/**
 * Visibility Sensor Dashboard — System Visuals & Analytics Runtime
 * Path: src/js/visual.js
 */

let scene, camera, renderer, particleSystem;
let targetCameraY = 0;
let currentCameraY = 0;
let currentFile = null; 
let currentData = [];
let refreshTimerDashboard = null;

const API_BASE = window.API_BASE || "http://localhost:3000";

// Initialize System Runtime
document.addEventListener("DOMContentLoaded", () => {
  initThreeScene();
  initNavigation();
  initMobileMenu();
  initTableLabels();
  window.addEventListener("resize", onWindowResize);
});

/* ==========================================================================
   Three.js Ambient Background 
   ========================================================================== */
function initThreeScene() {
  const canvas = document.getElementById("webgl-canvas");
  if (!canvas) return;

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b0f19, 0.015);

  camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    1000,
  );
  camera.position.z = 45;

  renderer = new THREE.WebGLRenderer({
    canvas: canvas,
    antialias: true,
    alpha: true,
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const particleCount = 1800;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(particleCount * 3);
  const colors = new Float32Array(particleCount * 3);

  const baseColor = new THREE.Color(0x00f0ff);

  for (let i = 0; i < particleCount * 3; i += 3) {
    positions[i] = (Math.random() - 0.5) * 120;
    positions[i + 1] = (Math.random() - 0.5) * 150;
    positions[i + 2] = (Math.random() - 0.5) * 80;

    colors[i] = baseColor.r * (0.4 + Math.random() * 0.6);
    colors[i + 1] = baseColor.g * (0.7 + Math.random() * 0.3);
    colors[i + 2] = baseColor.b;
  }

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const pCanvas = document.createElement("canvas");
  pCanvas.width = 16;
  pCanvas.height = 16;
  const ctx = pCanvas.getContext("2d");
  const grad = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 16);

  const pTexture = new THREE.CanvasTexture(pCanvas);

  const material = new THREE.PointsMaterial({
    size: 0.45,
    map: pTexture,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  particleSystem = new THREE.Points(geometry, material);
  scene.add(particleSystem);

  animate();
}

function animate() {
  requestAnimationFrame(animate);
  currentCameraY += (targetCameraY - currentCameraY) * 0.05;
  camera.position.y = currentCameraY;
  
  if (particleSystem) {
    particleSystem.rotation.y += 0.0012;
    particleSystem.rotation.x = Math.sin(Date.now() * 0.0002) * 0.1;
  }
  renderer.render(scene, camera);
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

/* ==========================================================================
   Navigation & Mobile Menu Controls
   ========================================================================== */
function initNavigation() {
  const navItems = document.querySelectorAll(".nav-item");
  const viewPanels = document.querySelectorAll(".view-panel");

  navItems.forEach((btn, index) => {
    btn.addEventListener("click", () => {
      navItems.forEach((item) => item.classList.remove("active"));
      viewPanels.forEach((panel) => panel.classList.remove("active"));

      btn.classList.add("active");
      const targetId = btn.getAttribute("data-target");
      const targetPanel = document.getElementById(targetId);
      if (targetPanel) targetPanel.classList.add("active");

      targetCameraY = -index * 35;
    });
  });
}

function initMobileMenu() {
  const appContainer = document.querySelector(".app-container");
  const menuToggle = document.getElementById("menu-toggle");
  const sidebarOverlay = document.getElementById("sidebar-overlay");
  const sidebar = document.getElementById("sidebar");
  const navItems = document.querySelectorAll(".nav-item");

  if (!appContainer || !menuToggle || !sidebar) return;

  const closeMenu = () => {
    appContainer.classList.remove("sidebar-open");
    document.body.classList.remove("sidebar-locked");
    menuToggle.setAttribute("aria-expanded", "false");
  };

  const openMenu = () => {
    appContainer.classList.add("sidebar-open");
    document.body.classList.add("sidebar-locked");
    menuToggle.setAttribute("aria-expanded", "true");
  };

  menuToggle.addEventListener("click", () => {
    const isOpen = appContainer.classList.contains("sidebar-open");
    isOpen ? closeMenu() : openMenu();
  });

  if (sidebarOverlay) {
    sidebarOverlay.addEventListener("click", closeMenu);
  }

  navItems.forEach((item) => {
    item.addEventListener("click", () => {
      if (window.innerWidth <= 900) closeMenu();
    });
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 900) closeMenu();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && appContainer.classList.contains("sidebar-open")) {
      closeMenu();
    }
  });
}

/* ==========================================================================
   Table Accessibility / Mobile Stacked-Card Support
   ========================================================================== */
// Auto-injects data-label attributes on every <td> in .glowing-table
// (from the matching <th> text) so the mobile stacked-card CSS
// (@media max-width:600px .glowing-table td::before { content: attr(data-label) })
// works without needing to hand-edit the HTML markup.
function initTableLabels() {
  document.querySelectorAll(".glowing-table").forEach((table) => {
    const headers = Array.from(table.querySelectorAll("thead th")).map(
      (th) => th.textContent.trim(),
    );
    if (!headers.length) return;

    table.querySelectorAll("tbody tr").forEach((row) => {
      Array.from(row.children).forEach((cell, i) => {
        if (headers[i]) cell.setAttribute("data-label", headers[i]);
      });
    });
  });
}

/* ==========================================================================
   Dashboard Data Logic & API Interactivity
   ========================================================================== */

// Sensor is only rated/reliable up to 10 km. Any reading above that is
// displayed as ">10 km" rather than a specific number.
const SENSOR_MAX_KM = 10;

// Single source of truth for turning a raw timestamp value (from either
// the /api/data JSON payload OR a locally-uploaded xlsx/csv sheet) into a
// JS Date. Previously the two code paths used different parsing logic
// (new Date() on an already-ISO string vs. a raw Date.parse on a
// space-separated "YYYY-MM-DD HH:MM:SS" string), which could silently
// disagree across browsers. Centralizing it here means both paths behave
// identically everywhere.
function parseTimestampToDate(raw) {
  if (raw == null) return null;

  // Already a Date (e.g. cellDates from some readers)
  if (raw instanceof Date) return isNaN(raw) ? null : raw;

  // Excel serial date number
  if (typeof raw === "number") {
    try {
      if (typeof XLSX !== "undefined" && XLSX.SSF) {
        const code = XLSX.SSF.parse_date_code(raw);
        if (!code) return null;
        // Parse as local timezone to ensure matching wall-clock time
        return new Date(
          code.y, code.m - 1, code.d, code.H, code.M, Math.floor(code.S),
        );
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  let str = String(raw).trim();
  if (!str) return null;

  // Robust manual parsing of "YYYY-MM-DD HH:MM:SS" or "YYYY-MM-DDTHH:MM:SS"
  // to enforce LOCAL timezone instead of browser-dependent (UTC vs Local) parsing
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (match) {
    const [_, y, m, d, h, min, s] = match.map(Number);
    return new Date(y, m - 1, d, h, min, s);
  }

  const parsed = Date.parse(str);
  return isNaN(parsed) ? null : new Date(parsed);
}

// Returns the timestamp all bucket calculations should be anchored to.
// If the user has picked a date in #date-picker, use that date combined
// with the current wall-clock time-of-day (so "Current Hour" / "Past 10
// Minutes" stay meaningful even when browsing a past date). If no date
// is picked, use the real live "now".
function getReferenceNow() {
  const dateInput = document.getElementById("date-picker");
  const liveNow = new Date();
  if (dateInput && dateInput.value) {
    const [y, m, d] = dateInput.value.split("-").map(Number);
    return new Date(
      y,
      m - 1,
      d,
      liveNow.getHours(),
      liveNow.getMinutes(),
      liveNow.getSeconds(),
    );
  }
  return liveNow;
}

// Finds the data point closest in time to `target`, with no cutoff —
// used to show a sensible "Current Visibility" reading when browsing a
// past date, not just the last row in the whole dataset.
function findNearestReading(target) {
  let found = null;
  let bestDiff = Infinity;
  for (const entry of currentData) {
    if (!(entry.datetime instanceof Date) || isNaN(entry.datetime)) continue;
    const diff = Math.abs(entry.datetime - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      found = entry;
    }
  }
  return found;
}

function setServerStatus(isOnline) {
  const node = document.getElementById("server-status");
  if (!node) return;
  if (isOnline) {
    node.innerHTML = '<span class="status-dot online"></span> Online';
    node.style.color = "#00f0ff";
  } else {
    node.innerHTML = '<span class="status-dot offline"></span> Offline';
    node.style.color = "#ff8c8c";
  }
}

function setCurrentVisibility(val) {
  const node = document.getElementById("current-visibility");
  if (!node) return;
  if (typeof val === "number") {
    node.textContent = val > SENSOR_MAX_KM ? `>${SENSOR_MAX_KM} km` : `${val.toFixed(1)} km`;
  } else {
    const str = String(val);
    node.textContent = str.endsWith(" km") ? str : `${str} km`;
  }
}

function updateDataSourceControls() {
  // Hook for keeping tracking options/toggles synced if needed
  console.log("Telemetry controls synchronized.");
}

function loadExcelFile(file) {
  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const data = parseExcelArrayBuffer(e.target.result);
      currentData = data;
      updateTableFromData();
      renderAnalyticsChart();
      setServerStatus(true);
    } catch (err) {
      console.error(err);
      setServerStatus(false);
    }
  };
  reader.readAsArrayBuffer(file);
}

function parseExcelArrayBuffer(ab) {
  const wb = XLSX.read(ab, { type: "array" });
  const firstSheetName = wb.SheetNames[0];
  const ws = wb.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
  const data = [];

  let startRow = 0;
  if (
    rows.length &&
    rows[0].some((cell) => typeof cell === "string" && /time|timestamp|date/i.test(cell))
  ) {
    startRow = 1;
  }

  for (let i = startRow; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 2) continue;

    let vis = parseFloat(String(r[1]).replace(/[^0-9.\-]/g, ""));
    if (isNaN(vis) && r.length > 2) {
      vis = parseFloat(String(r[2]).replace(/[^0-9.\-]/g, ""));
    }
    if (isNaN(vis)) continue;

    // Uses the same parser as the live server-data path, so a value
    // that loads correctly via /api/data behaves identically here.
    const dt = parseTimestampToDate(r[0]);

    data.push({ datetime: dt, visibility: vis, rawTimestamp: r[0] });
  }

  return data;
}

function formatDateLong(date) {
  if (!(date instanceof Date) || isNaN(date)) return "—";
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

function initializeDatePickerWithLatestDate() {
  const datePicker = document.getElementById("date-picker");
  const dateDisplay = document.getElementById("date-display");
  if (!datePicker || !dateDisplay) return;

  let defaultDate = new Date();
  if (currentData && currentData.length > 0) {
    let latest = new Date(0);
    for (const entry of currentData) {
      if (entry.datetime instanceof Date && !isNaN(entry.datetime)) {
        if (entry.datetime > latest) {
          latest = entry.datetime;
        }
      }
    }
    if (latest.getTime() > 0) {
      defaultDate = latest;
    }
  }
  const y = defaultDate.getFullYear();
  const m = String(defaultDate.getMonth() + 1).padStart(2, '0');
  const d = String(dateDisplay.textContent ? defaultDate.getDate() : defaultDate.getDate()).padStart(2, '0');
  const dateStr = `${y}-${m}-${d}`;

  if (!datePicker.value || datePicker.dataset.autoTrackLatest !== "false") {
    if (datePicker.value !== dateStr) {
      datePicker.value = dateStr;
      dateDisplay.textContent = formatDateLong(defaultDate);
      updateTableFromData();
    }
  }
}

async function loadServerData() {
  try {
    const response = await fetch(`${API_BASE}/api/data`, { cache: "no-store" });
    if (!response.ok) throw new Error("Network response error.");
    const payload = await response.json();
    const rows = Array.isArray(payload.rows) ? payload.rows : [];

    // Normalizes keys case-insensitively and drops rows with invalid/out-of-range visibility
    currentData = rows.map(row => {
      const timestampKey = Object.keys(row).find(k => k.toLowerCase() === 'timestamp');
      const visibilityKey = Object.keys(row).find(k => k.toLowerCase() === 'visibility');

      return {
        datetime: parseTimestampToDate(row[timestampKey]),
        visibility: parseFloat(row[visibilityKey])
      };
    }).filter(row =>
      !isNaN(row.visibility) &&
      row.datetime instanceof Date &&
      !isNaN(row.datetime)
    );

    // Redraw table and current-visibility with fresh data
    updateTableFromData();
    initializeDatePickerWithLatestDate();
    renderAnalyticsChart();
  } catch (err) {
    console.error("Fetch error:", err);
    setServerStatus(false);
  }
}

let isPaused = false;

function triggerRefreshSpin() {
  const iconNode = document.getElementById("refresh-icon");
  if (!iconNode) return;
  iconNode.classList.remove("spinning");
  // Force browser reflow to restart the CSS animation
  void iconNode.offsetWidth;
  iconNode.classList.add("spinning");
}

function startDashboardAutoRefresh() {
  if (refreshTimerDashboard) clearInterval(refreshTimerDashboard);
  isPaused = false;
  
  const selectNode = document.getElementById("refresh-rate-select");
  const countdownNode = document.getElementById("refresh-countdown");
  const pauseBtn = document.getElementById("pause-btn");
  const pauseIcon = document.getElementById("pause-icon");
  const refreshControl = document.querySelector(".refresh-control");

  const ms = selectNode ? Number(selectNode.value) : 5000;
  let secondsRemaining = Math.max(1, Math.floor(ms / 1000));

  // Reset paused visual state
  if (countdownNode) {
    countdownNode.textContent = secondsRemaining;
    countdownNode.style.visibility = "visible";
    countdownNode.classList.remove("paused");
  }
  if (pauseBtn) {
    pauseBtn.classList.remove("is-paused");
    pauseBtn.title = "Pause auto-refresh";
  }
  if (pauseIcon) pauseIcon.textContent = "\u23f8";
  if (refreshControl) refreshControl.classList.remove("is-paused");

  // Load immediately on start or interval change
  loadServerData();
  triggerRefreshSpin();

  // Timer ticks every 1 second to update the countdown text
  refreshTimerDashboard = setInterval(() => {
    if (isPaused) return; // Skip ticking while paused

    secondsRemaining--;
    if (secondsRemaining <= 0) {
      // Hide the countdown indicator during the refresh moment
      if (countdownNode) {
        countdownNode.style.visibility = "hidden";
      }

      loadServerData();
      triggerRefreshSpin();
      
      // Reset the countdown to the selected rate (+1 for the upcoming tick delay)
      const currentMs = selectNode ? Number(selectNode.value) : 5000;
      secondsRemaining = Math.max(1, Math.floor(currentMs / 1000)) + 1;
    } else {
      if (countdownNode) {
        const currentMs = selectNode ? Number(selectNode.value) : 5000;
        const maxSec = Math.max(1, Math.floor(currentMs / 1000));
        
        countdownNode.style.visibility = "visible";
        countdownNode.textContent = secondsRemaining > maxSec ? maxSec : secondsRemaining;
      }
    }
  }, 1000);
}

/* ==========================================================================
   DOM Interaction Events Pipeline
   ========================================================================== */
document.addEventListener("DOMContentLoaded", () => {
  const fileInput = document.getElementById("excel-file-input");
  const reloadBtn = document.getElementById("reload-data-btn");
  const refreshRateSelect = document.getElementById("refresh-rate-select");
  const showHistoryBtn = document.getElementById("show-history-btn");
  const historyDate = document.getElementById("history-date");
  const historyTime = document.getElementById("history-time");
  const historyPanel = document.getElementById("history-panel");
  const historyToggle = document.getElementById("history-toggle");
  const closeHistoryBtn = document.getElementById("close-history-btn");
  const datePicker = document.getElementById("date-picker");

  const dateDisplay = document.getElementById("date-display");

  if (datePicker && dateDisplay) {
    dateDisplay.addEventListener("click", () => {
      if (typeof datePicker.showPicker === "function") {
        datePicker.showPicker();
      } else {
        datePicker.click();
      }
    });

    datePicker.addEventListener("change", () => {
      datePicker.dataset.autoTrackLatest = "false";
      if (datePicker.value) {
        const [y, m, d] = datePicker.value.split("-").map(Number);
        const selectedDate = new Date(y, m - 1, d);
        dateDisplay.textContent = formatDateLong(selectedDate);
      } else {
        dateDisplay.textContent = formatDateLong(new Date());
      }
      updateTableFromData();
    });
  }

  // Refresh interval dropdown — changing it immediately restarts the auto-refresh timer
  if (refreshRateSelect) {
    refreshRateSelect.addEventListener("change", startDashboardAutoRefresh);
  }

  // Manual refresh button (the ↻ icon)
  const refreshBtn = document.getElementById("refresh-icon");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", () => {
      loadServerData();
      triggerRefreshSpin();
      // Reset countdown after manual refresh (only if not paused)
      if (!isPaused) {
        startDashboardAutoRefresh();
      }
    });
  }

  // Pause / Resume toggle button
  const pauseBtn = document.getElementById("pause-btn");
  if (pauseBtn) {
    pauseBtn.addEventListener("click", () => {
      isPaused = !isPaused;
      const pauseIcon = document.getElementById("pause-icon");
      const countdownNode = document.getElementById("refresh-countdown");
      const refreshControl = document.querySelector(".refresh-control");

      if (isPaused) {
        pauseBtn.classList.add("is-paused");
        pauseBtn.title = "Resume auto-refresh";
        if (pauseIcon) pauseIcon.textContent = "\u25b6";
        if (countdownNode) countdownNode.classList.add("paused");
        if (refreshControl) refreshControl.classList.add("is-paused");
      } else {
        pauseBtn.classList.remove("is-paused");
        pauseBtn.title = "Pause auto-refresh";
        if (pauseIcon) pauseIcon.textContent = "\u23f8";
        if (countdownNode) countdownNode.classList.remove("paused");
        if (refreshControl) refreshControl.classList.remove("is-paused");
      }
    });
  }

  if (historyToggle && historyPanel) {
    historyToggle.addEventListener("click", () => {
      const isOpen = historyPanel.classList.toggle("visible");
      historyToggle.setAttribute("aria-expanded", String(isOpen));
    });
  }

  if (closeHistoryBtn && historyPanel) {
    closeHistoryBtn.addEventListener("click", () => {
      historyPanel.classList.remove("visible");
      if (historyToggle) historyToggle.setAttribute("aria-expanded", "false");
    });
  }

  if (fileInput) {
    fileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) {
        currentFile = e.target.files[0];
        loadExcelFile(currentFile);
      }
    });
  }

  if (reloadBtn) {
    reloadBtn.addEventListener("click", () => {
      if (currentFile) {
        loadExcelFile(currentFile);
      } else {
        const node = document.getElementById("history-result");
        if (node) node.textContent = "No file selected.";
      }
    });
  }

  // (refresh rate listener already bound above via refreshRateSelect)

  updateDataSourceControls();
  startDashboardAutoRefresh();

  if (showHistoryBtn) {
    showHistoryBtn.addEventListener("click", () => {
      const d = historyDate && historyDate.value ? historyDate.value : null;
      const t = historyTime && historyTime.value ? historyTime.value : null;
      const node = document.getElementById("history-result");
      if (!d || !t) {
        if (node) node.textContent = "Select both date and time.";
        return;
      }
      const target = new Date(`${d}T${t}`);
      if (isNaN(target)) {
        if (node) node.textContent = "Invalid date/time.";
        return;
      }

      const found = findNearestReading(target);
      const bestDiff = found ? Math.abs(found.datetime - target) : Infinity;

      if (!found) {
        if (node) node.textContent = "No data available.";
        return;
      }
      if (bestDiff <= 30 * 60 * 1000) {
        if (node)
          node.textContent = `${found.datetime.toLocaleString()} → ${formatCellValue(found.visibility)} (nearest)`;
        setCurrentVisibility(found.visibility);
        updateTableFromData();
      } else {
        if (node) node.textContent = "No close match found.";
      }
    });
  }

  // Set up connection settings button listener
  const applySettingsBtn = document.getElementById("apply-settings-btn");
  if (applySettingsBtn) {
    applySettingsBtn.addEventListener("click", saveConnectionSettings);
  }

  // Start polling status immediately, and periodically
  pollConnectionStatus();
  setInterval(pollConnectionStatus, 2000);

  initCharting();
  startManualLogTimestampUpdater();
  
  const addLogBtn = document.getElementById("add-manual-log-btn");
  if (addLogBtn) {
    addLogBtn.addEventListener("click", addManualLog);
  }

  loadRawLogs();
  setInterval(loadRawLogs, 5000);

  pollCombinedAppsData();
  setInterval(pollCombinedAppsData, 1000);

  const launchAwsBtn = document.getElementById("launch-aws-btn");
  if (launchAwsBtn) {
    launchAwsBtn.addEventListener("click", async () => {
      try {
        launchAwsBtn.disabled = true;
        launchAwsBtn.textContent = "LAUNCHING...";
        const res = await fetch(`${API_BASE}/api/launch-aws`);
        const data = await res.json();
        if (data.status === "success") {
          console.log("Launched AWS Desktop GUI successfully.");
        } else {
          alert("Error: " + data.message);
        }
      } catch (err) {
        console.error("Failed to launch AWS:", err);
      } finally {
        launchAwsBtn.disabled = false;
        launchAwsBtn.textContent = "Launch Desktop GUI";
      }
    });
  }

  function refreshUassIframe() {
    const iframe = document.getElementById("uass-iframe");
    if (iframe) {
      iframe.src = "http://localhost:5002";
    }
  }
  setTimeout(refreshUassIframe, 2000);

  initializeSystemClock();
});

function initializeSystemClock() {
  const clockNode = document.getElementById("telemetry-clock");
  if (!clockNode) return;
  function updateClock() {
    const now = new Date();
    let hours = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const seconds = String(now.getSeconds()).padStart(2, "0");
    const ampm = hours >= 12 ? "pm" : "am";
    hours = hours % 12;
    hours = hours ? hours : 12; // 0 should be 12
    const hoursStr = String(hours).padStart(2, "0");
    clockNode.textContent = `${hoursStr}:${minutes}:${seconds} ${ampm}`;
  }
  setInterval(updateClock, 1000);
  updateClock();
}

/* ==========================================================================
   Math Calculations & Table Visual Builders
   ========================================================================== */
function formatCellValue(v) {
  if (v == null || isNaN(v)) return "—";
  if (v > SENSOR_MAX_KM) return `>${SENSOR_MAX_KM} km`;
  return `${v.toFixed(1)} km`;
}

function minMaxFromArray(arr) {
  if (!arr || !arr.length) return null;
  let min = Infinity, max = -Infinity;
  for (const v of arr) {
    if (v == null || isNaN(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min === Infinity) return null;
  return { min, max };
}

function updateTableFromData() {
  const now = getReferenceNow();

  // Returns all visibility values within the last `msBack` milliseconds from now
  function valuesInLastMs(msBack) {
    const cutoff = new Date(now.getTime() - msBack);
    return currentData
      .filter((e) => e.datetime instanceof Date && !isNaN(e.datetime))
      .filter((e) => e.datetime >= cutoff && e.datetime <= now)
      .map((e) => e.visibility);
  }

  const last10   = valuesInLastMs(10  * 60 * 1000);
  const last60   = valuesInLastMs(60  * 60 * 1000);
  const last12h  = valuesInLastMs(12  * 60 * 60 * 1000);
  const last24h  = valuesInLastMs(24  * 60 * 60 * 1000);

  const startOfDay = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0, 0, 0,
  );
  const todayVals = currentData
    .filter((e) => e.datetime instanceof Date && !isNaN(e.datetime))
    .filter((e) => e.datetime >= startOfDay && e.datetime <= now)
    .map((e) => e.visibility);

  const s10 = minMaxFromArray(last10);
  const s60 = minMaxFromArray(last60);
  const s12 = minMaxFromArray(last12h);
  const s24 = minMaxFromArray(last24h);
  const stoday = minMaxFromArray(todayVals);

  const setText = (id, val) => {
    const n = document.getElementById(id);
    if (!n) return;
    n.textContent = val;
  };

  setText("min-10", s10 ? formatCellValue(s10.min) : "—");
  setText("max-10", s10 ? formatCellValue(s10.max) : "—");

  setText("min-60", s60 ? formatCellValue(s60.min) : "—");
  setText("max-60", s60 ? formatCellValue(s60.max) : "—");

  setText("min-12h", s12 ? formatCellValue(s12.min) : "—");
  setText("max-12h", s12 ? formatCellValue(s12.max) : "—");

  setText("min-24h", s24 ? formatCellValue(s24.min) : "—");
  setText("max-24h", s24 ? formatCellValue(s24.max) : "—");

  setText("min-today", stoday ? formatCellValue(stoday.min) : "—");
  setText("max-today", stoday ? formatCellValue(stoday.max) : "—");

  const latest = findNearestReading(now);
  if (latest) {
    setCurrentVisibility(latest.visibility);
  }
  renderAnalyticsChart();
}

/* ==========================================================================
   LAN Data Connection & Socket Status Polling
   ========================================================================== */
async function pollConnectionStatus() {
  try {
    const response = await fetch(`${API_BASE}/api/status`, { cache: "no-store" });
    if (!response.ok) throw new Error("Status query failed.");
    const status = await response.json();

    const statusNode = document.getElementById("connection-status-text");
    if (statusNode) {
      statusNode.textContent = status.connection_status || "Unknown";
    }

    const lastRecNode = document.getElementById("last-received-text");
    if (lastRecNode) {
      lastRecNode.textContent = status.last_received || "None";
    }

    // Auto-select and populate inputs once when loaded
    const selectNode = document.getElementById("source-mode-select");
    const portNode = document.getElementById("network-port-input");

    if (selectNode && !selectNode.dataset.initialized) {
      selectNode.value = status.source_mode || "file";
      selectNode.dataset.initialized = "true";
    }
    if (portNode && !portNode.dataset.initialized) {
      portNode.value = status.network_port || 65432;
      portNode.dataset.initialized = "true";
    }
    // Update dashboard online/offline status dot based on whether data has been received in the current session
    if (status.last_received) {
      setServerStatus(true);
    } else {
      setServerStatus(false);
    }
  } catch (err) {
    console.error("Connection status poll error:", err);
    setServerStatus(false);
  }
}

async function saveConnectionSettings() {
  const selectNode = document.getElementById("source-mode-select");
  const portNode = document.getElementById("network-port-input");
  const btnNode = document.getElementById("apply-settings-btn");

  if (!selectNode || !portNode) return;

  const payload = {
    source_mode: selectNode.value,
    network_port: parseInt(portNode.value) || 65432,
    network_host: "0.0.0.0"
  };

  if (btnNode) {
    btnNode.disabled = true;
    btnNode.textContent = "SAVING...";
  }

  try {
    const response = await fetch(`${API_BASE}/api/settings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) throw new Error("Failed to save network configuration.");
    const res = await response.json();
    console.log("Network configuration applied:", res);

    await pollConnectionStatus();
  } catch (err) {
    console.error("Error saving connection settings:", err);
    alert("Failed to save connection settings: " + err.message);
  } finally {
    if (btnNode) {
      btnNode.disabled = false;
      btnNode.textContent = "APPLY SETTINGS";
    }
  }
}

let activeChartRange = "today";

function initCharting() {
  const rangeButtons = document.querySelectorAll("#chart-range-container .range-btn");
  rangeButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      rangeButtons.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      activeChartRange = btn.getAttribute("data-range");
      renderAnalyticsChart();
    });
  });

  window.addEventListener("resize", renderAnalyticsChart);
}

function renderAnalyticsChart() {
  const canvas = document.getElementById("analytics-chart-canvas");
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * window.devicePixelRatio;
  canvas.height = rect.height * window.devicePixelRatio;
  ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

  const width = rect.width;
  const height = rect.height;

  ctx.clearRect(0, 0, width, height);

  const now = getReferenceNow();
  let cutoff = new Date(0);
  if (activeChartRange === "today") {
    cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  } else if (activeChartRange === "7d") {
    cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (activeChartRange === "30d") {
    cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  } else if (activeChartRange === "1y") {
    cutoff = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
  }

  const chartData = currentData
    .filter(e => e.datetime instanceof Date && !isNaN(e.datetime))
    .filter(e => activeChartRange === "all" || e.datetime >= cutoff)
    .sort((a, b) => a.datetime - b.datetime);

  if (chartData.length === 0) {
    ctx.fillStyle = "rgba(148, 163, 184, 0.6)";
    ctx.font = "14px 'Courier New', monospace";
    ctx.textAlign = "center";
    ctx.fillText("No data available for this range", width / 2, height / 2);
    return;
  }

  const paddingLeft = 45;
  const paddingRight = 20;
  const paddingTop = 20;
  const paddingBottom = 40;

  const graphWidth = width - paddingLeft - paddingRight;
  const graphHeight = height - paddingTop - paddingBottom;

  const minTime = chartData[0].datetime.getTime();
  const maxTime = chartData[chartData.length - 1].datetime.getTime();
  const timeRange = maxTime - minTime || 1;

  let maxVal = 10;
  let minVal = 0;
  for (const d of chartData) {
    if (d.visibility > maxVal) maxVal = Math.ceil(d.visibility);
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
  ctx.lineWidth = 1;
  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const yVal = minVal + (maxVal - minVal) * (i / yTicks);
    const y = paddingTop + graphHeight - (i / yTicks) * graphHeight;
    
    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(width - paddingRight, y);
    ctx.stroke();

    ctx.fillStyle = "rgba(148, 163, 184, 0.8)";
    ctx.font = "10px sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(yVal.toFixed(1), paddingLeft - 8, y);
  }

  const xTicks = Math.min(chartData.length, 5);
  for (let i = 0; i < xTicks; i++) {
    const idx = Math.floor(i * (chartData.length - 1) / (xTicks - 1 || 1));
    const entry = chartData[idx];
    const x = paddingLeft + ((entry.datetime.getTime() - minTime) / timeRange) * graphWidth;

    const m = String(entry.datetime.getMonth() + 1).padStart(2, '0');
    const d = String(entry.datetime.getDate()).padStart(2, '0');
    const h = String(entry.datetime.getHours()).padStart(2, '0');
    const min = String(entry.datetime.getMinutes()).padStart(2, '0');
    const label = `${m}-${d} ${h}:${min}`;

    ctx.fillStyle = "rgba(148, 163, 184, 0.8)";
    ctx.font = "10px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(label, x, paddingTop + graphHeight + 8);
  }

  ctx.beginPath();
  const points = [];
  for (const entry of chartData) {
    const x = paddingLeft + ((entry.datetime.getTime() - minTime) / timeRange) * graphWidth;
    const y = paddingTop + graphHeight - ((entry.visibility - minVal) / (maxVal - minVal)) * graphHeight;
    points.push({ x, y, val: entry.visibility });
    if (points.length === 1) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }

  ctx.strokeStyle = "#00f0ff";
  ctx.lineWidth = 2.5;
  ctx.shadowBlur = 8;
  ctx.shadowColor = "rgba(0, 240, 255, 0.75)";
  ctx.stroke();
  ctx.shadowBlur = 0;

  for (const pt of points) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

async function loadRawLogs() {
  try {
    const response = await fetch(`${API_BASE}/api/raw-logs`, { cache: "no-store" });
    if (!response.ok) throw new Error("Failed to load logs.");
    const data = await response.json();
    const terminal = document.getElementById("raw-logs-terminal");
    if (terminal && Array.isArray(data.logs)) {
      terminal.value = data.logs.join("\n");
      terminal.scrollTop = terminal.scrollHeight;
    }
  } catch (err) {
    console.error("Error loading raw logs:", err);
  }
}

async function addManualLog() {
  const tsInput = document.getElementById("manual-log-timestamp");
  const valInput = document.getElementById("manual-log-value");
  const btn = document.getElementById("add-manual-log-btn");
  
  if (!tsInput || !valInput) return;
  const timestamp = tsInput.value.trim();
  const visibility = parseFloat(valInput.value);

  if (!timestamp || isNaN(visibility)) {
    alert("Please enter a valid timestamp and numeric visibility value.");
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "Adding...";
  }

  try {
    const response = await fetch(`${API_BASE}/api/add-log`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ timestamp, visibility })
    });

    if (!response.ok) throw new Error("Failed to append manual entry.");
    
    valInput.value = "";
    alert("Log successfully added!");
    await loadServerData();
    await loadRawLogs();
  } catch (err) {
    console.error(err);
    alert("Error: " + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Add Log";
    }
  }
}

function startManualLogTimestampUpdater() {
  const tsInput = document.getElementById("manual-log-timestamp");
  if (!tsInput) return;
  
  function update() {
    if (document.activeElement !== tsInput) {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, '0');
      const d = String(now.getDate()).padStart(2, '0');
      const h = String(now.getHours()).padStart(2, '0');
      const min = String(now.getMinutes()).padStart(2, '0');
      const sec = String(now.getSeconds()).padStart(2, '0');
      tsInput.value = `${y}-${m}-${d} ${h}:${min}:${sec}`;
    }
  }
  
  update();
  setInterval(update, 1000);
}

async function pollCombinedAppsData() {
  // 1. Poll AWS
  try {
    const resAws = await fetch(`${API_BASE}/api/combined/aws`, { cache: "no-store" });
    if (resAws.ok) {
      const data = await resAws.json();
      const setVal = (id, val, suffix) => {
        const node = document.getElementById(id);
        if (node) node.textContent = val !== undefined && val !== null ? `${val} ${suffix}` : `-- ${suffix}`;
      };
      
      setVal("aws-val-direction", data.Direction, "deg");
      setVal("aws-val-speed", data.Speed, "m/s");
      setVal("aws-val-dry-temp", data.Dry_Bulb_Temp, "°C");
      setVal("aws-val-wet-temp", data.Wet_Bulb_Temp, "°C");
      setVal("aws-val-rh", data.Relative_Humidity, "%");
      setVal("aws-val-pressure", data.Pressure_hPa, "hPa");
      setVal("aws-val-solar", data.Solar_Radiation, "W/m²");
      setVal("aws-val-rainfall", data.Rainfall, "mm");
      
      const lastRecNode = document.getElementById("aws-last-received");
      if (lastRecNode) lastRecNode.textContent = data.timestamp || "None";
    }
  } catch (err) {
    console.error("AWS combined poll error:", err);
  }

  // 2. Poll UASS
  try {
    const resUass = await fetch(`${API_BASE}/api/combined/uass`, { cache: "no-store" });
    if (resUass.ok) {
      const data = await resUass.json();
      
      const gpsNode = document.getElementById("uass-val-gps");
      if (gpsNode) {
        if (data.Latitude !== undefined && data.Latitude !== null && data.Longitude !== undefined && data.Longitude !== null) {
          gpsNode.innerHTML = `LAT: ${data.Latitude.toFixed(4)} deg<br>LON: ${data.Longitude.toFixed(4)} deg`;
        } else {
          gpsNode.innerHTML = `LAT: -- deg<br>LON: -- deg`;
        }
      }
      
      const setVal = (id, val, suffix) => {
        const node = document.getElementById(id);
        if (node) node.textContent = val !== undefined && val !== null ? `${val} ${suffix}` : `-- ${suffix}`;
      };
      
      setVal("uass-val-geopot", data.geopot, "m");
      setVal("uass-val-pressure", data.Pressure_hPa, "hPa");
      setVal("uass-val-dry-temp", data.Dry_Bulb_Temp, "°C");
      setVal("uass-val-wet-temp", data.Wet_Bulb_Temp, "°C");
      setVal("uass-val-rh", data.Relative_Humidity, "%");
      
      const speedNode = document.getElementById("uass-val-speed");
      if (speedNode) {
        speedNode.textContent = `${data.Speed !== undefined && data.Speed !== null ? data.Speed : '--'} / ${data.Speed_1 !== undefined && data.Speed_1 !== null ? data.Speed_1 : '--'} m/s`;
      }
      
      const dirNode = document.getElementById("uass-val-direction");
      if (dirNode) {
        dirNode.textContent = `${data.Direction !== undefined && data.Direction !== null ? data.Direction : '--'} / ${data.Direction_1 !== undefined && data.Direction_1 !== null ? data.Direction_1 : '--'} deg`;
      }
      
      const lastRecNode = document.getElementById("uass-last-received");
      if (lastRecNode) lastRecNode.textContent = data.timestamp || "None";
    }
  } catch (err) {
    console.error("UASS combined poll error:", err);
  }
}
