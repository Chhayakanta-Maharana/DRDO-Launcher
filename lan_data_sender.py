#!/usr/bin/env python3
import socket
import time
import sys
import argparse
import struct
import re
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

def calculate_checksum(hex_str):
    # Sum all bytes modulo 256
    total = 0
    for i in range(0, len(hex_str), 2):
        total += int(hex_str[i:i+2], 16)
    return total % 256


def split_line(line):
    # Splits a line by comma if commas exist, otherwise by whitespace
    if ',' in line:
        return [p.strip() for p in line.split(',')]
    else:
        return line.split()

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

def get_uass_txt_records(file_path, follow=False, from_start=True):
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
def parse_single_file(path):
    raw_lines = []
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                c = line.strip()
                if c:
                    raw_lines.append(c)
    except Exception:
        return 'empty', [], 0, []
    if not raw_lines:
        return 'empty', [], 0, []
    is_uass_txt = False
    for line in raw_lines[:25]:
        if "Profile Data:" in line or "Flight Information:" in line or ("MRI" in line and "RI" in line and "Geopot" in line):
            is_uass_txt = True
            break
    if is_uass_txt:
        headers = ["Time_Inst", "geopot", "mri", "Pressure_hPa", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Speed", "Relative_Humidity", "Direction", "Speed_1", "Direction_1", "long", "lat"]
        return 'uass_txt', headers, 0, raw_lines
    first_line = raw_lines[0]
    clean_first = first_line.replace(" ", "").replace(",", "").replace("0x", "")
    is_hex = clean_first.startswith("AA55") or all(c in "0123456789ABCDEFabcdef" for c in clean_first)
    if is_hex:
        return 'hex', [], 0, raw_lines
    if DATETIME_VAL_RE.match(first_line):
        return 'timestamp_val', ["Time_Inst", "Value"], 0, raw_lines
    parts = split_line(first_line)
    is_header = False
    for p in parts:
        try:
            float(p)
        except ValueError:
            is_header = True
            break
    if is_header:
        headers = [normalize_header(h) for h in parts]
        return 'csv', headers, 1, raw_lines
    else:
        headers = [f"Param_{i+1}" for i in range(len(parts))]
        return 'csv', headers, 0, raw_lines


def merge_multiple_files(file_paths):
    merged_data = {}
    all_headers = set()
    for path in file_paths:
        if not os.path.exists(path):
            continue
        file_format, headers, data_start_line, raw_lines = parse_single_file(path)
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

def normalize_header(header):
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
    h = re.sub(r'[^a-zA-Z0-9_]', '_', h_clean)
    h = re.sub(r'_+', '_', h)
    h = h.strip('_')
    if h and h[0].isdigit():
        h = "Param_" + h
    if not h:
        h = "Param"
    return h


def pack_dynamic_telemetry(values, headers):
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


def pack_telemetry(values, group, headers=None):
    if str(group) == "1":
        return pack_legacy_group1(values)
    elif str(group) == "2":
        single_val = values.get("Value", values.get("Speed", 0.0))
        if "Value" not in values and "Speed" not in values:
            for k, v in values.items():
                if k != "Time_Inst":
                    single_val = v
                    break
        return pack_legacy_group2(values, single_val)
    else:
        if headers:
            return pack_dynamic_telemetry(values, headers)
        else:
            sim_headers = ["Time_Inst", "Direction", "Speed", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Relative_Humidity", "Pressure_IMU", "Pressure_hPa", "Solar_Radiation"]
            return pack_dynamic_telemetry(values, sim_headers)


def get_file_lines(file_path, follow=False, from_start=True):
    """
    Generator that yields lines from a file.
    If follow is True, it keeps the file open and tails it live (tail -f style).
    """
    try:
        f = open(file_path, "r")
    except Exception as e:
        print(f"[!] Error opening file {file_path}: {e}")
        return

    # If tailing from end, seek to end of file immediately
    if follow and not from_start:
        f.seek(0, 2)

    try:
        while True:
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

def main():
    parser = argparse.ArgumentParser(description="DRDO UASS LAN Telemetry Stream Ingest Utility")
    parser.add_argument("--ip", required=True, help="IP address of System B running UASS Ground Station")
    parser.add_argument("--port", type=int, default=8080, help="Network port (default: 8080)")
    parser.add_argument("--protocol", choices=["udp", "tcp"], default="udp", help="Network protocol to use (udp/tcp, default: udp)")
    parser.add_argument("--file", help="Path to input text notepad file (.txt or .csv) containing raw hex strings or columns")
    parser.add_argument("--delay", type=float, default=1.0, help="Delay between packets in seconds (default: 1.0s, set to 0.0 for live follow pace)")
    parser.add_argument("--as-text", action="store_true", help="Send hex strings as plain ASCII text rather than binary bytes")
    parser.add_argument("--follow", action="store_true", help="Monitor the notepad file live for appended data (tail -f style)")
    parser.add_argument("--from-end", action="store_true", help="Start live monitoring from the end of the file rather than the beginning")
    parser.add_argument("--group", choices=["1", "2", "3", "4"], help="Target group format (1: AWS Station, 2: Visibility Sensor, 3: UASS Ground Station, 4: Combined Stream)")
    args = parser.parse_args()

    import os
    group = args.group
    if not group and args.file:
        filename_lower = os.path.basename(args.file).lower()
        if "aws" in filename_lower or "input" in filename_lower:
            group = "1"
            print("[*] Auto-detected Group 1 (AWS Station) format from filename.")
        elif "visibility" in filename_lower or "sensor" in filename_lower:
            group = "2"
            print("[*] Auto-detected Group 2 (Visibility Sensor) format from filename.")
        else:
            group = "3"
            print("[*] Defaulted to Group 3 (UASS Ground Station) format.")
    elif not group:
        group = "3"

    if group == "4" and args.port == 8080:
        args.port = 9000
        print("[*] Group 4 selected, setting destination port to 9000.")

    # Create socket based on selected protocol
    is_tcp = args.protocol == "tcp"
    if is_tcp:
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        print(f"[*] Connecting to System B via TCP at {args.ip}:{args.port}...")
        try:
            sock.connect((args.ip, args.port))
            print("[+] TCP Connection established.")
        except Exception as e:
            print(f"[!] TCP Connection failed: {e}")
            sys.exit(1)
    else:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        print(f"[*] Initialized UDP stream socket. Destination: {args.ip}:{args.port}")

    if args.file:
        if group == "4":
            print("[*] Group 4 Combined Mode: Streaming parallel file telemetry...")
            aws_file = "aws_sample_input.txt"
            vs_file = "Visibility Sensor.txt"
            uass_file = args.file if args.file else "generated_profile_data.txt"

            for path_chk in [aws_file, vs_file, uass_file]:
                if not os.path.exists(path_chk):
                    print(f"[!] Warning: Combined sub-file not found: {path_chk}")

            aws_lines = [l.strip() for l in open(aws_file).readlines() if l.strip()] if os.path.exists(aws_file) else []
            vs_lines = [l.strip() for l in open(vs_file).readlines() if l.strip()] if os.path.exists(vs_file) else []
            uass_lines = [l.strip() for l in open(uass_file).readlines() if l.strip()] if os.path.exists(uass_file) else []

            aws_hdrs = [normalize_header(h) for h in split_line(aws_lines[0])] if aws_lines else []
            vs_hdrs = ["Value"]
            uass_hdrs = [normalize_header(h) for h in split_line(uass_lines[0])] if uass_lines else []

            aws_idx = 1 if aws_lines and ("time" in aws_lines[0].lower() or "inst" in aws_lines[0].lower()) else 0
            vs_idx = 1 if vs_lines and ("time" in vs_lines[0].lower() or "val" in vs_lines[0].lower()) else 0
            uass_idx = 1 if uass_lines and ("time" in uass_lines[0].lower() or "inst" in uass_lines[0].lower()) else 0

            aws_start = aws_idx
            vs_start = vs_idx
            uass_start = uass_idx

            count = 0
            try:
                while True:
                    aws_vals = {}
                    if aws_lines:
                        if aws_idx >= len(aws_lines):
                            aws_idx = aws_start
                        line = aws_lines[aws_idx]
                        aws_idx += 1
                        parts = split_line(line)
                        if parts and aws_hdrs:
                            for idx, h in enumerate(aws_hdrs):
                                try:
                                    aws_vals[h] = float(parts[idx]) if idx < len(parts) else 0.0
                                except ValueError:
                                    aws_vals[h] = 0.0

                    vs_vals = {}
                    if vs_lines:
                        if vs_idx >= len(vs_lines):
                            vs_idx = vs_start
                        line = vs_lines[vs_idx]
                        vs_idx += 1
                        if DATETIME_VAL_RE.match(line):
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

                    uass_vals = {}
                    if uass_lines:
                        if uass_idx >= len(uass_lines):
                            uass_idx = uass_start
                        line = uass_lines[uass_idx]
                        uass_idx += 1
                        parts = split_line(line)
                        if parts and uass_hdrs:
                            for idx, h in enumerate(uass_hdrs):
                                try:
                                    uass_vals[h] = float(parts[idx]) if idx < len(parts) else 0.0
                                except ValueError:
                                    uass_vals[h] = 0.0

                    if not aws_vals and not vs_vals and not uass_vals:
                        break

                    aws_bytes = pack_legacy_group1(aws_vals) if aws_vals else b''
                    vs_bytes = pack_legacy_group2(vs_vals, vs_vals.get("Value", vs_vals.get("Speed", 0.0))) if vs_vals else b''
                    if not uass_hdrs:
                        uass_hdrs = ["Time_Inst", "Direction", "Speed", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Relative_Humidity", "Pressure_IMU", "Pressure_hPa", "Solar_Radiation"]
                    uass_bytes = pack_dynamic_telemetry(uass_vals, uass_hdrs) if uass_vals else b''

                    sync = b'\xaa\xaa\x55\x55'
                    lengths = struct.pack("<HHH", len(aws_bytes), len(vs_bytes), len(uass_bytes))
                    payload = aws_bytes + vs_bytes + uass_bytes
                    encrypted_payload = rc4_crypt(payload, DRDO_SECRET_KEY)
                    frame_data = sync + lengths + encrypted_payload
                    checksum = sum(frame_data) % 256
                    combined_frame = frame_data + struct.pack("B", checksum)

                    if is_tcp:
                        sock.sendall(combined_frame)
                    else:
                        sock.sendto(combined_frame, (args.ip, args.port))
                    count += 1
                    print(f"[{count}] Sent Combined Frame: AWS={len(aws_bytes)}B, VS={len(vs_bytes)}B, UASS={len(uass_bytes)}B")

                    if args.delay > 0:
                        time.sleep(args.delay)
            except KeyboardInterrupt:
                print("\n[*] Tailing stopped by user.")
        else:
            file_paths = []
            if ";" in args.file:
                file_paths = [p.strip() for p in args.file.split(";") if p.strip()]
                print(f"[*] Reading from {len(file_paths)} multiple files.")
            elif os.path.isdir(args.file):
                try:
                    for f in os.listdir(args.file):
                        if f.endswith(".txt") or f.endswith(".csv"):
                            file_paths.append(os.path.join(args.file, f))
                    print(f"[*] Reading directory '{args.file}' ({len(file_paths)} files found).")
                except Exception as e:
                    print(f"[!] Error listing directory: {e}")
                    sys.exit(1)
            else:
                file_paths = [args.file]

            if not file_paths:
                print("[!] No files found to send.")
                sys.exit(1)

            is_merged = len(file_paths) > 1 or os.path.isdir(args.file)

            if is_merged:
                print(f"[+] Merging and streaming parameters from {len(file_paths)} files...")
                headers, _ = merge_multiple_files(file_paths)
                if not headers:
                    print("[!] No headers or records found in files.")
                    sys.exit(1)
                print(f"[+] Merged headers: {', '.join(headers)}")

                sent_timestamps = set()
                count = 0
                
                try:
                    while True:
                        if os.path.isdir(args.file):
                            file_paths = []
                            try:
                                for f in os.listdir(args.file):
                                    if f.endswith(".txt") or f.endswith(".csv"):
                                        file_paths.append(os.path.join(args.file, f))
                            except Exception:
                                pass

                        headers, records = merge_multiple_files(file_paths)
                        new_records = [r for r in records if r.get("Time_Inst") not in sent_timestamps]

                        if not new_records:
                            if args.follow:
                                time.sleep(1.0)
                                continue
                            else:
                                break

                        for values in new_records:
                            count += 1
                            t_val = values.get("Time_Inst", 0)
                            sent_timestamps.add(t_val)

                            binary_data = pack_dynamic_telemetry(values, headers)

                            try:
                                if args.as_text:
                                    payload = (binary_data.hex().upper() + "\n").encode("ascii")
                                    if is_tcp:
                                        sock.sendall(payload)
                                    else:
                                        sock.sendto(payload, (args.ip, args.port))
                                    print(f"[{count}] Sent Hex ASCII: {binary_data.hex().upper()[:40]}...")
                                else:
                                    if is_tcp:
                                        sock.sendall(binary_data)
                                    else:
                                        sock.sendto(binary_data, (args.ip, args.port))
                                    log_parts = [f"{h}={values.get(h):.2f}" for h in headers if h in ("Time_Inst", "Pressure_hPa", "Dry_Bulb_Temp", "Relative_Humidity", "Solar_Radiation")]
                                    print(f"[{count}] Sent Merged Frame: {', '.join(log_parts)}...")
                            except Exception as e:
                                print(f"[!] Error sending merged row: {e}")

                            if args.delay > 0:
                                time.sleep(args.delay)

                        if not args.follow:
                            break

                except KeyboardInterrupt:
                    print("\n[*] Tailing stopped by user.")
                print(f"[+] Finished streaming {count} merged packets.")

            else:
                print(f"[*] Reading telemetry stream from file: {args.file} (Follow Mode: {args.follow})")
                
                # Open file once to inspect the first non-empty line for formatting detection
                first_line = ""
                try:
                    with open(args.file, "r") as f:
                        for line in f:
                            if line.strip():
                                first_line = line.strip()
                                break
                except Exception as e:
                    print(f"[!] Error inspecting file headers: {e}")
                    sys.exit(1)

                if not first_line:
                    print("[!] File is empty.")
                    sys.exit(1)

                # Detect format (Hex vs CSV vs UASS Text Profile vs Timestamp-Value)
                is_hex = True
                is_timestamp_val = False
                is_uass_txt = False
                
                try:
                    with open(args.file, "r", encoding="utf-8", errors="ignore") as f:
                        for _ in range(25):
                            line = f.readline()
                            if not line:
                                break
                            if "Profile Data:" in line or "Flight Information:" in line or ("MRI" in line and "RI" in line and "Geopot" in line):
                                is_uass_txt = True
                                break
                except Exception:
                    pass

                clean_first = first_line.replace(" ", "").replace(",", "")
                if is_uass_txt:
                    is_hex = False
                    is_timestamp_val = False
                    print("[+] Auto-detected format: UASS Custom Notepad Text Profile")
                    headers = ["Time_Inst", "geopot", "mri", "Pressure_hPa", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Speed", "Relative_Humidity", "Direction", "Speed_1", "Direction_1", "long", "lat"]
                elif clean_first.startswith("AA55") or all(c in "0123456789ABCDEFabcdef" for c in clean_first):
                    is_hex = True
                    print("[+] Auto-detected format: Hexadecimal Raw Frame String List")
                elif DATETIME_VAL_RE.match(first_line):
                    is_hex = False
                    is_timestamp_val = True
                    print("[+] Auto-detected format: Timestamp-Value CSV Data (YYYY-MM-DD HH:MM:SS, Value)")
                else:
                    is_hex = False
                    print("[+] Auto-detected format: CSV Column Telemetry Data")
                    # Parse headers
                    headers = [normalize_header(h) for h in split_line(first_line)]

                count = 0
                if is_uass_txt:
                    record_generator = get_uass_txt_records(args.file, follow=args.follow, from_start=not args.from_end)
                    try:
                        for values in record_generator:
                            try:
                                binary_data = pack_dynamic_telemetry(values, headers)
                                if args.as_text:
                                    payload = (binary_data.hex().upper() + "\n").encode("ascii")
                                    if is_tcp:
                                        sock.sendall(payload)
                                    else:
                                        sock.sendto(payload, (args.ip, args.port))
                                    print(f"[{count+1}] Sent Hex ASCII: {binary_data.hex().upper()[:40]}...")
                                else:
                                    if is_tcp:
                                        sock.sendall(binary_data)
                                    else:
                                        sock.sendto(binary_data, (args.ip, args.port))
                                    print(f"[{count+1}] Sent Binary Frame: Time={values.get('Time_Inst')}, P={values.get('Pressure_hPa')}, T={values.get('Dry_Bulb_Temp')}")
                                count += 1
                            except Exception as e:
                                print(f"[!] Error packing/sending UASS row: {e}")
                            
                            if args.delay > 0:
                                time.sleep(args.delay)
                    except KeyboardInterrupt:
                        print("\n[*] Tailing stopped by user.")
                else:
                    line_generator = get_file_lines(args.file, follow=args.follow, from_start=not args.from_end)
                    try:
                        if is_hex:
                            for line in line_generator:
                                clean_line = line.replace(" ", "").replace(",", "").replace("0x", "")
                                try:
                                    if args.as_text:
                                        payload = clean_line.encode("ascii")
                                        if is_tcp:
                                            sock.sendall(payload + b"\n")
                                        else:
                                            sock.sendto(payload, (args.ip, args.port))
                                        count += 1
                                        print(f"[{count}] Sent hex line as ASCII: {clean_line[:40]}...")
                                    else:
                                        binary_data = bytes.fromhex(clean_line)
                                        if is_tcp:
                                            sock.sendall(binary_data)
                                        else:
                                            sock.sendto(binary_data, (args.ip, args.port))
                                        count += 1
                                        print(f"[{count}] Sent hex line as binary: {clean_line[:40]}...")
                                except ValueError:
                                    print(f"[!] Skipping invalid hex line: {line}")
                                
                                if args.delay > 0:
                                    time.sleep(args.delay)
                        elif is_timestamp_val:
                            for line in line_generator:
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
                                    print(f"[!] Skip invalid timestamp-value line: {line} ({e})")
                                    continue

                                try:
                                    if args.as_text:
                                        payload = f"{line}\n".encode("ascii")
                                        if is_tcp:
                                            sock.sendall(payload)
                                        else:
                                            sock.sendto(payload, (args.ip, args.port))
                                        count += 1
                                        print(f"[{count}] Sent line as ASCII: {line}")
                                    else:
                                        values = {
                                            "Time_Inst": timestamp_sec,
                                            "Direction": 0,
                                            "Speed": val,
                                            "Dry_Bulb_Temp": val,
                                            "Wet_Bulb_Temp": val,
                                            "Relative_Humidity": val,
                                            "Pressure_IMU": val,
                                            "Pressure_hPa": val,
                                            "Solar_Radiation": val,
                                            "Rainfall": 0.0
                                        }
                                        binary_data = pack_telemetry(values, group, ["Time_Inst", "Value"])
                                        if is_tcp:
                                            sock.sendall(binary_data)
                                        else:
                                            sock.sendto(binary_data, (args.ip, args.port))
                                        count += 1
                                        print(f"[{count}] Packed & Sent: Time={timestamp_sec}, Value={val}")
                                except Exception as e:
                                    print(f"[!] Error packing Timestamp-Value line: {e}")
                                
                                if args.delay > 0:
                                    time.sleep(args.delay)
                        else:
                            is_header_row = True
                            for line in line_generator:
                                if is_header_row and not args.from_end:
                                    if "Time" in line or "Inst" in line:
                                        is_header_row = False
                                        continue
                                is_header_row = False

                                parts = split_line(line)
                                if parts:
                                    values = {}
                                    for idx, h in enumerate(headers):
                                        try:
                                            if idx < len(parts):
                                                values[h] = float(parts[idx])
                                            else:
                                                values[h] = 0.0
                                        except (ValueError, IndexError):
                                            values[h] = 0.0

                                    try:
                                        binary_data = pack_telemetry(values, group, headers)
                                        if is_tcp:
                                            sock.sendall(binary_data)
                                        else:
                                            sock.sendto(binary_data, (args.ip, args.port))
                                        count += 1
                                        print(f"[{count}] Packed & Sent CSV row: Time={values.get('Time_Inst')}, DryTemp={values.get('Dry_Bulb_Temp')}, Pres={values.get('Pressure_hPa')}")
                                    except Exception as e:
                                        print(f"[!] Error packing CSV row: {e}")
                                
                                if args.delay > 0:
                                    time.sleep(args.delay)
                    except KeyboardInterrupt:
                        print("\n[*] Tailing stopped by user.")

    else:
        if group == "4":
            print("[*] Group 4 Combined Mode: Streaming parallel simulated telemetry...")
            count = 0
            t = int(time.time()) % 100000
            
            # Simulated states
            altitude = 0.0
            pressure = 1013.25
            dry_temp = 28.5
            wet_temp = 24.2
            rh = 68.0
            speed = 2.5
            direction = 120
            solar = 520.0

            try:
                while True:
                    count += 1
                    t += 1
                    
                    # Balloon rises at ~5 m/s
                    altitude += 5.0
                    pressure = 1013.25 * struct.unpack("f", struct.pack("f", 2.71828 ** (-altitude / 8000.0)))[0]
                    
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

                    aws_bytes = pack_legacy_group1(values)
                    vs_bytes = pack_legacy_group2(values, speed)
                    uass_bytes = pack_dynamic_telemetry(values, ["Time_Inst", "Direction", "Speed", "Dry_Bulb_Temp", "Wet_Bulb_Temp", "Relative_Humidity", "Pressure_IMU", "Pressure_hPa", "Solar_Radiation"])

                    # Combined Frame
                    sync = b'\xaa\xaa\x55\x55'
                    lengths = struct.pack("<HHH", len(aws_bytes), len(vs_bytes), len(uass_bytes))
                    payload = aws_bytes + vs_bytes + uass_bytes
                    frame_data = sync + lengths + payload
                    checksum = sum(frame_data) % 256
                    combined_frame = frame_data + struct.pack("B", checksum)

                    if is_tcp:
                        sock.sendall(combined_frame)
                    else:
                        sock.sendto(combined_frame, (args.ip, args.port))
                    
                    print(f"[{count}] Sent Combined Sim Frame: AWS={len(aws_bytes)}B, VS={len(vs_bytes)}B, UASS={len(uass_bytes)}B")
                    if args.delay > 0:
                        time.sleep(args.delay)
                    
            except KeyboardInterrupt:
                print("\n[*] LAN Telemetry Stream sender stopped by user.")
        else:
            print("[*] No input file specified. Operating in LIVE BALLOON SOUNDING SIMULATOR mode.")
            print("[*] Emulating a real weather sounding ascent to verify LAN interface connection...")
            
            count = 0
            t = int(time.time()) % 100000
            
            # Simulated states
            altitude = 0.0
            pressure = 1013.25
            dry_temp = 28.5
            wet_temp = 24.2
            rh = 68.0
            speed = 2.5
            direction = 120
            solar = 520.0

            try:
                while True:
                    count += 1
                    t += 1
                    
                    # Balloon rises at ~5 m/s
                    altitude += 5.0
                    pressure = 1013.25 * struct.unpack("f", struct.pack("f", 2.71828 ** (-altitude / 8000.0)))[0]
                    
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

                    binary_data = pack_telemetry(values, group)
                    if is_tcp:
                        sock.sendall(binary_data)
                    else:
                        sock.sendto(binary_data, (args.ip, args.port))
                    
                    print(f"[{count}] Outbound: Alt={altitude:.0f}m, Pres={pressure:.1f}hPa, Temp={dry_temp:.1f}C, Wind={speed:.1f}m/s @ {direction}°")
                    if args.delay > 0:
                        time.sleep(args.delay)
                
            except KeyboardInterrupt:
                print("\n[*] LAN Telemetry Stream sender stopped by user.")

if __name__ == "__main__":
    main()
