import os
import sys
import time
import subprocess
import shutil

# Robust dual-writer to log console outputs and exceptions to app_log.txt
class LoggerWriter:
    def __init__(self, original_stream, log_file):
        self.original_stream = original_stream
        self.log_file = log_file

    def write(self, message):
        if self.original_stream is not None:
            try:
                self.original_stream.write(message)
            except Exception:
                pass
        if self.log_file is not None:
            try:
                self.log_file.write(message)
                self.log_file.flush()
            except Exception:
                pass

    def flush(self):
        if self.original_stream is not None:
            try:
                self.original_stream.flush()
            except Exception:
                pass
        if self.log_file is not None:
            try:
                self.log_file.flush()
            except Exception:
                pass

try:
    log_file = open("app_log.txt", "a", encoding="utf-8")
    sys.stdout = LoggerWriter(sys.stdout, log_file)
    sys.stderr = LoggerWriter(sys.stderr, log_file)
    print(f"\n--- Application Session Started: {time.strftime('%Y-%m-%d %H:%M:%S')} ---")
except Exception as e:
    print(f"Failed to initialize file logger: {e}")
import tempfile
import threading
import json
import re
import socket
import struct
from dateutil import parser as dateparser
from openpyxl import Workbook, load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from zipfile import BadZipFile
from bottle import Bottle, static_file, response, request

# Default Configuration
DEFAULT_CONFIG = {
    "source_path": "source.txt",
    "excel_path": "data_entryblock.xlsx",
    "sheet_name": "Sheet1",
    "port": 3000,
    "sensor_max_km": 10.0,
    "debounce_seconds": 0.5,
    "use_webview": True,
    "poll_interval_seconds": 1.0,
    "source_mode": "file",
    "network_host": "0.0.0.0",
    "network_port": 65432
}

# Resolve bundled asset paths for PyInstaller compatibility
def get_asset_path(relative_path):
    if hasattr(sys, '_MEIPASS'):
        return os.path.join(sys._MEIPASS, relative_path)
    return os.path.join(os.path.abspath("."), relative_path)

# Load configuration
config_path = os.path.abspath("config.json")
if os.path.exists(config_path):
    try:
        with open(config_path, "r", encoding="utf-8") as cf:
            config = {**DEFAULT_CONFIG, **json.load(cf)}
    except Exception as e:
        print(f"Error loading config.json, using defaults: {e}")
        config = DEFAULT_CONFIG.copy()
else:
    # Save default config if not present
    try:
        with open(config_path, "w", encoding="utf-8") as cf:
            json.dump(DEFAULT_CONFIG, cf, indent=2)
    except Exception as e:
        print(f"Could not write default config.json: {e}")
    config = DEFAULT_CONFIG.copy()

SOURCE_PATH = os.path.abspath(config["source_path"])
EXCEL_PATH = os.path.abspath(config["excel_path"])
SHEET_NAME = config["sheet_name"]
HEADER = ["timestamp", "visibility"]
SENSOR_MAX_KM = config["sensor_max_km"]
PORT = config["port"]
DEBOUNCE_SECONDS = config["debounce_seconds"]
USE_WEBVIEW = config["use_webview"]
POLL_INTERVAL = config["poll_interval_seconds"]

# ==============================================================================
# Global Thread and Connection Status Management
# ==============================================================================
active_thread = None
stop_event = threading.Event()
current_connection_status = "Inactive"
last_received_time = None

# ==============================================================================
# Telemetry Data Parsers and Helpers
# ==============================================================================
def parse_data_line(line):
    """Robust parsing of a single telemetry data line (e.g. from file or network)."""
    line = line.strip()
    if not line:
        return None
    
    if "," in line:
        parts = [p.strip() for p in line.split(",")]
    else:
        parts = line.rsplit(None, 1)
    if len(parts) < 2:
        return None
    ts_raw, val_raw = parts[0], parts[1]
    try:
        dt = dateparser.parse(ts_raw)
        ts = dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        ts = ts_raw
    
    # Robust parsing of visibility distance value
    val = None
    try:
        cleaned_val = val_raw.strip().lower()
        
        # Check for meter unit suffix
        if "m" in cleaned_val and "km" not in cleaned_val:
            cleaned_val = cleaned_val.replace("m", "").strip()
            parsed_float = float(cleaned_val)
            val = parsed_float / 1000.0  # Convert meters to kilometers
        else:
            cleaned_val = cleaned_val.replace("km", "").strip()
            parsed_float = float(cleaned_val)
            
            # Heuristic check: if number is > 50, it's likely raw meters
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

    # Return parsed values (do not filter here to avoid dropping valid sensor packets)
    return [ts, val]

