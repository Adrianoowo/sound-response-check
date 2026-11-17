"""
relay_server.py — Head-Tracking Gyroscope WebSocket Relay Server (Python Standalone)
Part of "The Sound Response Check"

Zero-dependency standard library Python RFC 6455 WebSocket relay server.
Relays orientation packets { "type": "yaw", "angle": 142.3 } from phone/blindfold
gyroscope to all connected player and editor clients on port 8080.
"""

import os
import sys
import json
import base64
import hashlib
import struct
import socket
import select
import threading

WS_MAGIC = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

class WebSocketRelayServer:
    def __init__(self, host="0.0.0.0", port=8080):
        self.host = host
        self.port = port
        self.clients = set()
        self.lock = threading.Lock()
        self.running = False
        self.server_sock = None

    def start(self, block=True):
        self.server_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server_sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server_sock.bind((self.host, self.port))
        self.server_sock.listen(10)
        self.running = True
        print(f"[Relay Server] Listening for tracker connections on ws://{self.host}:{self.port}")

        if block:
            self._serve()
        else:
            t = threading.Thread(target=self._serve, daemon=True)
            t.start()
            return t

    def stop(self):
        self.running = False
        with self.lock:
            for c in list(self.clients):
                try:
                    c.close()
                except Exception:
                    pass
            self.clients.clear()
        if self.server_sock:
            try:
                self.server_sock.close()
            except Exception:
                pass

    def _serve(self):
        while self.running:
            try:
                rlist = [self.server_sock]
                with self.lock:
                    rlist.extend(self.clients)

                readable, _, _ = select.select(rlist, [], [], 0.5)
                for s in readable:
                    if s is self.server_sock:
                        client_sock, addr = self.server_sock.accept()
                        threading.Thread(target=self._handle_handshake, args=(client_sock, addr), daemon=True).start()
                    else:
                        self._handle_client_data(s)
            except Exception:
                if not self.running:
                    break

    def _handle_handshake(self, sock, addr):
        try:
            req = b""
            while b"\r\n\r\n" not in req:
                chunk = sock.recv(1024)
                if not chunk:
                    sock.close()
                    return
                req += chunk

            headers = {}
            lines = req.decode("utf-8", errors="ignore").split("\r\n")
            for line in lines[1:]:
                if ": " in line:
                    k, v = line.split(": ", 1)
                    headers[k.lower()] = v.strip()

            key = headers.get("sec-websocket-key")
            if not key:
                sock.close()
                return

            accept_key = base64.b64encode(hashlib.sha1(key.encode("utf-8") + WS_MAGIC).digest()).decode("utf-8")
            response = (
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Accept: {accept_key}\r\n\r\n"
            )
            sock.sendall(response.encode("utf-8"))

            with self.lock:
                self.clients.add(sock)
            print(f"[Relay] Client connected from {addr}. Total: {len(self.clients)}")
        except Exception as e:
            try:
                sock.close()
            except Exception:
                pass

    def _handle_client_data(self, sock):
        try:
            data = sock.recv(2)
            if not data or len(data) < 2:
                self._remove_client(sock)
                return

            byte1, byte2 = data[0], data[1]
            opcode = byte1 & 0x0F
            masked = (byte2 & 0x80) != 0
            payload_len = byte2 & 0x7F

            if opcode == 0x8:  # Close frame
                self._remove_client(sock)
                return

            if payload_len == 126:
                ext = sock.recv(2)
                payload_len = struct.unpack("!H", ext)[0]
            elif payload_len == 127:
                ext = sock.recv(8)
                payload_len = struct.unpack("!Q", ext)[0]

            mask_key = sock.recv(4) if masked else b""
            raw_payload = b""
            while len(raw_payload) < payload_len:
                chunk = sock.recv(min(4096, payload_len - len(raw_payload)))
                if not chunk:
                    break
                raw_payload += chunk

            if masked and mask_key:
                payload = bytes(b ^ mask_key[i % 4] for i, b in enumerate(raw_payload))
            else:
                payload = raw_payload

            # Broadcast message to all other clients
            self.broadcast(payload, sender_sock=sock)
        except Exception:
            self._remove_client(sock)

    def _remove_client(self, sock):
        with self.lock:
            if sock in self.clients:
                self.clients.remove(sock)
                try:
                    sock.close()
                except Exception:
                    pass
                print(f"[Relay] Client disconnected. Total active: {len(self.clients)}")

    def broadcast(self, message_bytes, sender_sock=None):
        frame = self._encode_frame(message_bytes)
        with self.lock:
            targets = [c for c in self.clients if c is not sender_sock]
        for c in targets:
            try:
                c.sendall(frame)
            except Exception:
                self._remove_client(c)

    def _encode_frame(self, payload):
        if isinstance(payload, str):
            payload = payload.encode("utf-8")
        header = bytearray([0x81])  # FIN + Text frame
        length = len(payload)
        if length <= 125:
            header.append(length)
        elif length <= 65535:
            header.append(126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(127)
            header.extend(struct.pack("!Q", length))
        return bytes(header) + payload

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    server = WebSocketRelayServer("0.0.0.0", port)
    try:
        server.start(block=True)
    except KeyboardInterrupt:
        server.stop()
