#!/usr/bin/env python3
import socket
import struct
import sys
import argparse

# Configurable routing mapping
DEFAULT_ROUTING = {
    "aws": {"host": "127.0.0.1", "port": 5000},     # AWS Station App
    "vs": {"host": "127.0.0.1", "port": 65432},     # Visibility Sensor App
    "uass": {"host": "127.0.0.1", "port": 8080}     # UASS Ground Station App
}

COMBINED_SYNC = b'\xaa\xaa\x55\x55'

def parse_combined_frame(data):
    """
    Decodes the combined frame:
    [Sync: 4 bytes] [AWS Len: 2 bytes] [VS Len: 2 bytes] [UASS Len: 2 bytes] [AWS Block] [VS Block] [UASS Block] [Checksum: 1 byte]
    Returns (aws_payload, vs_payload, uass_payload) or None if invalid.
    """
    if len(data) < 11:
        print(f"[-] Packet too short: {len(data)} bytes (expected >= 11)")
        return None

    # Check sync
    if data[0:4] != COMBINED_SYNC:
        print(f"[-] Invalid sync header: {data[0:4].hex().upper()}")
        return None

    # Checksum verification
    expected_chk = sum(data[:-1]) % 256
    actual_chk = data[-1]
    if expected_chk != actual_chk:
        print(f"[-] Checksum mismatch: expected {expected_chk}, got {actual_chk}")
        return None

    # Unpack subheader
    aws_len, vs_len, uass_len = struct.unpack("<HHH", data[4:10])

    expected_len = 4 + 6 + aws_len + vs_len + uass_len + 1
    if len(data) != expected_len:
        print(f"[-] Frame length mismatch: expected {expected_len} bytes from lengths, got {len(data)} bytes")
        return None

    # Extract payloads
    idx = 10
    aws_payload = data[idx : idx + aws_len]
    idx += aws_len
    vs_payload = data[idx : idx + vs_len]
    idx += vs_len
    uass_payload = data[idx : idx + uass_len]

    return aws_payload, vs_payload, uass_payload

def read_exact(sock, num_bytes):
    data = b''
    while len(data) < num_bytes:
        packet = sock.recv(num_bytes - len(data))
        if not packet:
            return None
        data += packet
    return data

def route_payloads(send_sock, aws_payload, vs_payload, uass_payload):
    # Route AWS Frame
    if len(aws_payload) > 0:
        try:
            send_sock.sendto(aws_payload, (DEFAULT_ROUTING["aws"]["host"], DEFAULT_ROUTING["aws"]["port"]))
            print(f"    -> Routed AWS Payload ({len(aws_payload)} bytes) to port {DEFAULT_ROUTING["aws"]["port"]}")
        except Exception as ex:
            print(f"    [!] Failed to route AWS: {ex}")

    # Route VS Frame
    if len(vs_payload) > 0:
        try:
            send_sock.sendto(vs_payload, (DEFAULT_ROUTING["vs"]["host"], DEFAULT_ROUTING["vs"]["port"]))
            print(f"    -> Routed VS Payload ({len(vs_payload)} bytes) to port {DEFAULT_ROUTING["vs"]["port"]}")
        except Exception as ex:
            print(f"    [!] Failed to route VS: {ex}")

    # Route UASS Frame
    if len(uass_payload) > 0:
        try:
            send_sock.sendto(uass_payload, (DEFAULT_ROUTING["uass"]["host"], DEFAULT_ROUTING["uass"]["port"]))
            print(f"    -> Routed UASS Payload ({len(uass_payload)} bytes) to port {DEFAULT_ROUTING["uass"]["port"]}")
        except Exception as ex:
            print(f"    [!] Failed to route UASS: {ex}")