def parse_received_data(data_bytes):
    """Parses received byte packets. Tries JSON format first, then splits by newline."""
    try:
        text = data_bytes.decode('utf-8', errors='ignore').strip()
    except Exception:
        return []
    
    if not text:
        return []
        
    rows = []
    # Try parsing as JSON first
    if (text.startswith('{') and text.endswith('}')) or (text.startswith('[') and text.endswith(']')):
        try:
            parsed = json.loads(text)
            if isinstance(parsed, dict):
                parsed = [parsed]
            for item in parsed:
                # Search for timestamp key
                ts_val = None
                for k in ['timestamp', 'time', 'date', 'ts']:
                    if k in item:
                        ts_val = item[k]
                        break
                # Search for visibility key
                vis_val = None
                for k in ['visibility', 'value', 'val', 'vis']:
                    if k in item:
                        vis_val = item[k]
                        break
                if ts_val is not None and vis_val is not None:
                    # For live network streams, override timestamp with current local time
                    import datetime
                    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                    try:
                        vis = float(vis_val)
                        rows.append([ts, vis])
                    except Exception:
                        pass
        except Exception:
            pass
            
    # If not valid JSON or JSON produced no rows, parse as text line-by-line
    if not rows:
        lines = text.split('\n')
        for line in lines:
            parsed_row = parse_data_line(line)
            if parsed_row:
                import datetime
                parsed_row[0] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                rows.append(parsed_row)
                
    return rows

DEFAULT_PARAMETERS = [
    {"name": "Sync", "dataType": "uint16", "enabled": False},
    {"name": "Time_Inst", "dataType": "uint32", "scale": 1.0, "offset": 0.0, "enabled": True},
    {"name": "Direction", "dataType": "uint16", "scale": 1.0, "offset": 0.0, "enabled": True},
    {"name": "Visibility", "dataType": "float", "scale": 1.0, "offset": 0.0, "enabled": True},
    {"name": "Dry_Bulb_Temp", "dataType": "float", "scale": 1.0, "offset": 0.0, "enabled": False},
    {"name": "Wet_Bulb_Temp", "dataType": "float", "scale": 1.0, "offset": 0.0, "enabled": False},
    {"name": "Relative_Humidity", "dataType": "float", "scale": 1.0, "offset": 0.0, "enabled": False},
    {"name": "Pressure_IMU", "dataType": "float", "scale": 1.0, "offset": 0.0, "enabled": False},
    {"name": "Pressure_hPa", "dataType": "float", "scale": 1.0, "offset": 0.0, "enabled": False},
    {"name": "Solar_Radiation", "dataType": "float", "scale": 1.0, "offset": 0.0, "enabled": False}
]

def get_expected_packet_size():
    params = config.get("parameters", DEFAULT_PARAMETERS)
    size = 2 # Sync word
    type_size = {"uint32": 4, "int32": 4, "uint16": 2, "int16": 2, "float": 4, "double": 8, "uint8": 1, "int8": 1}
    for p in params:
        if p.get("name", "").lower() == "sync":
            continue
        dt = p.get("dataType", "float")
        size += type_size.get(dt, 4)
    size += 1 # Checksum
    return size

