package main

import (
	"encoding/json"
	"io/ioutil"
	"os"
	"sync"
)

type Parameter struct {
	Name     string  `json:"name"`
	DataType string  `json:"dataType"` // uint8, int8, uint16, int16, uint32, int32, float32, float64
	Unit     string  `json:"unit"`
	Scale    float64 `json:"scale"`
	Offset   float64 `json:"offset"`
	Mode     string  `json:"mode"` // both, display, plot, ignore
}

type ConnectionSettings struct {
	Type        string `json:"type"` // simulator, serial, tcp, file
	SerialPort  string `json:"serialPort"`
	SerialBaud  int    `json:"serialBaud"`
	NetworkHost string `json:"networkHost"`
	NetworkPort int    `json:"networkPort"`
	FilePath    string `json:"filePath"`
}

type AppConfig struct {
	SyncHeader   string             `json:"syncHeader"`   // Hex string, e.g. "AA55"
	ChecksumType string             `json:"checksumType"` // none, checksum8, crc16, crc32
	ByteOrder    string             `json:"byteOrder"`    // big, little
	Parameters   []Parameter        `json:"parameters"`
	Connection   ConnectionSettings `json:"connection"`
}

type ConfigManager struct {
	mu         sync.RWMutex
	filePath   string
	current    AppConfig
	onChangeFn func(AppConfig)
}

func NewConfigManager(filePath string, onChange func(AppConfig)) (*ConfigManager, error) {
	cm := &ConfigManager{
		filePath:   filePath,
		onChangeFn: onChange,
	}
	err := cm.Load()
	if err != nil {
		return nil, err
	}
	return cm, nil
}

func (cm *ConfigManager) Load() error {
	cm.mu.Lock()
	defer cm.mu.Unlock()

	if _, err := os.Stat(cm.filePath); os.IsNotExist(err) {
		// If file doesn't exist, we will use default structure (already written by tool or hardcoded here)
		// But since we write config.json before starting, it should exist.
	}

	data, err := ioutil.ReadFile(cm.filePath)
	if err != nil {
		return err
	}

	var cfg AppConfig
	err = json.Unmarshal(data, &cfg)
	if err != nil {
		return err
	}

	cm.current = cfg
	return nil
}

func (cm *ConfigManager) Save(cfg AppConfig) error {
	cm.mu.Lock()
	defer cm.mu.Unlock()

	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}

	err = ioutil.WriteFile(cm.filePath, data, 0644)
	if err != nil {
		return err
	}

	cm.current = cfg
	if cm.onChangeFn != nil {
		go cm.onChangeFn(cfg)
	}
	return nil
}

func (cm *ConfigManager) GetConfig() AppConfig {
	cm.mu.RLock()
	defer cm.mu.RUnlock()
	return cm.current
}

func GetDataTypeSize(dataType string) int {
	switch dataType {
	case "uint8", "int8":
		return 1
	case "uint16", "int16":
		return 2
	case "uint32", "int32", "float32":
		return 4
	case "float64":
		return 8
	default:
		return 4 // default fallback
	}
}

func CalculateFrameSize(cfg AppConfig) int {
	// Frame size = sync header size + sum of all param sizes + checksum size
	size := 0
	// 1. Sync Header size
	if len(cfg.SyncHeader) > 0 {
		size += len(cfg.SyncHeader) / 2
	}
	// 2. Parameters size
	for _, p := range cfg.Parameters {
		size += GetDataTypeSize(p.DataType)
	}
	// 3. Checksum size
	switch cfg.ChecksumType {
	case "checksum8":
		size += 1
	case "crc16":
		size += 2
	case "crc32":
		size += 4
	}
	return size
}
