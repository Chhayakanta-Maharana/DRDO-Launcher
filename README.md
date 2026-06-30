# DRDO Upper Air Sounding System Ground Station Terminal

A high-performance, real-time telemetry decoding, plotting, and frame configuration suite designed for weather balloon sounding systems. This system is built with a decoupled architecture featuring a **Go-based telemetry engine** backend and a **Next.js interactive dashboard** frontend.

---

## 🛰️ System Architecture Overview

```mermaid
graph TD
    subgraph Sounding Hardware
        A[Weather Balloon Sensors] -->|Binary Frames| B[Transmitter]
    end

    subgraph Ground Station
        B -->|Serial / Network / File / Sim| C[Go Telemetry Backend]
        C -->|JSON API & WebSockets| D[Next.js Interactive Dashboard]
    end

    subgraph Backend Pipeline
        C1[Telemetry Ingestion] --> C2[Binary Unpacker / Parser]
        C2 --> C3[Real-time Websocket Broadcaster]
        C2 --> C4[Dynamic CSV Log Rotator]
    end
```

### 1. Telemetry Processing Engine (Go Backend)
- **Modular Data Sources:** Support for high-fidelity `SimulatorSource` (simulates realistic barometric expansion, atmospheric temperature drops, and solar radiation fluctuations), `TCPSource` (network telemetry streams), `SerialSource` (connects directly to hardware COM ports), and `FileSource` (log replays).
- **Dynamic Binary Unpacking:** A flexible parsing engine that reads parameters, data types (`uint8` through `float64`), byte ordering (Little/Big Endian), and scale/offset values from a central configuration schema.
- **Data Integrity & Verification:** Supports configurable verification headers (Sync Words) and checksum algorithms (Checksum8, CRC16, CRC32).
- **Auto-rotating CSV Logging:** Dynamically rotates CSV column headers when the frame schema is modified mid-stream, ensuring telemetry data logs are always structurally correct.

### 2. Live Dashboard & Terminal Terminal (Next.js Frontend)
- **High-Performance Plotting:** Custom HTML5 Canvas real-time multi-line line chart with auto-scaling Y-axis, frame pausing, and glowing telemetry dot overlays.
- **Dynamic Frame Configurator:** Interactive table editor to visually reorder, add, or delete packet fields, customize scale and offset calculations, change Endianness, and adjust sync headers.
- **Binary Inspector & Hover Highlighter:** Color-coded packet parser that highlights individual bytes in the raw hex payload on parameter hover, showcasing exactly which bytes represent which telemetry metrics.
- **Debug Hex Injector:** Interactive debug utility to manually inject raw hex strings into the parsing pipeline.

---

## 🛠️ Installation & Setup

### Prerequisites
- **Go** (version 1.20+)
- **Node.js** (version 18+)

---

### Step 1: Start the Go Backend
1. Open a terminal and navigate to the `backend/` directory:
   ```bash
   cd backend
   ```
2. Build and run the server:
   ```bash
   go run .
   ```
   *The backend will boot up, loading settings from `config.json` and listening on port **`5000`**.*

---

### Step 2: Start the Next.js Frontend
1. Open a second terminal and navigate to the `frontend/` directory:
   ```bash
   cd frontend
   ```
2. Install frontend dependencies:
   ```bash
   npm install
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```
4. Open your browser and navigate to **`http://localhost:3000`** to view the ground station dashboard.

---

## 💻 Feature Guides

### 1. Ingestion Control
- Use the **Source Link** sidebar on the Dashboard page to switch between data inputs:
  - **Simulator:** Runs a realistic 1Hz atmospheric weather balloon simulation.
  - **Serial:** Captures active telemetry from microcontrollers over physical or virtual COM ports.
  - **TCP Socket:** Ingests network packet streams over customizable host/port endpoints.
  - **Binary File:** Replays raw telemetry files at a rate-limited speed.
- Click **Start Stream** to start capture and begin logging raw packets to a dynamically generated file in `backend/logs/telemetry_YYYYMMDD_HHMMSS.csv`.

### 2. Live Parameter & Canvas Plotting
- The **Telemetry Parameters** panel lists decoded variables alongside live scaling. Values flash green upon successful parsing.
- Select parameters in the **Plot Parameter Selectors** grid to overlay them on the canvas chart. Use the **Pause Graph** button to freeze rendering for manual inspection.

### 3. Dynamic Frame Config Editor
- Open the **Frame Config Editor** tab to modify the packet layout:
  - Change the **Sync Header** word (e.g. `AA55`), the **Byte Endianness**, or the **Verification Checksum**.
  - Reorder parameters using the **Up/Down** buttons, adjust data scales/offsets, or add custom fields.
  - Click **Apply & Save** to persist configuration changes. The backend parser and CSV logger will automatically rebuild and reload.

### 4. Raw Byte Inspector
- Open the **Binary Packet Inspector** tab.
- Hover over parameters in the **Byte Range Parser** sidebar to highlight their corresponding byte ranges in the active hex grid.
- Manually test custom hex payloads by pasting a hex sequence into the **Hex Packets Injector** and clicking **Inject Frame**.