def parse_binary_frame(data_bytes):
    # Check sync bytes
    if len(data_bytes) < 2 or data_bytes[0:2] != b'\xaa\x55':
        return None

    # Calculate checksum dynamically based on the packet length (last byte is checksum)
    body_len = len(data_bytes) - 1
    if body_len < 2:
        return None
        
    body_bytes = data_bytes[:body_len]
    expected_chk = sum(body_bytes) % 256
    actual_chk = data_bytes[body_len]
    if expected_chk != actual_chk:
        print(f"[!] Binary frame checksum mismatch: expected {expected_chk}, got {actual_chk}")
        return None

    # Unpack dynamically
    params = config.get("parameters", DEFAULT_PARAMETERS)
    offset = 2 # skip sync
    
    visibility_val = None
    
    # Type configuration maps
    type_size = {"uint32": 4, "int32": 4, "uint16": 2, "int16": 2, "float": 4, "double": 8, "uint8": 1, "int8": 1}
    type_format = {"uint32": "I", "int32": "i", "uint16": "H", "int16": "h", "float": "f", "double": "d", "uint8": "B", "int8": "b"}
    
    for p in params:
        p_name = p.get("name", "")
        if p_name.lower() == "sync":
            continue
            
        dt = p.get("dataType", "float")
        sz = type_size.get(dt, 4)
        if offset + sz > len(body_bytes):
            break
            
        fmt = type_format.get(dt, "f")
        try:
            raw_val = struct.unpack(f"<{fmt}", body_bytes[offset:offset+sz])[0]
        except Exception as e:
            print(f"[!] Struct unpack error for {p_name}: {e}")
            break
        offset += sz
        
        # Apply scale/offset
        scale = p.get("scale", 1.0)
        off = p.get("offset", 0.0)
        calibrated_value = round((raw_val * scale) + off, 3)
        
        if p_name.lower() == "visibility" or (visibility_val is None and p.get("enabled", True) and p_name.lower() not in ["time_inst", "direction"]):
            visibility_val = calibrated_value

    if visibility_val is not None:
        import datetime
        ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        return [ts, visibility_val]
        
    return None

def process_incoming_buffer(buffer_bytes):
    rows = []
    pkt_size = get_expected_packet_size()
    
    while len(buffer_bytes) > 0:
        if buffer_bytes.startswith(b'\xaa\x55'):
            if len(buffer_bytes) < pkt_size:
                break
            # Try parsing the packet
            parsed_row = parse_binary_frame(buffer_bytes[:pkt_size])
            if parsed_row:
                rows.append(parsed_row)
                buffer_bytes = buffer_bytes[pkt_size:]
                continue
            else:
                # If parsing failed but starts with sync, discard 1 byte to find next sync or text
                buffer_bytes = buffer_bytes[1:]
        else:
            # Parse as text line-by-line
            nl_idx = buffer_bytes.find(b'\n')
            if nl_idx == -1:
                # No newline, if buffer is too long, clear it to prevent leak
                if len(buffer_bytes) > 1024:
                    buffer_bytes = b''
                break
            line_bytes = buffer_bytes[:nl_idx]
            buffer_bytes = buffer_bytes[nl_idx+1:]
            
            try:
                line_text = line_bytes.decode('utf-8', errors='ignore').strip()
                if line_text:
                    parsed_rows = parse_received_data(line_bytes)
                    if parsed_rows:
                        rows.extend(parsed_rows)
            except Exception:
                pass
                
    return rows, buffer_bytes

def read_source_file(path):
    """Read and parse rows from the source text file."""
    rows = []
    skipped = 0
    if not os.path.exists(path):
        return rows
    
    try:
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                parsed = parse_data_line(line)
                if parsed:
                    rows.append(parsed)
                else:
                    skipped += 1
    except Exception as e:
        print(f"Error reading source file: {e}")

    if skipped:
        print(f"  [filter] Discarded or failed to parse {skipped} row(s) with visibility > {SENSOR_MAX_KM} km or format mismatch")
    return rows

def load_workbook_safely(path, retries=5, delay=0.2):
    last_err = None
    for attempt in range(retries):
        try:
            return load_workbook(path)
        except (BadZipFile, InvalidFileException, PermissionError) as e:
            last_err = e
            time.sleep(delay)
    if last_err is not None:
        raise last_err
    raise ValueError("Number of retries must be greater than 0")

def write_excel(rows, excel_path, sheet_name=SHEET_NAME):
    """Write new rows to the Excel file, avoiding duplicates based on timestamp."""
    target_dir = os.path.dirname(os.path.abspath(excel_path)) or "."
    os.makedirs(target_dir, exist_ok=True)
    lock_path = f"{excel_path}.lock"

    # Signal to server that a write is in progress
    with open(lock_path, "w") as lf:
        lf.write(str(os.getpid()))

    try:
        # Load or create workbook
        if os.path.exists(excel_path):
            wb = load_workbook_safely(excel_path)
        else:
            wb = Workbook()

        # Ensure target sheet exists
        if sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
        else:
            ws = wb.create_sheet(sheet_name)
            ws.append(HEADER)

        # Build set of existing timestamps to avoid duplicates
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

        # Atomic write
        fd, tmp_path = tempfile.mkstemp(suffix=".xlsx", dir=target_dir)
        os.close(fd)
        try:
            wb.save(tmp_path)
            os.replace(tmp_path, excel_path)
        except Exception:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
            raise

        return appended
    finally:
        if os.path.exists(lock_path):
            try:
                os.remove(lock_path)
            except Exception:
                pass

