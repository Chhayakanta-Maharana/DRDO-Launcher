package main

import (
	"context"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"go.bug.st/serial"
	"github.com/gorilla/websocket"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true // Allow CORS for frontend
	},
}

type ControlRequest struct {
	Action string `json:"action"` // start, stop
}

type Server struct {
	configMgr *ConfigManager
	clients   map[*websocket.Conn]bool
	clientsMu sync.Mutex
	broadcast chan DecodedPacket

	// Telemetry capture state
	source       InputSource
	sourceCancel context.CancelFunc
	sourceMu     sync.Mutex
	
	isCapturing  bool
	captureError string
	packetCount  int
	startTime    time.Time

	// CSV Logger state
	csvFile   *os.File
	csvWriter *csv.Writer
	csvPath   string
	csvMu     sync.Mutex

	// Desktop static serving
	staticDir string
}

func NewServer(cm *ConfigManager, staticDir string) *Server {
	return &Server{
		configMgr: cm,
		clients:   make(map[*websocket.Conn]bool),
		broadcast: make(chan DecodedPacket, 100),
		staticDir: staticDir,
	}
}

func (s *Server) StartTelemetry(cfg AppConfig) error {
	s.sourceMu.Lock()

	if s.isCapturing {
		s.stopTelemetryUnlocked()
	}

	ctx, cancel := context.WithCancel(context.Background())
	s.sourceCancel = cancel

	dataChan := make(chan []byte, 100)
	errChan := make(chan error, 10)

	switch cfg.Connection.Type {
	case "simulator":
		s.source = NewSimulatorSource(cfg)
	case "file":
		s.source = NewFileSource(cfg, cfg.Connection.FilePath)
	case "tcp":
		s.source = NewTCPSource(cfg, cfg.Connection.NetworkHost, cfg.Connection.NetworkPort)
	case "udp":
		s.source = NewUDPSource(cfg, cfg.Connection.NetworkHost, cfg.Connection.NetworkPort)
	case "serial":
		s.source = NewSerialSource(cfg, cfg.Connection.SerialPort, cfg.Connection.SerialBaud)
	default:
		s.sourceMu.Unlock()
		return fmt.Errorf("unknown connection type: %s", cfg.Connection.Type)
	}

	s.isCapturing = true
	s.captureError = ""
	s.packetCount = 0
	s.startTime = time.Now()

	// Initialize CSV log
	err := s.initCSVLogger(cfg)
	if err != nil {
		log.Printf("Warning: failed to start CSV logging: %v", err)
	}

	// Start data generator / reader
	go s.source.Start(ctx, dataChan, errChan)

	// Start packet processing pipeline
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case rawData := <-dataChan:
				// If length doesn't match, attempt to reload config from disk
				expectedSize := CalculateFrameSize(cfg)
				if len(rawData) != expectedSize {
					if err := s.configMgr.Load(); err == nil {
						reloadedCfg := s.configMgr.GetConfig()
						newExpectedSize := CalculateFrameSize(reloadedCfg)
						if len(rawData) == newExpectedSize {
							cfg = reloadedCfg
							s.broadcastConfig(cfg)
							log.Printf("[Server] Dynamic Config Reload: Detected packet size %d match. Configuration updated.", len(rawData))
						}
					}
				}

				packet, err := ParsePacket(rawData, cfg)
				packet.Timestamp = time.Now().UnixNano() / int64(time.Millisecond)
				
				if err != nil {
					packet.IsValid = false
					packet.Error = err.Error()
				} else {
					s.packetCount++
					// Log to CSV if valid
					s.logToCSV(cfg, packet)
				}

				// Broadcast to all websocket connections
				s.broadcastPacket(packet)

			case err := <-errChan:
				s.sourceMu.Lock()
				s.captureError = err.Error()
				s.sourceMu.Unlock()
				s.broadcastStatus()
			}
		}
	}()

	s.sourceMu.Unlock()
	s.broadcastStatus()
	return nil
}

func (s *Server) StopTelemetry() {
	s.sourceMu.Lock()
	s.stopTelemetryUnlocked()
	s.sourceMu.Unlock()
	s.broadcastStatus()
}

func (s *Server) stopTelemetryUnlocked() {
	if !s.isCapturing {
		return
	}
	if s.sourceCancel != nil {
		s.sourceCancel()
	}
	if s.source != nil {
		s.source.Stop()
	}
	s.isCapturing = false
	s.closeCSVLogger()
}

