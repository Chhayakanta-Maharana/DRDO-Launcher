package main

import (
	"encoding/binary"
	"encoding/hex"
	"errors"
	"math"
)

type DecodedPacket struct {
	Timestamp int64              `json:"timestamp"` // Unix timestamp in ms
	Values    map[string]float64 `json:"values"`
	RawBytes  string             `json:"rawBytes"` // Hex representation
	IsValid   bool               `json:"isValid"`
	Error     string             `json:"error,omitempty"`
}

func ParsePacket(data []byte, cfg AppConfig) (DecodedPacket, error) {
	packet := DecodedPacket{
		Values:   make(map[string]float64),
		RawBytes: hex.EncodeToString(data),
		IsValid:  false,
	}

	expectedSize := CalculateFrameSize(cfg)
	if len(data) != expectedSize {
		packet.Error = "invalid length"
		return packet, errors.New("data length does not match configured frame size")
	}

	idx := 0

	// 1. Verify Sync Header
	if len(cfg.SyncHeader) > 0 {
		syncBytes, err := hex.DecodeString(cfg.SyncHeader)
		if err != nil {
			packet.Error = "invalid sync header config"
			return packet, err
		}
		syncLen := len(syncBytes)
		for i := 0; i < syncLen; i++ {
			if data[idx+i] != syncBytes[i] {
				packet.Error = "sync header mismatch"
				return packet, errors.New("sync header mismatch")
			}
		}
		idx += syncLen
	}

	// 2. Decode parameters
	var isLittle = cfg.ByteOrder == "little"

	for _, p := range cfg.Parameters {
		size := GetDataTypeSize(p.DataType)
		if idx+size > len(data) {
			packet.Error = "out of bounds reading parameter"
			return packet, errors.New("out of bounds reading parameter")
		}
		paramBytes := data[idx : idx+size]
		idx += size

		var rawVal float64

		switch p.DataType {
		case "uint8":
			rawVal = float64(paramBytes[0])
		case "int8":
			rawVal = float64(int8(paramBytes[0]))
		case "uint16":
			if isLittle {
				rawVal = float64(binary.LittleEndian.Uint16(paramBytes))
			} else {
				rawVal = float64(binary.BigEndian.Uint16(paramBytes))
			}
		case "int16":
			if isLittle {
				rawVal = float64(int16(binary.LittleEndian.Uint16(paramBytes)))
			} else {
				rawVal = float64(int16(binary.BigEndian.Uint16(paramBytes)))
			}
		case "uint32":
			if isLittle {
				rawVal = float64(binary.LittleEndian.Uint32(paramBytes))
			} else {
				rawVal = float64(binary.BigEndian.Uint32(paramBytes))
			}
		case "int32":
			if isLittle {
				rawVal = float64(int32(binary.LittleEndian.Uint32(paramBytes)))
			} else {
				rawVal = float64(int32(binary.BigEndian.Uint32(paramBytes)))
			}
		case "float32":
			var bits uint32
			if isLittle {
				bits = binary.LittleEndian.Uint32(paramBytes)
			} else {
				bits = binary.BigEndian.Uint32(paramBytes)
			}
			rawVal = float64(math.Float32frombits(bits))
		case "float64":
			var bits uint64
			if isLittle {
				bits = binary.LittleEndian.Uint64(paramBytes)
			} else {
				bits = binary.BigEndian.Uint64(paramBytes)
			}
			rawVal = math.Float64frombits(bits)
		default:
			rawVal = 0
		}

		// Apply scale and offset
		scaledVal := (rawVal * p.Scale) + p.Offset
		packet.Values[p.Name] = scaledVal
	}

	// 3. Verify Checksum
	if cfg.ChecksumType != "none" {
		checksumLen := 0
		switch cfg.ChecksumType {
		case "checksum8":
			checksumLen = 1
		case "crc16":
			checksumLen = 2
		case "crc32":
			checksumLen = 4
		}

		if idx+checksumLen > len(data) {
			packet.Error = "out of bounds reading checksum"
			return packet, errors.New("out of bounds reading checksum")
		}

		receivedChecksumBytes := data[idx : idx+checksumLen]
		payloadBytes := data[0:idx] // payload is everything before checksum

		switch cfg.ChecksumType {
		case "checksum8":
			expectedChecksum := byte(0)
			for _, b := range payloadBytes {
				expectedChecksum += b
			}
			if receivedChecksumBytes[0] != expectedChecksum {
				packet.Error = "checksum8 mismatch"
				return packet, errors.New("checksum8 mismatch")
			}
		case "crc16":
			expectedChecksum := ComputeCRC16(payloadBytes)
			var receivedChecksum uint16
			if isLittle {
				receivedChecksum = binary.LittleEndian.Uint16(receivedChecksumBytes)
			} else {
				receivedChecksum = binary.BigEndian.Uint16(receivedChecksumBytes)
			}
			if expectedChecksum != receivedChecksum {
				packet.Error = "crc16 mismatch"
				return packet, errors.New("crc16 mismatch")
			}
		case "crc32":
			expectedChecksum := ComputeCRC32(payloadBytes)
			var receivedChecksum uint32
			if isLittle {
				receivedChecksum = binary.LittleEndian.Uint32(receivedChecksumBytes)
			} else {
				receivedChecksum = binary.BigEndian.Uint32(receivedChecksumBytes)
			}
			if expectedChecksum != receivedChecksum {
				packet.Error = "crc32 mismatch"
				return packet, errors.New("crc32 mismatch")
			}
		}
	}

	packet.IsValid = true
	return packet, nil
}

func ComputeCRC16(data []byte) uint16 {
	var crc uint16 = 0xFFFF
	for _, b := range data {
		crc ^= uint16(b) << 8
		for i := 0; i < 8; i++ {
			if (crc & 0x8000) != 0 {
				crc = (crc << 1) ^ 0x1021
			} else {
				crc <<= 1
			}
		}
	}
	return crc
}

func ComputeCRC32(data []byte) uint32 {
	var crc uint32 = 0xFFFFFFFF
	var table [256]uint32
	for i := 0; i < 256; i++ {
		c := uint32(i)
		for j := 0; j < 8; j++ {
			if (c & 1) != 0 {
				c = 0xEDB88320 ^ (c >> 1)
			} else {
				c >>= 1
			}
		}
		table[i] = c
	}

	for _, b := range data {
		crc = table[byte(crc)^b] ^ (crc >> 8)
	}
	return ^crc
}