# ==============================================================================
# Telemetry Watcher & LAN Socket Listener Threads
# ==============================================================================
def file_watcher_loop(stop_event):
    global current_connection_status, last_received_time
    last_mtime = 0
    last_size = 0
    
    src_path = os.path.abspath(config.get("source_path", "source.txt"))
    current_connection_status = f"Watching local {os.path.basename(src_path)}"
    print(f"Watcher thread started: monitoring {src_path}...")
    
    # Run initial sync on start
    if os.path.exists(src_path):
        try:
            stat = os.stat(src_path)
            last_mtime = stat.st_mtime
            last_size = stat.st_size
            print("Initial sync: loading existing telemetry data...")
            rows = read_source_file(src_path)
            appended = write_excel(rows, EXCEL_PATH)
            print(f"Initial sync complete: appended {appended} rows.")
            if appended:
                last_received_time = time.strftime('%Y-%m-%d %H:%M:%S')
        except Exception as e:
            print(f"Initial sync failed: {e}")

    while not stop_event.is_set():
        # Sleep in small ticks to handle stop_event quickly
        for _ in range(int(POLL_INTERVAL * 10)):
            if stop_event.is_set():
                break
            time.sleep(0.1)
            
        if stop_event.is_set():
            break
            
        src_path = os.path.abspath(config.get("source_path", "source.txt"))
        if not os.path.exists(src_path):
            current_connection_status = f"Source file not found: {os.path.basename(src_path)}"
            continue
        else:
            current_connection_status = f"Watching local {os.path.basename(src_path)}"
        
        try:
            stat = os.stat(src_path)
            mtime = stat.st_mtime
            size = stat.st_size
            
            if mtime != last_mtime or size != last_size:
                last_mtime = mtime
                last_size = size
                print(f"Telemetry modification detected in {src_path}. Debouncing...")
                
                for _ in range(int(DEBOUNCE_SECONDS * 10)):
                    if stop_event.is_set():
                        break
                    time.sleep(0.1)
                
                if stop_event.is_set():
                    break
                    
                rows = read_source_file(src_path)
                appended = write_excel(rows, EXCEL_PATH)
                print(f"Telemetry update completed: appended {appended} rows to database.")
                if appended:
                    last_received_time = time.strftime('%Y-%m-%d %H:%M:%S')
        except Exception as e:
            # Silence transient locks or temporary LAN disconnection errors
            pass

def tcp_listener_loop(stop_event):
    global current_connection_status, last_received_time
    host = config.get("network_host", "0.0.0.0")
    port = config.get("network_port", 65432)
    
    print(f"TCP socket server starting on {host}:{port}...")
    server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        server_socket.bind((host, port))
        server_socket.listen(5)
        server_socket.settimeout(1.0) # Check stop_event periodically
    except Exception as e:
        print(f"TCP socket bind failed: {e}")
        current_connection_status = f"Bind error: {e}"
        return
        
    current_connection_status = f"Listening on TCP port {port}"
    
    while not stop_event.is_set():
        try:
            client_socket, client_address = server_socket.accept()
            print(f"TCP connection accepted from {client_address}")
            current_connection_status = f"Connected to {client_address[0]}"
            client_socket.settimeout(1.0)
            
            buffer = b""
            while not stop_event.is_set():
                try:
                    data = client_socket.recv(4096)
                    if not data:
                        print("Client disconnected")
                        if buffer:
                            rows, remaining = process_incoming_buffer(buffer)
                            if not rows:
                                rows = parse_received_data(buffer)
                            if rows:
                                appended = write_excel(rows, EXCEL_PATH)
                                if appended:
                                    print(f"TCP: Appended {appended} rows from trailing socket buffer.")
                                    last_received_time = time.strftime('%Y-%m-%d %H:%M:%S')
                        current_connection_status = f"Listening on TCP port {port}"
                        break
                    
                    buffer += data
                    rows, buffer = process_incoming_buffer(buffer)
                    if rows:
                        appended = write_excel(rows, EXCEL_PATH)
                        if appended:
                            print(f"TCP: Appended {appended} rows from socket.")
                            last_received_time = time.strftime('%Y-%m-%d %H:%M:%S')
                except socket.timeout:
                    continue
                except Exception as e:
                    print(f"Error reading from TCP client: {e}")
                    current_connection_status = f"Listening on TCP port {port}"
                    break
            client_socket.close()
        except socket.timeout:
            continue
        except Exception as e:
            if not stop_event.is_set():
                print(f"TCP server accept error: {e}")
            break
            
    server_socket.close()
    print("TCP Listener thread stopped.")