def main():
    parser = argparse.ArgumentParser(description="DRDO Combined LAN Telemetry Router (Custom Frame Decoder)")
    parser.add_argument("--ip", default="0.0.0.0", help="IP address to listen on (default: 0.0.0.0)")
    parser.add_argument("--port", type=int, default=9000, help="Listen port (default: 9000)")
    parser.add_argument("--protocol", choices=["udp", "tcp"], default="udp", help="Network protocol to use (udp/tcp, default: udp)")
    parser.add_argument("--aws-port", type=int, default=5000, help="AWS App localhost destination port (default: 5000)")
    parser.add_argument("--vs-port", type=int, default=65432, help="VS App localhost destination port (default: 65432)")
    parser.add_argument("--uass-port", type=int, default=8080, help="UASS App localhost destination port (default: 8080)")
    args = parser.parse_args()

    # Update routing targets
    DEFAULT_ROUTING["aws"]["port"] = args.aws_port
    DEFAULT_ROUTING["vs"]["port"] = args.vs_port
    DEFAULT_ROUTING["uass"]["port"] = args.uass_port

    # Setup forwarding socket (UDP)
    send_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)

    is_tcp = args.protocol == "tcp"

    if is_tcp:
        # Setup TCP listener
        recv_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        recv_sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            recv_sock.bind((args.ip, args.port))
            recv_sock.listen(5)
            print(f"[+] Custom Frame Decoder listening on TCP {args.ip}:{args.port}")
            print(f"[*] Configured local routing targets:")
            print(f"    - AWS (Group 1) -> 127.0.0.1:{args.aws_port}")
            print(f"    - VS (Group 2)  -> 127.0.0.1:{args.vs_port}")
            print(f"    - UASS (Group 3) -> 127.0.0.1:{args.uass_port}")
        except Exception as e:
            print(f"[!] Bind failed: {e}")
            sys.exit(1)

        try:
            while True:
                client_sock, client_addr = recv_sock.accept()
                print(f"[+] Client connected from {client_addr[0]}:{client_addr[1]}")
                try:
                    sync_state = b''
                    while True:
                        b = client_sock.recv(1)
                        if not b:
                            break
                        sync_state += b
                        if len(sync_state) > 4:
                            sync_state = sync_state[1:]
                        if sync_state == COMBINED_SYNC:
                            # Read subheader (6 bytes)
                            sub_header = read_exact(client_sock, 6)
                            if not sub_header:
                                break
                            aws_len, vs_len, uass_len = struct.unpack("<HHH", sub_header)

                            # Read payload and checksum byte
                            payload_len = aws_len + vs_len + uass_len
                            payload_and_chk = read_exact(client_sock, payload_len + 1)
                            if not payload_and_chk:
                                break

                            # Assemble full frame
                            full_frame = COMBINED_SYNC + sub_header + payload_and_chk
                            res = parse_combined_frame(full_frame)
                            if res:
                                aws_payload, vs_payload, uass_payload = res
                                print(f"\n[+] Received combined TCP packet ({len(full_frame)} bytes) from client")
                                route_payloads(send_sock, aws_payload, vs_payload, uass_payload)
                except Exception as ex:
                    print(f"[!] Connection handling error: {ex}")
                finally:
                    client_sock.close()
                    print(f"[-] Client disconnected")
        except KeyboardInterrupt:
            print("\n[*] Custom Frame Decoder stopped by user.")
        finally:
            recv_sock.close()
            send_sock.close()
    else:
        # Setup UDP listener
        recv_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            recv_sock.bind((args.ip, args.port))
            print(f"[+] Custom Frame Decoder listening on UDP {args.ip}:{args.port}")
            print(f"[*] Configured local routing targets:")
            print(f"    - AWS (Group 1) -> 127.0.0.1:{args.aws_port}")
            print(f"    - VS (Group 2)  -> 127.0.0.1:{args.vs_port}")
            print(f"    - UASS (Group 3) -> 127.0.0.1:{args.uass_port}")
        except Exception as e:
            print(f"[!] Bind failed: {e}")
            sys.exit(1)

        try:
            while True:
                data, addr = recv_sock.recvfrom(65535)
                res = parse_combined_frame(data)
                if res is None:
                    continue

                aws_payload, vs_payload, uass_payload = res
                print(f"\n[+] Received combined UDP packet ({len(data)} bytes) from {addr[0]}:{addr[1]}")
                route_payloads(send_sock, aws_payload, vs_payload, uass_payload)
        except KeyboardInterrupt:
            print("\n[*] Custom Frame Decoder stopped by user.")
        finally:
            recv_sock.close()
            send_sock.close()


if __name__ == "__main__":
    main()