// CSV logger helpers
func (s *Server) initCSVLogger(cfg AppConfig) error {
	s.csvMu.Lock()
	defer s.csvMu.Unlock()

	s.closeCSVLoggerUnlocked()

	// Create directory logs/
	err := os.MkdirAll("logs", os.ModePerm)
	if err != nil {
		return err
	}

	fileName := fmt.Sprintf("telemetry_%s.csv", time.Now().Format("20060102_150405"))
	s.csvPath = filepath.Join("logs", fileName)

	file, err := os.Create(s.csvPath)
	if err != nil {
		return err
	}
	s.csvFile = file
	s.csvWriter = csv.NewWriter(file)

	// Write CSV Header: Timestamp, RawBytes, IsValid, [Params...]
	header := []string{"Timestamp", "RawBytes", "IsValid", "Error"}
	for _, p := range cfg.Parameters {
		if p.Mode != "ignore" {
			header = append(header, fmt.Sprintf("%s (%s)", p.Name, p.Unit))
		}
	}

	err = s.csvWriter.Write(header)
	if err != nil {
		return err
	}
	s.csvWriter.Flush()
	return nil
}

func (s *Server) logToCSV(cfg AppConfig, packet DecodedPacket) {
	s.csvMu.Lock()
	defer s.csvMu.Unlock()

	if s.csvWriter == nil {
		return
	}

	tStr := time.Unix(0, packet.Timestamp*int64(time.Millisecond)).Format(time.RFC3339Nano)
	row := []string{
		tStr,
		packet.RawBytes,
		fmt.Sprintf("%t", packet.IsValid),
		packet.Error,
	}

	for _, p := range cfg.Parameters {
		if p.Mode != "ignore" {
			if val, exists := packet.Values[p.Name]; exists {
				row = append(row, fmt.Sprintf("%.4f", val))
			} else {
				row = append(row, "")
			}
		}
	}

	s.csvWriter.Write(row)
	s.csvWriter.Flush()
}

func (s *Server) closeCSVLogger() {
	s.csvMu.Lock()
	defer s.csvMu.Unlock()
	s.closeCSVLoggerUnlocked()
}

func (s *Server) closeCSVLoggerUnlocked() {
	if s.csvWriter != nil {
		s.csvWriter.Flush()
		s.csvWriter = nil
	}
	if s.csvFile != nil {
		s.csvFile.Close()
		s.csvFile = nil
	}
}

// Websocket broadcasting
func (s *Server) broadcastPacket(p DecodedPacket) {
	s.clientsMu.Lock()
	defer s.clientsMu.Unlock()

	msg, err := json.Marshal(map[string]interface{}{
		"type":    "data",
		"payload": p,
	})
	if err != nil {
		return
	}

	for client := range s.clients {
		err := client.WriteMessage(websocket.TextMessage, msg)
		if err != nil {
			client.Close()
			delete(s.clients, client)
		}
	}
}

func (s *Server) broadcastStatus() {
	s.clientsMu.Lock()
	defer s.clientsMu.Unlock()

	s.sourceMu.Lock()
	status := map[string]interface{}{
		"isCapturing":  s.isCapturing,
		"captureError": s.captureError,
		"packetCount":  s.packetCount,
		"startTime":    s.startTime,
		"csvPath":      s.csvPath,
	}
	s.sourceMu.Unlock()

	msg, err := json.Marshal(map[string]interface{}{
		"type":    "status",
		"payload": status,
	})
	if err != nil {
		return
	}

	for client := range s.clients {
		client.WriteMessage(websocket.TextMessage, msg)
	}
}

func (s *Server) broadcastConfig(cfg AppConfig) {
	s.clientsMu.Lock()
	defer s.clientsMu.Unlock()

	msg, err := json.Marshal(map[string]interface{}{
		"type":    "config",
		"payload": cfg,
	})
	if err != nil {
		return
	}

	for client := range s.clients {
		client.WriteMessage(websocket.TextMessage, msg)
	}
}

// HTTP API Handlers
func (s *Server) SetupRoutes() {
	http.HandleFunc("/api/config", s.handleConfig)
	http.HandleFunc("/api/ports", s.handlePorts)
	http.HandleFunc("/api/control", s.handleControl)
	http.HandleFunc("/api/status", s.handleStatus)
	http.HandleFunc("/ws", s.handleWebSocket)
	
	// Add simple static file server for simulation output
	http.HandleFunc("/api/log-path", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Content-Type", "application/json")
		s.csvMu.Lock()
		json.NewEncoder(w).Encode(map[string]string{"path": s.csvPath})
		s.csvMu.Unlock()
	})

	http.HandleFunc("/api/download-csv", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		s.csvMu.Lock()
		path := s.csvPath
		s.csvMu.Unlock()

		if path == "" {
			http.Error(w, "No active CSV log file is currently writing.", http.StatusNotFound)
			return
		}

		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%s", filepath.Base(path)))
		w.Header().Set("Content-Type", "text/csv")
		http.ServeFile(w, r, path)
	})

	// Serve static frontend files if staticDir is configured
	if s.staticDir != "" {
		log.Printf("Serving static frontend files from: %s", s.staticDir)
		
		// Create a file server for static files
		fileServer := http.FileServer(http.Dir(s.staticDir))
		
		// Fallback handler to support index.html and SPA if needed, 
		// but since we only have index.html, we can just check if file exists, 
		// otherwise serve index.html, or simply use a custom handler.
		http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			// Resolve the path relative to staticDir
			path := filepath.Join(s.staticDir, r.URL.Path)
			
			// Check if file exists and is not a directory
			info, err := os.Stat(path)
			if err != nil || info.IsDir() {
				// Fallback to index.html for root or missing routes
				http.ServeFile(w, r, filepath.Join(s.staticDir, "index.html"))
				return
			}
			
			// Otherwise serve the file
			fileServer.ServeHTTP(w, r)
		})
	}
}