def udp_listener_loop(stop_event):
    global current_connection_status, last_received_time
    host = config.get("network_host", "0.0.0.0")
    port = config.get("network_port", 65432)
    
    print(f"UDP socket listener starting on {host}:{port}...")
    server_socket = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        server_socket.bind((host, port))
        server_socket.settimeout(1.0) # Check stop_event periodically
    except Exception as e:
        print(f"UDP socket bind failed: {e}")
        current_connection_status = f"Bind error: {e}"
        return
        
    current_connection_status = f"Listening on UDP port {port}"
    
    while not stop_event.is_set():
        try:
            data, address = server_socket.recvfrom(4096)
            # Try parsing as binary frame first
            parsed_row = parse_binary_frame(data)
            rows = [parsed_row] if parsed_row else []
            
            # Fallback to ASCII/JSON parsing
            if not rows:
                rows = parse_received_data(data)
                
            if rows:
                appended = write_excel(rows, EXCEL_PATH)
                if appended:
                    print(f"UDP: Appended {appended} rows from {address}")
                    last_received_time = time.strftime('%Y-%m-%d %H:%M:%S')
        except socket.timeout:
            continue
        except Exception as e:
            if not stop_event.is_set():
                print(f"UDP server read error: {e}")
            break
            
    server_socket.close()
    print("UDP Listener thread stopped.")

def start_active_source_thread():
    global active_thread, stop_event
    
    # 1. Signal stop to the active thread
    if active_thread and active_thread.is_alive():
        print("Stopping current telemetry source thread...")
        stop_event.set()
        active_thread.join(timeout=2.0)
        
    # 2. Create fresh stop event and start target thread
    stop_event = threading.Event()
    mode = config.get("source_mode", "file")
    
    if mode == "file":
        active_thread = threading.Thread(target=file_watcher_loop, args=(stop_event,), daemon=True)
    elif mode == "tcp":
        active_thread = threading.Thread(target=tcp_listener_loop, args=(stop_event,), daemon=True)
    elif mode == "udp":
        active_thread = threading.Thread(target=udp_listener_loop, args=(stop_event,), daemon=True)
    else:
        print(f"Unknown source mode: {mode}")
        return
        
    active_thread.start()
    print(f"Telemetry source thread started in mode: {mode}")

# ==============================================================================
# API & Web Server Logic (Bottle)
# ==============================================================================
server_app = Bottle()
static_root = get_asset_path('src')

@server_app.hook('after_request')
def enable_cors():
    response.headers['Access-Control-Allow-Origin'] = '*'
    response.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    response.headers['Access-Control-Allow-Headers'] = 'Origin, Accept, Content-Type, X-Requested-With'

@server_app.route('/config.js')
def serve_config():
    response.content_type = 'application/javascript'
    return f'window.API_BASE = "http://localhost:{PORT}";'

