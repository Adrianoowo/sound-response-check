/**
 * relay-server.js — Head-Tracking Gyroscope WebSocket Relay Server (Node.js)
 * Part of "The Sound Response Check"
 * 
 * Relays orientation packets { type: 'yaw', angle: 142.3 } from phone/blindfold
 * gyroscope to all connected player and editor clients.
 */

import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = process.env.PORT || 8080;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('The Sound Response Check — Head Tracking Relay Server Running\n');
});

const wss = new WebSocketServer({ server });
let clientCount = 0;

wss.on('connection', (ws, req) => {
  clientCount++;
  const clientIp = req.socket.remoteAddress;
  console.log(`[Relay] Client connected from ${clientIp}. Total active: ${clientCount}`);

  ws.on('message', (message, isBinary) => {
    // Broadcast incoming yaw orientation packet to all other connected clients
    for (const client of wss.clients) {
      if (client !== ws && client.readyState === WebSocket.OPEN) {
        client.send(message, { binary: isBinary });
      }
    }
  });

  ws.on('close', () => {
    clientCount = Math.max(0, clientCount - 1);
    console.log(`[Relay] Client disconnected. Total active: ${clientCount}`);
  });

  ws.on('error', (err) => {
    console.warn('[Relay] WebSocket client error:', err.message);
  });
});

const HOST = process.env.HOST || '0.0.0.0';

server.listen(PORT, HOST, () => {
  console.log(`[Relay Server] Listening for tracker connections on ws://${HOST}:${PORT}`);
});
