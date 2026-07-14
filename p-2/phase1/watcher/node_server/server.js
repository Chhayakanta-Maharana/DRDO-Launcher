/**
 * Visibility Sensor Dashboard — API Server
 * Reads data_entryblock.xlsx (kept up to date by your Python watcher)
 * and serves it as JSON at /api/data for visual.js to fetch.
 */

const express = require("express");
const cors = require("cors");
const XLSX = require("xlsx");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const EXCEL_PATH = process.env.EXCEL_PATH || path.join(__dirname, "data_entryblock.xlsx");
const LOCK_PATH = `${EXCEL_PATH}.lock`;
const SHEET_NAME = process.env.SHEET_NAME || "Sheet1";
const SENSOR_MAX_KM = 10.0; // Readings above this are invalid — filtered before serving

app.use(cors());

function readExcelRowsOnce() {
  if (!fs.existsSync(EXCEL_PATH)) {
    throw new Error(`Excel file not found at ${EXCEL_PATH}`);
  }

  // If the writer has dropped a lock file, treat the xlsx as mid-write
  // and bail out immediately so the retry loop backs off instead of
  // handing XLSX a half-written file.
  if (fs.existsSync(LOCK_PATH)) {
    throw new Error("Excel file is currently being written (lock present)");
  }

  const wb = XLSX.readFile(EXCEL_PATH, { cellDates: true });
  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    return [];
  }
  const sheetName = wb.SheetNames.includes(SHEET_NAME) ? SHEET_NAME : wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    return [];
  }

  // sheet_to_json with header row auto-detected from row 1
  const rows = XLSX.utils.sheet_to_json(ws, { defval: null });

  // The Python watcher writes timestamps as "YYYY-MM-DD HH:MM:SS" strings.
  // That format isn't guaranteed by the JS Date spec across all browsers,
  // so normalize to strict ISO 8601 ("T" separator) here, once, server-side.
  const isoLike = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/;
  for (const row of rows) {
    const tsKey = Object.keys(row).find((k) => k.toLowerCase() === "timestamp");
    if (tsKey && typeof row[tsKey] === "string") {
      const m = row[tsKey].match(isoLike);
      if (m) row[tsKey] = `${m[1]}T${m[2]}`;
    }
  }

  return rows;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The Python watcher (openpyxl) rewrites the whole .xlsx file on every
// source.txt change. If we read at the exact moment it's mid-write, XLSX
// throws a "corrupt zip" style error, or we see the lock file above.
// Retry with increasing backoff before giving up, since the write
// finishes in well under a second.
async function readExcelRows(retries = 5, baseDelayMs = 150) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return readExcelRowsOnce();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        // linear backoff: 150ms, 300ms, 450ms, 600ms, 750ms
        await sleep(baseDelayMs * (attempt + 1));
      }
    }
  }
  throw lastErr;
}

app.get("/api/data", async (req, res) => {
  try {
    const rawRows = await readExcelRows();

    // Drop any rows where visibility exceeds the sensor ceiling.
    // This cleans up legacy data even if the Python watcher let it through.
    const visKey = (row) => Object.keys(row).find((k) => k.toLowerCase() === "visibility");
    const rows = rawRows.filter((row) => {
      const k = visKey(row);
      if (!k) return false;           // no visibility column — skip
      const v = parseFloat(row[k]);
      if (isNaN(v)) return false;     // non-numeric — skip
      return v <= SENSOR_MAX_KM;      // keep only valid readings
    });

    const dropped = rawRows.length - rows.length;
    if (dropped > 0) {
      console.log(`[filter] Removed ${dropped} row(s) with visibility > ${SENSOR_MAX_KM} km from API response`);
    }

    res.json({ rows });
  } catch (err) {
    console.error("Error reading Excel file:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    excelPath: EXCEL_PATH,
    exists: fs.existsSync(EXCEL_PATH),
    locked: fs.existsSync(LOCK_PATH),
  });
});

app.listen(PORT, () => {
  console.log(`Visibility Sensor API running on http://localhost:${PORT}`);
  console.log(`Serving data from: ${EXCEL_PATH}`);
});