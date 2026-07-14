package main

import (
	"bufio"
	"context"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"os"
	"time"

	"go.bug.st/serial"
)

type InputSource interface {
	Start(ctx context.Context, dataChan chan<- []byte, errChan chan<- error)
	Stop()
}

// 1. SIMULATOR SOURCE
type SimulatorSource struct {
	cfg       AppConfig
	sim       *Simulator
	stopChan  chan struct{}
	isRunning bool
}

func NewSimulatorSource(cfg AppConfig) *SimulatorSource {
	return &SimulatorSource{
		cfg:      cfg,
		sim:      NewSimulator(),
		stopChan: make(chan struct{}),
	}
}

func (s *SimulatorSource) Start(ctx context.Context, dataChan chan<- []byte, errChan chan<- error) {
	s.isRunning = true
	ticker := time.NewTicker(1 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			s.isRunning = false
			return
		case <-s.stopChan:
			s.isRunning = false
			return
		case <-ticker.C:
			packet, err := s.sim.NextPacket(s.cfg)
			if err != nil {
				select {
				case errChan <- err:
				default:
				}
				continue
			}
			select {
			case dataChan <- packet:
			default:
			}
		}
	}
}

func (s *SimulatorSource) Stop() {
	if s.isRunning {
		close(s.stopChan)
		s.isRunning = false
	}
}

// 2. FILE SOURCE
type FileSource struct {
	cfg      AppConfig
	filePath string
	stopChan chan struct{}
}

func NewFileSource(cfg AppConfig, filePath string) *FileSource {
	return &FileSource{
		cfg:      cfg,
		filePath: filePath,
		stopChan: make(chan struct{}),
	}
}

func (f *FileSource) Start(ctx context.Context, dataChan chan<- []byte, errChan chan<- error) {
	file, err := os.Open(f.filePath)
	if err != nil {
		errChan <- fmt.Errorf("failed to open binary file: %v", err)
		return
	}
	defer file.Close()

	frameSize := CalculateFrameSize(f.cfg)
	if frameSize <= 0 {
		errChan <- fmt.Errorf("invalid frame configuration size: %d", frameSize)
		return
	}

	buf := make([]byte, frameSize)
	ticker := time.NewTicker(1 * time.Second) // rate limit replay
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-f.stopChan:
			return
		case <-ticker.C:
			_, err := io.ReadFull(file, buf)
			if err == io.EOF || err == io.ErrUnexpectedEOF {
				errChan <- fmt.Errorf("reached end of telemetry file")
				return
			} else if err != nil {
				errChan <- fmt.Errorf("error reading file: %v", err)
				return
			}

			// copy buffer
			packet := make([]byte, frameSize)
			copy(packet, buf)

			select {
			case dataChan <- packet:
			default:
			}
		}
	}
}

func (f *FileSource) Stop() {
	select {
	case <-f.stopChan:
	default:
		close(f.stopChan)
	}
}

// 3. TCP CLIENT / SERVER SOURCE
type TCPSource struct {
	cfg      AppConfig
	host     string
	port     int
	listener net.Listener
	stopChan chan struct{}
}

func NewTCPSource(cfg AppConfig, host string, port int) *TCPSource {
	return &TCPSource{
		cfg:      cfg,
		host:     host,
		port:     port,
		stopChan: make(chan struct{}),
	}
}

func (t *TCPSource) Start(ctx context.Context, dataChan chan<- []byte, errChan chan<- error) {
	addr := fmt.Sprintf("%s:%d", t.host, t.port)
	var err error
	t.listener, err = net.Listen("tcp", addr)
	if err != nil {
		errChan <- fmt.Errorf("failed to start TCP listener on %s: %v", addr, err)
		return
	}
	defer t.listener.Close()

	frameSize := CalculateFrameSize(t.cfg)

	// Accept connections in a loop
	go func() {
		for {
			conn, err := t.listener.Accept()
			if err != nil {
				select {
				case <-t.stopChan:
					return
				default:
					errChan <- fmt.Errorf("TCP accept error: %v", err)
					return
				}
			}

			go t.handleConnection(ctx, conn, frameSize, dataChan, errChan)
		}
	}()

	<-t.stopChan
}