func (s *Server) handleConfig(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")

	if r.Method == http.MethodOptions {
		return
	}

	if r.Method == http.MethodGet {
		cfg := s.configMgr.GetConfig()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(cfg)
		return
	}

	if r.Method == http.MethodPost {
		var cfg AppConfig
		err := json.NewDecoder(r.Body).Decode(&cfg)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		// Save configuration
		err = s.configMgr.Save(cfg)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		// Re-trigger telemetry capture with new frame structure if active
		s.sourceMu.Lock()
		active := s.isCapturing
		s.sourceMu.Unlock()
		
		if active {
			err = s.StartTelemetry(cfg)
			if err != nil {
				s.sourceMu.Lock()
				s.captureError = fmt.Sprintf("failed to restart on new config: %v", err)
				s.sourceMu.Unlock()
			}
		}

		// Broadcast new configuration layout to all connected UI clients
		s.broadcastConfig(cfg)

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"status": "success"})
		return
	}

	http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
}

func (s *Server) handlePorts(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	ports, err := serial.GetPortsList()
	if err != nil {
		// return empty list
		ports = []string{}
	}

	json.NewEncoder(w).Encode(ports)
}

func (s *Server) handleStatus(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Content-Type", "application/json")

	s.sourceMu.Lock()
	status := map[string]interface{}{
		"isCapturing":  s.isCapturing,
		"captureError": s.captureError,
		"packetCount":  s.packetCount,
		"startTime":    s.startTime,
		"csvPath":      s.csvPath,
	}
	s.sourceMu.Unlock()

	json.NewEncoder(w).Encode(status)
}

func (s *Server) handleControl(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")

	if r.Method == http.MethodOptions {
		return
	}

	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req ControlRequest
	err := json.NewDecoder(r.Body).Decode(&req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	cfg := s.configMgr.GetConfig()

	if req.Action == "start" {
		err = s.StartTelemetry(cfg)
		if err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}
	} else if req.Action == "stop" {
		s.StopTelemetry()
	} else if req.Action == "send_hex" {
		// Mock hex sending is supported via WebSocket channel
	} else {
		http.Error(w, "invalid action", http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"status": "success"})
}

func (s *Server) handleWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("websocket upgrade error: %v", err)
		return
	}

	s.clientsMu.Lock()
	s.clients[conn] = true
	s.clientsMu.Unlock()

	// Send initial status and config
	cfg := s.configMgr.GetConfig()
	cfgMsg, _ := json.Marshal(map[string]interface{}{
		"type":    "config",
		"payload": cfg,
	})
	conn.WriteMessage(websocket.TextMessage, cfgMsg)
	
	s.sourceMu.Lock()
	status := map[string]interface{}{
		"isCapturing":  s.isCapturing,
		"captureError": s.captureError,
		"packetCount":  s.packetCount,
		"startTime":    s.startTime,
		"csvPath":      s.csvPath,
	}
	s.sourceMu.Unlock()
	statusMsg, _ := json.Marshal(map[string]interface{}{
		"type":    "status",
		"payload": status,
	})
	conn.WriteMessage(websocket.TextMessage, statusMsg)

	// Keep connection alive, listen for messages or disconnects
	go func() {
		defer func() {
			s.clientsMu.Lock()
			delete(s.clients, conn)
			s.clientsMu.Unlock()
			conn.Close()
		}()

		for {
			_, msg, err := conn.ReadMessage()
			if err != nil {
				break
			}
			
			// Handle custom user-injected packets for real-time testing!
			var wsMsg map[string]interface{}
			if err := json.Unmarshal(msg, &wsMsg); err == nil {
				if wsMsg["type"] == "inject_hex" {
					hexStr, _ := wsMsg["payload"].(string)
					bytesData, err := hex.DecodeString(hexStr)
					if err == nil {
						cfg := s.configMgr.GetConfig()
						packet, err := ParsePacket(bytesData, cfg)
						packet.Timestamp = time.Now().UnixNano() / int64(time.Millisecond)
						if err != nil {
							packet.IsValid = false
							packet.Error = err.Error()
						}
						s.broadcastPacket(packet)
					}
				}
			}
		}
	}()
}
