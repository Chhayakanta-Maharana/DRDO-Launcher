import os
import sys
import time
import tempfile
import threading
from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler
from openpyxl import Workbook, load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from zipfile import BadZipFile
from dateutil import parser as dateparser

# Config — change as needed
SOURCE_PATH = "source.txt"  # Path to your source .txt file
EXCEL_PATH = "node_server/data_entryblock.xlsx"  # Output Excel file
SHEET_NAME = "Sheet1"  # Sheet name in Excel
HEADER = ["timestamp", "visibility"]  # Header for the Excel columns
SENSOR_MAX_KM = 10.0  # Any reading above this is invalid and will be discarded
DEBOUNCE_SECONDS = 0.5  # Wait this long after the last change before writing

def read_source(path):
    """Read and parse rows from the source text file.
    Rows with a visibility value above SENSOR_MAX_KM are silently
    discarded — they are out of range and should not enter the database."""
    rows = []
    skipped = 0
    if not os.path.exists(path):
        return rows
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            if "," in line:
                parts = [p.strip() for p in line.split(",")]
            else:
                parts = line.rsplit(None, 1)
            if len(parts) < 2:
                continue
            ts_raw, val_raw = parts[0], parts[1]
            try:
                dt = dateparser.parse(ts_raw)
                ts = dt.strftime("%Y-%m-%d %H:%M:%S")
            except Exception:
                ts = ts_raw
            # Robust parsing of visibility distance value
            val = None
            try:
                # Clean up string
                cleaned_val = val_raw.strip().lower()
                
                # Check for meter unit suffix
                if "m" in cleaned_val and "km" not in cleaned_val:
                    cleaned_val = cleaned_val.replace("m", "").strip()
                    parsed_float = float(cleaned_val)
                    val = parsed_float / 1000.0  # Convert meters to kilometers
                else:
                    # Strip km suffix if present
                    cleaned_val = cleaned_val.replace("km", "").strip()
                    parsed_float = float(cleaned_val)
                    
                    # Heuristic check: if number is > 50 (e.g. 5800 or 1500), it's likely raw meters without unit suffix
                    if parsed_float > 50.0:
                        val = parsed_float / 1000.0
                    else:
                        val = parsed_float
            except Exception:
                # Fallback: remove all non-numeric characters except dots
                try:
                    num_only = "".join(c for c in val_raw if c.isdigit() or c in ".-")
                    val = float(num_only)
                    if val > 50.0:
                        val = val / 1000.0
                except Exception:
                    val = val_raw  # Final fallback

            # --- FILTER: drop readings above the sensor ceiling ---
            if isinstance(val, (int, float)) and val > SENSOR_MAX_KM:
                skipped += 1
                continue
            rows.append([ts, val])
    if skipped:
        print(f"  [filter] Discarded {skipped} row(s) with visibility > {SENSOR_MAX_KM} km")
    return rows

def _load_workbook_safely(excel_path, retries=5, delay=0.2):
    """Load an existing workbook, retrying briefly if it's momentarily
    inaccessible (e.g. antivirus, cloud sync, or another process has a
    fleeting lock on it)."""
    last_err = None
    for attempt in range(retries):
        try:
            return load_workbook(excel_path)
        except (BadZipFile, InvalidFileException, PermissionError) as e:
            last_err = e
            time.sleep(delay)
    if last_err is not None:
        raise last_err
    raise ValueError("Number of retries must be greater than 0")

def write_excel(rows, excel_path, sheet_name=SHEET_NAME):
    """Write new rows to the Excel file, avoiding duplicates based on the
    timestamp. Writes atomically (temp file + replace) and uses a lock
    file so other processes (e.g. server.js) know not to read mid-write."""
    target_dir = os.path.dirname(os.path.abspath(excel_path)) or "."
    os.makedirs(target_dir, exist_ok=True)
    lock_path = f"{excel_path}.lock"

    # Signal to readers (server.js) that a write is in progress
    with open(lock_path, "w") as lf:
        lf.write(str(os.getpid()))

    try:
        # Load or create workbook
        if os.path.exists(excel_path):
            wb = _load_workbook_safely(excel_path)
        else:
            wb = Workbook()

        # Ensure target sheet exists
        if sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
        else:
            ws = wb.create_sheet(sheet_name)
            ws.append(HEADER)

        # Build a set of existing timestamps (normalized) to avoid duplicates
        existing_ts = set()
        for row in ws.iter_rows(min_row=2, max_col=1, values_only=True):
            v = row[0]
            if v is None:
                continue
            if hasattr(v, "strftime"):
                key = v.strftime("%Y-%m-%d %H:%M:%S")
            else:
                key = str(v).strip()
            existing_ts.add(key)

        appended = 0
        for r in rows:
            ts_val = r[0]
            key = None
            try:
                dt = dateparser.parse(str(ts_val))
                key = dt.strftime("%Y-%m-%d %H:%M:%S")
            except Exception:
                key = str(ts_val).strip()

            if key in existing_ts:
                continue
            ws.append([key, r[1]])
            existing_ts.add(key)
            appended += 1

        # Remove default sheet if it's still present and not needed
        if "Sheet" in wb.sheetnames and len(wb.sheetnames) > 1:
            try:
                wb.remove(wb["Sheet"])
            except Exception:
                pass

        # Atomic write: save to a temp file in the same directory, then
        # replace the real file in one filesystem operation. This means
        # a reader (server.js) never sees a half-written .xlsx.
        fd, tmp_path = tempfile.mkstemp(suffix=".xlsx", dir=target_dir)
        os.close(fd)
        try:
            wb.save(tmp_path)
            os.replace(tmp_path, excel_path)  # atomic on Windows and POSIX
        except Exception:
            # Clean up temp file if save/replace failed
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
            raise

        return appended
    finally:
        # Always release the lock, even if something above failed
        if os.path.exists(lock_path):
            try:
                os.remove(lock_path)
            except Exception:
                pass

class ChangeHandler(FileSystemEventHandler):
    """Handles file system events, debounced so multiple rapid-fire
    watchdog events for a single save only trigger one Excel write."""

    def __init__(self, src_path, excel_path):
        super().__init__()
        self.src_path = os.path.abspath(src_path)
        self.excel_path = excel_path
        self._timer = None
        self._lock = threading.Lock()

    def on_modified(self, event):
        if os.path.abspath(event.src_path) != self.src_path:
            return
        # Debounce: cancel any pending timer and start a fresh one.
        # Only the last event in a rapid burst actually triggers a write.
        if self._timer is not None:
            self._timer.cancel()
        self._timer = threading.Timer(DEBOUNCE_SECONDS, self._process)
        self._timer.start()

    def _process(self):
        with self._lock:
            print(f"Detected modification in {self.src_path}, updating {self.excel_path}...")
            rows = read_source(self.src_path)
            appended = write_excel(rows, self.excel_path)
            print(f"Appended {appended} new rows to {self.excel_path}")

def initial_sync(src, excel):
    """Initial synchronization of data from the source file to Excel."""
    rows = read_source(src)
    appended = write_excel(rows, excel)
    print(f"Initial sync: appended {appended} rows to {excel}")

if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else SOURCE_PATH
    excel = sys.argv[2] if len(sys.argv) > 2 else EXCEL_PATH
    initial_sync(src, excel)
    observer = Observer()
    handler = ChangeHandler(src, excel)
    watch_dir = os.path.dirname(os.path.abspath(src)) or "."
    observer.schedule(handler, path=watch_dir, recursive=False)
    observer.start()
    print(f"Watching {src} for changes. Press Ctrl-C to stop.")

    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        observer.stop()
    observer.join()