@server_app.route('/api/data')
def api_data():
    lock_path = f"{EXCEL_PATH}.lock"
    
    # Retry if database is locked by write process
    raw_rows = []
    wb = None
    for attempt in range(5):
        if os.path.exists(lock_path):
            time.sleep(0.15 * (attempt + 1))
            continue
        try:
            if not os.path.exists(EXCEL_PATH):
                break
            wb = load_workbook(EXCEL_PATH, data_only=True, read_only=True)
            if SHEET_NAME not in wb.sheetnames:
                break
            ws = wb[SHEET_NAME]
            raw_rows = list(ws.iter_rows(values_only=True))
            break
        except Exception:
            time.sleep(0.15 * (attempt + 1))
        finally:
            if wb:
                wb.close()

    if not raw_rows or len(raw_rows) < 2:
        return {"rows": []}

    # Extract header mappings
    header = [str(cell).lower().strip() if cell is not None else "" for cell in raw_rows[0]]
    ts_idx = -1
    vis_idx = -1
    for idx, col in enumerate(header):
        if col == "timestamp":
            ts_idx = idx
        elif col == "visibility":
            vis_idx = idx

    if ts_idx == -1 or vis_idx == -1:
        return {"rows": []}

    processed_rows = []
    iso_like = re.compile(r"^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$")

    for r in raw_rows[1:]:
        if len(r) <= max(ts_idx, vis_idx):
            continue
        ts_val = r[ts_idx]
        vis_val = r[vis_idx]

        if ts_val is None or vis_val is None:
            continue

        try:
            vis_float = float(vis_val)
        except Exception:
            continue

        # Do not filter values here; display formatting will be handled by the frontend

        # Format timestamp
        if hasattr(ts_val, "strftime"):
            ts_str = ts_val.strftime("%Y-%m-%dT%H:%M:%S")
        else:
            ts_str = str(ts_val).strip()
            m = iso_like.match(ts_str)
            if m:
                ts_str = f"{m.group(1)}T{m.group(2)}"

        processed_rows.append({
            "timestamp": ts_str,
            "visibility": vis_float
        })

    return {"rows": processed_rows}

@server_app.route('/api/status')
def api_status():
    global current_connection_status, last_received_time
    return {
        "source_mode": config.get("source_mode", "file"),
        "connection_status": current_connection_status,
        "last_received": last_received_time,
        "network_port": config.get("network_port", 65432),
        "network_host": config.get("network_host", "0.0.0.0")
    }

@server_app.route('/api/settings', method=['GET', 'POST', 'OPTIONS'])
def api_settings():
    from bottle import request
    if request.method == 'OPTIONS':
        return {}
        
    if request.method == 'POST':
        try:
            data = request.json
            if not data:
                import json as pyjson
                data = pyjson.loads(request.body.read().decode('utf-8'))
            
            # Update local config dict
            config["source_mode"] = data.get("source_mode", "file")
            config["network_port"] = int(data.get("network_port", 65432))
            config["network_host"] = data.get("network_host", "0.0.0.0")
            
            # Save to config.json file
            try:
                import json as pyjson
                with open(config_path, "w", encoding="utf-8") as cf:
                    pyjson.dump(config, cf, indent=2)
            except Exception as e:
                print(f"Could not save updated config.json: {e}")
                
            # Restart active thread with new configuration
            start_active_source_thread()
            
            return {"status": "success", "message": "Settings saved and applied."}
        except Exception as e:
            response.status = 400
            return {"status": "error", "message": str(e)}
    else:
        return {
            "source_mode": config.get("source_mode", "file"),
            "network_port": config.get("network_port", 65432),
            "network_host": config.get("network_host", "0.0.0.0"),
            "source_path": config.get("source_path", "source.txt")
        }

@server_app.route('/api/add-log', method=['POST', 'OPTIONS'])
def api_add_log():
    if request.method == 'OPTIONS':
        return {}
    try:
        payload = request.json or {}
        timestamp = payload.get("timestamp")
        visibility = payload.get("visibility")
        if not timestamp or visibility is None:
            response.status = 400
            return {"status": "error", "message": "Missing timestamp or visibility value"}
            
        vis_float = float(visibility)
        # Append to Excel file
        appended = write_excel([[timestamp, vis_float]], EXCEL_PATH)
        
        # Append to text log file (source.txt)
        try:
            with open(SOURCE_PATH, "a", encoding="utf-8") as f:
                f.write(f"{timestamp}, {vis_float}\n")
        except Exception as e:
            print(f"Could not append to text source file: {e}")
            
        return {"status": "success", "appended": appended}
    except Exception as e:
        response.status = 500
        return {"status": "error", "message": str(e)}

@server_app.route('/api/raw-logs')
def api_raw_logs():
    try:
        if not os.path.exists(SOURCE_PATH):
            return {"logs": []}
        with open(SOURCE_PATH, "r", encoding="utf-8") as f:
            lines = f.readlines()
        last_lines = [line.strip() for line in lines[-150:] if line.strip()]
        return {"logs": last_lines}
    except Exception as e:
        response.status = 500
        return {"status": "error", "message": str(e)}

@server_app.route('/health')
def health():
    return {
        "status": "ok",
        "excelPath": EXCEL_PATH,
        "exists": os.path.exists(EXCEL_PATH),
        "locked": os.path.exists(f"{EXCEL_PATH}.lock")
    }

@server_app.route('/')
def index():
    return static_file('index.html', root=static_root)

