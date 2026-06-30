package main

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"math"
	"math/rand"
	"time"
)

type Simulator struct {
	timeInst    uint32
	baseTemp    float64
	humidity    float64
	pressure    float64
	direction   uint16
	speed       float64
	radiation   float64
	rainfall    float64
	randomSource *rand.Rand
}

func NewSimulator() *Simulator {
	return &Simulator{
		timeInst:    0,
		baseTemp:    28.5,
		humidity:    65.0,
		pressure:    1013.25, // MSL pressure in hPa
		direction:   180,
		speed:       5.0,
		radiation:   500.0,
		rainfall:    0.0,
		randomSource: rand.New(rand.NewSource(time.Now().UnixNano())),
	}
}

func (s *Simulator) NextPacket(cfg AppConfig) ([]byte, error) {
	// Update states realistically for a weather balloon rising
	s.timeInst++
	
	// As balloon rises, pressure drops exponentially
	// Standard lapse rate and scale height: Pressure drops to half every ~5.5 km.
	// Let's say it rises 5 meters per second.
	altitude := float64(s.timeInst) * 5.0 
	s.pressure = 1013.25 * math.Exp(-altitude/8000.0) // simple atmospheric model
	
	// Temperature drops by ~6.5°C per km (0.0065°C per meter)
	s.baseTemp = 28.5 - (altitude * 0.0065)
	if s.baseTemp < -60.0 {
		s.baseTemp = -60.0 + (s.randomSource.Float64() - 0.5) // bottom out around -60C
	} else {
		s.baseTemp += (s.randomSource.Float64() - 0.5) * 0.2 // add small noise
	}

	// Wet bulb temperature is always <= dry bulb temperature
	dryTemp := s.baseTemp
	wetTemp := dryTemp - 2.0 - s.randomSource.Float64()*3.0
	
	// Humidity changes with altitude and noise
	s.humidity += (s.randomSource.Float64() - 0.5) * 4.0
	if s.humidity > 98.0 {
		s.humidity = 98.0
	}
	if s.humidity < 10.0 {
		s.humidity = 10.0
	}

	// Wind direction drifts
	dirChange := int(s.randomSource.Intn(11)) - 5 // -5 to +5 degrees
	s.direction = uint16((int(s.direction) + dirChange + 360) % 360)

	// Wind speed changes
	s.speed += (s.randomSource.Float64() - 0.5) * 1.5
	if s.speed < 0 {
		s.speed = 0
	}
	if s.speed > 45.0 {
		s.speed = 45.0
	}

	// Solar radiation varies (higher when higher in atmosphere, plus noise, falls to 0 at night, but here we assume day)
	s.radiation += (s.randomSource.Float64() - 0.5) * 10.0
	if s.radiation < 100 {
		s.radiation = 100
	}
	if s.radiation > 1200 {
		s.radiation = 1200
	}

	// Rainfall accumulates slowly if humidity is high
	if s.humidity > 85.0 && s.randomSource.Float64() > 0.7 {
		s.rainfall += s.randomSource.Float64() * 0.1
	}

	// Map parameter names to float values
	valMap := map[string]float64{
		"Time_Inst":         float64(s.timeInst),
		"Direction":         float64(s.direction),
		"Speed":             s.speed,
		"Dry_Bulb_Temp":     dryTemp,
		"Wet_Bulb_Temp":     wetTemp,
		"Relative_Humidity": s.humidity,
		"Pressure_IMU":      s.pressure + (s.randomSource.Float64()-0.5)*0.5, // IMU pressure with noise
		"Pressure_hPa":      s.pressure,
		"Solar_Radiation":   s.radiation,
		"Rainfall":          s.rainfall,
	}

	// Start packing into binary
	buf := new(bytes.Buffer)
	var isLittle = cfg.ByteOrder == "little"
	var order binary.ByteOrder = binary.BigEndian
	if isLittle {
		order = binary.LittleEndian
	}

	// 1. Write sync header
	if len(cfg.SyncHeader) > 0 {
		syncBytes, err := hex.DecodeString(cfg.SyncHeader)
		if err != nil {
			return nil, err
		}
		buf.Write(syncBytes)
	}

	// 2. Write parameters
	for _, p := range cfg.Parameters {
		// Get value, or default to 0 if not simulated
		val, exists := valMap[p.Name]
		if !exists {
			// If user added a custom parameter, generate a mock value for it
			val = s.randomSource.Float64() * 50.0
		}

		// Apply inverse scaling/offset to simulate raw sensor values!
		// rawVal = (scaledVal - Offset) / Scale
		rawVal := val
		if p.Scale != 0 {
			rawVal = (val - p.Offset) / p.Scale
		}

		switch p.DataType {
		case "uint8":
			buf.WriteByte(byte(rawVal))
		case "int8":
			buf.WriteByte(byte(int8(rawVal)))
		case "uint16":
			binary.Write(buf, order, uint16(rawVal))
		case "int16":
			binary.Write(buf, order, int16(rawVal))
		case "uint32":
			binary.Write(buf, order, uint32(rawVal))
		case "int32":
			binary.Write(buf, order, int32(rawVal))
		case "float32":
			binary.Write(buf, order, float32(rawVal))
		case "float64":
			binary.Write(buf, order, float64(rawVal))
		}
	}

	// 3. Write Checksum
	if cfg.ChecksumType != "none" {
		payloadBytes := buf.Bytes()
		// If sync bytes are present, they are part of the payload for checksum (or as configured, here we include all)
		switch cfg.ChecksumType {
		case "checksum8":
			sum := byte(0)
			for _, b := range payloadBytes {
				sum += b
			}
			buf.WriteByte(sum)
		case "crc16":
			crc := ComputeCRC16(payloadBytes)
			binary.Write(buf, order, crc)
		case "crc32":
			crc := ComputeCRC32(payloadBytes)
			binary.Write(buf, order, crc)
		}
	}

	return buf.Bytes(), nil
}
