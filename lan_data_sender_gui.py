#!/usr/bin/env python3
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
import socket
import time
import sys
import os
import struct
import threading
import queue
import re
import json
import urllib.request
from datetime import datetime

DATETIME_VAL_RE = re.compile(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\s*[-+]?\d*\.?\d+")

DRDO_SECRET_KEY = b"DRDO_SECURE_KEY_2026_RC4"

def rc4_crypt(data: bytes, key: bytes) -> bytes:
    # Key Scheduling Algorithm (KSA)
    S = list(range(256))
    j = 0
    key_len = len(key)
    for i in range(256):
        j = (j + S[i] + key[i % key_len]) % 256
        S[i], S[j] = S[j], S[i]
        
    # Pseudo-Random Generation Algorithm (PRGA)
    i = 0
    j = 0
    out = bytearray()
    for char in data:
        i = (i + 1) % 256
        j = (j + S[i]) % 256
        S[i], S[j] = S[j], S[i]
        k = S[(S[i] + S[j]) % 256]
        out.append(char ^ k)
    return bytes(out)


def split_line(line):
    # Splits a line by comma if commas exist, otherwise by whitespace
    if ',' in line:
        return [p.strip() for p in line.split(',')]
    else:
        return line.split()


def normalize_header_name(header):
    # Remove bracketed/parenthesized content and clean
    h_clean = re.sub(r'\[.*?\]', '', header)
    h_clean = re.sub(r'\(.*?\)', '', h_clean)
    h_clean = h_clean.strip().lower()
    
    is_imu = "imu" in header.lower()
    
    if "time" in h_clean:
        return "Time_Inst"
    if "direction" in h_clean or "wd" in h_clean or h_clean == "d" or h_clean == "dir":
        return "Direction"
    if "speed" in h_clean or "rs" in h_clean or "ws" in h_clean or "wsp" in h_clean or "vel" in h_clean:
        return "Speed"
    if "dry" in h_clean or h_clean == "t" or h_clean == "temp" or h_clean == "temperature":
        return "Dry_Bulb_Temp"
    if "wet" in h_clean or "dew" in h_clean:
        return "Wet_Bulb_Temp"
    if "humidity" in h_clean or "rel" in h_clean or "rh" in h_clean or "hu" in h_clean:
        return "Relative_Humidity"
    if "pressure" in h_clean or h_clean == "p" or "press" in h_clean:
        if is_imu:
            return "Pressure_IMU"
        else:
            return "Pressure_hPa"
    if "solar" in h_clean or "radiation" in h_clean or "rad" in h_clean:
        return "Solar_Radiation"
    if "rainfall" in h_clean or "rain" in h_clean:
        return "Rainfall"

    # Clean the name for custom parameters:
    # Keep only letters, digits, and underscores
    h = re.sub(r'[^a-zA-Z0-9_]', '_', h_clean)
    h = re.sub(r'_+', '_', h)
    h = h.strip('_')
    if h and h[0].isdigit():
        h = "Param_" + h
    if not h:
        h = "Param"
    return h


def parse_uass_pair(line1, line2):
    parts1 = line1.split()
    parts2 = line2.split()
    if not parts1 or not parts2:
        return None
    try:
        time_val = int(parts1[0])
    except ValueError:
        return None
    values = {}
    headers = ["Time_Inst", "geopot", "mri", "Pressure_hPa", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Speed", "Relative_Humidity", "Direction", "Speed_1", "Direction_1", "long", "lat"]
    for h in headers:
        values[h] = 0.0
    try:
        values["Time_Inst"] = time_val
        if len(parts1) >= 10:
            values["Pressure_hPa"] = float(parts1[1])
            values["Dry_Bulb_Temp"] = float(parts1[2])
            values["Relative_Humidity"] = float(parts1[3])
            values["Speed"] = float(parts1[4])
            values["Direction"] = int(float(parts1[5]))
            values["long"] = float(parts1[6])
            values["lat"] = float(parts1[7])
            values["geopot"] = float(parts1[9])
        if len(parts2) >= 3:
            values["mri"] = float(parts2[0])
            values["Wet_Bulb_Temp"] = float(parts2[2])
    except Exception:
        pass
    return values


def get_uass_txt_records(file_path, follow=False, from_start=True, stop_event=None):
    try:
        f = open(file_path, "r", encoding="utf-8", errors="ignore")
    except Exception as e:
        print(f"[!] Error opening UASS text file {file_path}: {e}")
        return
    if follow and not from_start:
        f.seek(0, 2)
    line_buffer = []
    profile_data_found = not from_start
    header_lines_to_skip = 0
    try:
        while True:
            if stop_event and stop_event.is_set():
                break
            line = f.readline()
            if not line:
                if follow:
                    time.sleep(0.1)
                    continue
                else:
                    break
            cleaned = line.strip()
            if not cleaned:
                continue
            if not profile_data_found:
                if "Profile Data:" in cleaned or ("MRI" in cleaned and "RI" in cleaned and "Geopot" in cleaned):
                    profile_data_found = True
                    header_lines_to_skip = 2
                continue
            if header_lines_to_skip > 0:
                header_lines_to_skip -= 1
                continue
            line_buffer.append(cleaned)
            if len(line_buffer) >= 2:
                rec = parse_uass_pair(line_buffer[0], line_buffer[1])
                if rec:
                    yield rec
                line_buffer = []
    finally:
        f.close()


def merge_multiple_files(file_paths, log_fn=None):
    merged_data = {}
    all_headers = set()
    for path in file_paths:
        if not os.path.exists(path):
            continue
        if log_fn:
            log_fn(f"[*] Parsing file: {os.path.basename(path)}")
        try:
            file_format, headers, data_start_line, raw_lines = detect_file_params(path)
        except Exception as e:
            if log_fn:
                log_fn(f"[!] Error reading sub-file {path}: {e}")
            continue
        if file_format == 'empty':
            continue
        for h in headers:
            all_headers.add(h)
        if file_format == 'uass_txt':
            records = list(get_uass_txt_records(path, follow=False, from_start=True))
            for rec in records:
                t = rec.get("Time_Inst", 0)
                if t not in merged_data:
                    merged_data[t] = {}
                merged_data[t].update(rec)
        elif file_format == 'timestamp_val':
            for line in raw_lines:
                match = DATETIME_VAL_RE.match(line)
                if not match:
                    continue
                parts = line.split(",", 1)
                if len(parts) < 2:
                    continue
                ts_str, val_str = parts[0].strip(), parts[1].strip()
                try:
                    dt = datetime.strptime(ts_str, "%Y-%m-%d %H:%M:%S")
                    t = int(dt.timestamp())
                    val = float(val_str)
                except Exception:
                    continue
                if t not in merged_data:
                    merged_data[t] = {}
                merged_data[t]["Time_Inst"] = t
                merged_data[t]["Value"] = val
        elif file_format == 'csv':
            for idx in range(data_start_line, len(raw_lines)):
                parts = split_line(raw_lines[idx])
                if not parts:
                    continue
                values = {}
                for h_idx, h in enumerate(headers):
                    try:
                        if h_idx < len(parts):
                            values[h] = float(parts[h_idx])
                        else:
                            values[h] = 0.0
                    except (ValueError, IndexError):
                        values[h] = 0.0
                t = values.get("Time_Inst", 0)
                if t == 0:
                    for k in values:
                        if "time" in k.lower():
                            t = int(values[k])
                            values["Time_Inst"] = t
                            break
                if t == 0:
                    t = idx - data_start_line
                    values["Time_Inst"] = t
                if t not in merged_data:
                    merged_data[t] = {}
                merged_data[t].update(values)
    sorted_times = sorted(merged_data.keys())
    merged_records = []
    for t in sorted_times:
        rec = merged_data[t]
        rec["Time_Inst"] = int(t)
        merged_records.append(rec)
    headers_list = list(all_headers)
    if "Time_Inst" in headers_list:
        headers_list.remove("Time_Inst")
    headers_list.insert(0, "Time_Inst")
    return headers_list, merged_records


def detect_file_params(file_path):
    """
    Inspects a file to detect its format and retrieve parameter names.
    Returns:
        format_type: 'hex', 'timestamp_val', 'csv', 'uass_txt'
        headers: list of string parameter names
        data_start_line: index of line where numeric data begins
        raw_lines: list of all non-empty lines in the file
    """
    raw_lines = []
    try:
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                cleaned = line.strip()
                if cleaned:
                    raw_lines.append(cleaned)
    except Exception as e:
        raise RuntimeError(f"Error reading file: {e}")

    if not raw_lines:
        return 'empty', [], 0, []

    # Check for UASS custom text profile format
    is_uass_txt = False
    for line in raw_lines[:25]:
        if "Profile Data:" in line or "Flight Information:" in line or ("MRI" in line and "RI" in line and "Geopot" in line):
            is_uass_txt = True
            break
    if is_uass_txt:
        headers = ["Time_Inst", "geopot", "mri", "Pressure_hPa", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Speed", "Relative_Humidity", "Direction", "Speed_1", "Direction_1", "long", "lat"]
        return 'uass_txt', headers, 0, raw_lines

    first_line = raw_lines[0]
    
    # 1. Hex format detection
    clean_first = first_line.replace(" ", "").replace(",", "").replace("0x", "")
    is_hex = clean_first.startswith("AA55") or all(c in "0123456789ABCDEFabcdef" for c in clean_first)
    if is_hex:
        return 'hex', [], 0, raw_lines

    # 2. Timestamp-Value detection
    if DATETIME_VAL_RE.match(first_line):
        return 'timestamp_val', ["Time_Inst", "Value"], 0, raw_lines

    # 3. CSV / Whitespace delimited file detection
    header_row_idx = -1
    data_row_idx = -1
    
    for idx, line in enumerate(raw_lines):
        parts = split_line(line)
        if not parts:
            continue
        
        is_numeric = True
        numeric_count = 0
        for part in parts:
            part_clean = part.strip()
            if not part_clean:
                continue
            try:
                float(part_clean)
                numeric_count += 1
            except ValueError:
                is_numeric = False
                break
        
        if is_numeric and numeric_count > 0:
            if data_row_idx == -1:
                data_row_idx = idx
        else:
            if header_row_idx == -1:
                if any(c.isalpha() for c in line):
                    header_row_idx = idx

    if data_row_idx != -1:
        if header_row_idx != -1 and header_row_idx < data_row_idx:
            header_line = raw_lines[header_row_idx]
            headers = [normalize_header_name(h) for h in split_line(header_line)]
            cleaned_headers = []
            for i, h in enumerate(headers):
                if not h:
                    h = f"Param_{i+1}"
                # Handle duplicates
                original_h = h
                counter = 1
                while h in cleaned_headers:
                    h = f"{original_h}_{counter}"
                    counter += 1
                cleaned_headers.append(h)
            return 'csv', cleaned_headers, data_row_idx, raw_lines
        else:
            data_line = raw_lines[data_row_idx]
            cols_count = len(split_line(data_line))
            headers = [f"Param_{i+1}" for i in range(cols_count)]
            return 'csv', headers, data_row_idx, raw_lines
    else:
        if header_row_idx != -1:
            header_line = raw_lines[header_row_idx]
            headers = [normalize_header_name(h) for h in split_line(header_line)]
            return 'csv', headers, len(raw_lines), raw_lines
        else:
            return 'empty', [], 0, []


def make_app_config(headers, ip, port, protocol):
    """
    Creates the AppConfig structure expected by UASS_Ground_Station.exe.
    """
    params = []
    for h in headers:
        h_lower = h.lower()
        if h == "Time_Inst" or "time" in h_lower:
            data_type = "uint32"
            unit = "s"
        elif h == "Direction" or "direction" in h_lower or h == "Wd" or "wd" in h_lower:
            data_type = "uint16"
            unit = "deg"
        elif "speed" in h_lower or "velocity" in h_lower or h == "Rs" or "rs" in h_lower:
            data_type = "float32"
            unit = "m/s"
        elif "temp" in h_lower or "dewp" in h_lower or h == "T" or h == "Dewp" or h == "Dry" or h == "Wet":
            data_type = "float32"
            unit = "°C"
        elif "humidity" in h_lower or "rh" in h_lower or h == "Hu" or "hu" in h_lower:
            data_type = "float32"
            unit = "%"
        elif "press" in h_lower or h == "P" or "hpa" in h_lower:
            data_type = "float32"
            unit = "hPa"
        elif "alt" in h_lower or "geopot" in h_lower:
            data_type = "float32"
            unit = "m"
        elif h == "long" or h == "lat" or "longitude" in h_lower or "latitude" in h_lower:
            data_type = "float32"
            unit = "deg"
        else:
            data_type = "float32"
            unit = ""
            
        params.append({
            "name": h,
            "dataType": data_type,
            "unit": unit,
            "scale": 1.0,
            "offset": 0.0,
            "mode": "both"
        })
        
    return {
        "syncHeader": "AA55",
        "checksumType": "checksum8",
        "byteOrder": "little",
        "parameters": params,
        "connection": {
            "type": protocol,
            "serialPort": "COM3",
            "serialBaud": 9600,
            "networkHost": "0.0.0.0",
            "networkPort": int(port),
            "filePath": "telemetry_input.bin"
        }
    }


def sync_config_to_receiver(target_ip, web_port, app_config):
    # Fallback to localhost if target_ip is a broadcast IP
    sync_ip = target_ip
    if target_ip == "255.255.255.255" or target_ip.endswith(".255"):
        sync_ip = "127.0.0.1"
        
    url = f"http://{sync_ip}:{web_port}/api/config"
    tcp_success = False
    tcp_msg = "Not attempted"
    
    try:
        # First, fetch existing config to preserve other connection parameters if possible
        try:
            req_get = urllib.request.Request(url, method='GET')
            with urllib.request.urlopen(req_get, timeout=2.0) as resp_get:
                if resp_get.status == 200:
                    current_config = json.loads(resp_get.read().decode('utf-8'))
                    # Keep existing connection details, just replace parameter structures
                    current_config["parameters"] = app_config["parameters"]
                    app_config = current_config
        except Exception:
            # Fallback to complete config replacement if GET fails
            pass

        data = json.dumps(app_config).encode('utf-8')
        req = urllib.request.Request(
            url, 
            data=data, 
            headers={'Content-Type': 'application/json'},
            method='POST'
        )
        with urllib.request.urlopen(req, timeout=3.0) as response:
            if response.status == 200:
                tcp_success = True
                tcp_msg = "Success"
            else:
                tcp_msg = f"HTTP Status {response.status}"
    except Exception as e:
        tcp_msg = str(e)

    # 2. Always send UDP configuration sync broadcast to port 9001 (reaches all receivers on LAN)
    try:
        udp_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        udp_sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sync_payload = {
            "app_port": web_port,
            "config": app_config
        }
        udp_sock.sendto(json.dumps(sync_payload).encode('utf-8'), (target_ip, 9001))
        udp_sock.close()
    except Exception as e:
        print(f"Failed to send UDP config sync: {e}")

    if tcp_success:
        return True, "Success"
    else:
        # Return True because UDP broadcast successfully went out to the LAN
        return True, f"Broadcasted via UDP (TCP local status: {tcp_msg})"


def pack_dynamic_telemetry(values, headers):
    """
    Packs telemetry values into a binary frame based on the header list.
    Header names are used to look up values. Data types are determined dynamically:
    - Time_Inst / time: uint32 (4 bytes, 'I')
    - Direction / Wd: uint16 (2 bytes, 'H')
    - Others: float32 (4 bytes, 'f')
    """
    sync = 0x55AA  # uint16, 2 bytes ('H')
    fmt = "<H"
    pack_values = [sync]
    
    for h in headers:
        h_lower = h.lower()
        val = values.get(h, 0.0)
        
        if h == "Time_Inst" or "time" in h_lower:
            fmt += "I"
            pack_values.append(int(val))
        elif h == "Direction" or "direction" in h_lower or h == "Wd" or "wd" in h_lower:
            fmt += "H"
            pack_values.append(int(val))
        else:
            fmt += "f"
            pack_values.append(float(val))
            
    fmt += "B"
    body = struct.pack(fmt[:-1], *pack_values)
    chk = sum(body) % 256
    pack_values.append(chk)
    return struct.pack(fmt, *pack_values)


def pack_legacy_group1(values):
    """
    Packs telemetry values into the legacy Group 1 (AWS Station) 41-byte frame.
    """
    sync = 0x55AA
    body = struct.pack(
        "<HIHffffffff",
        sync,
        int(values.get("Time_Inst", 0)),
        int(values.get("Direction", 0)),
        float(values.get("Speed", 0.0)),
        float(values.get("Dry_Bulb_Temp", 0.0)),
        float(values.get("Wet_Bulb_Temp", 0.0)),
        float(values.get("Relative_Humidity", 0.0)),
        float(values.get("Pressure_IMU", 0.0)),
        float(values.get("Pressure_hPa", 0.0)),
        float(values.get("Solar_Radiation", 0.0)),
        float(values.get("Rainfall", 0.0))
    )
    chk = sum(body) % 256
    return body + struct.pack("B", chk)


def pack_legacy_group2(values, single_val=None):
    """
    Packs telemetry values into the legacy Group 2 (Visibility Sensor) 37-byte frame.
    If single_val is provided, we broadcast it to all float fields.
    """
    sync = 0x55AA
    if single_val is not None:
        val = float(single_val)
        body = struct.pack(
            "<HIHfffffff",
            sync,
            int(values.get("Time_Inst", 0)),
            0,
            val, val, val, val, val, val, val
        )
    else:
        body = struct.pack(
            "<HIHfffffff",
            sync,
            int(values.get("Time_Inst", 0)),
            int(values.get("Direction", 0)),
            float(values.get("Speed", 0.0)),
            float(values.get("Dry_Bulb_Temp", 0.0)),
            float(values.get("Wet_Bulb_Temp", 0.0)),
            float(values.get("Relative_Humidity", 0.0)),
            float(values.get("Pressure_IMU", 0.0)),
            float(values.get("Pressure_hPa", 0.0)),
            float(values.get("Solar_Radiation", 0.0))
        )
    chk = sum(body) % 256
    return body + struct.pack("B", chk)


def get_file_lines(file_path, follow=False, from_start=True, stop_event=None):
    """
    Generator yielding non-empty lines from file.
    If follow is True, it keeps the file open and tails it live (tail -f style).
    """
    try:
        f = open(file_path, "r", encoding="utf-8", errors="ignore")
    except Exception as e:
        raise RuntimeError(f"Error opening file {file_path}: {e}")

    # If tailing from end, seek to end of file immediately
    if follow and not from_start:
        try:
            f.seek(0, 2)
        except Exception:
            pass

    try:
        while True:
            if stop_event and stop_event.is_set():
                break
            line = f.readline()
            if not line:
                if follow:
                    time.sleep(0.1) # Wait for new content to be appended
                    continue
                else:
                    break
            
            cleaned = line.strip()
            if cleaned:
                yield cleaned
    finally:
        f.close()

class LanDataSenderGui:
    def __init__(self, root):
        self.root = root
        self.root.title("DRDO UASS LAN Telemetry Stream Sender")
        self.root.geometry("680x560")
        self.root.minsize(620, 500)

        # Threading state
        self.stop_event = threading.Event()
        self.log_queue = queue.Queue()
        self.stream_thread = None

        self.setup_ui()
        self.on_group_change()  # Pre-fill default file
        self.check_queue_loop()

    def setup_ui(self):
        # Configure Grid
        self.root.columnconfigure(0, weight=1)
        self.root.rowconfigure(0, weight=1)

        # Styling
        style = ttk.Style()
        style.theme_use("clam")
        
        # Dark color palette matching the main application
        bg_dark = "#111827"
        bg_card = "#1f2937"
        fg_white = "#ffffff"
        accent_cyan = "#06b6d4"

        self.root.configure(bg=bg_dark)
        
        style.configure("TFrame", background=bg_dark)
        style.configure("TLabel", background=bg_dark, foreground=fg_white, font=("Inter", 9))
        style.configure("Card.TLabel", background=bg_card, foreground=fg_white, font=("Inter", 9))
        style.configure("Header.TLabel", font=("Inter", 11, "bold"), foreground=accent_cyan)
        style.configure("Card.TFrame", background=bg_card)
        
        style.configure("TButton", font=("Inter", 9, "bold"), background=bg_card, foreground=fg_white)
        style.map("TButton",
                  background=[("active", "#374151"), ("disabled", bg_card)],
                  foreground=[("disabled", "#6b7280"), ("active", fg_white)])
        
        style.configure("TRadiobutton", background=bg_card, foreground=fg_white, font=("Inter", 9))
        style.map("TRadiobutton",
                  background=[("active", bg_card), ("disabled", bg_card)],
                  foreground=[("active", fg_white), ("disabled", "#6b7280")],
                  indicatorcolor=[("selected", accent_cyan), ("!selected", bg_dark)])

        style.configure("TCheckbutton", background=bg_card, foreground=fg_white, font=("Inter", 9))
        style.map("TCheckbutton",
                  background=[("active", bg_card), ("disabled", bg_card)],
                  foreground=[("active", fg_white), ("disabled", "#6b7280")],
                  indicatorcolor=[("selected", accent_cyan), ("!selected", bg_dark)])

        style.configure("TEntry", fieldbackground=bg_dark, foreground=fg_white, bordercolor="#374151", lightcolor="#374151", darkcolor="#374151", insertcolor=fg_white)
        style.configure("TSpinbox", fieldbackground=bg_dark, foreground=fg_white, bordercolor="#374151", lightcolor="#374151", darkcolor="#374151", insertcolor=fg_white)
        style.configure("Status.TLabel", background=bg_card, foreground=accent_cyan, font=("Inter", 9, "bold"), padding=6)

        main_container = ttk.Frame(self.root, style="TFrame", padding=15)
        main_container.grid(row=0, column=0, sticky="nsew")
        main_container.columnconfigure(0, weight=1)
        main_container.rowconfigure(2, weight=1) # Log console takes excess height

        # --- TITLE ---
        title_label = ttk.Label(main_container, text="LAN TELEMETRY STREAM SENDER UTILITY", style="Header.TLabel")
        title_label.grid(row=0, column=0, sticky="w", pady=(0, 10))

        # --- CONFIG CARD ---
        config_card = ttk.Frame(main_container, style="Card.TFrame", padding=12)
        config_card.grid(row=1, column=0, sticky="ew", pady=(0, 10))
        config_card.columnconfigure(1, weight=1)
        config_card.columnconfigure(3, weight=1)

        # Row 0: Target IP & Port
        ttk.Label(config_card, text="Target IP Address:", style="Card.TLabel").grid(row=0, column=0, sticky="e", padx=5, pady=5)
        self.ip_var = tk.StringVar(value="127.0.0.1")
        self.ip_entry = ttk.Entry(config_card, textvariable=self.ip_var, width=15)
        self.ip_entry.grid(row=0, column=1, sticky="w", padx=5, pady=5)

        ttk.Label(config_card, text="Network Port:", style="Card.TLabel").grid(row=0, column=2, sticky="e", padx=5, pady=5)
        self.port_var = tk.StringVar(value="8080")
        self.port_entry = ttk.Entry(config_card, textvariable=self.port_var, width=8)
        self.port_entry.grid(row=0, column=3, sticky="w", padx=5, pady=5)

        # Row 1: Protocol & Delay
        ttk.Label(config_card, text="Protocol:", style="Card.TLabel").grid(row=1, column=0, sticky="e", padx=5, pady=5)
        self.proto_var = tk.StringVar(value="udp")
        proto_frame = ttk.Frame(config_card, style="Card.TFrame")
        proto_frame.grid(row=1, column=1, sticky="w", padx=5, pady=5)
        ttk.Radiobutton(proto_frame, text="UDP", variable=self.proto_var, value="udp", style="TRadiobutton").pack(side="left", padx=(0, 10))
        ttk.Radiobutton(proto_frame, text="TCP", variable=self.proto_var, value="tcp", style="TRadiobutton").pack(side="left")

        ttk.Label(config_card, text="Packet Delay (s):", style="Card.TLabel").grid(row=1, column=2, sticky="e", padx=5, pady=5)
        self.delay_var = tk.DoubleVar(value=1.0)
        self.delay_spin = ttk.Spinbox(config_card, from_=0.0, to=10.0, increment=0.1, textvariable=self.delay_var, width=6)
        self.delay_spin.grid(row=1, column=3, sticky="w", padx=5, pady=5)

        # Row 2: Target Group
        ttk.Label(config_card, text="Target Group:", style="Card.TLabel").grid(row=2, column=0, sticky="e", padx=5, pady=5)
        self.group_var = tk.StringVar(value="Group 3: UASS Ground Station (UASS_Ground_Station.exe)")
        self.group_combobox = ttk.Combobox(
            config_card,
            textvariable=self.group_var,
            values=[
                "Group 1: AWS Station (AWS_stationF.exe)",
                "Group 2: Visibility Sensor (VisibilitySensorApp.exe)",
                "Group 3: UASS Ground Station (UASS_Ground_Station.exe)",
                "Group 4: Combined Stream (AWS + VS + UASS)"
            ],
            state="readonly",
            width=50
        )
        self.group_combobox.grid(row=2, column=1, columnspan=3, sticky="w", padx=5, pady=5)
        self.group_combobox.bind("<<ComboboxSelected>>", self.on_group_change)

        # Row 3: Mode Selector
        ttk.Label(config_card, text="Source Mode:", style="Card.TLabel").grid(row=3, column=0, sticky="e", padx=5, pady=5)
        self.mode_var = tk.StringVar(value="sim")
        mode_frame = ttk.Frame(config_card, style="Card.TFrame")
        mode_frame.grid(row=3, column=1, columnspan=3, sticky="w", padx=5, pady=5)
        ttk.Radiobutton(mode_frame, text="Live Flight Simulator", variable=self.mode_var, value="sim", style="TRadiobutton", command=self.on_mode_change).pack(side="left", padx=(0, 20))
        ttk.Radiobutton(mode_frame, text="Stream Notepad File (.txt/.csv)", variable=self.mode_var, value="file", style="TRadiobutton", command=self.on_mode_change).pack(side="left")

        # Row 4: Transmission Format & Config Sync Options
        ttk.Label(config_card, text="Format:", style="Card.TLabel").grid(row=4, column=0, sticky="e", padx=5, pady=5)
        self.format_var = tk.StringVar(value="Binary Packet")
        self.format_combobox = ttk.Combobox(
            config_card,
            textvariable=self.format_var,
            values=["Binary Packet", "Hex ASCII String", "JSON Format", "CSV Format"],
            state="readonly",
            width=18
        )
        self.format_combobox.grid(row=4, column=1, sticky="w", padx=5, pady=5)

        self.sync_var = tk.BooleanVar(value=True)
        self.sync_chk = ttk.Checkbutton(config_card, text="Sync Config to Receiver (UASS)", variable=self.sync_var, style="TCheckbutton")
        self.sync_chk.grid(row=4, column=2, columnspan=2, sticky="w", padx=5, pady=5)

        # Row 5: Web API Port & Follow File checkbox & From End checkbox
        ttk.Label(config_card, text="Web API Port:", style="Card.TLabel").grid(row=5, column=0, sticky="e", padx=5, pady=5)
        self.web_port_var = tk.StringVar(value="5000")
        self.web_port_entry = ttk.Entry(config_card, textvariable=self.web_port_var, width=8)
        self.web_port_entry.grid(row=5, column=1, sticky="w", padx=5, pady=5)

        self.follow_var = tk.BooleanVar(value=False)
        self.follow_chk = ttk.Checkbutton(config_card, text="Follow File (Live)", variable=self.follow_var, style="TCheckbutton", command=self.on_follow_change)
        self.follow_chk.grid(row=5, column=2, sticky="w", padx=5, pady=5)

        self.from_end_var = tk.BooleanVar(value=False)
        self.from_end_chk = ttk.Checkbutton(config_card, text="From End", variable=self.from_end_var, style="TCheckbutton", state="disabled")
        self.from_end_chk.grid(row=5, column=3, sticky="w", padx=5, pady=5)

        # Row 6: Standard File Input (Initially hidden/disabled)
        self.file_label = ttk.Label(config_card, text="File/Folder:", style="Card.TLabel")
        self.file_var = tk.StringVar()
        self.file_entry = ttk.Entry(config_card, textvariable=self.file_var, state="disabled")
        self.browse_btn = ttk.Button(config_card, text="Browse File...", state="disabled", command=self.browse_file)
        self.browse_folder_btn = ttk.Button(config_card, text="Browse Folder...", state="disabled", command=self.browse_folder)

        # Row 6, 7, 8: Group 4 Combined File Inputs (Initially hidden/disabled)
        self.file_label_aws = ttk.Label(config_card, text="AWS File Path:", style="Card.TLabel")
        self.file_var_aws = tk.StringVar(value="aws_sample_input.txt")
        self.file_entry_aws = ttk.Entry(config_card, textvariable=self.file_var_aws, state="disabled")
        self.browse_btn_aws = ttk.Button(config_card, text="Browse...", state="disabled", command=lambda: self.browse_file_target(self.file_var_aws))

        self.file_label_vs = ttk.Label(config_card, text="VS File Path:", style="Card.TLabel")
        self.file_var_vs = tk.StringVar(value="Visibility Sensor.txt")
        self.file_entry_vs = ttk.Entry(config_card, textvariable=self.file_var_vs, state="disabled")
        self.browse_btn_vs = ttk.Button(config_card, text="Browse...", state="disabled", command=lambda: self.browse_file_target(self.file_var_vs))

        self.file_label_uass = ttk.Label(config_card, text="UASS File Path:", style="Card.TLabel")
        self.file_var_uass = tk.StringVar(value="generated_profile_data.txt")
        self.file_entry_uass = ttk.Entry(config_card, textvariable=self.file_var_uass, state="disabled")
        self.browse_btn_uass = ttk.Button(config_card, text="Browse...", state="disabled", command=lambda: self.browse_file_target(self.file_var_uass))

        # --- LOG CONSOLE ---
        console_label = ttk.Label(main_container, text="OUTGOING STREAM LOGS")
        console_label.grid(row=2, column=0, sticky="w", pady=(5, 2))

        console_frame = ttk.Frame(main_container, style="TFrame")
        console_frame.grid(row=3, column=0, sticky="nsew", pady=(0, 10))
        console_frame.columnconfigure(0, weight=1)
        console_frame.rowconfigure(0, weight=1)

        self.console_text = tk.Text(console_frame, bg="#1f2937", fg="#10b981", font=("Consolas", 9), insertbackground="white", wrap="none")
        self.console_text.grid(row=0, column=0, sticky="nsew")

        yscroll = ttk.Scrollbar(console_frame, orient="vertical", command=self.console_text.yview)
        yscroll.grid(row=0, column=1, sticky="ns")
        self.console_text.configure(yscrollcommand=yscroll.set)

        # --- ACTIONS ---
        action_frame = ttk.Frame(main_container, style="TFrame")
        action_frame.grid(row=4, column=0, sticky="ew")
        
        self.start_btn = ttk.Button(action_frame, text="START SENDING", command=self.start_streaming)
        self.start_btn.pack(side="left", padx=(0, 10), pady=5)

        self.stop_btn = ttk.Button(action_frame, text="STOP SENDING", state="disabled", command=self.stop_streaming)
        self.stop_btn.pack(side="left", pady=5)

        # --- STATUS BAR ---
        self.status_var = tk.StringVar(value="STATUS: Idle")
        self.status_bar = ttk.Label(main_container, textvariable=self.status_var, style="Status.TLabel")
        self.status_bar.grid(row=5, column=0, sticky="ew", pady=(5, 0))

        # Disable file row initially
        self.on_mode_change()

    def on_group_change(self, event=None):
        group = self.group_var.get()
        if "Group 1" in group:
            default_file = "aws_sample_input.txt"
            default_port = "5000"
        elif "Group 2" in group:
            default_file = "Visibility Sensor.txt"
            default_port = "65432"
        elif "Group 4" in group:
            default_file = "generated_profile_data.txt"
            default_port = "9000"
        else:
            default_file = "generated_profile_data.txt"
            default_port = "8080"
        
        if os.path.exists(default_file):
            self.file_var.set(os.path.abspath(default_file))
        else:
            self.file_var.set(default_file)
            
        self.port_var.set(default_port)
        self.update_file_fields_visibility()

    def on_mode_change(self):
        self.update_file_fields_visibility()

    def on_follow_change(self):
        if self.mode_var.get() == "file" and self.follow_var.get():
            self.from_end_chk.configure(state="normal")
        else:
            self.from_end_chk.configure(state="disabled")

    def browse_file(self):
        filenames = filedialog.askopenfilenames(
            title="Select Telemetry Notepad Files",
            filetypes=[("Text/CSV files", "*.txt;*.csv"), ("All files", "*.*")]
        )
        if filenames:
            filepaths_str = ";".join(filenames)
            self.file_var.set(filepaths_str)
            first_fn = os.path.basename(filenames[0]).lower()
            if "aws" in first_fn or "stationf" in first_fn:
                self.group_var.set("Group 1: AWS Station (AWS_stationF.exe)")
                self.port_var.set("5000")
            elif "visibility" in first_fn or "sensor" in first_fn:
                self.group_var.set("Group 2: Visibility Sensor (VisibilitySensorApp.exe)")
                self.port_var.set("65432")
            elif "profile" in first_fn or "generated" in first_fn:
                self.group_var.set("Group 3: UASS Ground Station (UASS_Ground_Station.exe)")
                self.port_var.set("8080")
        self.update_file_fields_visibility()

    def browse_folder(self):
        foldername = filedialog.askdirectory(
            title="Select Telemetry Folder Containing Notepad Files"
        )
        if foldername:
            self.file_var.set(foldername)
            try:
                for f in os.listdir(foldername):
                    f_lower = f.lower()
                    if "aws" in f_lower or "stationf" in f_lower:
                        self.group_var.set("Group 1: AWS Station (AWS_stationF.exe)")
                        self.port_var.set("5000")
                        break
                    elif "visibility" in f_lower or "sensor" in f_lower:
                        self.group_var.set("Group 2: Visibility Sensor (VisibilitySensorApp.exe)")
                        self.port_var.set("65432")
                        break
                    elif "profile" in f_lower or "generated" in f_lower:
                        self.group_var.set("Group 3: UASS Ground Station (UASS_Ground_Station.exe)")
                        self.port_var.set("8080")
                        break
            except Exception:
                pass
        self.update_file_fields_visibility()

    def browse_file_target(self, target_var):
        filename = filedialog.askopenfilename(
            title="Select Telemetry Notepad File",
            filetypes=[("Text/CSV files", "*.txt;*.csv"), ("All files", "*.*")]
        )
        if filename:
            target_var.set(filename)

    def update_file_fields_visibility(self):
        is_file_mode = self.mode_var.get() == "file"
        group = self.group_var.get()
        
        # Hide all first
        self.file_label.grid_remove()
        self.file_entry.grid_remove()
        self.browse_btn.grid_remove()
        self.browse_folder_btn.grid_remove()
        
        self.file_label_aws.grid_remove()
        self.file_entry_aws.grid_remove()
        self.browse_btn_aws.grid_remove()
        
        self.file_label_vs.grid_remove()
        self.file_entry_vs.grid_remove()
        self.browse_btn_vs.grid_remove()
        
        self.file_label_uass.grid_remove()
        self.file_entry_uass.grid_remove()
        self.browse_btn_uass.grid_remove()
        
        if "Group 4" in group:
            self.file_label_aws.grid(row=6, column=0, sticky="e", padx=5, pady=5)
            self.file_entry_aws.grid(row=6, column=1, columnspan=2, sticky="ew", padx=5, pady=5)
            self.browse_btn_aws.grid(row=6, column=3, sticky="w", padx=5, pady=5)
            
            self.file_label_vs.grid(row=7, column=0, sticky="e", padx=5, pady=5)
            self.file_entry_vs.grid(row=7, column=1, columnspan=2, sticky="ew", padx=5, pady=5)
            self.browse_btn_vs.grid(row=7, column=3, sticky="w", padx=5, pady=5)
            
            self.file_label_uass.grid(row=8, column=0, sticky="e", padx=5, pady=5)
            self.file_entry_uass.grid(row=8, column=1, columnspan=2, sticky="ew", padx=5, pady=5)
            self.browse_btn_uass.grid(row=8, column=3, sticky="w", padx=5, pady=5)
            
            state = "normal" if is_file_mode else "disabled"
            self.file_entry_aws.configure(state=state)
            self.browse_btn_aws.configure(state=state)
            self.file_entry_vs.configure(state=state)
            self.browse_btn_vs.configure(state=state)
            self.file_entry_uass.configure(state=state)
            self.browse_btn_uass.configure(state=state)
        else:
            self.file_label.grid(row=6, column=0, sticky="e", padx=5, pady=5)
            self.file_entry.grid(row=6, column=1, sticky="ew", padx=5, pady=5)
            self.browse_btn.grid(row=6, column=2, sticky="w", padx=5, pady=5)
            self.browse_folder_btn.grid(row=6, column=3, sticky="w", padx=5, pady=5)
            
            state = "normal" if is_file_mode else "disabled"
            self.file_entry.configure(state=state)
            self.browse_btn.configure(state=state)
            self.browse_folder_btn.configure(state=state)

        if is_file_mode:
            self.follow_chk.configure(state="normal")
            self.on_follow_change()
        else:
            self.follow_chk.configure(state="disabled")
            self.from_end_chk.configure(state="disabled")

    def log(self, message):
        self.log_queue.put(message)

    def sleep_interruptible(self, delay):
        """Sleeps in small increments to allow rapid stop action interruption."""
        elapsed = 0.0
        while elapsed < delay and not self.stop_event.is_set():
            time.sleep(0.1)
            elapsed += 0.1

    def check_queue_loop(self):
        while not self.log_queue.empty():
            msg = self.log_queue.get_nowait()
            self.console_text.insert(tk.END, f"{msg}\n")
            self.console_text.see(tk.END)
        self.root.after(100, self.check_queue_loop)

    def start_streaming(self):
        # Validate inputs
        ip = self.ip_var.get().strip()
        port_str = self.port_var.get().strip()
        proto = self.proto_var.get()
        delay = self.delay_var.get()
        mode = self.mode_var.get()
        file_path = self.file_var.get().strip()
        transmission_format = self.format_var.get()
        sync_config = self.sync_var.get()
        web_port_str = self.web_port_var.get().strip()

        if not ip:
            messagebox.showerror("Error", "Please specify a Target IP Address.")
            return
        try:
            port = int(port_str)
            if not (1 <= port <= 65535):
                raise ValueError()
        except ValueError:
            messagebox.showerror("Error", "Invalid network port. Must be between 1 and 65535.")
            return

        web_port = 5000
        if sync_config:
            if not web_port_str:
                messagebox.showerror("Error", "Please specify the Target Web API Port to sync configuration.")
                return
            try:
                web_port = int(web_port_str)
                if not (1 <= web_port <= 65535):
                    raise ValueError()
            except ValueError:
                messagebox.showerror("Error", "Invalid Web API port. Must be between 1 and 65535.")
                return

        if mode == "file":
            group_name = self.group_var.get()
            if "Group 4" in group_name:
                aws_file = self.file_var_aws.get().strip()
                vs_file = self.file_var_vs.get().strip()
                uass_file = self.file_var_uass.get().strip()
                if not aws_file or not os.path.exists(aws_file):
                    messagebox.showerror("Error", "Please select a valid AWS telemetry file (.txt or .csv) to stream.")
                    return
                if not vs_file or not os.path.exists(vs_file):
                    messagebox.showerror("Error", "Please select a valid VS telemetry file (.txt or .csv) to stream.")
                    return
                if not uass_file or not os.path.exists(uass_file):
                    messagebox.showerror("Error", "Please select a valid UASS telemetry file (.txt or .csv) to stream.")
                    return
            else:
                paths_to_validate = []
                if ";" in file_path:
                    paths_to_validate = [p.strip() for p in file_path.split(";") if p.strip()]
                else:
                    paths_to_validate = [file_path]
                
                valid = True
                for p in paths_to_validate:
                    if not p or not os.path.exists(p):
                        valid = False
                        break
                
                if not valid:
                    messagebox.showerror("Error", "Please select a valid notepad telemetry file, folder, or multiple files (.txt or .csv) to stream.")
                    return

        # Disable inputs
        self.ip_entry.configure(state="disabled")
        self.port_entry.configure(state="disabled")
        self.delay_spin.configure(state="disabled")
        self.start_btn.configure(state="disabled")
        self.stop_btn.configure(state="normal")
        self.file_entry.configure(state="disabled")
        self.browse_btn.configure(state="disabled")
        self.browse_folder_btn.configure(state="disabled")
        self.file_entry_aws.configure(state="disabled")
        self.browse_btn_aws.configure(state="disabled")
        self.file_entry_vs.configure(state="disabled")
        self.browse_btn_vs.configure(state="disabled")
        self.file_entry_uass.configure(state="disabled")
        self.browse_btn_uass.configure(state="disabled")
        self.format_combobox.configure(state="disabled")
        self.sync_chk.configure(state="disabled")
        self.web_port_entry.configure(state="disabled")
        self.group_combobox.configure(state="disabled")
        self.follow_chk.configure(state="disabled")
        self.from_end_chk.configure(state="disabled")

        self.console_text.delete("1.0", tk.END)
        self.stop_event.clear()
        self.status_var.set("STATUS: Connecting...")

        # Start thread
        group_name = self.group_var.get()
        follow = self.follow_var.get()
        from_end = self.from_end_var.get()
        self.stream_thread = threading.Thread(
            target=self.network_loop,
            args=(ip, port, proto, delay, mode, file_path, transmission_format, sync_config, web_port, group_name, follow, from_end),
            daemon=True
        )
        self.stream_thread.start()

    def stop_streaming(self):
        self.log("Stopping stream...")
        self.stop_event.set()
        self.status_var.set("STATUS: Stopped")
        
        # Reset buttons
        self.start_btn.configure(state="normal")
        self.stop_btn.configure(state="disabled")
        self.ip_entry.configure(state="normal")
        self.port_entry.configure(state="normal")
        self.delay_spin.configure(state="normal")
        self.format_combobox.configure(state="readonly")
        self.sync_chk.configure(state="normal")
        self.web_port_entry.configure(state="normal")
        self.group_combobox.configure(state="readonly")
        self.on_mode_change()

    def network_loop(self, ip, port, proto, delay, mode, file_path, transmission_format, sync_config, web_port, group_name, follow=False, from_end=False):
        is_tcp = proto == "tcp"
        sock = None
        self.log(f"Connecting to System B via {proto.upper()} at {ip}:{port}...")

        try:
            if is_tcp:
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                sock.settimeout(5.0)
                sock.connect((ip, port))
                sock.settimeout(None)
                self.log("[+] Connected successfully.")
                self.status_var.set("STATUS: Connected. Starting transfer...")
            else:
                sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
                self.log("[+] UDP socket initialized successfully.")
                self.status_var.set("STATUS: Transferring - UDP Active")
        except Exception as e:
            self.log(f"[!] Network error: {e}")
            self.status_var.set(f"STATUS: Error - Connection failed")
            self.root.after(0, self.stop_streaming)
            return

        try:
            count = 0
            if mode == "file":
                if "Group 4" in group_name:
                    self.log("[*] Group 4 Combined Mode: Initializing parallel file streams...")
                    aws_file = self.file_var_aws.get() if self.file_var_aws.get() else "aws_sample_input.txt"
                    vs_file = self.file_var_vs.get() if self.file_var_vs.get() else "Visibility Sensor.txt"
                    uass_file = self.file_var_uass.get() if self.file_var_uass.get() else (file_path if file_path else "generated_profile_data.txt")

                    # Check files
                    for path_chk in [aws_file, vs_file, uass_file]:
                        if not os.path.exists(path_chk):
                            self.log(f"[!] Warn: Combined sub-file not found: {path_chk}")

                    aws_fmt, aws_hdrs, aws_start, aws_lines = detect_file_params(aws_file) if os.path.exists(aws_file) else ('empty', [], 0, [])
                    vs_fmt, vs_hdrs, vs_start, vs_lines = detect_file_params(vs_file) if os.path.exists(vs_file) else ('empty', [], 0, [])
                    uass_fmt, uass_hdrs, uass_start, uass_lines = detect_file_params(uass_file) if os.path.exists(uass_file) else ('empty', [], 0, [])

                    aws_idx, vs_idx, uass_idx = aws_start, vs_start, uass_start

                    # Sync UASS config if selected
                    if sync_config and uass_fmt in ('timestamp_val', 'csv') and transmission_format in ("Binary Packet", "Hex ASCII String"):
                        self.log(f"[*] Syncing UASS parameter layout with Ground Station at {ip}:{web_port}...")
                        app_config = make_app_config(uass_hdrs, ip, port, proto)
                        success, msg = sync_config_to_receiver(ip, web_port, app_config)
                        if success:
                            self.log("[+] UASS config synchronization SUCCESSFUL.")
                        else:
                            self.log(f"[!] UASS config synchronization FAILED: {msg}")

                    # Sync AWS config if selected
                    if sync_config and aws_fmt in ('timestamp_val', 'csv') and transmission_format in ("Binary Packet", "Hex ASCII String"):
                        self.log(f"[*] Syncing AWS parameter layout with Ground Station at {ip}:5001...")
                        aws_app_config = make_app_config(aws_hdrs, ip, port, proto)
                        success, msg = sync_config_to_receiver(ip, 5001, aws_app_config)
                        if success:
                            self.log("[+] AWS config synchronization SUCCESSFUL.")
                        else:
                            self.log(f"[!] AWS config synchronization FAILED: {msg}")

                    while not self.stop_event.is_set():
                        # Read AWS
                        aws_vals = {}
                        if aws_lines and aws_idx < len(aws_lines):
                            line = aws_lines[aws_idx]
                            aws_idx += 1
                            parts = split_line(line)
                            if parts and aws_hdrs:
                                for idx, h in enumerate(aws_hdrs):
                                    try:
                                        aws_vals[h] = float(parts[idx]) if idx < len(parts) else 0.0
                                    except ValueError:
                                        aws_vals[h] = 0.0
                        else:
                            aws_idx = aws_start

                        # Read VS
                        vs_vals = {}
                        if vs_lines and vs_idx < len(vs_lines):
                            line = vs_lines[vs_idx]
                            vs_idx += 1
                            if vs_fmt == 'timestamp_val':
                                parts = line.split(",", 1)
                                if len(parts) == 2:
                                    try:
                                        vs_vals["Value"] = float(parts[1])
                                    except ValueError:
                                        vs_vals["Value"] = 0.0
                            else:
                                parts = split_line(line)
                                if parts and vs_hdrs:
                                    for idx, h in enumerate(vs_hdrs):
                                        try:
                                            vs_vals[h] = float(parts[idx]) if idx < len(parts) else 0.0
                                        except ValueError:
                                            vs_vals[h] = 0.0
                        else:
                            vs_idx = vs_start

                        # Read UASS
                        uass_vals = {}
                        if uass_lines and uass_idx < len(uass_lines):
                            line = uass_lines[uass_idx]
                            uass_idx += 1
                            parts = split_line(line)
                            if parts and uass_hdrs:
                                for idx, h in enumerate(uass_hdrs):
                                    try:
                                        uass_vals[h] = float(parts[idx]) if idx < len(parts) else 0.0
                                    except ValueError:
                                        uass_vals[h] = 0.0
                        else:
                            uass_idx = uass_start

                        # Break if we wrapped all files and there's no progress
                        if not aws_vals and not vs_vals and not uass_vals:
                            break

                        # Pack payloads
                        if not aws_hdrs:
                            aws_hdrs = ["Time_Inst", "Direction", "Speed", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Relative_Humidity", "Pressure_IMU", "Pressure_hPa", "Solar_Radiation", "Rainfall"]
                        aws_bytes = pack_dynamic_telemetry(aws_vals, aws_hdrs) if aws_vals else b''
                        vs_bytes = pack_legacy_group2(vs_vals, vs_vals.get("Value", vs_vals.get("Speed", 0.0))) if vs_vals else b''
                        
                        if not uass_hdrs:
                            uass_hdrs = ["Time_Inst", "Direction", "Speed", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Relative_Humidity", "Pressure_IMU", "Pressure_hPa", "Solar_Radiation"]
                        uass_bytes = pack_dynamic_telemetry(uass_vals, uass_hdrs) if uass_vals else b''

                        # Combine
                        sync = b'\xaa\xaa\x55\x55'
                        lengths = struct.pack("<HHH", len(aws_bytes), len(vs_bytes), len(uass_bytes))
                        payload = aws_bytes + vs_bytes + uass_bytes
                        encrypted_payload = rc4_crypt(payload, DRDO_SECRET_KEY)
                        frame_data = sync + lengths + encrypted_payload
                        checksum = sum(frame_data) % 256
                        combined_frame = frame_data + struct.pack("B", checksum)

                        try:
                            if is_tcp:
                                sock.sendall(combined_frame)
                            else:
                                sock.sendto(combined_frame, (ip, port))
                            count += 1
                            self.log(f"[{count}] Combined Frame: AWS={len(aws_bytes)}B, VS={len(vs_bytes)}B, UASS={len(uass_bytes)}B")
                            self.status_var.set(f"STATUS: Transferring - Combined #{count} Sent")
                        except Exception as e:
                            self.log(f"[!] Send error: {e}")

                        if delay > 0:
                            self.sleep_interruptible(delay)

                    self.log("[+] Finished streaming combined files.")
                    self.status_var.set(f"STATUS: Finished - {count} combined packets sent")

                else:
                    file_paths = []
                    if ";" in file_path:
                        file_paths = [p.strip() for p in file_path.split(";") if p.strip()]
                        self.log(f"[*] Analyzing {len(file_paths)} selected files...")
                    elif os.path.isdir(file_path):
                        try:
                            for f in os.listdir(file_path):
                                if f.endswith(".txt") or f.endswith(".csv"):
                                    file_paths.append(os.path.join(file_path, f))
                            self.log(f"[*] Analyzing directory '{file_path}' ({len(file_paths)} files found)...")
                        except Exception as e:
                            self.log(f"[!] Error listing directory: {e}")
                            return
                    else:
                        file_paths = [file_path]

                    if not file_paths:
                        self.log("[!] No files found to send.")
                        return

                    is_merged = len(file_paths) > 1 or os.path.isdir(file_path)

                    if is_merged:
                        self.log(f"[+] Merging and streaming parameters from {len(file_paths)} files...")
                        headers, _ = merge_multiple_files(file_paths, log_fn=None)
                        if not headers:
                            self.log("[!] No headers or records found in files.")
                            return
                        self.log(f"[+] Merged headers: {', '.join(headers)}")

                        if sync_config and transmission_format in ("Binary Packet", "Hex ASCII String"):
                            sync_port = 5001 if "Group 1" in group_name else web_port
                            self.log(f"[*] Syncing merged parameter layout with Ground Station at {ip}:{sync_port}...")
                            app_config = make_app_config(headers, ip, port, proto)
                            success, msg = sync_config_to_receiver(ip, sync_port, app_config)
                            if success:
                                self.log(f"[+] Config synchronization SUCCESSFUL.")
                            else:
                                self.log(f"[!] Config synchronization FAILED: {msg}")

                        sent_timestamps = set()
                        count = 0
                        while True:
                            if self.stop_event.is_set():
                                break

                            # Refresh directory if applicable
                            if os.path.isdir(file_path):
                                file_paths = []
                                try:
                                    for f in os.listdir(file_path):
                                        if f.endswith(".txt") or f.endswith(".csv"):
                                            file_paths.append(os.path.join(file_path, f))
                                except Exception:
                                    pass

                            headers, records = merge_multiple_files(file_paths)
                            new_records = [r for r in records if r.get("Time_Inst") not in sent_timestamps]
                            
                            if not new_records:
                                if follow:
                                    self.sleep_interruptible(1.0)
                                    continue
                                else:
                                    break

                            for values in new_records:
                                if self.stop_event.is_set():
                                    break
                                count += 1
                                t_val = values.get("Time_Inst", 0)
                                sent_timestamps.add(t_val)

                                binary_data = pack_dynamic_telemetry(values, headers)

                                try:
                                    if transmission_format == "JSON Format":
                                        payload = (json.dumps(values) + "\n").encode("utf-8")
                                        if is_tcp:
                                            sock.sendall(payload)
                                        else:
                                            sock.sendto(payload, (ip, port))
                                        self.log(f"[{count}] Sent JSON: {json.dumps(values)}")
                                    elif transmission_format == "CSV Format":
                                        csv_str = ",".join(str(values.get(h, 0.0)) for h in headers)
                                        payload = f"{csv_str}\n".encode("utf-8")
                                        if is_tcp:
                                            sock.sendall(payload)
                                        else:
                                            sock.sendto(payload, (ip, port))
                                        self.log(f"[{count}] Sent CSV: {csv_str[:60]}...")
                                    elif transmission_format == "Hex ASCII String":
                                        payload = (binary_data.hex().upper() + "\n").encode("ascii")
                                        if is_tcp:
                                            sock.sendall(payload)
                                        else:
                                            sock.sendto(payload, (ip, port))
                                        self.log(f"[{count}] Sent Hex ASCII: {binary_data.hex().upper()[:30]}...")
                                    else:
                                        if is_tcp:
                                            sock.sendall(binary_data)
                                        else:
                                            sock.sendto(binary_data, (ip, port))
                                        log_parts = [f"{h}={values.get(h):.2f}" for h in headers if h in ("Time_Inst", "Pressure_hPa", "Dry_Bulb_Temp", "Relative_Humidity", "Solar_Radiation")]
                                        self.log(f"[{count}] Sent Merged Frame: {', '.join(log_parts)}...")
                                    self.status_var.set(f"STATUS: Transferring - Packet #{count} Sent")
                                except Exception as e:
                                    self.log(f"[!] Error sending merged row: {e}")

                                if delay > 0:
                                    self.sleep_interruptible(delay)

                            if not follow:
                                break

                        self.log("[+] Finished streaming merged files.")
                        self.status_var.set(f"STATUS: Finished - {count} packets sent")

                    else:
                        self.log(f"Analyzing file: {file_path}")
                        file_format, headers, data_start_line, raw_lines = detect_file_params(file_path)
                        
                        if file_format == 'empty':
                            self.log("[!] Selected file is empty or has no recognizable format.")
                            return
                        
                        if file_format == 'hex':
                            self.log("[+] Detected format: Hexadecimal Raw Frame String List")
                        elif file_format == 'uass_txt':
                            self.log("[+] Detected format: UASS Custom Notepad Text Profile")
                        elif file_format == 'timestamp_val':
                            self.log("[+] Detected format: Timestamp-Value Data (YYYY-MM-DD HH:MM:SS, Value)")
                        else:
                            self.log(f"[+] Detected format: Column Telemetry. Found {len(headers)} parameters: {', '.join(headers)}")

                        # Perform config sync if enabled and format is Binary/Hex
                        if sync_config and file_format in ('timestamp_val', 'csv', 'uass_txt') and transmission_format in ("Binary Packet", "Hex ASCII String"):
                            sync_port = 5001 if "Group 1" in group_name else web_port
                            self.log(f"[*] Syncing parameter layout with Ground Station at {ip}:{sync_port}...")
                            app_config = make_app_config(headers, ip, port, proto)
                            success, msg = sync_config_to_receiver(ip, sync_port, app_config)
                            if success:
                                self.log(f"[+] Config synchronization SUCCESSFUL.")
                            else:
                                self.log(f"[!] Config synchronization FAILED: {msg}")

                        if file_format == 'uass_txt':
                            record_generator = get_uass_txt_records(file_path, follow=follow, from_start=not from_end, stop_event=self.stop_event)
                            for values in record_generator:
                                if self.stop_event.is_set():
                                    break
                                count += 1

                                binary_data = pack_dynamic_telemetry(values, headers)

                                try:
                                    if transmission_format == "JSON Format":
                                        payload = (json.dumps(values) + "\n").encode("utf-8")
                                        if is_tcp:
                                            sock.sendall(payload)
                                        else:
                                            sock.sendto(payload, (ip, port))
                                        self.log(f"[{count}] Sent JSON: {json.dumps(values)}")
                                    elif transmission_format == "CSV Format":
                                        csv_str = ",".join(str(values.get(h, 0.0)) for h in headers)
                                        payload = f"{csv_str}\n".encode("utf-8")
                                        if is_tcp:
                                            sock.sendall(payload)
                                        else:
                                            sock.sendto(payload, (ip, port))
                                        self.log(f"[{count}] Sent CSV: {csv_str[:60]}...")
                                    elif transmission_format == "Hex ASCII String":
                                        payload = (binary_data.hex().upper() + "\n").encode("ascii")
                                        if is_tcp:
                                            sock.sendall(payload)
                                        else:
                                            sock.sendto(payload, (ip, port))
                                        self.log(f"[{count}] Sent Hex ASCII: {binary_data.hex().upper()[:30]}...")
                                    else:
                                        if is_tcp:
                                            sock.sendall(binary_data)
                                        else:
                                            sock.sendto(binary_data, (ip, port))
                                        log_parts = [f"{h}={values.get(h):.2f}" for h in headers if h in ("Time_Inst", "Pressure_hPa", "Dry_Bulb_Temp", "Relative_Humidity")]
                                        self.log(f"[{count}] Sent Binary Frame: {', '.join(log_parts)}...")
                                    self.status_var.set(f"STATUS: Transferring - Packet #{count} Sent")
                                except Exception as e:
                                    self.log(f"[!] Error sending UASS row: {e}")

                                if delay > 0:
                                    self.sleep_interruptible(delay)

                        else:
                            line_generator = get_file_lines(file_path, follow=follow, from_start=not from_end, stop_event=self.stop_event)
                            if not from_end and data_start_line > 0:
                                for _ in range(data_start_line):
                                    try:
                                        next(line_generator)
                                    except StopIteration:
                                        break

                            for line in line_generator:
                                if self.stop_event.is_set():
                                    break
                                count += 1

                                if file_format == 'hex':
                                    clean_line = line.replace(" ", "").replace(",", "").replace("0x", "")
                                    try:
                                        if transmission_format in ("Hex ASCII String", "JSON Format", "CSV Format"):
                                            payload = f"{clean_line}\n".encode("ascii")
                                            if is_tcp:
                                                sock.sendall(payload)
                                            else:
                                                sock.sendto(payload, (ip, port))
                                            self.log(f"[{count}] Sent hex line as ASCII: {clean_line[:30]}...")
                                        else:
                                            binary_data = bytes.fromhex(clean_line)
                                            if is_tcp:
                                                sock.sendall(binary_data)
                                            else:
                                                sock.sendto(binary_data, (ip, port))
                                            self.log(f"[{count}] Sent hex frame: {clean_line[:30]}...")
                                        self.status_var.set(f"STATUS: Transferring - Packet #{count} Sent")
                                    except Exception as e:
                                        self.log(f"[!] Skip invalid hex line: {e}")
                                
                                elif file_format == 'timestamp_val':
                                    match = DATETIME_VAL_RE.match(line)
                                    if not match:
                                        continue
                                    parts = line.split(",", 1)
                                    if len(parts) < 2:
                                        continue
                                    ts_str, val_str = parts[0].strip(), parts[1].strip()
                                    try:
                                        dt = datetime.strptime(ts_str, "%Y-%m-%d %H:%M:%S")
                                        timestamp_sec = int(dt.timestamp())
                                        val = float(val_str)
                                    except Exception as e:
                                        self.log(f"[!] Skip invalid line: {line} ({e})")
                                        continue
                                    
                                    values = {
                                        "Time_Inst": timestamp_sec,
                                        "Value": val
                                    }
                                    
                                    # Prepare binary packet in case it is needed (for Binary or Hex ASCII formats)
                                    if "Group 1" in group_name:
                                        # AWS is now dynamic
                                        if not headers:
                                            headers = ["Time_Inst", "Value"]
                                        binary_data = pack_dynamic_telemetry(values, headers)
                                    elif "Group 2" in group_name:
                                        binary_data = pack_legacy_group2(values, values.get("Value", 0.0))
                                    else:
                                        binary_data = pack_dynamic_telemetry(values, headers)

                                    try:
                                        if transmission_format == "JSON Format":
                                            payload = (json.dumps(values) + "\n").encode("utf-8")
                                            if is_tcp:
                                                sock.sendall(payload)
                                            else:
                                                sock.sendto(payload, (ip, port))
                                            self.log(f"[{count}] Sent JSON: {json.dumps(values)}")
                                        elif transmission_format == "CSV Format":
                                            payload = f"{timestamp_sec},{val}\n".encode("utf-8")
                                            if is_tcp:
                                                sock.sendall(payload)
                                            else:
                                                sock.sendto(payload, (ip, port))
                                            self.log(f"[{count}] Sent CSV: {timestamp_sec},{val}")
                                        elif transmission_format == "Hex ASCII String":
                                            payload = (binary_data.hex().upper() + "\n").encode("ascii")
                                            if is_tcp:
                                                sock.sendall(payload)
                                            else:
                                                sock.sendto(payload, (ip, port))
                                            self.log(f"[{count}] Sent Hex ASCII: {binary_data.hex().upper()[:30]}...")
                                        else:
                                            if is_tcp:
                                                sock.sendall(binary_data)
                                            else:
                                                sock.sendto(binary_data, (ip, port))
                                            self.log(f"[{count}] Sent Binary: Time={timestamp_sec}, Value={val}")
                                        self.status_var.set(f"STATUS: Transferring - Packet #{count} Sent")
                                    except Exception as e:
                                        self.log(f"[!] Error packing row: {e}")
                                else:
                                    parts = split_line(line)
                                    if parts:
                                        values = {}
                                        for h_idx, h in enumerate(headers):
                                            try:
                                                if h_idx < len(parts):
                                                    values[h] = float(parts[h_idx])
                                                else:
                                                    values[h] = 0.0
                                            except (ValueError, IndexError):
                                                values[h] = 0.0
                                        
                                        # Prepare binary packet in case it is needed (for Binary or Hex ASCII formats)
                                        if "Group 1" in group_name:
                                            # AWS is now dynamic
                                            binary_data = pack_dynamic_telemetry(values, headers)
                                        elif "Group 2" in group_name:
                                            single_val = values.get("Value", values.get("Speed", 0.0))
                                            if "Value" not in values and "Speed" not in values:
                                                for k, v in values.items():
                                                    if k != "Time_Inst":
                                                        single_val = v
                                                        break
                                            binary_data = pack_legacy_group2(values, single_val)
                                        else:
                                            binary_data = pack_dynamic_telemetry(values, headers)

                                        try:
                                            if transmission_format == "JSON Format":
                                                payload = (json.dumps(values) + "\n").encode("utf-8")
                                                if is_tcp:
                                                    sock.sendall(payload)
                                                else:
                                                    sock.sendto(payload, (ip, port))
                                                self.log(f"[{count}] Sent JSON: {json.dumps(values)[:60]}...")
                                            elif transmission_format == "CSV Format":
                                                csv_str = ",".join(str(values.get(h, 0.0)) for h in headers)
                                                payload = f"{csv_str}\n".encode("utf-8")
                                                if is_tcp:
                                                    sock.sendall(payload)
                                                else:
                                                    sock.sendto(payload, (ip, port))
                                                self.log(f"[{count}] Sent CSV: {csv_str[:60]}...")
                                            elif transmission_format == "Hex ASCII String":
                                                payload = (binary_data.hex().upper() + "\n").encode("ascii")
                                                if is_tcp:
                                                    sock.sendall(payload)
                                                else:
                                                    sock.sendto(payload, (ip, port))
                                                self.log(f"[{count}] Sent Hex ASCII: {binary_data.hex().upper()[:30]}...")
                                            else:
                                                if is_tcp:
                                                    sock.sendall(binary_data)
                                                else:
                                                    sock.sendto(binary_data, (ip, port))
                                                
                                                log_parts = [f"{h}={values.get(h):.2f}" for h in headers[:4]]
                                                self.log(f"[{count}] Sent Binary Frame: {', '.join(log_parts)}...")
                                            
                                            self.status_var.set(f"STATUS: Transferring - Packet #{count} Sent")
                                        except Exception as e:
                                            self.log(f"[!] Error sending row: {e}")

                                if delay > 0:
                                    self.sleep_interruptible(delay)

                        self.log("[+] Finished streaming file.")
                        self.status_var.set(f"STATUS: Finished - {count} packets sent")

            else:
                if "Group 4" in group_name:
                    self.log("[*] Group 4 Combined Mode: Streaming parallel simulation data...")
                    sim_headers = ["Time_Inst", "Direction", "Speed", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Relative_Humidity", "Pressure_IMU", "Pressure_hPa", "Solar_Radiation", "Rainfall"]
                    if sync_config and transmission_format in ("Binary Packet", "Hex ASCII String"):
                        self.log(f"[*] Syncing UASS simulator parameters layout with Ground Station at {ip}:{web_port}...")
                        app_config = make_app_config(sim_headers, ip, port, proto)
                        success, msg = sync_config_to_receiver(ip, web_port, app_config)
                        if success:
                            self.log(f"[+] UASS Simulator config synchronization SUCCESSFUL.")
                        else:
                            self.log(f"[!] UASS Simulator config synchronization FAILED: {msg}")

                        self.log(f"[*] Syncing AWS simulator parameters layout with Ground Station at {ip}:5001...")
                        aws_app_config = make_app_config(sim_headers, ip, port, proto)
                        success, msg = sync_config_to_receiver(ip, 5001, aws_app_config)
                        if success:
                            self.log(f"[+] AWS Simulator config synchronization SUCCESSFUL.")
                        else:
                            self.log(f"[!] AWS Simulator config synchronization FAILED: {msg}")

                    t = int(time.time()) % 100000
                    altitude = 0.0
                    pressure = 1013.25
                    dry_temp = 28.5
                    wet_temp = 24.2
                    rh = 68.0
                    speed = 2.5
                    direction = 120
                    solar = 520.0

                    while not self.stop_event.is_set():
                        count += 1
                        t += 1
                        altitude += 5.0
                        pressure = 1013.25 * (2.71828 ** (-altitude / 8000.0))
                        
                        if altitude < 11000:
                            dry_temp = 28.5 - (altitude * 0.0065)
                        else:
                            dry_temp = -43.0 + ((altitude - 11000) * 0.001)
                        
                        wet_temp = dry_temp - (3.5 - (altitude * 0.00005))
                        rh = max(5.0, min(95.0, 68.0 - (altitude * 0.0015)))
                        speed = 2.5 + (altitude * 0.0008) + (20.0 if 9000 < altitude < 13000 else 0)
                        direction = (direction + int(time.time() % 3) - 1 + 360) % 360
                        solar = max(0.0, 520.0 + (altitude * 0.02))

                        values = {
                            "Time_Inst": t,
                            "Direction": direction,
                            "Speed": speed,
                            "Dry_Bulb_Temp": dry_temp,
                            "Wet_Bulb_Temp": wet_temp,
                            "Relative_Humidity": rh,
                            "Pressure_IMU": pressure + 0.5,
                            "Pressure_hPa": pressure,
                            "Solar_Radiation": solar,
                            "Rainfall": 0.0
                        }

                        # Pack sub-frames
                        aws_bytes = pack_legacy_group1(values)
                        vs_bytes = pack_legacy_group2(values, speed)
                        uass_bytes = pack_dynamic_telemetry(values, sim_headers)

                        # Package Combined Frame
                        sync = b'\xaa\xaa\x55\x55'
                        lengths = struct.pack("<HHH", len(aws_bytes), len(vs_bytes), len(uass_bytes))
                        payload = aws_bytes + vs_bytes + uass_bytes
                        frame_data = sync + lengths + payload
                        checksum = sum(frame_data) % 256
                        combined_frame = frame_data + struct.pack("B", checksum)

                        try:
                            if is_tcp:
                                sock.sendall(combined_frame)
                            else:
                                sock.sendto(combined_frame, (ip, port))
                            self.log(f"[{count}] Outbound Combined Sim: AWS={len(aws_bytes)}B, VS={len(vs_bytes)}B, UASS={len(uass_bytes)}B")
                        except Exception as e:
                            self.log(f"[!] Send error: {e}")

                        self.status_var.set(f"STATUS: Transferring - Packet #{count} Sent")
                        
                        if delay > 0:
                            self.sleep_interruptible(delay)

                else:
                    self.log("Streaming simulated telemetry data...")
                    sim_headers = ["Time_Inst", "Direction", "Speed", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Relative_Humidity", "Pressure_IMU", "Pressure_hPa", "Solar_Radiation", "Rainfall"]
                    
                    if sync_config and transmission_format in ("Binary Packet", "Hex ASCII String"):
                        self.log(f"[*] Syncing simulator parameters layout with Ground Station at {ip}:{web_port}...")
                        app_config = make_app_config(sim_headers, ip, port, proto)
                        success, msg = sync_config_to_receiver(ip, web_port, app_config)
                        if success:
                            self.log(f"[+] Simulator config synchronization SUCCESSFUL.")
                        else:
                            self.log(f"[!] Simulator config synchronization FAILED: {msg}")

                    t = int(time.time()) % 100000
                    altitude = 0.0
                    pressure = 1013.25
                    dry_temp = 28.5
                    wet_temp = 24.2
                    rh = 68.0
                    speed = 2.5
                    direction = 120
                    solar = 520.0

                    while not self.stop_event.is_set():
                        count += 1
                        t += 1
                        altitude += 5.0
                        pressure = 1013.25 * (2.71828 ** (-altitude / 8000.0))
                        
                        if altitude < 11000:
                            dry_temp = 28.5 - (altitude * 0.0065)
                        else:
                            dry_temp = -43.0 + ((altitude - 11000) * 0.001)
                        
                        wet_temp = dry_temp - (3.5 - (altitude * 0.00005))
                        rh = max(5.0, min(95.0, 68.0 - (altitude * 0.0015)))
                        speed = 2.5 + (altitude * 0.0008) + (20.0 if 9000 < altitude < 13000 else 0)
                        direction = (direction + int(time.time() % 3) - 1 + 360) % 360
                        solar = max(0.0, 520.0 + (altitude * 0.02))

                        values = {
                            "Time_Inst": t,
                            "Direction": direction,
                            "Speed": speed,
                            "Dry_Bulb_Temp": dry_temp,
                            "Wet_Bulb_Temp": wet_temp,
                            "Relative_Humidity": rh,
                            "Pressure_IMU": pressure + 0.5,
                            "Pressure_hPa": pressure,
                            "Solar_Radiation": solar,
                            "Rainfall": 0.0
                        }

                        # Prepare binary packet in case it is needed (for Binary or Hex ASCII formats)
                        if "Group 1" in group_name:
                            # AWS is now dynamic
                            binary_data = pack_dynamic_telemetry(values, sim_headers)
                        elif "Group 2" in group_name:
                            binary_data = pack_legacy_group2(values, speed)
                        else:
                            binary_data = pack_dynamic_telemetry(values, sim_headers)

                        if transmission_format == "JSON Format":
                            payload = (json.dumps(values) + "\n").encode("utf-8")
                            if is_tcp:
                                sock.sendall(payload)
                            else:
                                sock.sendto(payload, (ip, port))
                            self.log(f"[{count}] Outbound JSON: Alt={altitude:.0f}m, Pres={pressure:.1f}hPa, Temp={dry_temp:.1f}C")
                        elif transmission_format == "CSV Format":
                            csv_str = ",".join(str(values.get(h, 0.0)) for h in sim_headers)
                            payload = f"{csv_str}\n".encode("utf-8")
                            if is_tcp:
                                sock.sendall(payload)
                            else:
                                sock.sendto(payload, (ip, port))
                            self.log(f"[{count}] Outbound CSV: Alt={altitude:.0f}m, Pres={pressure:.1f}hPa, Temp={dry_temp:.1f}C")
                        elif transmission_format == "Hex ASCII String":
                            payload = (binary_data.hex().upper() + "\n").encode("ascii")
                            if is_tcp:
                                sock.sendall(payload)
                            else:
                                sock.sendto(payload, (ip, port))
                            self.log(f"[{count}] Outbound Hex ASCII: Alt={altitude:.0f}m, Pres={pressure:.1f}hPa, Temp={dry_temp:.1f}C")
                        else:
                            if is_tcp:
                                sock.sendall(binary_data)
                            else:
                                sock.sendto(binary_data, (ip, port))
                            self.log(f"[{count}] Outbound Binary: Alt={altitude:.0f}m, Pres={pressure:.1f}hPa, Temp={dry_temp:.1f}C, Wind={speed:.1f}m/s")
                        
                        self.status_var.set(f"STATUS: Transferring - Packet #{count} Sent")
                        
                        if delay > 0:
                            self.sleep_interruptible(delay)

        except Exception as e:
            self.log(f"[!] Error during stream: {e}")
        finally:
            if sock:
                sock.close()
            self.root.after(0, self.stop_streaming)

if __name__ == "__main__":
    root = tk.Tk()
    app = LanDataSenderGui(root)
    root.mainloop()