@server_app.route('/api/combined/aws')
def api_combined_aws():
    return latest_aws_data

@server_app.route('/api/combined/uass')
def api_combined_uass():
    return latest_uass_data

@server_app.route('/api/launch-aws')
def api_launch_aws():
    try:
        if getattr(sys, 'frozen', False):
            base_dir = sys._MEIPASS
            exe_dir = os.path.dirname(sys.executable)
        else:
            base_dir = os.path.abspath(".")
            exe_dir = base_dir
            
        if getattr(sys, 'frozen', False):
            aws_exe = os.path.join(exe_dir, "aws_stationf1 (1).exe")
            if not os.path.exists(aws_exe):
                aws_exe = os.path.join(exe_dir, "DRDO1", "DRDO1", "aws_stationf1 (1).exe")
        else:
            aws_exe = r"c:\Users\chhay\OneDrive\Documents\DRDO Project\DRDO1\DRDO1\aws_stationf1 (1).exe"
            
        if os.path.exists(aws_exe):
            subprocess.Popen([aws_exe])
            return {"status": "success", "message": "Launched AWS"}
        else:
            return {"status": "error", "message": f"AWS binary not found at {aws_exe}"}
    except Exception as e:
        return {"status": "error", "message": str(e)}

@server_app.route('/<filepath:path>')
def serve_static(filepath):
    return static_file(filepath, root=static_root)

latest_aws_data = {
    "timestamp": "None",
    "Direction": 0,
    "Speed": 0.0,
    "Dry_Bulb_Temp": 0.0,
    "Wet_Bulb_Temp": 0.0,
    "Relative_Humidity": 0.0,
    "Pressure_hPa": 0.0,
    "Solar_Radiation": 0.0,
    "Rainfall": 0.0
}

latest_uass_data = {
    "timestamp": "None",
    "Time_Inst": 0,
    "geopot": 0.0,
    "mri": 0.0,
    "Pressure_hPa": 0.0,
    "Dry_Bulb_Temp": 0.0,
    "Wet_Bulb_Temp": 0.0,
    "Speed": 0.0,
    "Relative_Humidity": 0.0,
    "Direction": 0,
    "Speed_1": 0.0,
    "Direction_1": 0,
    "Longitude": 0.0,
    "Latitude": 0.0
}

def run_combined_decoder_thread():
    print("[*] Combined Decoder thread starting on UDP port 9000...")
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        try:
            sock.bind(("0.0.0.0", 9000))
        except Exception as e:
            print(f"[-] Combined Decoder bind failed: {e}")
            return
            
        sock.settimeout(1.0)
        send_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        
        while not stop_event.is_set():
            try:
                data, addr = sock.recvfrom(4096)
                if len(data) < 11:
                    continue
                if data[0:4] != b'\xaa\xaa\x55\x55':
                    continue
                    
                # Verify checksum
                expected_chk = sum(data[:-1]) % 256
                actual_chk = data[-1]
                if expected_chk != actual_chk:
                    continue
                    
                aws_len, vs_len, uass_len = struct.unpack("<HHH", data[4:10])
                
                # Check lengths match
                if len(data) != 4 + 6 + aws_len + vs_len + uass_len + 1:
                    continue
                    
                idx = 10
                aws_payload = data[idx : idx + aws_len]
                idx += aws_len
                vs_payload = data[idx : idx + vs_len]
                idx += vs_len
                uass_payload = data[idx : idx + uass_len]
                
                # Forward to individual applications
                if len(aws_payload) > 0:
                    try:
                        send_sock.sendto(aws_payload, ("127.0.0.1", 5000))
                    except Exception:
                        pass
                if len(vs_payload) > 0:
                    try:
                        send_sock.sendto(vs_payload, ("127.0.0.1", 65432))
                    except Exception:
                        pass
                if len(uass_payload) > 0:
                    try:
                        send_sock.sendto(uass_payload, ("127.0.0.1", 8080))
                    except Exception:
                        pass
                        
                # Parse AWS
                if len(aws_payload) >= 41:
                    try:
                        unpacked = struct.unpack("<HIHffffffff", aws_payload[:40])
                        global latest_aws_data
                        latest_aws_data = {
                            "timestamp": time.strftime("%H:%M:%S"),
                            "Direction": int(unpacked[2]),
                            "Speed": round(unpacked[3], 1),
                            "Dry_Bulb_Temp": round(unpacked[4], 1),
                            "Wet_Bulb_Temp": round(unpacked[5], 1),
                            "Relative_Humidity": round(unpacked[6], 1),
                            "Pressure_hPa": round(unpacked[8], 1),
                            "Solar_Radiation": round(unpacked[9], 1),
                            "Rainfall": round(unpacked[10], 1)
                        }
                    except Exception as e:
                        print(f"Error parsing AWS combined frame: {e}")
                        
                # Parse UASS
                if len(uass_payload) >= 51:
                    try:
                        unpacked = struct.unpack("<HIfffffffHfHff", uass_payload[:50])
                        global latest_uass_data
                        latest_uass_data = {
                            "timestamp": time.strftime("%H:%M:%S"),
                            "Time_Inst": unpacked[1],
                            "geopot": round(unpacked[2], 1),
                            "mri": round(unpacked[3], 1),
                            "Pressure_hPa": round(unpacked[4], 1),
                            "Dry_Bulb_Temp": round(unpacked[5], 1),
                            "Wet_Bulb_Temp": round(unpacked[6], 1),
                            "Speed": round(unpacked[7], 1),
                            "Relative_Humidity": round(unpacked[8], 1),
                            "Direction": unpacked[9],
                            "Speed_1": round(unpacked[10], 1),
                            "Direction_1": unpacked[11],
                            "Longitude": round(unpacked[12], 4),
                            "Latitude": round(unpacked[13], 4)
                        }
                    except Exception as e:
                        print(f"Error parsing UASS combined frame: {e}")
            except socket.timeout:
                continue
            except Exception as e:
                print(f"Combined Decoder loop error: {e}")

