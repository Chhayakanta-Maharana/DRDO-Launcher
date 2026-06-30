package main

import (
	"log"
	"net/http"
)

// CORS Middleware wrapper
func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusOK)
			return
		}
		
		next.ServeHTTP(w, r)
	})
}

func main() {
	// Initialize Config Manager
	configPath := "config.json"
	cm, err := NewConfigManager(configPath, func(newCfg AppConfig) {
		log.Printf("Frame configuration updated: %d parameters defined, Byte Order: %s", len(newCfg.Parameters), newCfg.ByteOrder)
	})
	if err != nil {
		log.Fatalf("Failed to initialize configuration: %v", err)
	}

	log.Printf("Loaded frame configuration. Sync Header: %s, Checksum: %s", cm.GetConfig().SyncHeader, cm.GetConfig().ChecksumType)

	// Initialize Telemetry Server
	server := NewServer(cm)
	server.SetupRoutes()

	// Wrap mux with CORS middleware
	handler := corsMiddleware(http.DefaultServeMux)

	port := "5000"
	log.Printf("UASS Telemetry Backend starting on http://localhost:%s", port)
	log.Printf("WebSocket endpoints available at ws://localhost:%s/ws", port)
	log.Printf("REST API endpoints available at http://localhost:%s/api/...", port)
	
	// Start server
	if err := http.ListenAndServe(":"+port, handler); err != nil {
		log.Fatalf("HTTP server failed to start: %v", err)
	}
}