func (t *TCPSource) handleConnection(ctx context.Context, conn net.Conn, frameSize int, dataChan chan<- []byte, errChan chan<- error) {
	defer conn.Close()

	reader := bufio.NewReader(conn)

	// Peek at the first 4 bytes to check if it matches ASCII hex representation "AA55" or "aa55"
	peekBuf, err := reader.Peek(4)
	if err != nil {
		t.readBinaryStream(ctx, conn, reader, frameSize, dataChan, errChan)
		return
	}

	isASCIIHex := (peekBuf[0] == 0x41 && peekBuf[1] == 0x41 && peekBuf[2] == 0x35 && peekBuf[3] == 0x35) ||
		(peekBuf[0] == 0x61 && peekBuf[1] == 0x61 && peekBuf[2] == 0x35 && peekBuf[3] == 0x35)

	if isASCIIHex {
		t.readASCIIHexStream(ctx, reader, frameSize, dataChan, errChan)
	} else {
		t.readBinaryStream(ctx, conn, reader, frameSize, dataChan, errChan)
	}
}

func (t *TCPSource) readBinaryStream(ctx context.Context, conn net.Conn, reader *bufio.Reader, frameSize int, dataChan chan<- []byte, errChan chan<- error) {
	buf := make([]byte, frameSize)
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.stopChan:
			return
		default:
			conn.SetReadDeadline(time.Now().Add(5 * time.Second))
			_, err := io.ReadFull(reader, buf)
			if err != nil {
				if err == io.EOF {
					return
				}
				errChan <- fmt.Errorf("TCP binary read error: %v", err)
				return
			}

			packet := make([]byte, frameSize)
			copy(packet, buf)

			select {
			case dataChan <- packet:
			default:
			}
		}
	}
}

func (t *TCPSource) readASCIIHexStream(ctx context.Context, reader *bufio.Reader, frameSize int, dataChan chan<- []byte, errChan chan<- error) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.stopChan:
			return
		default:
			lineBytes, err := reader.ReadBytes('\n')
			if err != nil {
				if err == io.EOF {
					if len(lineBytes) > 0 {
						t.processHexLine(lineBytes, frameSize, dataChan)
					}
					return
				}
				errChan <- fmt.Errorf("TCP ASCII read error: %v", err)
				return
			}
			t.processHexLine(lineBytes, frameSize, dataChan)
		}
	}
}

func (t *TCPSource) processHexLine(lineBytes []byte, frameSize int, dataChan chan<- []byte) {
	lineStr := string(lineBytes)
	cleaned := ""
	for _, char := range lineStr {
		if (char >= '0' && char <= '9') || (char >= 'A' && char <= 'F') || (char >= 'a' && char <= 'f') {
			cleaned += string(char)
		}
	}

	decoded, err := hex.DecodeString(cleaned)
	if err == nil && len(decoded) >= frameSize {
		for i := 0; i+frameSize <= len(decoded); i += frameSize {
			packet := make([]byte, frameSize)
			copy(packet, decoded[i:i+frameSize])
			select {
			case dataChan <- packet:
			default:
			}
		}
	}
}

func (t *TCPSource) Stop() {
	select {
	case <-t.stopChan:
	default:
		close(t.stopChan)
		if t.listener != nil {
			t.listener.Close()
		}
	}
}

// 3.5 UDP CLIENT / SERVER SOURCE
type UDPSource struct {
	cfg      AppConfig
	host     string
	port     int
	conn     *net.UDPConn
	stopChan chan struct{}
}

func NewUDPSource(cfg AppConfig, host string, port int) *UDPSource {
	return &UDPSource{
		cfg:      cfg,
		host:     host,
		port:     port,
		stopChan: make(chan struct{}),
	}
}