def start_uass_backend():
    global uass_process
    
    if getattr(sys, 'frozen', False):
        exe_dir = os.path.dirname(sys.executable)
        base_dir = exe_dir
    else:
        base_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        exe_dir = os.path.abspath(".")

    backend_exe = os.path.join(base_dir, "backend", "telemetry-backend.exe")
    static_dir = os.path.join(base_dir, "frontend", "out")
    
    config_dest = os.path.join(exe_dir, "uass_config.json")
    if not os.path.exists(config_dest):
        config_src = os.path.join(base_dir, "backend", "uass_config.json")
        if os.path.exists(config_src):
            try:
                shutil.copy2(config_src, config_dest)
            except Exception:
                pass
                
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex(('127.0.0.1', 5002)) == 0:
            print("[*] Port 5002 already in use, UASS backend may already be running.")
            return

    startupinfo = None
    if os.name == 'nt':
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = 0

    cmd = [
        backend_exe,
        "-port", "5002",
        "-config", config_dest,
        "-static-dir", static_dir
    ]
    
    try:
        print(f"[*] Starting UASS backend on port 5002 with: {cmd}")
        uass_process = subprocess.Popen(cmd, startupinfo=startupinfo, cwd=exe_dir)
        print("[+] UASS backend process started successfully.")
    except Exception as e:
        print(f"[-] Failed to start UASS backend: {e}")

def run_bottle_server():
    print(f"API Server running on http://localhost:{PORT}")
    server_app.run(host='localhost', port=PORT, quiet=True)

def start_desktop_gui():
    import webview
    
    # Start server in a background daemon thread
    server_thread = threading.Thread(target=run_bottle_server, daemon=True)
    server_thread.start()

    # Start watcher/listener in a background daemon thread
    start_active_source_thread()

    # Start UASS backend server
    start_uass_backend()

    # Start combined decoder in background
    decoder_thread = threading.Thread(target=run_combined_decoder_thread, daemon=True)
    decoder_thread.start()

    # Create and block on pywebview UI
    print("Launching Desktop Graphical Interface...")
    webview.create_window(
        "Visibility Sensor Dashboard",
        f"http://localhost:{PORT}",
        width=1280,
        height=850,
        resizable=True
    )
    webview.start()

if __name__ == "__main__":
    if USE_WEBVIEW:
        start_desktop_gui()
    else:
        # Start active telemetry source thread
        start_active_source_thread()
        
        # Start UASS backend server
        start_uass_backend()
        
        # Start combined decoder in background
        decoder_thread = threading.Thread(target=run_combined_decoder_thread, daemon=True)
        decoder_thread.start()
        
        # Run server on main thread (headless mode)
        run_bottle_server()

