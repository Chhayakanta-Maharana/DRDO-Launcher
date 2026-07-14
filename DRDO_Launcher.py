#!/usr/bin/env python3
"""
DRDO Unified Station Launcher
==============================================
Integrates:
  - Custom Frame Decoder  (UDP 9000 receiver)
  - AWS Station App       (aws_stationf1 (1).exe)
  - UASS Ground Station   (UASS_Ground_Station.exe)
  - Visibility Sensor App (VisibilitySensorApp.exe)

Architecture:
  LAN Sender -> UDP 9000 -> [This Launcher Decoder]
                               |-> AWS payload  -> aws_stationf1 (1).exe  (UDP 5000)
                               |-> VS  payload  -> VisibilitySensorApp.exe (UDP 65432)
                               |-> UASS payload -> UASS_Ground_Station.exe  (UDP 8080)
"""

import os
import sys
import time
import struct
import socket
import threading
import subprocess
import tkinter as tk
from tkinter import ttk, messagebox
from datetime import datetime

# Path Resolution
# Path Resolution
if getattr(sys, 'frozen', False):
    EXE_DIR = os.path.dirname(sys.executable)
    BUNDLE_DIR = getattr(sys, '_MEIPASS', EXE_DIR)
else:
    EXE_DIR = os.path.dirname(os.path.abspath(__file__))
    BUNDLE_DIR = EXE_DIR

def find_exe(candidates):
    # Try searching in bundled temp directory first
    for c in candidates:
        name = os.path.basename(c)
        full = os.path.join(BUNDLE_DIR, name)
        if os.path.exists(full):
            return full
    # Fallback to normal lookup paths
    for c in candidates:
        full = os.path.join(EXE_DIR, c) if not os.path.isabs(c) else c
        if os.path.exists(full):
            return full
    return None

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

AWS_EXE  = find_exe([
    "aws_stationf1 (1).exe",
    r"DRDO1\DRDO1\aws_stationf1 (1).exe",
    r"c:\Users\chhay\OneDrive\Documents\DRDO Project\DRDO1\DRDO1\aws_stationf1 (1).exe",
])
UASS_EXE = find_exe([
    "UASS_Ground_Station.exe",
    r"dist\UASS_Ground_Station.exe",
    r"c:\Users\chhay\OneDrive\Documents\DRDO Project\dist\UASS_Ground_Station.exe",
])
VS_EXE   = find_exe([
    "VisibilitySensorApp.exe",
    r"p-2\phase1\VisibilitySensorApp.exe",
    r"c:\Users\chhay\OneDrive\Documents\DRDO Project\p-2\phase1\VisibilitySensorApp.exe",
])

# Shared State
COMBINED_SYNC   = b'\xaa\xaa\x55\x55'
LISTEN_PORT     = 9000
AWS_ROUTE_PORT  = 5000
VS_ROUTE_PORT   = 65432
UASS_ROUTE_PORT = 8080

stop_event = threading.Event()
stats = {
    "total_frames":   0,
    "aws_routed":     0,
    "vs_routed":      0,
    "uass_routed":    0,
    "errors":         0,
    "last_frame":     "Never",
    "decoder_status": "Stopped",
}
app_processes = {"aws": None, "vs": None, "uass": None}

# Shared Telemetry State for dashboard rendering
live_telemetry_data = {
    "aws": "No data received yet",
    "vs": "No data received yet",
    "uass": "No data received yet"
}

TYPE_SIZE = {"uint8": 1, "int8": 1, "uint16": 2, "int16": 2, "uint32": 4, "int32": 4, "float32": 4, "float64": 8}
TYPE_FORMAT_MAP = {"uint8": "B", "int8": "b", "uint16": "H", "int16": "h", "uint32": "I", "int32": "i", "float32": "f", "float64": "d"}

import json