func (u *UDPSource) Start(ctx context.Context, dataChan chan<- []byte, errChan chan<- error) {
	addr, err := net.ResolveUDPAddr("udp", fmt.Sprintf("%s:%d", u.host, u.port))
	if err != nil {
		errChan <- fmt.Errorf("failed to resolve UDP address %s:%d: %v", u.host, u.port, err)
		return
	}

	u.conn, err = net.ListenUDP("udp", addr)
	if err != nil {
		errChan <- fmt.Errorf("failed to start UDP listener on %s:%d: %v", u.host, u.port, err)
		return
	}
	defer u.conn.Close()

	frameSize := CalculateFrameSize(u.cfg)
	buf := make([]byte, 65535)

	go func() {
		for {
			select {
			case <-u.stopChan:
				return
			default:
				u.conn.SetReadDeadline(time.Now().Add(5 * time.Second))
				n, _, err := u.conn.ReadFrom(buf)
				if err != nil {
					if netErr, ok := err.(net.Error); ok && netErr.Timeout() {
						continue
					}
					select {
					case <-u.stopChan:
						return
					default:
						errChan <- fmt.Errorf("UDP read error: %v", err)
						return
					}
				}

				// Create dynamic data slice for the current packet
				data := make([]byte, n)
				copy(data, buf[:n])

				// Auto-decode ASCII Hex text representing binary bytes
				// Check if starting bytes match "AA55" or "aa55" in ASCII representation
				if n >= 4 && ((data[0] == 0x41 && data[1] == 0x41 && data[2] == 0x35 && data[3] == 0x35) || 
				              (data[0] == 0x61 && data[1] == 0x61 && data[2] == 0x35 && data[3] == 0x35)) {
					decoded, err := hex.DecodeString(string(data))
					if err == nil {
						data = decoded
						n = len(data)
					}
				} else if n == 2*frameSize {
					// Fallback if size matches double frame size, attempt direct hex decode
					decoded, err := hex.DecodeString(string(data))
					if err == nil {
						data = decoded
						n = len(data)
					}
				}

				for i := 0; i+frameSize <= n; i += frameSize {
					packet := make([]byte, frameSize)
					copy(packet, data[i:i+frameSize])
					select {
					case dataChan <- packet:
					default:
					}
				}
			}
		}
	}()

	<-u.stopChan
}

func (u *UDPSource) Stop() {
	select {
	case <-u.stopChan:
	default:
		close(u.stopChan)
		if u.conn != nil {
			u.conn.Close()
		}
	}
}

// 4. SERIAL PORT SOURCE
type SerialSource struct {
	cfg      AppConfig
	portName string
	baudRate int
	port     serial.Port
	stopChan chan struct{}
}

func NewSerialSource(cfg AppConfig, portName string, baudRate int) *SerialSource {
	return &SerialSource{
		cfg:      cfg,
		portName: portName,
		baudRate: baudRate,
		stopChan: make(chan struct{}),
	}
}

func (s *SerialSource) Start(ctx context.Context, dataChan chan<- []byte, errChan chan<- error) {
	mode := &serial.Mode{
		BaudRate: s.baudRate,
	}

	var err error
	s.port, err = serial.Open(s.portName, mode)
	if err != nil {
		errChan <- fmt.Errorf("failed to open serial port %s: %v. Please make sure port exists and is not open elsewhere", s.portName, err)
		return
	}
	defer s.port.Close()

	frameSize := CalculateFrameSize(s.cfg)
	buf := make([]byte, frameSize)

	for {
		select {
		case <-ctx.Done():
			return
		case <-s.stopChan:
			return
		default:
			// Read a full packet
			_, err := io.ReadFull(s.port, buf)
			if err != nil {
				errChan <- fmt.Errorf("serial port read error: %v", err)
				return
			}

			// copy buffer
			packet := make([]byte, frameSize)
			copy(packet, buf)

			select {
			case dataChan <- packet:
			default:
			}
		}
	}
}

func (s *SerialSource) Stop() {
	select {
	case <-s.stopChan:
	default:
		close(s.stopChan)
		if s.port != nil {
			s.port.Close()
		}
	}
}
