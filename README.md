# DRDO Upper Air Sounding System Ground Station Suite

A high-performance, secure, and real-time telemetry decoding, plotting, and ground station suite designed for weather balloon sounding systems. This repository integrates multiple subsystem terminals under a unified architecture featuring RC4-secured UDP transmission and a centralised GUI launcher.

---

## 🛰️ System Architecture Overview

```mermaid
graph TD
    subgraph Transmission / Simulation
        LDS[LAN Data Sender GUI / CLI] -->|RC4 Encrypted Binary| UDP9000[UDP Port 9000]
    end

    subgraph DRDO Unified Station Launcher
        UDP9000 -->|Ingestion & Decryption| LCH[Unified Launcher & Decoder]
        LCH -->|AWS Payload| AWS_PORT[UDP Port 5000]
        LCH -->|VS Payload| VS_PORT[UDP Port 65432]
        LCH -->|UASS Payload| UASS_PORT[UDP Port 8080]
    end

    subgraph Sub-Systems / Terminals
        AWS_PORT --> AWS[AWS Station Terminal]
        VS_PORT --> VS[Visibility Sensor Terminal]
        UASS_PORT --> UASS[UASS Ground Station]
    end
```

### 1. Ingestion, Decryption & Routing (`DRDO_Launcher.py`)
- **Combined Ingestion Engine:** Listens on UDP port `9000` to receive unified telemetry packets transmitted over the local network (LAN).
- **RC4 Decryption:** Secures network streams using an RC4 algorithm keyed with `DRDO_SECRET_KEY_2026_RC4`.
- **Demultiplexing & Dispatch:** Automatically unpacks compound binary frames, isolates component telemetry (AWS, UASS, and Visibility Sensor payloads), and forwards them to their respective local UDP ports.
- **Process Manager:** Launches and monitors the lifecycles of all three underlying sub-system executable terminals (`aws_stationf1 (1).exe`, `UASS_Ground_Station.exe`, `VisibilitySensorApp.exe`).

### 2. LAN Telemetry Transmitter (`lan_data_sender_gui.py`)
- **Dynamic Simulator:** Standardised GUI transmitter that reads data logs (e.g. telemetry, weather profiles) and packs them into compound binary packets matching the expected frame layout.
- **RC4 Encrypter:** Encrypts outgoing packets on the fly before transmitting them over the LAN to the launcher.

### 3. Integrated Sub-Stations
- **AWS Station Terminal:** Decodes and logs automated weather station parameters.
- **Visibility Sensor Terminal:** Real-time visibility calculation and visualization.
- **UASS Ground Station:** Features a Go-based telemetry engine backend and an interactive Next.js web application (or local WebView2 desktop client wrapper) for atmospheric profile analysis, live canvas plotting, parameter mapping, and raw binary inspection.

---

## 🛠️ Sub-System Setup & Execution

### Prerequisites
- **Python** (version 3.8+)
- **Go** (version 1.20+)
- **Node.js** (version 18+)
- **Microsoft Edge WebView2 Runtime** (for running the UASS local desktop client)

### Running the Unified Suite

#### 1. Start the Unified Launcher
Launch the centralised control terminal:
```bash
python DRDO_Launcher.py
```
This GUI will display real-time diagnostic counts, listen for incoming UDP telemetry streams, and allow you to spawn/manage the individual sub-system applications.

#### 2. Start the LAN Telemetry Sender
To simulate and transmit telemetry:
```bash
python lan_data_sender_gui.py
```
Specify the target IP and port (`9000`), select your telemetry source files, and click **Start Transmission** to send RC4-encrypted packets to the launcher.

---

## 💻 Manual Execution of Individual Components

If running or developing components standalone without the unified launcher:

### 1. Go Backend (UASS Engine)
Navigate to the `backend/` directory:
```bash
cd backend
go run .
```
*The backend loads configuration settings from `config.json` / `uass_config.json` and listens on port `5000`.*

### 2. Next.js Web Frontend
Navigate to the `frontend/` directory:
```bash
cd frontend
npm install
npm run dev
```
*Visit `http://localhost:3000` to interact with the web dashboard.*

### 3. WebView2 Desktop Wrapper
To launch the frontend wrapped in a native lightweight desktop frame:
```bash
cd desktop
python app.py
```

---

## 🔒 Security Specifications
- **Encryption Algorithm:** RC4 Stream Cipher
- **Pre-Shared Key:** `DRDO_SECURE_KEY_2026_RC4` (in bytes)
- **Combined Sync Header:** `\xaa\xaa\x55\x55` (4 bytes)
- **Routing Configuration:**
  - Inbound UDP Server: Port `9000`
  - Outbound AWS Stream: Port `5000`
  - Outbound Visibility Sensor Stream: Port `65432`
  - Outbound UASS Stream: Port `8080`

---

## ⚠️ Repository Exclusion Rules
Large compiled files (`.exe`, `.pkg`), PyInstaller intermediate outputs (`build/`, `dist/`), compiled python cache directories (`__pycache__/`), and logs (`logs/`, `*.log`) are ignored by the root [\.gitignore](file:///c:/Users/chhay/OneDrive/Documents/DRDO%20Project/.gitignore) to maintain a clean codebase repository and prevent Git push limits from being exceeded.