def load_uass_params():
    config_path = os.path.join(EXE_DIR, "uass_config.json")
    if not os.path.exists(config_path):
        config_path = os.path.join(EXE_DIR, "dist", "uass_config.json")
    if os.path.exists(config_path):
        try:
            with open(config_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data.get("parameters", [])
        except Exception:
            pass
    return [
        {"name": "Time_Inst", "dataType": "uint32"},
        {"name": "Direction", "dataType": "uint16"},
        {"name": "Speed", "dataType": "float32"},
        {"name": "Dry_Bulb_Temp", "dataType": "float32"},
        {"name": "Wet_Bulb_Temp", "dataType": "float32"},
        {"name": "Relative_Humidity", "dataType": "float32"},
        {"name": "Pressure_IMU", "dataType": "float32"},
        {"name": "Pressure_hPa", "dataType": "float32"},
        {"name": "Solar_Radiation", "dataType": "float32"}
    ]

def load_aws_params():
    config_path = os.path.join(EXE_DIR, "DRDO1", "DRDO1", "aws_station_config.json")
    if os.path.exists(config_path):
        try:
            with open(config_path, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data.get("parameters", [])
        except Exception:
            pass
    return [
        {"name": "Time_Inst", "dataType": "uint32"},
        {"name": "Direction", "dataType": "uint16"},
        {"name": "Speed", "dataType": "uint16", "scale": 0.1},
        {"name": "Dry Bulb Temp", "dataType": "int16", "scale": 0.1},
        {"name": "Wet Bulb Temp", "dataType": "int16", "scale": 0.1},
        {"name": "Rel. Humidity", "dataType": "uint16", "scale": 0.1},
        {"name": "Solar Radiation", "dataType": "uint16", "scale": 1.0},
        {"name": "Rainfall", "dataType": "uint16", "scale": 0.1},
        {"name": "Pressure (hPa)", "dataType": "uint32", "scale": 0.01}
    ]

def decode_payload(payload, params):
    offset = 0
    if len(payload) >= 2 and (payload[0:2] == b'\xaa\x55' or payload[0:2] == b'\x55\xaa'):
        offset = 2
    parsed = {}
    try:
        for p in params:
            if not p.get("enabled", True):
                continue
            dt = p.get("dataType", "float32")
            sz = TYPE_SIZE.get(dt, 4)
            if offset + sz > len(payload):
                break
            fmt = TYPE_FORMAT_MAP.get(dt, "f")
            val = struct.unpack(f"<{fmt}", payload[offset:offset + sz])[0]
            scale = p.get("scale", 1.0)
            offs = p.get("offset", 0.0)
            val = round((val * scale) + offs, 2)
            parsed[p["name"]] = val
            offset += sz
    except Exception:
        pass
    return parsed

def decode_vs_payload(payload):
    offset = 0
    if len(payload) >= 2 and (payload[0:2] == b'\xaa\x55' or payload[0:2] == b'\x55\xaa'):
        offset = 2
    parsed = {}
    try:
        if len(payload) >= offset + 10:
            time_inst = struct.unpack("<I", payload[offset:offset+4])[0]
            val = struct.unpack("<f", payload[offset+6:offset+10])[0]
            parsed["Time_Inst"] = time_inst
            parsed["Visibility"] = round(val, 2)
    except Exception:
        pass
    return parsed


# Custom Frame Decoder Thread (UDP)
def run_udp_decoder():
    stats["decoder_status"] = "Starting..."
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.bind(("0.0.0.0", LISTEN_PORT))
        sock.settimeout(1.0)
        send_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        stats["decoder_status"] = f"Listening on TCP/UDP :{LISTEN_PORT}"

        while not stop_event.is_set():
            try:
                data, addr = sock.recvfrom(65535)
                if len(data) < 11:
                    continue
                if data[0:4] != COMBINED_SYNC:
                    continue
                if sum(data[:-1]) % 256 != data[-1]:
                    stats["errors"] += 1
                    continue

                aws_len, vs_len, uass_len = struct.unpack("<HHH", data[4:10])
                if len(data) != 4 + 6 + aws_len + vs_len + uass_len + 1:
                    stats["errors"] += 1
                    continue

                encrypted_payload = data[10 : 10 + aws_len + vs_len + uass_len]
                decrypted_payload = rc4_crypt(encrypted_payload, DRDO_SECRET_KEY)
                idx = 0
                aws_payload  = decrypted_payload[idx: idx + aws_len];  idx += aws_len
                vs_payload   = decrypted_payload[idx: idx + vs_len];   idx += vs_len
                uass_payload = decrypted_payload[idx: idx + uass_len]

                if aws_len > 0:
                    send_sock.sendto(aws_payload,  ("127.0.0.1", AWS_ROUTE_PORT))
                    stats["aws_routed"] += 1
                    aws_params = load_aws_params()
                    parsed = decode_payload(aws_payload, aws_params)
                    if parsed:
                        live_telemetry_data["aws"] = f"Decoded {len(parsed)} params:\n" + ", ".join([f"{k}={v}" for k, v in parsed.items()])
                    else:
                        live_telemetry_data["aws"] = f"Routing {len(aws_payload)} bytes"
                if vs_len > 0:
                    send_sock.sendto(vs_payload,   ("127.0.0.1", VS_ROUTE_PORT))
                    stats["vs_routed"] += 1
                    parsed = decode_vs_payload(vs_payload)
                    if parsed:
                        live_telemetry_data["vs"] = f"Decoded {len(parsed)} params:\n" + ", ".join([f"{k}={v}" for k, v in parsed.items()])
                    else:
                        live_telemetry_data["vs"] = f"Routing {len(vs_payload)} bytes"
                if uass_len > 0:
                    send_sock.sendto(uass_payload, ("127.0.0.1", UASS_ROUTE_PORT))
                    stats["uass_routed"] += 1
                    uass_params = load_uass_params()
                    parsed = decode_payload(uass_payload, uass_params)
                    if parsed:
                        live_telemetry_data["uass"] = f"Decoded {len(parsed)} params:\n" + ", ".join([f"{k}={v}" for k, v in parsed.items()])
                    else:
                        live_telemetry_data["uass"] = f"Routing {len(uass_payload)} bytes"

                stats["total_frames"] += 1
                stats["last_frame"] = datetime.now().strftime("%H:%M:%S")

            except socket.timeout:
                continue
            except Exception:
                stats["errors"] += 1

        sock.close()
        send_sock.close()
    except Exception as ex:
        stats["decoder_status"] = f"UDP Error: {ex}"
    finally:
        stats["decoder_status"] = "Stopped"


# Custom Frame Decoder Thread (TCP)
def run_tcp_decoder():
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("0.0.0.0", LISTEN_PORT))
        sock.listen(5)
        sock.settimeout(1.0)
        send_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        
        while not stop_event.is_set():
            try:
                client_sock, client_addr = sock.accept()
                client_sock.settimeout(1.0)
                try:
                    sync_state = b''
                    while not stop_event.is_set():
                        b = client_sock.recv(1)
                        if not b:
                            break
                        sync_state += b
                        if len(sync_state) > 4:
                            sync_state = sync_state[1:]
                        if sync_state == COMBINED_SYNC:
                            # Read subheader (6 bytes)
                            sub_header = b''
                            while len(sub_header) < 6 and not stop_event.is_set():
                                chunk = client_sock.recv(6 - len(sub_header))
                                if not chunk:
                                    break
                                sub_header += chunk
                            if len(sub_header) < 6:
                                break
                            
                            aws_len, vs_len, uass_len = struct.unpack("<HHH", sub_header)
                            
                            # Read payload + 1 byte checksum
                            payload_len = aws_len + vs_len + uass_len + 1
                            payload = b''
                            while len(payload) < payload_len and not stop_event.is_set():
                                chunk = client_sock.recv(payload_len - len(payload))
                                if not chunk:
                                    break
                                payload += chunk
                            if len(payload) < payload_len:
                                break
                                
                            full_frame = COMBINED_SYNC + sub_header + payload
                            
                            # Validate checksum
                            if sum(full_frame[:-1]) % 256 != full_frame[-1]:
                                stats["errors"] += 1
                                continue
                                
                            encrypted_payload = payload[:-1]
                            decrypted_payload = rc4_crypt(encrypted_payload, DRDO_SECRET_KEY)
                            idx = 0
                            aws_payload  = decrypted_payload[idx: idx + aws_len];  idx += aws_len
                            vs_payload   = decrypted_payload[idx: idx + vs_len];   idx += vs_len
                            uass_payload = decrypted_payload[idx: idx + uass_len]
                            
                            # Route raw payloads to local apps
                            if aws_len > 0:
                                send_sock.sendto(aws_payload,  ("127.0.0.1", AWS_ROUTE_PORT))
                                stats["aws_routed"] += 1
                                aws_params = load_aws_params()
                                parsed = decode_payload(aws_payload, aws_params)
                                if parsed:
                                    live_telemetry_data["aws"] = f"Decoded {len(parsed)} params:\n" + ", ".join([f"{k}={v}" for k, v in parsed.items()])
                                else:
                                    live_telemetry_data["aws"] = f"Routing {len(aws_payload)} bytes"
                                    
                            if vs_len > 0:
                                send_sock.sendto(vs_payload,   ("127.0.0.1", VS_ROUTE_PORT))
                                stats["vs_routed"] += 1
                                parsed = decode_vs_payload(vs_payload)
                                if parsed:
                                    live_telemetry_data["vs"] = f"Decoded {len(parsed)} params:\n" + ", ".join([f"{k}={v}" for k, v in parsed.items()])
                                else:
                                    live_telemetry_data["vs"] = f"Routing {len(vs_payload)} bytes"
                                    
                            if uass_len > 0:
                                send_sock.sendto(uass_payload, ("127.0.0.1", UASS_ROUTE_PORT))
                                stats["uass_routed"] += 1
                                uass_params = load_uass_params()
                                parsed = decode_payload(uass_payload, uass_params)
                                if parsed:
                                    live_telemetry_data["uass"] = f"Decoded {len(parsed)} params:\n" + ", ".join([f"{k}={v}" for k, v in parsed.items()])
                                else:
                                    live_telemetry_data["uass"] = f"Routing {len(uass_payload)} bytes"
                                    
                            stats["total_frames"] += 1
                            stats["last_frame"] = datetime.now().strftime("%H:%M:%S")
                except Exception:
                    stats["errors"] += 1
                finally:
                    client_sock.close()
            except socket.timeout:
                continue
            except Exception:
                stats["errors"] += 1
        sock.close()
        send_sock.close()
    except Exception as ex:
        stats["decoder_status"] = f"TCP Error: {ex}"


def run_config_receiver():
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.bind(("0.0.0.0", 9001))
        sock.settimeout(1.0)
        
        while not stop_event.is_set():
            try:
                data, addr = sock.recvfrom(65535)
                try:
                    payload = json.loads(data.decode('utf-8'))
                    app_port = payload.get("app_port")
                    cfg = payload.get("config")
                    if app_port and cfg:
                        # 1. Update config files on disk directly to persist the layout change
                        port_num = int(app_port)
                        
                        # Force networkPort to match the launcher's fixed routing ports
                        if "connection" in cfg:
                            if port_num == 5000:
                                cfg["connection"]["networkPort"] = UASS_ROUTE_PORT
                            elif port_num == 5001:
                                cfg["connection"]["networkPort"] = AWS_ROUTE_PORT

                        if port_num == 5000:
                            uass_cfg_path = os.path.join(EXE_DIR, "uass_config.json")
                            uass_cfg_path_dist = os.path.join(EXE_DIR, "dist", "uass_config.json")
                            try:
                                with open(uass_cfg_path, "w", encoding="utf-8") as f:
                                    json.dump(cfg, f, indent=2)
                                os.makedirs(os.path.dirname(uass_cfg_path_dist), exist_ok=True)
                                with open(uass_cfg_path_dist, "w", encoding="utf-8") as f:
                                    json.dump(cfg, f, indent=2)
                                print(f"[+] Launcher synced and saved UASS configuration directly to disk: {uass_cfg_path}")
                            except Exception as disk_err:
                                print(f"[-] Failed to write UASS config to disk: {disk_err}")
                        elif port_num == 5001:
                            aws_cfg_path = os.path.join(EXE_DIR, "DRDO1", "DRDO1", "aws_station_config.json")
                            try:
                                os.makedirs(os.path.dirname(aws_cfg_path), exist_ok=True)
                                with open(aws_cfg_path, "w", encoding="utf-8") as f:
                                    json.dump(cfg, f, indent=2)
                                print(f"[+] Launcher synced and saved AWS configuration directly to disk: {aws_cfg_path}")
                            except Exception as disk_err:
                                print(f"[-] Failed to write AWS config to disk: {disk_err}")

                        # 2. Forward local config sync over TCP localhost to the active web server
                        import urllib.request
                        url = f"http://127.0.0.1:{app_port}/api/config"
                        req = urllib.request.Request(
                            url, 
                            data=json.dumps(cfg).encode('utf-8'),
                            headers={'Content-Type': 'application/json'},
                            method='POST'
                        )
                        try:
                            with urllib.request.urlopen(req, timeout=1.0) as resp:
                                _ = resp.read()
                            print(f"[+] Launcher routed UDP configuration update to localhost:{app_port}")
                        except Exception as route_err:
                            print(f"[*] App at localhost:{app_port} is offline or unreachable: {route_err}")
                except Exception as e:
                    print(f"[-] Error processing launcher UDP config: {e}")
            except socket.timeout:
                continue
            except Exception:
                continue
        sock.close()
    except Exception as e:
        print(f"Launcher config receiver error: {e}")


# App Process Helpers
def launch_app(key, exe_path):
    if not exe_path or not os.path.exists(exe_path):
        return False, f"Not found: {exe_path}"
    proc = app_processes.get(key)
    if proc and proc.poll() is None:
        return True, "Already running"
    try:
        startupinfo = None
        if os.name == 'nt':
            startupinfo = subprocess.STARTUPINFO()
        
        env = os.environ.copy()
        env["DRDO_WORKSPACE_DIR"] = EXE_DIR
        p = subprocess.Popen([exe_path], startupinfo=startupinfo,
                             cwd=os.path.dirname(exe_path), env=env)
        app_processes[key] = p
        return True, "Launched successfully"
    except Exception as ex:
        return False, str(ex)

def stop_app(key):
    proc = app_processes.get(key)
    if proc and proc.poll() is None:
        proc.terminate()

def is_running(key):
    proc = app_processes.get(key)
    return proc is not None and proc.poll() is None


# Premium Dark-Themed Dashboard GUI
class DRDOLauncherApp:
    C = {
        "bg":     "#07111e",
        "side":   "#0a1828",
        "card":   "#0d1f35",
        "accent": "#00f0ff",
        "acc2":   "#0080ff",
        "green":  "#00ff88",
        "red":    "#ff4060",
        "yellow": "#ffd700",
        "text":   "#c8e8ff",
        "muted":  "#4a7090",
        "border": "#1a3a5c",
    }

    def __init__(self, root):
        self.root = root
        self.root.title("DRDO Unified Station Launcher")
        self.root.configure(bg=self.C["bg"])
        self.root.geometry("1100x680")
        self.root.minsize(900, 560)
        self.card_refs = {}
        self.stat_labels = {}
        self._build_ui()
        self._start_decoder()
        self._start_config_receiver()
        self._schedule_refresh()

    def _lbl(self, parent, text, fg=None, bg=None, font=None, **kw):
        return tk.Label(parent, text=text,
                        fg=fg or self.C["text"],
                        bg=bg or self.C["bg"],
                        font=font or ("Courier New", 9), **kw)

    def _build_ui(self):
        C = self.C

        # Header
        hdr = tk.Frame(self.root, bg="#050d18", height=52)
        hdr.pack(fill="x")
        hdr.pack_propagate(False)
        self._lbl(hdr, "⬡  DRDO UNIFIED STATION LAUNCHER",
                  fg=C["accent"], bg="#050d18",
                  font=("Courier New", 13, "bold")).pack(side="left", padx=20, pady=14)
        self.clock_lbl = self._lbl(hdr, "", fg=C["muted"], bg="#050d18")
        self.clock_lbl.pack(side="right", padx=20)

        # Body
        body = tk.Frame(self.root, bg=C["bg"])
        body.pack(fill="both", expand=True, padx=10, pady=10)

        # LEFT sidebar
        sidebar = tk.Frame(body, bg=C["side"], width=270)
        sidebar.pack(side="left", fill="y", padx=(0, 10))
        sidebar.pack_propagate(False)
        self._build_sidebar(sidebar)

        # RIGHT content
        right = tk.Frame(body, bg=C["bg"])
        right.pack(side="left", fill="both", expand=True)
        self._build_content(right)

    def _build_sidebar(self, parent):
        C = self.C
        self._lbl(parent, "FRAME DECODER", fg=C["accent"], bg=C["side"],
                  font=("Courier New", 10, "bold")).pack(pady=(14, 4))
        tk.Frame(parent, bg=C["border"], height=1).pack(fill="x", padx=8, pady=4)

        self.dec_dot = self._lbl(parent, "●", fg=C["red"], bg=C["side"],
                                  font=("Arial", 16))
        self.dec_dot.pack(pady=(10, 2))
        self.dec_status_lbl = self._lbl(parent, "Stopped", fg=C["text"],
                                         bg=C["side"], wraplength=240, justify="center")
        self.dec_status_lbl.pack()

        tk.Frame(parent, bg=C["border"], height=1).pack(fill="x", padx=8, pady=10)

        for label_text, attr, color in [
            ("Total Frames",  "stat_total",  C["accent"]),
            ("AWS Routed",    "stat_aws",    "#00c8ff"),
            ("VS Routed",     "stat_vs",     C["green"]),
            ("UASS Routed",   "stat_uass",   C["yellow"]),
            ("Errors",        "stat_errors", C["red"]),
            ("Last Frame",    "stat_last",   C["muted"]),
        ]:
            row = tk.Frame(parent, bg=C["side"])
            row.pack(fill="x", padx=14, pady=2)
            self._lbl(row, label_text, fg=C["muted"], bg=C["side"],
                      width=13, anchor="w").pack(side="left")
            lbl = self._lbl(row, "0", fg=color, bg=C["side"],
                            font=("Courier New", 9, "bold"))
            lbl.pack(side="right")
            self.stat_labels[attr] = lbl

        tk.Frame(parent, bg=C["border"], height=1).pack(fill="x", padx=8, pady=12)

        tk.Button(parent, text="▶  START ALL APPS",
                  bg=C["acc2"], fg="white", font=("Courier New", 9, "bold"),
                  relief="flat", pady=8, cursor="hand2",
                  command=self._start_all).pack(fill="x", padx=14, pady=3)
        tk.Button(parent, text="■  STOP ALL APPS",
                  bg=C["border"], fg=C["text"], font=("Courier New", 9, "bold"),
                  relief="flat", pady=8, cursor="hand2",
                  command=self._stop_all).pack(fill="x", padx=14, pady=3)

    def _build_content(self, parent):
        C = self.C
        self._lbl(parent, "TELEMETRY ROUTING ARCHITECTURE",
                  fg=C["muted"], font=("Courier New", 8, "bold")).pack(anchor="w", pady=(0, 4))

        arch = tk.Frame(parent, bg=C["card"])
        arch.pack(fill="x", pady=(0, 8))
        self._lbl(arch,
                  "  LAN Sender ──► UDP :9000 ──► [Launcher Decoder] "
                  "──► AWS :5000  │  VS :65432  │  UASS :8080",
                  fg=C["accent"], bg=C["card"], font=("Courier New", 8)).pack(pady=7)

        cards_area = tk.Frame(parent, bg=C["bg"])
        cards_area.pack(fill="both", expand=True)

        apps = [
            ("aws",  "Automatic Weather Station (AWS)",  "aws_stationf1 (1).exe",   AWS_EXE,  ":5000",  "#00c8ff"),
            ("vs",   "Visibility Sensor App (VS)",        "VisibilitySensorApp.exe", VS_EXE,   ":65432", "#00ff88"),
            ("uass", "Upper Air Sounding System (UASS)", "UASS_Ground_Station.exe",  UASS_EXE, ":8080",  "#ffd700"),
        ]
        for key, title, exename, exepath, port, color in apps:
            self._build_card(cards_area, key, title, exename, exepath, port, color)

        # Log panel
        log_frm = tk.Frame(parent, bg=C["card"], height=100)
        log_frm.pack(fill="x", side="bottom", pady=(6, 0))
        log_frm.pack_propagate(False)
        self._lbl(log_frm, "  SYSTEM LOG", fg=C["muted"], bg=C["card"],
                  font=("Courier New", 7, "bold")).pack(anchor="w", padx=6, pady=(4, 0))
        self.log_box = tk.Text(log_frm, bg=C["card"], fg=C["text"],
                                font=("Courier New", 7), relief="flat",
                                state="disabled", wrap="word")
        self.log_box.pack(fill="both", expand=True, padx=6, pady=(0, 4))
        self.log_box.tag_config("info",  foreground=C["accent"])
        self.log_box.tag_config("ok",    foreground=C["green"])
        self.log_box.tag_config("err",   foreground=C["red"])
        self.log_box.tag_config("warn",  foreground=C["yellow"])

    def _build_card(self, parent, key, title, exename, exepath, port, color):
        C = self.C
        outer = tk.Frame(parent, bg=C["border"], pady=1)
        outer.pack(fill="x", pady=4)
        card = tk.Frame(outer, bg=C["card"])
        card.pack(fill="x", padx=1, pady=1)

        tk.Frame(card, bg=color, width=4).pack(side="left", fill="y")

        inner = tk.Frame(card, bg=C["card"])
        inner.pack(side="left", fill="both", expand=True, padx=12, pady=10)

        top = tk.Frame(inner, bg=C["card"])
        top.pack(fill="x")
        self._lbl(top, title, fg=color, bg=C["card"],
                  font=("Courier New", 10, "bold")).pack(side="left")

        dot = self._lbl(top, "●", fg=C["red"], bg=C["card"], font=("Arial", 12))
        dot.pack(side="right", padx=4)
        status = self._lbl(top, "Not Running", fg=C["muted"], bg=C["card"],
                           font=("Courier New", 7))
        status.pack(side="right", padx=4)

        self._lbl(inner, f"  {exename}  →  Port {port}",
                  fg=C["muted"], bg=C["card"],
                  font=("Courier New", 7)).pack(anchor="w", pady=(2, 2))

        found_text = exepath if exepath else "⚠  NOT FOUND – place next to launcher"
        self._lbl(inner, found_text,
                  fg=C["muted"] if exepath else C["red"], bg=C["card"],
                  font=("Courier New", 7), wraplength=560, anchor="w").pack(anchor="w")

        btn_row = tk.Frame(inner, bg=C["card"])
        btn_row.pack(fill="x", pady=(8, 0))
        tk.Button(btn_row, text="▶ Launch", bg=color, fg="#07111e",
                  font=("Courier New", 8, "bold"), relief="flat",
                  padx=12, pady=4, cursor="hand2",
                  command=lambda k=key, p=exepath: self._launch(k, p)
                  ).pack(side="left", padx=(0, 6))
        tk.Button(btn_row, text="■ Stop", bg=C["border"], fg=C["text"],
                  font=("Courier New", 8, "bold"), relief="flat",
                  padx=12, pady=4, cursor="hand2",
                  command=lambda k=key: self._stop(k)
                  ).pack(side="left")

        # Live parameters label
        val_lbl = self._lbl(inner, "Telemetry: No data received yet",
                            fg=C["muted"], bg=C["card"],
                            font=("Courier New", 7), justify="left", anchor="w",
                            wraplength=650)
        val_lbl.pack(anchor="w", pady=(8, 0))

        self.card_refs[key] = {"dot": dot, "status": status, "val_lbl": val_lbl}

    def _log(self, msg, tag="info"):
        ts = datetime.now().strftime("%H:%M:%S")
        self.log_box.configure(state="normal")
        self.log_box.insert("end", f"[{ts}]  {msg}\n", tag)
        self.log_box.see("end")
        self.log_box.configure(state="disabled")

    def _start_decoder(self):
        threading.Thread(target=run_udp_decoder, daemon=True).start()
        threading.Thread(target=run_tcp_decoder, daemon=True).start()
        self._log(f"Decoders started – listening on TCP & UDP :{LISTEN_PORT}", "info")

    def _start_config_receiver(self):
        threading.Thread(target=run_config_receiver, daemon=True).start()
        self._log("UDP Config Sync Receiver started – listening on UDP :9001", "info")

    def _start_all(self):
        for key, exe in [("aws", AWS_EXE), ("vs", VS_EXE), ("uass", UASS_EXE)]:
            ok, msg = launch_app(key, exe)
            self._log(f"[{key.upper()}] {msg}", "ok" if ok else "err")

    def _stop_all(self):
        for key in ("aws", "vs", "uass"):
            stop_app(key)
        self._log("All applications stopped.", "warn")

    def _launch(self, key, exe):
        ok, msg = launch_app(key, exe)
        self._log(f"[{key.upper()}] {msg}", "ok" if ok else "err")

    def _stop(self, key):
        stop_app(key)
        self._log(f"[{key.upper()}] Stopped.", "warn")

    def _schedule_refresh(self):
        self._refresh()
        self.root.after(800, self._schedule_refresh)

    def _refresh(self):
        C = self.C
        self.clock_lbl.config(text=datetime.now().strftime("%Y-%m-%d  %H:%M:%S"))

        d = stats["decoder_status"]
        live = "Listening" in d
        self.dec_dot.config(fg=C["green"] if live else C["red"])
        self.dec_status_lbl.config(text=d)

        self.stat_labels["stat_total"].config(text=str(stats["total_frames"]))
        self.stat_labels["stat_aws"].config(text=str(stats["aws_routed"]))
        self.stat_labels["stat_vs"].config(text=str(stats["vs_routed"]))
        self.stat_labels["stat_uass"].config(text=str(stats["uass_routed"]))
        self.stat_labels["stat_errors"].config(
            text=str(stats["errors"]),
            fg=C["red"] if stats["errors"] > 0 else C["accent"])
        self.stat_labels["stat_last"].config(text=stats["last_frame"])

        for key, refs in self.card_refs.items():
            running = is_running(key)
            refs["dot"].config(fg=C["green"] if running else C["red"])
            refs["status"].config(
                text="Running ●" if running else "Not Running",
                fg=C["green"] if running else C["muted"])
            
            t_data = live_telemetry_data.get(key, "No data received yet")
            if "Decoded" in t_data:
                refs["val_lbl"].config(text=t_data, fg=C["green"])
            else:
                refs["val_lbl"].config(text=t_data, fg=C["muted"])

    def on_close(self):
        stop_event.set()
        self._stop_all()
        self.root.after(400, self.root.destroy)


def main():
    root = tk.Tk()
    app = DRDOLauncherApp(root)
    root.protocol("WM_DELETE_WINDOW", app.on_close)
    root.mainloop()


if __name__ == "__main__":
    main()
